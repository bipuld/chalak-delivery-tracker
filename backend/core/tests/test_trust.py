import uuid
from datetime import date, timedelta

from django.utils import timezone

from core import trust
from core.models import Company, Delivery, Notification, Trip, User

from .test_api import PW, Base, client

HERE = {"lat": 27.70, "lng": 84.40}


class TrustTests(Base):
    def closed(self, op=None, status="delivered", **delivery):
        pk = self.new_delivery(driver=self.driver.pk, **{**HERE, **delivery})
        self.assertEqual(self.sync(self.op("status", delivery=pk, status=status, **{**HERE, **(op or {})})), ["ok"])
        return Delivery.objects.get(pk=pk)

    def told(self):
        return list(Notification.objects.filter(user=self.boss, kind="check").values_list("params__why", flat=True))

    def with_code(self):
        Company.objects.filter(pk=self.co.pk).update(delivery_code=True)

    def test_an_honest_delivery_has_no_mark(self):
        self.assertEqual(self.closed().flags, {})
        self.assertEqual(self.told(), [])

    def test_far_away_made_up_and_silent_places(self):
        far = self.closed({"lat": 27.75})
        self.assertGreater(far.flags["far"], 5000)
        self.assertIn("far", self.closed({"lat": 27.75, "note": "Not at home"}, status="failed").flags)
        self.assertEqual(self.closed({"mocked": True}).flags, {"fake_gps": True})
        self.assertEqual(self.closed({"lat": None, "lng": None}).flags, {"no_place": True})
        self.assertEqual(sorted(self.told()), [["fake_gps"], ["far"], ["far"]])  # no signal is not shouted about

    def test_made_up_positions_on_duty(self):
        trip, now = str(uuid.uuid4()), timezone.now()
        self.sync(self.op("trip_start", trip=trip, vehicle=self.bike.pk), self.point(trip, now, 27.7, mocked=True), self.point(trip, now + timedelta(seconds=9), 27.7, mocked=True))
        self.assertTrue(Trip.objects.get(pk=trip).fake_gps)
        self.assertEqual(Notification.objects.filter(user=self.boss, kind="fake_gps").count(), 1)
        self.assertIn("fake_gps", self.closed().flags)

    def test_the_customers_code(self):
        self.with_code()
        pk = self.new_delivery(driver=self.driver.pk, **HERE)
        d = Delivery.objects.get(pk=pk)
        right = trust.door_code(d)
        wrong = "0000" if right != "0000" else "1111"
        # Only the customer and the office can see it.
        self.assertEqual(self.b.get(f"/api/deliveries/{pk}/").data["door_code"], right)
        self.assertEqual(client().get(f"/api/track/{d.tracking_token}/").json()["code"], right)
        mine = self.d.get(f"/api/deliveries/{pk}/")
        self.assertEqual((mine.data["door_code"], mine.data["tracking_url"]), ("", ""))
        self.assertNotIn(d.tracking_token, mine.content.decode())
        self.assertNotIn(d.tracking_token, self.d.get("/api/deliveries/").content.decode())
        ask = lambda who, code: who.post(f"/api/deliveries/{pk}/code/", {"code": code}, format="json")
        self.assertEqual(ask(client(self.driver2), right).status_code, 404)
        self.assertEqual(ask(self.d, wrong).data, {"ok": False, "left": 4})
        self.assertEqual(ask(self.d, right).data["ok"], True)
        self.sync(self.op("status", delivery=pk, status="delivered", code=right, **HERE))
        self.assertEqual(Delivery.objects.get(pk=pk).flags, {})

    def test_no_code_and_guessing(self):
        self.with_code()
        self.assertEqual(self.closed().flags, {"no_code": True})
        pk = self.new_delivery(driver=self.driver.pk, **HERE)
        right = trust.door_code(Delivery.objects.get(pk=pk))
        wrong = "0000" if right != "0000" else "1111"
        for _ in range(5):
            self.d.post(f"/api/deliveries/{pk}/code/", {"code": wrong}, format="json")
        self.assertEqual(self.d.post(f"/api/deliveries/{pk}/code/", {"code": right}, format="json").data, {"ok": False, "left": 0})
        self.sync(self.op("status", delivery=pk, status="delivered", code=right, **HERE))
        self.assertEqual(Delivery.objects.get(pk=pk).flags, {"wrong_code": True})

    def test_the_customer_says_it_never_came(self):
        d = self.closed()
        url = f"/api/track/{d.tracking_token}/not-received/"
        for _ in range(2):
            self.assertEqual(client().post(url).status_code, 204)
        self.assertEqual(self.told(), [["not_received"]])
        self.assertEqual(self.b.get("/api/overview/").data["to_check"], 1)
        self.assertEqual([x["id"] for x in self.b.get("/api/deliveries/?status=check").data["results"]], [d.pk])
        self.assertFalse(self.d.get(f"/api/deliveries/{d.pk}/").data["to_check"])  # the driver is not told
        self.assertEqual(self.d.get(f"/api/deliveries/{d.pk}/").data["flags"], {})
        self.assertEqual(self.d.post(f"/api/deliveries/{d.pk}/checked/").status_code, 403)
        self.assertEqual(client(self.stranger).post(f"/api/deliveries/{d.pk}/checked/").status_code, 404)
        self.assertEqual(self.b.post(f"/api/deliveries/{d.pk}/checked/").data["checked_by"], "Boss")
        self.assertEqual(self.b.get("/api/overview/").data["to_check"], 0)
        self.assertEqual(self.b.get("/api/reports/").data["drivers"][0]["flagged"], 1)  # it stays in the record
        open_one = Delivery.objects.get(pk=self.new_delivery())
        self.assertEqual(client().post(f"/api/track/{open_one.tracking_token}/not-received/").status_code, 400)

    def test_one_device_for_a_driver(self):
        def login(phone="9822222222"):
            r = client().post("/api/auth/login/", {"phone": phone, "password": PW}, format="json").data
            c = client()
            c.credentials(HTTP_AUTHORIZATION=f"Bearer {r['access']}")
            return c, r["refresh"]

        news = lambda: Notification.objects.filter(user=self.boss, kind="new_device").count()
        first, refresh = login()
        self.assertEqual((first.get("/api/me/").status_code, news()), (200, 0))
        second, latest = login()
        self.assertEqual((first.get("/api/me/").status_code, second.get("/api/me/").status_code, news()), (401, 200, 1))
        fresh = client().post("/api/auth/refresh/", {"refresh": refresh}, format="json").data
        first.credentials(HTTP_AUTHORIZATION=f"Bearer {fresh['access']}")
        self.assertEqual(first.get("/api/me/").status_code, 401)
        again = client().post("/api/auth/refresh/", {"refresh": latest}, format="json").data
        second.credentials(HTTP_AUTHORIZATION=f"Bearer {again['access']}")
        self.assertEqual(second.get("/api/me/").status_code, 200)
        client().post("/api/auth/logout/", {"refresh": again["refresh"]}, format="json")
        login()
        self.assertEqual(news(), 1)  # signed out properly before
        a, b = login("9811111111")[0], login("9811111111")[0]
        self.assertEqual((a.get("/api/me/").status_code, b.get("/api/me/").status_code), (200, 200))  # the office may use several

    def test_checked_papers_stay_what_they_are(self):
        User.objects.filter(pk=self.driver.pk).update(identity="verified", licence_expires=date(2020, 1, 1))
        Company.objects.filter(pk=self.co.pk).update(require_verification=True)
        me = client(User.objects.get(pk=self.driver.pk))
        self.assertIn("name", me.patch("/api/me/", {"name": "Someone Else"}, format="json").data)
        self.assertEqual(me.patch("/api/me/", {"about": "Hi"}, format="json").status_code, 200)
        self.assertEqual(self.sync(self.op("trip_start", trip=str(uuid.uuid4()), vehicle=self.bike.pk), who=User.objects.get(pk=self.driver.pk)), ["licence_expired"])

    def test_a_locked_driver_closes_nothing(self):
        pk = self.new_delivery(driver=self.driver.pk, **HERE)
        Company.objects.filter(pk=self.co.pk).update(require_verification=True)
        self.assertEqual(self.sync(self.op("status", delivery=pk, status="delivered", **HERE), who=User.objects.get(pk=self.driver.pk)), ["not_verified"])
