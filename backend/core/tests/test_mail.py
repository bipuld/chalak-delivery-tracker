import re
from datetime import timedelta
from unittest import mock

from django.core import mail as box
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone

from core import mail
from core.models import Company, EmailCode, Invitation, User

from .test_api import PW, client

NEW = "another-long-word-9"


@override_settings(EMAIL_HOST_USER="office@example.com", EMAIL_HOST_PASSWORD="x", DEFAULT_FROM_EMAIL="Chalak <office@example.com>")
class Post(TestCase):
    def setUp(self):
        cache.clear()
        self.company = Company.objects.create(name="Kestrel", country="US")
        self.boss = User.objects.create_user("+15125550100", PW, name="Boss", company=self.company, email="boss@example.com", email_verified=True)
        self.driver = User.objects.create_user("+15125550101", PW, name="Dee", role="driver", company=self.company)

    def invite(self, **more):
        return client(self.boss).post("/api/invitations/", {"name": "Ana", "email": "Ana@Example.com", **more}, format="json")

    def token(self):
        return re.search(r"/join#(\S+)", box.outbox[-1].body).group(1)

    def join(self, token, **more):
        return client().post("/api/auth/join/", {"token": token, "name": "Ana Lee", "phone": "512 555 0142", "password": PW, **more}, format="json")

    def code(self):
        return re.search(r"\b\d{6}\b", box.outbox[-1].subject).group(0)

    # Invitations

    def test_an_invited_driver_joins_once(self):
        made = self.invite()
        self.assertEqual((made.status_code, made.data["delivered"], box.outbox[0].to), (201, True, ["ana@example.com"]), made.data)
        token = self.token()
        self.assertNotIn(token, str(list(Invitation.objects.values())))
        self.assertEqual(client().post("/api/auth/invitation/", {"token": token}, format="json").data["company"], "Kestrel")
        joined = self.join(token, role="dispatcher", company=999, email="evil@example.com", is_staff=True)
        self.assertEqual(joined.status_code, 201, joined.data)
        ana = User.objects.get(phone="+15125550142")
        self.assertEqual((ana.role, ana.company, ana.email, ana.email_verified, ana.is_staff), ("driver", self.company, "ana@example.com", True, False))
        self.assertEqual(self.join(token, phone="5125550143").status_code, 400)
        self.assertEqual(client(self.boss).get("/api/invitations/").data, [])

    def test_old_withdrawn_and_replaced_links_are_dead(self):
        pk = self.invite().data["id"]
        first = self.token()
        self.assertEqual(client(self.boss).post(f"/api/invitations/{pk}/").status_code, 400)  # not again within a minute
        Invitation.objects.update(sent_at=timezone.now() - timedelta(minutes=2))
        self.assertEqual(client(self.boss).post(f"/api/invitations/{pk}/").status_code, 200)
        second = self.token()
        self.assertEqual(self.join(first).status_code, 400)
        Invitation.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.join(second).status_code, 400)
        Invitation.objects.update(expires_at=timezone.now() + timedelta(hours=1))
        client(self.boss).delete(f"/api/invitations/{pk}/")
        self.assertEqual(self.join(second).status_code, 400)

    def test_who_may_invite_whom(self):
        self.assertEqual(client(self.driver).post("/api/invitations/", {"name": "A", "email": "a@example.com"}, format="json").status_code, 403)
        self.assertEqual(self.invite(email="boss@example.com").status_code, 400)
        self.assertEqual((self.invite().status_code, self.invite().status_code), (201, 400))
        other = User.objects.create_user("+15125550190", PW, name="Else", email="else@example.com", email_verified=True, company=Company.objects.create(name="B"))
        self.assertEqual(client(other).delete(f"/api/invitations/{Invitation.objects.get().pk}/").status_code, 404)

    def test_a_taken_phone_leaves_the_invitation_open(self):
        self.invite()
        token = self.token()
        self.assertIn("phone", self.join(token, phone="5125550101").data)
        self.assertIn("password", self.join(token, password="123").data)
        self.assertEqual(self.join(token).status_code, 201)

    def test_names_cannot_change_the_mail(self):
        self.invite(name="A\nBcc: x@example.com <b>")
        sent = box.outbox[-1]
        self.assertNotIn("\n", sent.subject)
        self.assertNotIn("<b>", sent.alternatives[0][0])

    # A new company

    def test_a_new_company_proves_its_address(self):
        form = {"company_name": "Wren", "name": "Bo", "phone": "5125550150", "password": PW, "country": "US", "email": "bo@example.com"}
        register = lambda **more: client().post("/api/auth/register/", {**form, **more}, format="json")
        self.assertIn("email", client().post("/api/auth/register/", {**form, "email": ""}, format="json").data)
        client().post("/api/auth/register/code/", {"email": "bo@example.com"}, format="json")
        code = self.code()
        self.assertEqual(register(email_code="000000" if code != "000000" else "111111").status_code, 400)
        self.assertEqual(EmailCode.objects.get().tries, 1)
        self.assertEqual(register(email_code=code, email="other@example.com").status_code, 400)
        done = register(email_code=code)
        self.assertEqual((done.status_code, done.data["user"]["email_verified"]), (201, True), done.data)
        self.assertEqual(register(email_code=code, phone="5125550151").status_code, 400)

    def test_five_tries_and_a_known_address(self):
        client().post("/api/auth/register/code/", {"email": "boss@example.com"}, format="json")
        self.assertIn("already have", box.outbox[-1].subject)
        client().post("/api/auth/register/code/", {"email": "bo@example.com"}, format="json")
        code = self.code()
        form = {"company_name": "Wren", "name": "Bo", "phone": "5125550150", "password": PW, "email": "bo@example.com"}
        for _ in range(5):
            cache.clear()
            client().post("/api/auth/register/", {**form, "email_code": "abc"}, format="json")
        cache.clear()
        self.assertEqual(client().post("/api/auth/register/", {**form, "email_code": code}, format="json").status_code, 400)

    # One's own address, and a forgotten password

    def test_a_new_address_needs_password_and_code(self):
        me = client(self.driver)
        self.assertEqual(me.patch("/api/me/", {"email": "dee@example.com"}, format="json").status_code, 400)
        self.assertEqual(me.post("/api/me/email/", {"email": "dee@example.com", "password": "no"}, format="json").status_code, 400)
        # Another account only wrote this address down.
        User.objects.create_user("+15125550102", PW, name="Squat", company=self.company, email="dee@example.com")
        self.assertEqual(me.post("/api/me/email/", {"email": "dee@example.com", "password": PW}, format="json").status_code, 200)
        code = self.code()
        self.assertEqual(client(self.boss).put("/api/me/email/", {"email": "dee@example.com", "email_code": code}, format="json").status_code, 400)
        self.assertTrue(me.put("/api/me/email/", {"email": "dee@example.com", "email_code": code}, format="json").data["email_verified"])
        self.assertIsNone(User.objects.get(name="Squat").email)

    def test_forgotten_password_by_email(self):
        User.objects.filter(pk=self.driver.pk).update(email="dee@example.com", email_verified=False)
        client().post("/api/auth/forgot/", {"phone": "dee@example.com"}, format="json")
        self.assertEqual(box.outbox, [])  # not proven
        for typed in ("boss@example.com", "(512) 555-0100", "nobody@example.com"):
            self.assertEqual(client().post("/api/auth/forgot/", {"phone": typed}, format="json").status_code, 204)
        self.assertEqual([m.to for m in box.outbox], [["boss@example.com"]] * 2)
        r = client().post("/api/auth/reset/", {"phone": "boss@example.com", "code": self.code(), "password": NEW}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertIn("password was changed", box.outbox[-1].subject)

    def test_the_office_cannot_take_over_an_account(self):
        boss, url = client(self.boss), f"/api/drivers/{self.driver.pk}/"
        self.assertEqual(boss.post("/api/drivers/", {"name": "A", "phone": "5125550177", "password": PW}, format="json").status_code, 400)
        self.assertIn("password", boss.patch(url, {"password": NEW}, format="json").data)
        self.assertEqual(boss.patch(url, {"email": "typed@example.com"}, format="json").data["email_verified"], False)
        self.assertEqual(boss.post(f"{url}reset-code/").status_code, 200)  # a driver without a proven address needs this help
        User.objects.filter(pk=self.driver.pk).update(email="dee@example.com", email_verified=True)
        self.assertIn("email", boss.patch(url, {"email": "x@example.com"}, format="json").data)
        self.assertEqual(boss.post(f"{url}reset-code/").status_code, 400)
        self.assertEqual(boss.patch(url, {"name": "Dee Two", "is_active": False}, format="json").status_code, 200)

    def test_the_office_signs_in_by_email_only(self):
        login = lambda who, pw=PW: client().post("/api/auth/login/", {"phone": who, "password": pw}, format="json")
        self.assertEqual(login("Boss@example.com").status_code, 200)
        self.assertEqual((login("5125550100").status_code, list(login("5125550100").data)), (400, ["phone"]))
        self.assertEqual(login("5125550100", "wrong-word-77").status_code, 401)  # says nothing to a stranger
        self.assertEqual(login("5125550101").status_code, 200)  # drivers may use their phone number

    def test_an_account_without_a_proven_email_reaches_nothing(self):
        old = User.objects.create_user("+15125550170", PW, name="Old", company=self.company)
        for who, paths in ((old, ("deliveries/", "drivers/", "overview/", "keys/", "invitations/", "cash/")), (self.driver, ("deliveries/", "vehicles/", "cash/"))):
            for path in paths:
                self.assertEqual(client(who).get(f"/api/{path}").status_code, 403, path)
            self.assertTrue(client(who).get("/api/me/").data["needs_email"])
        self.assertEqual(client().post("/api/auth/login/", {"phone": "5125550170", "password": PW}, format="json").status_code, 200)
        client(old).post("/api/me/email/", {"email": "old@example.com", "password": PW}, format="json")
        self.assertFalse(client(old).put("/api/me/email/", {"email": "old@example.com", "email_code": self.code()}, format="json").data["needs_email"])
        self.assertEqual(client(old).get("/api/drivers/").status_code, 200)
        self.assertEqual(client(old).patch("/api/me/", {"email": None}, format="json").status_code, 400)  # and it stays

    def test_a_wrong_key_locks_nobody_out(self):
        User.objects.update(email_verified=False)
        self.assertEqual(client(User.objects.get(pk=self.boss.pk)).get("/api/drivers/").status_code, 200)

    def test_five_codes_an_hour(self):
        def ask():
            cache.clear()
            return client().post("/api/auth/register/code/", {"email": "bo@example.com"}, format="json")

        self.assertEqual([ask().status_code for _ in range(5)], [200] * 5)
        EmailCode.objects.update(created_at=timezone.now() - timedelta(minutes=50))
        self.assertIn("in 10 min", str(ask().data["email"]))
        EmailCode.objects.update(created_at=timezone.now() - timedelta(minutes=61))
        self.assertEqual(ask().status_code, 200)

    def test_the_driver_hears_about_the_identity_check(self):
        url = f"/api/identity/{self.driver.pk}/"
        def answer(**body):
            User.objects.filter(pk=self.driver.pk).update(identity="pending")
            with self.captureOnCommitCallbacks(execute=True):
                return client(self.boss).post(url, body, format="json").status_code

        self.assertEqual((answer(approve=True, note=""), box.outbox), (200, []))  # no proven address yet
        User.objects.filter(pk=self.driver.pk).update(email="dee@example.com", email_verified=True)
        self.assertEqual(answer(approve=False, note="The photo is blurred."), 200)
        self.assertIn("The photo is blurred. Open", box.outbox[-1].body)
        self.assertEqual(answer(approve=True, note=""), 200)
        sent = box.outbox[-1]
        self.assertEqual((sent.to, "You are verified" in sent.subject), (["dee@example.com"], True))
        self.assertIn("http://testserver/get/", sent.body)

    def test_brevo_and_failure(self):
        with override_settings(BREVO_API_KEY="k"), mock.patch.object(mail.urllib.request, "urlopen") as door:
            self.assertTrue(mail.send("a@example.com", "test"))
            self.assertIn(b"office@example.com", door.call_args[0][0].data)
        with mock.patch.object(mail.EmailMultiAlternatives, "send", side_effect=OSError):
            self.assertFalse(self.invite().data["delivered"])


class WithoutMail(TestCase):
    def setUp(self):
        cache.clear()

    def test_everything_else_still_works(self):
        r = client().post("/api/auth/register/", {"company_name": "W", "name": "Bo", "phone": "9812345678", "email": "bo@example.com", "password": PW}, format="json")
        self.assertEqual(r.status_code, 201)
        boss = client(User.objects.get())
        self.assertEqual(boss.post("/api/invitations/", {"name": "A", "email": "a@example.com"}, format="json").status_code, 400)
        self.assertEqual(client().get("/api/auth/options/").data["email"], False)
