import base64
import json
import uuid
import re
import tempfile
import time
from datetime import timedelta
from decimal import Decimal
from io import StringIO
from pathlib import Path
from unittest import mock

from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone

from core import accounts
from core.models import Delivery, Proof, User

from .test_api import PW, Base, client

JPEG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"x" * 50).decode()
NEW = "brave-mountain-77"


@override_settings(SPARROW_SMS_TOKEN="t", SPARROW_SMS_FROM="f")
class PasswordTests(Base):
    def forgot(self, phone="9822222222"):
        with mock.patch.object(accounts, "send_sms") as sms:
            self.assertEqual(client().post("/api/auth/forgot/", {"phone": phone}, format="json").status_code, 204)
        return re.search(r"\d{6}", sms.call_args.args[1]).group() if sms.called else None

    def reset(self, code, password=NEW, phone="9822222222"):
        return client().post("/api/auth/reset/", {"phone": phone, "code": code, "password": password}, format="json")

    def test_reset_by_sms(self):
        self.assertIsNone(self.forgot("9800000000"))  # no such account, same answer
        code = self.forgot()
        self.assertEqual(self.reset(code, "123").status_code, 400)
        wrong = "000000" if code != "000000" else "111111"
        self.assertEqual(self.reset(wrong).status_code, 400)
        r = self.reset(code)
        self.assertEqual((r.status_code, r.data["user"]["name"]), (200, "Dri"))
        self.driver.refresh_from_db()
        self.assertTrue(self.driver.check_password(NEW))
        self.assertEqual(self.reset(code).status_code, 400)  # once only

    def test_code_limits(self):
        code = self.forgot()
        wrong = "000000" if code != "000000" else "111111"
        for _ in range(5):
            self.reset(wrong)
        cache.clear()
        self.assertEqual(self.reset(code).status_code, 400)
        self.assertTrue(all(self.forgot() for _ in range(5)))
        cache.clear()
        self.assertTrue(all(self.forgot() for _ in range(4)))
        self.assertIsNone(self.forgot())  # ten an hour, whatever way they are asked for
        self.driver.reset_codes.update(created_at=timezone.now() - timedelta(minutes=11))
        self.assertIsNone(accounts.use_code("9822222222", code))

    def test_resend(self):
        first, second = self.forgot(), self.forgot()
        if first != second:
            self.assertEqual(self.reset(first).status_code, 400)  # only the newest one
        self.assertEqual(self.reset(second).status_code, 200)
        # Five an hour, then it says so. The same without an account.
        for phone, more in (("9822222222", 3), ("9811110000", 5)):
            for _ in range(more):
                self.forgot(phone)
            with mock.patch.object(accounts, "send_sms") as sms:
                r = client().post("/api/auth/forgot/", {"phone": phone}, format="json")
            self.assertEqual((r.status_code, r.data["wait"], sms.called), (400, ["60"], False))

    def test_change_password_signs_out_others(self):
        login = lambda pw: client().post("/api/auth/login/", {"phone": "9822222222", "password": pw}, format="json")
        old, c = client(), client()
        old.credentials(HTTP_AUTHORIZATION=f"Bearer {login(PW).data['access']}")
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {login(PW).data['access']}")
        self.assertEqual(c.post("/api/auth/change-password/", {"old": "x", "new": NEW}, format="json").status_code, 400)
        r = c.post("/api/auth/change-password/", {"old": PW, "new": NEW}, format="json")
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
        self.assertEqual((c.get("/api/me/").status_code, old.get("/api/me/").status_code), (200, 401))

    def test_account_rests_after_ten_wrong_passwords(self):
        for _ in range(10):
            self.assertFalse(self.client.login(username="9822222222", password="no"))
        self.assertFalse(self.client.login(username="9822222222", password=PW))
        r = client().post("/api/auth/login/", {"phone": "9822222222", "password": PW}, format="json")
        self.assertEqual(r.status_code, 429)
        self.assertTrue(self.client.login(username="9811111111", password=PW))


class PasswordWithoutSmsTests(Base):
    """Everything works inside the app when no SMS service is set up."""

    reset = PasswordTests.reset

    def test_office_gives_a_driver_a_code(self):
        for _ in range(2):
            self.assertEqual(client().post("/api/auth/forgot/", {"phone": "9822222222"}, format="json").status_code, 204)
        n = self.boss.notifications.get()  # asked twice, told once
        self.assertEqual((n.kind, n.params["name"]), ("reset_ask", "Dri"))
        url = f"/api/drivers/{self.driver.pk}/reset-code/"
        self.assertEqual(self.d.post(url).status_code, 403)
        self.assertEqual(self.b.post(f"/api/drivers/{self.stranger.pk}/reset-code/").status_code, 404)
        r = self.b.post(url)
        self.assertEqual(self.reset(r.data["code"]).status_code, 200)
        self.assertEqual(self.reset(r.data["code"]).status_code, 400)

    def test_authenticator_app(self):
        url = "/api/auth/authenticator/"
        self.assertEqual(self.b.post(url, {"password": "no"}, format="json").status_code, 400)
        secret = self.b.post(url, {"password": PW}, format="json").data["secret"]
        step = int(time.time()) // 30
        code = accounts.totp(secret, step)
        self.assertEqual(self.reset(code, phone=self.boss.phone).status_code, 400)  # not confirmed yet
        self.assertEqual(self.b.put(url, {"code": code}, format="json").status_code, 200)
        self.assertEqual(self.b.post(url, {"password": PW}, format="json").status_code, 409)
        self.assertEqual(self.reset(code, phone=self.boss.phone).status_code, 400)  # used already
        after = accounts.totp(secret, step + 1)
        self.assertEqual(self.reset(after, phone=self.boss.phone).status_code, 200)

    def test_authenticator_guessing_stops(self):
        secret = accounts.new_totp_secret()
        User.objects.filter(pk=self.boss.pk).update(totp_secret=secret, totp_on=True)
        good = accounts.totp(secret, int(time.time()) // 30)
        for _ in range(accounts.TOTP_TRIES_PER_DAY):
            accounts.use_code(self.boss.phone, "abcdef")
        self.assertIsNone(accounts.use_code(self.boss.phone, good))

    def test_matches_the_standard(self):
        secret = base64.b32encode(b"12345678901234567890").decode()  # RFC 6238 appendix B, last six digits
        self.assertEqual([accounts.totp(secret, t // 30) for t in (59, 1111111109, 2000000000)], ["287082", "081804", "279037"])


class EmailTests(Base):
    def test_phone_or_email(self):
        login = lambda who, pw=PW: client().post("/api/auth/login/", {"phone": who, "password": pw}, format="json")
        self.assertEqual(self.b.patch(f"/api/drivers/{self.driver.pk}/", {"email": "Dan@Example.com"}, format="json").data["email"], "dan@example.com")
        self.assertEqual(login(" dan@example.COM ").data["user"]["id"], self.driver.pk)
        self.assertEqual(login(self.driver.phone).status_code, 200)
        self.assertEqual(self.b.patch("/api/me/", {"email": "DAN@example.com"}, format="json").status_code, 400)
        self.assertEqual(login("nobody@example.com").status_code, 401)
        for _ in range(10):  # wrong passwords count together, however the person signs in
            self.client.login(username="dan@example.com", password="no")
        self.assertFalse(self.client.login(username=self.driver.phone, password=PW))
        for who in (self.b, client(self.driver2)):  # an empty address is no address, so many may have none
            self.assertIsNone(who.patch("/api/me/", {"email": ""}, format="json").data["email"])


class WeatherTests(Base):
    ANSWER = {"properties": {"timeseries": [{"data": {
        "instant": {"details": {"air_temperature": 18.6}}, "next_1_hours": {"summary": {"symbol_code": "lightrainshowers_day"}},
    }}]}}

    def test_weather_is_asked_once_and_never_breaks_anything(self):
        self.assertIsNone(self.b.get("/api/weather/").data["now"])  # no place known yet
        self.new_delivery(lat=27.69912, lng=84.42511)
        with mock.patch("urllib.request.urlopen") as get:
            get.return_value.__enter__.return_value = StringIO(json.dumps(self.ANSWER))
            for _ in range(2):
                self.assertEqual(self.b.get("/api/weather/").data["now"], {"temp": 19, "kind": "rain"})
            self.assertEqual(get.call_count, 1)
            self.assertIn("lat=27.7&lon=84.43", get.call_args.args[0].full_url)  # about a kilometre
        cache.clear()
        with mock.patch("urllib.request.urlopen", side_effect=OSError):
            self.assertEqual((self.b.get("/api/weather/").status_code, self.b.get("/api/weather/").data["now"]), (200, None))


class DeliveryFeatureTests(Base):
    def deliver(self, **kw):
        pk = self.new_delivery(driver=self.driver.pk, **kw)
        self.assertEqual(self.sync(self.op("status", delivery=pk, status="delivered", recipient="Guard")), ["ok"])
        return pk

    def test_photo_and_recipient(self):
        pk = self.new_delivery(driver=self.driver.pk)
        self.assertEqual(self.sync(self.op("proof", delivery=pk, photo=JPEG)), ["not_yours"])
        ops = [self.op("status", delivery=pk, status="delivered", recipient="Guard"), self.op("proof", delivery=pk, photo=JPEG)]
        self.assertEqual(self.sync(*ops) + self.sync(*ops), ["ok"] * 4)
        self.assertEqual(self.sync(self.op("proof", delivery=pk, photo=base64.b64encode(b"<svg>").decode())), ["invalid"])
        self.assertEqual(self.sync(self.op("proof", delivery=pk, photo=JPEG), who=self.driver2), ["not_yours"])
        d = self.b.get(f"/api/deliveries/{pk}/").data
        self.assertEqual((d["has_photo"], d["recipient_name"]), (True, "Guard"))
        r = self.b.get(f"/api/deliveries/{pk}/photo/")
        self.assertEqual((r["Content-Type"], r.content[:3]), ("image/jpeg", b"\xff\xd8\xff"))
        self.assertEqual(client(self.stranger).get(f"/api/deliveries/{pk}/photo/").status_code, 404)
        self.assertEqual(client(self.driver2).get(f"/api/deliveries/{pk}/photo/").status_code, 404)

    def test_cash_handover(self):
        self.deliver(cod_amount="500")
        self.assertEqual(self.d.get("/api/cash/").data["held"], "500.00")
        give = lambda amount, who=None, driver=None: (who or self.b).post("/api/cash/", {"driver": driver or self.driver.pk, "amount": amount}, format="json")
        self.assertEqual(give("600").status_code, 400)
        self.assertEqual(give("-5").status_code, 400)
        self.assertEqual(give("300", who=self.d, driver=self.driver2.pk).status_code, 403)
        self.assertEqual(give("1", driver=self.their_driver.pk).status_code, 400)
        self.assertEqual(give("300").status_code, 201)
        row = next(d for d in self.b.get("/api/cash/").data["drivers"] if d["id"] == self.driver.pk)
        self.assertEqual(row["held"], "200.00")
        self.assertEqual(self.b.get("/api/overview/").data["cash_held"], "200.00")

    def test_both_sides_agree_on_every_rupee(self):
        self.deliver(cod_amount="20000")
        send = lambda c, path, **body: c.post(f"/api/cash/{path}", body, format="json")
        mine = lambda: {k: self.d.get("/api/cash/").data[k] for k in ("held", "waiting", "free", "given")}
        op = str(uuid.uuid4())
        first = send(self.d, "", amount="15000", op_id=op)
        self.assertEqual((first.status_code, first.data["status"]), (201, "waiting"))
        self.assertEqual(send(self.d, "", amount="15000", op_id=op).data["id"], first.data["id"])  # a second tap
        self.assertEqual(mine(), {"held": "20000.00", "waiting": "15000.00", "free": "5000.00", "given": "0.00"})  # not given until received
        self.assertEqual(send(self.d, "", amount="5001").status_code, 400)
        self.assertEqual(send(self.b, "", driver=self.driver.pk, amount="6000").status_code, 400)
        pk = first.data["id"]
        for who, act in ((self.d, "confirm"), (self.d, "void"), (self.b, "withdraw"), (self.b, "object")):
            self.assertEqual(send(who, f"{pk}/{act}/", reason="x").status_code, 403)
        for who in (self.driver2, self.stranger):
            self.assertEqual(send(client(who), f"{pk}/withdraw/").status_code, 404)
        self.assertEqual(send(self.b, f"{pk}/confirm/", amount="20001").status_code, 400)
        done = send(self.b, f"{pk}/confirm/", amount="14500")  # the office counted less
        self.assertEqual((done.data["amount"], done.data["declared"]), ("14500.00", "15000.00"))
        self.assertEqual(send(self.b, f"{pk}/confirm/").status_code, 409)  # only once
        self.assertEqual(mine(), {"held": "5500.00", "waiting": "0.00", "free": "5500.00", "given": "14500.00"})
        self.assertEqual(self.driver.notifications.first().params["left"], "5500.00")
        self.assertEqual(send(self.d, f"{pk}/object/").status_code, 400)  # needs a reason
        send(self.d, f"{pk}/object/", reason="I gave 15000")
        self.assertEqual(len(self.b.get("/api/cash/").data["objections"]), 1)
        self.assertEqual(send(self.b, f"{pk}/void/").status_code, 400)
        send(self.b, f"{pk}/void/", reason="Counted again")
        self.assertEqual(mine()["held"], "20000.00")
        self.assertEqual(send(self.b, "", driver=self.driver.pk, amount="15000").status_code, 201)
        self.assertEqual(mine()["held"], "5000.00")
        rows = self.b.get("/api/cash/ledger/", {"driver": self.driver.pk}).data["rows"]
        self.assertEqual([r["left"] for r in rows], ["5000.00", "20000.00", "5500.00", "20000.00"])
        self.assertEqual(client(self.stranger).get("/api/cash/ledger/", {"driver": self.driver.pk}).status_code, 404)
        self.assertEqual(client(self.driver2).get("/api/cash/ledger/", {"driver": self.driver.pk}).data["rows"], [])  # only their own

    def test_paying_less_at_the_door_and_later_changes(self):
        pk = self.new_delivery(driver=self.driver.pk, cod_amount="700")
        self.assertEqual(self.sync(self.op("status", delivery=pk, status="on_the_way"), self.op("status", delivery=pk, status="delivered", cash="500", cash_note="No change")), ["ok", "ok"])
        self.assertEqual(self.d.get("/api/cash/").data["held"], "500.00")
        self.assertIn("cash_short", self.boss.notifications.values_list("kind", flat=True))
        Delivery.objects.filter(pk=pk).update(cod_amount=0, driver=None)  # whatever happens to the delivery later
        self.assertEqual(self.d.get("/api/cash/").data["held"], "500.00")
        token = Delivery.objects.get(pk=pk).tracking_token
        self.assertEqual(client().get(f"/api/track/{token}/").data["paid"], "500.00")

    def test_where_a_position_is(self):
        with mock.patch("urllib.request.urlopen", side_effect=OSError):
            self.assertEqual(self.d.get("/api/places/at/", {"lat": 27.71, "lng": 85.32}).data["name"], "Kathmandu")
            self.assertEqual(self.d.get("/api/places/at/", {"lat": 0, "lng": 0}).data, {})
            self.assertEqual(self.d.get("/api/places/at/", {"lat": "x", "lng": 0}).status_code, 400)

    def test_rating_once_and_only_after_delivery(self):
        pk = self.new_delivery(driver=self.driver.pk)
        url = f"/api/track/{Delivery.objects.get(pk=pk).tracking_token}/rate/"
        rate = lambda stars: client().post(url, {"stars": stars, "comment": "Good"}, format="json").status_code
        self.assertEqual(rate(5), 400)
        self.sync(self.op("status", delivery=pk, status="delivered"))
        self.assertEqual([rate(6), rate(4), rate(1)], [400, 204, 400])
        self.assertEqual(self.b.get(f"/api/deliveries/{pk}/").data["rating"], 4)

    def test_overview_order_and_customers(self):
        today = timezone.localdate()
        a = self.new_delivery(customer_name="Plain")
        b = self.new_delivery(customer_name="Hurry", urgent=True)
        late = self.new_delivery(driver=self.driver.pk, scheduled_for=str(today - timedelta(days=1)))
        self.new_delivery(customer_name="Next week", scheduled_for=str(today + timedelta(days=7)))
        o = self.b.get("/api/overview/").data
        self.assertEqual((o["open"], o["unassigned"], o["late"]), (4, 2, 1))
        self.assertEqual([(x["id"], x["reason"]) for x in o["attention"]], [(late, "late"), (b, "unassigned"), (a, "unassigned")])
        self.assertEqual(self.b.get("/api/deliveries/?status=open").data["results"][0]["id"], b)
        self.assertEqual([c["customer_name"] for c in self.b.get("/api/customers/?search=hur").data], ["Hurry"])
        self.assertEqual(client(self.stranger).get("/api/customers/?search=hur").data, [])
        self.assertEqual(self.d.get("/api/overview/").status_code, 403)

    def test_import(self):
        send = lambda text, **kw: self.b.post("/api/deliveries/import/", {"csv": text, **kw}, format="json")
        good = "\ufeffName,Phone,Address,Cash,Urgent\nMaya,98-0000 0001,Chowk,\"1,500\",yes\n\nHari,9800000002,Tole,,\n"
        self.assertEqual(send(good, check_only=True).data, {"count": 2})
        self.assertFalse(Delivery.objects.exists())
        self.assertEqual(send(good).data, {"count": 2})
        d = Delivery.objects.get(customer_name="Maya")
        self.assertEqual((d.customer_phone, d.cod_amount, d.urgent, d.company), ("9800000001", Decimal(1500), True, self.co))
        r = send("name,phone,address\nA,12,x\nB,9800000003,y\n")
        self.assertEqual((r.status_code, r.data["errors"][0]["row"]), (400, 2))
        self.assertEqual(Delivery.objects.count(), 2)
        self.assertIn("Missing", send("name\nA\n").data["errors"][0]["message"])

    def test_web_app_is_served_beside_the_api(self):
        with tempfile.TemporaryDirectory() as folder:
            Path(folder, "index.html").write_text("<title>app</title>")
            with override_settings(WEB_APP=Path(folder)):
                self.assertContains(self.client.get("/deliveries"), "app")
                self.assertContains(self.client.get("/delivery/5"), "app")
                self.assertEqual(self.client.get("/api/nothing/").status_code, 404)


class AdminTests(Base):
    def test_every_page_opens_and_actions_work(self):
        with override_settings(DEBUG=True):
            call_command("seed", verbosity=0, stdout=mock.MagicMock())
        root = User.objects.create_superuser("9899999999", PW, name="Root")
        self.client.force_login(root)
        self.assertContains(self.client.get("/admin/"), "Last 14 days")
        d = Delivery.objects.filter(status="delivered").first()
        Proof.objects.create(delivery=d, photo=b"\xff\xd8\xff")
        from django.contrib import admin as site
        for model in site.site._registry:
            if model._meta.app_label != "core":
                continue
            page = f"admin:core_{model._meta.model_name}"
            self.assertEqual(self.client.get(reverse(f"{page}_changelist")).status_code, 200, page)
            obj = d if model is Delivery else model.objects.first()
            if obj:
                self.assertEqual(self.client.get(reverse(f"{page}_change", args=[obj.pk])).status_code, 200, page)
        self.assertEqual(self.client.get(reverse("admin:core_user_add")).status_code, 200)
        open_one = Delivery.objects.filter(status="assigned").first()
        url = reverse("admin:core_delivery_changelist")
        self.client.post(url, {"action": "cancel_selected", "_selected_action": [open_one.pk]})
        open_one.refresh_from_db()
        self.assertEqual(open_one.status, "cancelled")
        self.assertTrue(open_one.driver.notifications.filter(kind="cancelled", delivery=open_one).exists())
        r = self.client.post(url, {"action": "export_csv", "_selected_action": [d.pk]})
        self.assertIn(str(d.pk), r.content.decode("utf-8-sig"))

    def test_only_staff(self):
        self.client.force_login(self.boss)
        self.assertEqual(self.client.get("/admin/").status_code, 302)
