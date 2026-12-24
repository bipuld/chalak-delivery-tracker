import json
from unittest import mock

from django.test import TestCase

from core import connect
from core.models import ApiKey, Company, Delivery, User, Webhook
from core.regions import REGIONS, amount, clean_phone

from .test_api import PW, client


class Worldwide(TestCase):
    def test_numbers_have_one_spelling(self):
        for typed, country, kept in (
            ("(212) 555-0142", "US", "+12125550142"), ("+1 212 555 0142", "NP", "+12125550142"), ("07911 123456", "GB", "+447911123456"),
            ("0044 7911 123456", "GB", "+447911123456"), ("98765 43210", "IN", "+919876543210"), ("9812345678", "NP", "9812345678"),
            ("+977 9812345678", "NP", "9812345678"), ("nonsense", "US", "nonsense"),
        ):
            self.assertEqual(clean_phone(typed, country), kept)

    def test_every_country_is_complete(self):
        self.assertGreater(len(REGIONS), 200)
        for r in REGIONS.values():
            w, s, e, n = map(float, r.box.split(","))
            self.assertTrue(w < e and s < n and r.sign and r.dial.isdecimal(), r)

    def test_a_company_from_britain(self):
        r = client().post("/api/auth/register/", {"company_name": "Kestrel", "name": "Al", "phone": "07911 123456", "email": "al@example.com", "password": PW, "country": "GB", "time_zone": "Europe/London", "language": "es"}, format="json")
        self.assertEqual((r.status_code, r.data["user"]["phone"]), (201, "+447911123456"), r.data)
        for typed in ("07911 123456", "+44 7911 123456", "7911123456"):
            self.assertEqual(client().post("/api/auth/login/", {"phone": typed, "password": PW}, format="json").status_code, 200, typed)
        self.assertEqual(amount(1250000, Company.objects.get()), "£1,250,000")

    def test_the_password_tells_two_countries_apart(self):
        a, b = Company.objects.create(name="A", country="US"), Company.objects.create(name="B", country="GB")
        User.objects.create_user("+15125550142", PW, name="Al", company=a)
        User.objects.create_user("+445125550142", PW + "x", name="Bo", company=b)
        sign = lambda word: client().post("/api/auth/login/", {"phone": "5125550142", "password": word}, format="json")
        self.assertEqual([sign(PW).data["user"]["name"], sign(PW + "x").data["user"]["name"], sign("wrong").status_code], ["Al", "Bo", 401])


class Connections(TestCase):
    def setUp(self):
        self.company = Company.objects.create(name="A", country="US")
        self.boss = User.objects.create_user("+15125550100", PW, name="Boss", company=self.company)
        self.driver = User.objects.create_user("+15125550101", PW, name="Dee", role="driver", company=self.company)
        made = client(self.boss).post("/api/keys/", {"name": "Shop"}, format="json")
        self.key = made.data["key"]
        self.shop = client()
        self.shop.credentials(HTTP_X_API_KEY=self.key)
        self.order = {"reference": "1001", "customer_name": "Dana", "customer_phone": "512 555 0199", "address": "1 Main St", "cod_amount": "12.50"}

    def test_a_key_is_shown_once_and_kept_as_a_fingerprint(self):
        self.assertNotIn(self.key, json.dumps(list(ApiKey.objects.values()), default=str))
        self.assertNotIn("key", client(self.boss).get("/api/keys/").data[0])
        self.assertEqual(client(self.driver).get("/api/keys/").status_code, 403)

    def test_orders_come_in_once(self):
        first = self.shop.post("/api/v1/orders/", self.order, format="json")
        again = self.shop.post("/api/v1/orders/", self.order, format="json")
        self.assertEqual((first.status_code, again.status_code, first.data["id"]), (201, 200, again.data["id"]))
        self.assertEqual((first.data["customer_phone"], first.data["status"]), ("+15125550199", "pending"))
        news = client(self.boss).get("/api/notifications/").data["results"]
        self.assertEqual([(n["kind"], n["title"]) for n in news], [("ordered", "New order")])  # the office hears of it, once
        self.assertEqual(self.shop.get("/api/v1/orders/?reference=1001").data["count"], 1)
        self.assertEqual(self.shop.post(f"/api/v1/orders/{first.data['id']}/cancel/").data["status"], "cancelled")
        self.assertEqual(self.shop.post("/api/v1/orders/", {**self.order, "reference": "2", "address": ""}, format="json").status_code, 400)

    def test_a_key_opens_nothing_else(self):
        other = Company.objects.create(name="B")
        theirs = Delivery.objects.create(company=other, customer_name="X", customer_phone="9800000000", address="Y")
        self.assertEqual(self.shop.get(f"/api/v1/orders/{theirs.pk}/").status_code, 404)
        self.assertEqual([self.shop.get(f"/api/{p}/").status_code for p in ("deliveries", "drivers", "keys", "company")], [401] * 4)
        self.assertEqual(client(self.boss).get("/api/v1/orders/").status_code, 403)
        client(self.boss).delete(f"/api/keys/{ApiKey.objects.get().pk}/")
        self.assertEqual(self.shop.get("/api/v1/orders/").status_code, 401)

    def test_a_webhook_hears_every_step_and_is_signed(self):
        boss = client(self.boss)
        self.assertEqual(boss.post("/api/webhooks/", {"url": "http://shop.example/x"}, format="json").status_code, 400)
        hook = boss.post("/api/webhooks/", {"url": "https://shop.example/x"}, format="json").data
        sent = []
        with mock.patch.object(connect, "post", lambda url, body, headers: sent.append((body, headers)) or 200), self.captureOnCommitCallbacks(execute=True):
            made = self.shop.post("/api/v1/orders/", self.order, format="json").data
            boss.post(f"/api/deliveries/{made['id']}/assign/", {"driver": self.driver.pk}, format="json")
        self.assertEqual([json.loads(b)["event"] for b, _ in sent], ["delivery.pending", "delivery.assigned"])
        body, headers = sent[0]
        self.assertEqual(headers["X-Chalak-Signature"], connect.sign(hook["secret"], headers["X-Chalak-Time"], body))
        self.assertEqual(json.loads(body)["delivery"]["reference"], "1001")
        self.assertEqual(Webhook.objects.get().last_result, "HTTP 200")

    def test_webhooks_cannot_reach_inside(self):
        for address in ("127.0.0.1", "10.0.0.5", "169.254.169.254", "::1"):
            with mock.patch.object(connect.socket, "getaddrinfo", return_value=[(0, 0, 0, "", (address, 443))]), self.assertRaises(ValueError):
                connect.outside("looks-fine.example", 443)
        hook = client(self.boss).post("/api/webhooks/", {"url": "https://localhost/x"}, format="json").data
        r = client(self.boss).post(f"/api/webhooks/{hook['id']}/test/")
        self.assertEqual((r.data["ok"], r.data["result"]), (False, "ValueError"))
