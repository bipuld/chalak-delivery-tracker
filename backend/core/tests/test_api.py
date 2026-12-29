import json
import uuid
from datetime import UTC, datetime, timedelta
from unittest import mock

from asgiref.sync import async_to_sync, sync_to_async
from channels.layers import channel_layers
from channels.testing import WebsocketCommunicator
from django.core.cache import cache
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from config.asgi import application
from core import geo, notify
from core.live import make_ticket
from core.models import Company, Delivery, PushDevice, Trip, User, Vehicle

PW = "quiet-river-42"


def client(user=None):
    c = APIClient()
    if user:
        c.force_authenticate(user)
    return c


class Base(APITestCase):
    def setUp(self):
        cache.clear()
        self.co = Company.objects.create(name="A")
        self.other_co = Company.objects.create(name="B")
        self.boss = User.objects.create_user("9811111111", PW, name="Boss", company=self.co)
        self.driver = User.objects.create_user("9822222222", PW, name="Dri", company=self.co, role="driver")
        self.driver2 = User.objects.create_user("9833333333", PW, name="Dro", company=self.co, role="driver")
        self.stranger = User.objects.create_user("9844444444", PW, name="S", company=self.other_co)
        self.their_driver = User.objects.create_user("9855555555", PW, name="T", company=self.other_co, role="driver")
        self.bike = Vehicle.objects.create(company=self.co, plate="BA 1 PA 1")
        self.b, self.d = client(self.boss), client(self.driver)

    def new_delivery(self, **kw):
        body = {"customer_name": "Maya", "customer_phone": "9800000009", "address": "Chowk", **kw}
        r = self.b.post("/api/deliveries/", body, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        return r.data["id"]

    def op(self, kind, at=None, id=None, **data):
        return {"id": id or str(uuid.uuid4()), "type": kind,
                "at": (at or timezone.now()).isoformat(), "data": data}

    def sync(self, *ops, who=None):
        r = (client(who) if who else self.d).post("/api/sync/", {"ops": ops}, format="json")
        self.assertEqual(r.status_code, 200, r.data)
        return [x.get("code", x["result"]) for x in r.data["results"]]

    def point(self, trip, at, lat, lng=84.4, **kw):
        return self.op("point", trip=trip, recorded_at=at.isoformat(), lat=lat, lng=lng, accuracy=5, speed=5, **kw)


class AuthTests(Base):
    def test_register_login_refresh_logout(self):
        c = client()
        r = c.post("/api/auth/register/", {"company_name": "New", "name": "N", "phone": "9866666666", "email": "n@example.com", "password": PW}, format="json")
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(r.data["user"]["role"], "dispatcher")
        r = c.post("/api/auth/login/", {"phone": "9866666666", "password": PW}, format="json")
        self.assertEqual(r.data["user"]["company_name"], "New")
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
        self.assertEqual(c.get("/api/me/").status_code, 200)
        r2 = c.post("/api/auth/refresh/", {"refresh": r.data["refresh"]}, format="json")
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(c.post("/api/auth/refresh/", {"refresh": r.data["refresh"]}, format="json").status_code, 401)
        c.post("/api/auth/logout/", {"refresh": r2.data["refresh"]}, format="json")
        self.assertEqual(c.post("/api/auth/refresh/", {"refresh": r2.data["refresh"]}, format="json").status_code, 401)

    def test_weak_password_and_role_injection(self):
        c = client()
        body = {"company_name": "N", "name": "N", "phone": "9866666666", "email": "n@example.com", "password": "12345678"}
        self.assertIn("password", c.post("/api/auth/register/", body, format="json").data)
        r = self.b.patch("/api/me/", {"role": "driver", "phone": "9", "language": "ne"}, format="json")
        self.assertEqual((r.data["role"], r.data["phone"], r.data["language"]), ("dispatcher", "9811111111", "ne"))

    def test_login_is_rate_limited(self):
        c = client()
        codes = [c.post("/api/auth/login/", {"phone": "1", "password": "x"}, format="json").status_code for _ in range(11)]
        self.assertEqual(codes[-1], 429)

    def test_new_password_signs_driver_out(self):
        c = client()
        t = c.post("/api/auth/login/", {"phone": "9822222222", "password": PW}, format="json").data["access"]
        c.credentials(HTTP_AUTHORIZATION=f"Bearer {t}")
        self.assertEqual(c.get("/api/me/").status_code, 200)
        self.assertEqual(self.b.patch(f"/api/drivers/{self.driver.pk}/", {"password": "other-river-43"}, format="json").status_code, 200)
        self.assertEqual(c.get("/api/me/").status_code, 401)


class IsolationTests(Base):
    def test_companies_cannot_see_or_touch_each_other(self):
        pk = self.new_delivery(driver=self.driver.pk)
        s = client(self.stranger)
        self.assertEqual(s.get("/api/deliveries/").data["count"], 0)
        self.assertEqual(s.get(f"/api/deliveries/{pk}/").status_code, 404)
        self.assertEqual(s.post(f"/api/deliveries/{pk}/cancel/").status_code, 404)
        self.assertEqual(s.get("/api/drivers/").data[0]["id"], self.their_driver.pk)
        self.assertEqual(self.b.post(f"/api/deliveries/{pk}/assign/", {"driver": self.their_driver.pk}, format="json").status_code, 400)
        r = self.b.post("/api/deliveries/", {"customer_name": "a", "customer_phone": "9800000009", "address": "b", "driver": self.their_driver.pk}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(self.sync(self.op("status", delivery=pk, status="delivered"), who=self.their_driver), ["not_yours"])
        self.assertEqual(self.sync(self.op("trip_start", trip=str(uuid.uuid4()), vehicle=self.bike.pk), who=self.their_driver), ["vehicle_unavailable"])

    def test_driver_limits(self):
        mine, theirs = self.new_delivery(driver=self.driver.pk), self.new_delivery(driver=self.driver2.pk)
        self.assertEqual([x["id"] for x in self.d.get("/api/deliveries/").data["results"]], [mine])
        self.assertEqual(self.d.get(f"/api/deliveries/{theirs}/").status_code, 404)
        for method, url in [("post", "/api/deliveries/"), ("get", "/api/drivers/"), ("get", "/api/live/"),
                            ("get", "/api/reports/"), ("get", "/api/reports/csv/"),
                            ("post", "/api/vehicles/"), ("post", f"/api/deliveries/{mine}/assign/"),
                            ("patch", f"/api/deliveries/{mine}/")]:
            self.assertEqual(getattr(self.d, method)(url).status_code, 403, url)
        self.assertEqual(self.b.post("/api/sync/", {"ops": []}, format="json").status_code, 403)
        self.assertEqual(client().get("/api/deliveries/").status_code, 401)


class DeliveryTests(Base):
    def test_life_of_a_delivery(self):
        pk = self.new_delivery(cod_amount="500")
        self.assertEqual(Delivery.objects.get(pk=pk).status, "pending")
        r = self.b.post(f"/api/deliveries/{pk}/assign/", {"driver": self.driver.pk}, format="json")
        self.assertEqual((r.status_code, r.data["status"]), (200, "assigned"))
        self.assertEqual(self.driver.notifications.get().kind, "assigned")
        self.assertEqual(self.sync(self.op("status", delivery=pk, status="on_the_way"), self.op("status", delivery=pk, status="delivered")), ["ok", "ok"])
        r = self.b.get(f"/api/deliveries/{pk}/")
        self.assertEqual([e["status"] for e in r.data["events"]], ["pending", "assigned", "on_the_way", "delivered"])
        self.assertEqual([n.kind for n in self.boss.notifications.order_by("id")], ["set_off", "delivered"])
        self.assertEqual(self.b.post(f"/api/deliveries/{pk}/cancel/").status_code, 409)
        self.assertEqual(self.b.post(f"/api/deliveries/{pk}/assign/", {"driver": self.driver2.pk}, format="json").status_code, 409)
        self.assertEqual(self.b.patch(f"/api/deliveries/{pk}/", {"address": "x"}, format="json").status_code, 400)

    def test_failed_needs_reason_and_can_be_retried(self):
        pk = self.new_delivery(driver=self.driver.pk)
        self.assertEqual(self.sync(self.op("status", delivery=pk, status="failed")), ["reason_required"])
        self.assertEqual(self.sync(self.op("status", delivery=pk, status="failed", note="Closed")), ["ok"])
        r = self.b.post(f"/api/deliveries/{pk}/assign/", {"driver": self.driver.pk}, format="json")
        self.assertEqual((r.data["status"], r.data["closed_at"]), ("assigned", None))

    def test_reassign_tells_both_drivers(self):
        pk = self.new_delivery(driver=self.driver.pk)
        self.b.post(f"/api/deliveries/{pk}/assign/", {"driver": self.driver2.pk}, format="json")
        self.assertEqual({n.kind for n in self.driver.notifications.all()}, {"assigned", "unassigned"})
        self.assertEqual(self.driver2.notifications.get().kind, "assigned")
        # the first driver was offline and delivers anyway
        self.assertEqual(self.sync(self.op("status", delivery=pk, status="delivered")), ["not_yours"])

    def test_filters_and_validation(self):
        a, b = self.new_delivery(), self.new_delivery(customer_name="Zed")
        self.b.post(f"/api/deliveries/{a}/cancel/")
        ids = lambda q: [x["id"] for x in self.b.get("/api/deliveries/" + q).data["results"]]
        self.assertEqual(ids("?status=open"), [b])
        self.assertEqual(ids("?status=closed"), [a])
        self.assertEqual(ids("?search=zed"), [b])
        self.assertEqual(ids(f"?search=%23{a}"), [a])
        base = {"customer_name": "a", "customer_phone": "9800000009", "address": "b"}
        for bad in ({"lat": 91, "lng": 0}, {"lat": 27}, {"cod_amount": -1}, {"customer_phone": "abc"}):
            self.assertEqual(self.b.post("/api/deliveries/", {**base, **bad}, format="json").status_code, 400, bad)


class SyncTests(Base):
    def test_offline_day_replayed_twice(self):
        pk, trip = self.new_delivery(driver=self.driver.pk), str(uuid.uuid4())
        t0 = timezone.now() - timedelta(hours=3)
        ops = [self.op("trip_start", at=t0, trip=trip, vehicle=self.bike.pk)]
        ops += [self.point(trip, t0 + timedelta(minutes=i), 27.7 + i * 0.001) for i in range(1, 11)]
        ops += [self.op("status", at=t0 + timedelta(minutes=12), delivery=pk, status="delivered"),
                self.op("trip_end", at=t0 + timedelta(minutes=15), trip=trip)]
        for _ in range(2):
            self.assertEqual(self.sync(*ops), ["ok"] * 13)
        t = Trip.objects.get()
        self.assertEqual(t.points.count(), 10)
        self.assertAlmostEqual(t.distance_m, 1001, delta=3)
        self.assertEqual(t.ended_at, t0 + timedelta(minutes=15))
        d = Delivery.objects.get(pk=pk)
        self.assertEqual((d.status, d.closed_at), ("delivered", t0 + timedelta(minutes=12)))
        self.assertEqual(d.events.count(), 2)
        self.assertEqual(self.boss.notifications.count(), 1)

    def test_one_bad_op_does_not_block_the_rest(self):
        pk = self.new_delivery(driver=self.driver.pk)
        got = self.sync({"id": "x", "type": "nonsense"}, self.op("point", trip=str(uuid.uuid4()), lat=900, lng=1, recorded_at="x"),
                        self.op("status", delivery=pk, status="delivered"))
        self.assertEqual(sorted(got), ["invalid", "invalid", "ok"])

    def test_cancelled_while_driver_offline(self):
        pk = self.new_delivery(driver=self.driver.pk)
        self.b.post(f"/api/deliveries/{pk}/cancel/")
        self.assertEqual(self.sync(self.op("status", delivery=pk, status="delivered")), ["already_closed"])

    def test_forgotten_trip_is_closed_and_clock_is_clamped(self):
        a, b = str(uuid.uuid4()), str(uuid.uuid4())
        t0 = timezone.now() - timedelta(hours=5)
        self.sync(self.op("trip_start", at=t0, trip=a, vehicle=self.bike.pk), self.point(a, t0 + timedelta(minutes=9), 27.7))
        self.assertEqual(self.sync(self.op("trip_start", at=timezone.now() + timedelta(days=9), trip=b, vehicle=self.bike.pk)), ["ok"])
        self.assertEqual(Trip.objects.get(pk=a).ended_at, t0 + timedelta(minutes=9))
        self.assertLessEqual(Trip.objects.get(pk=b).started_at, timezone.now())
        self.assertEqual(self.sync(self.point(a, t0 + timedelta(minutes=9), 27.7), who=self.driver2), ["not_yours"])
        live = self.b.get("/api/live/").data
        self.assertEqual([str(x["trip"]) for x in live], [b])

    def test_distance_ignores_gps_noise(self):
        t = timezone.now()
        s = lambda n: t + timedelta(seconds=n)
        self.assertEqual(geo.path_length([(s(i * 10), 27.7 + (i % 2) * 0.00005, 84.4, 5) for i in range(100)]), 0)
        self.assertEqual(geo.path_length([(s(0), 27.7, 84.4, 5), (s(5), 28.7, 84.4, 5), (s(9), 27.71, 84.4, 900)]), 0)


class ReportTests(Base):
    def test_totals_days_and_csv(self):
        a = self.new_delivery(driver=self.driver.pk, cod_amount="500.50", customer_name="=HYPERLINK(1)")
        b = self.new_delivery(driver=self.driver.pk, cod_amount="100")
        self.sync(self.op("status", delivery=a, status="delivered"), self.op("status", delivery=b, status="failed", note="no"))
        r = self.b.get("/api/reports/").data
        self.assertEqual((r["totals"]["delivered"], r["totals"]["failed"], r["totals"]["cash"]), (1, 1, "500.50"))
        self.assertEqual(len(r["days"]), 7)
        self.assertEqual(r["days"][-1]["delivered"], 1)
        row = next(x for x in r["drivers"] if x["id"] == self.driver.pk)
        self.assertEqual((row["delivered"], row["cash"]), (1, "500.50"))
        text = self.b.get("/api/reports/csv/").content.decode("utf-8-sig")
        self.assertIn("'=HYPERLINK(1)", text)
        self.assertIn("Cash received (Rs)", text)
        self.assertIn(",500.50,500.50,,", text)
        self.assertEqual(client(self.stranger).get("/api/reports/").data["totals"]["delivered"], 0)
        for q in ("?from=nope", "?from=2026-02-31", "?from=2026-05-02&to=2026-05-01"):
            self.assertEqual(self.b.get("/api/reports/" + q).status_code, 400, q)

    def test_health_check_by_an_inner_address(self):
        with self.settings(ALLOWED_HOSTS=["chalak.example.com"]):
            self.assertEqual(self.client.get("/healthz", headers={"host": "10.1.2.3:10000"}).status_code, 200)
            self.assertEqual(self.client.get("/track/x", headers={"host": "10.1.2.3:10000"}).status_code, 400)

    def test_day_boundary_is_kathmandu(self):
        pk = self.new_delivery(driver=self.driver.pk)
        # 19:00 UTC on the 1st is 00:45 on the 2nd in Nepal
        at = datetime(2026, 5, 1, 19, 0, tzinfo=UTC)
        Delivery.objects.filter(pk=pk).update(status="delivered", closed_at=at)
        days = self.b.get("/api/reports/?from=2026-05-01&to=2026-05-02").data["days"]
        self.assertEqual([d["delivered"] for d in days], [0, 1])


class PublicTests(Base):
    def test_customer_link_reveals_only_what_it_should(self):
        pk, trip = self.new_delivery(driver=self.driver.pk), str(uuid.uuid4())
        d = Delivery.objects.get(pk=pk)
        t0 = timezone.now() - timedelta(minutes=5)
        self.sync(self.op("trip_start", at=t0, trip=trip, vehicle=self.bike.pk), self.point(trip, timezone.now(), 27.7))
        url = f"/api/track/{d.tracking_token}/"
        self.assertIsNone(client().get(url).data["position"])
        self.sync(self.op("status", delivery=pk, status="on_the_way"))
        body = client().get(url).data
        self.assertEqual(body["position"]["lat"], 27.7)
        self.assertNotIn("9800000009", json.dumps(body, default=str))
        self.sync(self.op("status", delivery=pk, status="delivered"))
        self.assertIsNone(client().get(url).data["position"])
        self.assertEqual(client().get("/api/track/wrong/").status_code, 404)
        self.assertEqual(client().get(f"/track/{d.tracking_token}/").status_code, 200)


class NotificationTests(Base):
    def test_language_unread_and_push(self):
        self.driver.language = "ne"
        self.driver.save()
        self.assertEqual(self.d.post("/api/push-device/", {"token": "ExponentPushToken[abc]"}, format="json").status_code, 204)
        self.assertEqual(self.d.post("/api/push-device/", {"token": "junk"}, format="json").status_code, 400)
        with override_settings(PUSH_ENABLED=True), mock.patch.object(notify, "_send_later") as send, self.captureOnCommitCallbacks(execute=True):
            self.new_delivery(driver=self.driver.pk)
        sent = send.call_args.args[0]
        self.assertEqual(sent[0]["title"], "नयाँ डेलिभरी")
        self.assertEqual(self.d.get("/api/notifications/unread/").data["count"], 1)
        self.assertEqual(self.d.get("/api/notifications/").data["results"][0]["body"], "Maya, Chowk")
        self.d.post("/api/notifications/read/")
        self.assertEqual(self.d.get("/api/notifications/unread/").data["count"], 0)

    def test_each_phone_plays_its_own_channel_and_sound(self):
        names = {"call": "ringing-ring_marimba-buzz", "message": "talk-note_drop-buzz", "news": "news-notice-still", "other": "x"}
        sounds = {"call": "ring_marimba.wav", "message": None, "news": "../evil.wav"}
        self.assertEqual(self.d.post("/api/push-device/", {"token": "ExponentPushToken[mine]", "channels": names, "sounds": sounds}, format="json").status_code, 204)
        device = PushDevice.objects.get(token="ExponentPushToken[mine]")
        self.assertEqual(device.channels, {"call": "ringing-ring_marimba-buzz", "message": "talk-note_drop-buzz", "news": "news-notice-still"})
        self.assertEqual(device.sounds, {"call": "ring_marimba.wav", "message": None, "news": "default"})
        with override_settings(PUSH_ENABLED=True), mock.patch.object(notify, "_send_later") as send, self.captureOnCommitCallbacks(execute=True):
            notify.push(self.driver, "Boss", "Ring", {"call": "5"})
            notify.push(self.driver, "Boss", "Hi", {"chat": "office-1"})
        call, chat = send.call_args_list[0].args[0][0], send.call_args_list[1].args[0][0]
        self.assertEqual((call["channelId"], call["sound"], call["categoryId"]), ("ringing-ring_marimba-buzz", "ring_marimba.wav", "call"))
        self.assertEqual((chat["channelId"], chat["sound"]), ("talk-note_drop-buzz", None))
        # A phone that has not said what it plays keeps the old channels.
        PushDevice.objects.create(user=self.boss, token="ExponentPushToken[old]")
        with override_settings(PUSH_ENABLED=True), mock.patch.object(notify, "_send_later") as send, self.captureOnCommitCallbacks(execute=True):
            notify.push(self.boss, "Driver", "Ring", {"call": "6"})
        self.assertEqual(send.call_args.args[0][0]["channelId"], "calls")

    def test_dead_push_tokens_are_removed(self):
        PushDevice.objects.create(user=self.driver, token="ExponentPushToken[dead]")
        reply = mock.MagicMock()
        reply.__enter__.return_value.read.return_value = json.dumps({"data": [{"status": "error", "details": {"error": "DeviceNotRegistered"}}]}).encode()
        with mock.patch.object(notify.urllib.request, "urlopen", return_value=reply):
            notify._send([{"to": "ExponentPushToken[dead]"}])
        self.assertFalse(PushDevice.objects.exists())


class LiveTests(TransactionTestCase):
    def setUp(self):
        super().setUp()
        channel_layers.backends.clear()  # each test has its own event loop, so its own connection

    def test_dispatcher_gets_updates_for_own_company_only(self):
        co, other = Company.objects.create(name="A"), Company.objects.create(name="B")
        boss = User.objects.create_user("9811111111", PW, name="B", company=co)
        stranger = User.objects.create_user("9811111112", PW, name="S", company=other)
        driver = User.objects.create_user("9811111113", PW, name="D", company=co, role="driver")
        bike = Vehicle.objects.create(company=co, plate="1")
        trip = str(uuid.uuid4())
        now = timezone.now()

        def drive():
            client(driver).post("/api/sync/", {"ops": [
                {"id": str(uuid.uuid4()), "type": "trip_start", "at": now.isoformat(), "data": {"trip": trip, "vehicle": bike.pk}},
                {"id": str(uuid.uuid4()), "type": "point", "at": now.isoformat(), "data": {"trip": trip, "recorded_at": now.isoformat(), "lat": 27.7, "lng": 84.4}},
            ]}, format="json")

        async def go():
            ws = WebsocketCommunicator(application, "/ws/live/?ticket=junk")
            self.assertFalse((await ws.connect())[0])
            mine = WebsocketCommunicator(application, f"/ws/live/?ticket={make_ticket(boss)}")
            theirs = WebsocketCommunicator(application, f"/ws/live/?ticket={make_ticket(stranger)}")
            on_the_road = WebsocketCommunicator(application, f"/ws/live/?ticket={make_ticket(driver)}")
            self.assertTrue((await on_the_road.connect())[0])
            self.assertTrue((await mine.connect())[0] and (await theirs.connect())[0])
            for ws in (mine, theirs, on_the_road):  # who is online comes first
                while not await ws.receive_nothing():
                    self.assertEqual((await ws.receive_json_from())["type"], "presence")
            await sync_to_async(drive)()
            self.assertEqual((await mine.receive_json_from())["type"], "trip")
            self.assertEqual((await mine.receive_json_from())["kind"], "duty_on")
            self.assertEqual((await mine.receive_json_from())["lat"], 27.7)
            self.assertTrue(await theirs.receive_nothing())
            self.assertTrue(await on_the_road.receive_nothing())  # positions are for the office
            await on_the_road.disconnect()
            await mine.disconnect()
            await theirs.disconnect()

        async_to_sync(go)()
