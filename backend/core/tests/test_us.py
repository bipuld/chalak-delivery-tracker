"""American companies, driving alerts, the planner, roads and the assistant."""
from datetime import timedelta
from types import SimpleNamespace as Obj
from unittest import mock

from django.test import override_settings
from django.utils import timezone

from core import ai, assistant, notify, regions, roads
from core.models import Company, Delivery, Message, Trip, User, Vehicle

from .test_api import PW, Base, client

A = (30.2747, -97.7404)


class RegionTests(Base):
    def test_a_company_from_texas(self):
        r = client().post("/api/auth/register/", {
            "company_name": "Tex", "name": "Al", "phone": "(512) 555-0142", "email": "al@example.com", "password": PW, "country": "US", "time_zone": "America/Chicago"}, format="json")
        self.assertEqual((r.status_code, r.data["user"]["phone"], r.data["user"]["country"]), (201, "+15125550142", "US"), r.data)
        login = client().post("/api/auth/login/", {"phone": "512-555-0142", "password": PW}, format="json")
        self.assertEqual(login.status_code, 200)
        c = client()
        c.credentials(HTTP_AUTHORIZATION="Bearer " + login.data["access"])
        r = c.post("/api/deliveries/", {"customer_name": "D", "customer_phone": "(512) 555-0199", "address": "1 Main St", "cod_amount": "24.50"}, format="json")
        self.assertEqual(r.data["customer_phone"], "+15125550199")
        self.assertIn("Cash received ($)", c.get("/api/reports/csv/").content.decode("utf-8-sig"))
        bad = client().post("/api/auth/register/", {"company_name": "T", "name": "A", "phone": "5125550143", "email": "t@example.com", "password": PW, "time_zone": "Mars/One"}, format="json")
        self.assertEqual(list(bad.data), ["time_zone"])

    def test_today_is_the_companys_today(self):
        """At 03:30 UTC it is still the evening before in Texas, and already morning in Nepal."""
        from datetime import UTC, datetime

        tx = Company.objects.create(name="Tex", country="US", time_zone="America/Chicago")
        boss = User.objects.create_user("+15125550100", PW, name="Al", company=tx)
        token = client().post("/api/auth/login/", {"phone": "5125550100", "password": PW}, format="json").data["access"]
        c = client()
        c.credentials(HTTP_AUTHORIZATION="Bearer " + token)
        Delivery.objects.create(company=tx, customer_name="X", customer_phone="5125550101", address="Y", status="delivered", closed_at=datetime(2027, 1, 5, 2, 0, tzinfo=UTC))
        from core.auth import CompanyAuth

        for moment, count in ((datetime(2027, 1, 5, 3, 30, tzinfo=UTC), 1), (datetime(2027, 1, 5, 15, 0, tzinfo=UTC), 0)):
            with mock.patch("django.utils.timezone.now", return_value=moment), mock.patch.object(CompanyAuth.__base__, "authenticate", return_value=(boss, None)):
                self.assertEqual(c.get("/api/overview/").data["delivered_today"], count, moment)
        self.assertEqual(regions.zone(tx).key, "America/Chicago")
        self.assertEqual(regions.zone(boss.company).key, "America/Chicago")

    def test_money_is_written_the_local_way(self):
        us, np = Company(country="US"), Company(country="NP")
        self.assertEqual([regions.amount(125000, us), regions.amount(125000, np), regions.amount(24.5, us)], ["$125,000", "Rs 1,25,000", "$24.50"])
        self.co.country = "US"
        self.co.save()
        self.boss.refresh_from_db()
        n = notify.Notification(user=self.boss, kind="cash_given", params={"name": "Al", "amount": "1500.00", "left": "0.00"})
        self.assertIn("$1,500", notify.render(n, "en")[1])
        old = notify.Notification(user=self.their_driver, kind="cash_got", params={"name": "Al", "amount": "1,25,000", "left": "0"})
        self.assertIn("Rs 1,25,000", notify.render(old, "en")[1])


class DrivingTests(Base):
    def drive(self, trip, metres, ago=0):
        at = timezone.now() - timedelta(seconds=ago)
        return self.sync(self.op("point", trip=trip, lat=27.7 + metres / 111000, lng=84.42, accuracy=5, speed=8, recorded_at=at.isoformat()))

    def kinds(self):
        return list(self.boss.notifications.order_by("id").values_list("kind", flat=True))

    def test_the_office_hears_that_driving_started_once(self):
        trip = "6f9f1c1e-6c0e-4d7e-9a51-3f3f6f1f2a10"
        self.sync(self.op("trip_start", trip=trip, vehicle=self.bike.pk))
        self.assertEqual(self.kinds(), ["duty_on"])
        self.drive(trip, 0, 90)
        self.drive(trip, 60, 60)
        self.assertEqual(self.kinds(), ["duty_on"])  # still near the start
        self.drive(trip, 260, 30)
        self.drive(trip, 700, 5)
        self.assertEqual(self.kinds(), ["duty_on", "driving"])
        self.assertEqual(notify.render(self.boss.notifications.first(), "en"), ("Dri started driving", "BA 1 PA 1 is moving."))
        pk = self.new_delivery(driver=self.driver.pk)
        self.sync(self.op("status", delivery=pk, status="on_the_way"))
        self.assertEqual(self.kinds()[-1], "set_off")

    def test_setting_off_is_enough_and_old_news_is_no_news(self):
        trip = "6f9f1c1e-6c0e-4d7e-9a51-3f3f6f1f2a11"
        self.sync(self.op("trip_start", trip=trip, vehicle=self.bike.pk))
        pk = self.new_delivery(driver=self.driver.pk)
        self.sync(self.op("status", delivery=pk, status="on_the_way"))
        self.drive(trip, 0, 60)
        self.drive(trip, 500, 5)
        self.assertEqual(self.kinds(), ["duty_on", "set_off"])
        other = self.new_delivery(driver=self.driver.pk)
        self.sync(self.op("status", at=(timezone.now() - timedelta(hours=1)), delivery=other, status="on_the_way"))
        self.assertEqual(self.kinds(), ["duty_on", "set_off"])


class PlannerTests(Base):
    def test_near_stops_go_to_near_drivers(self):
        for d, (lat, lng) in ((self.driver, (27.70, 84.42)), (self.driver2, (27.60, 84.42))):
            v = Vehicle.objects.create(company=self.co, plate=f"P{d.pk}")
            t = Trip.objects.create(company=self.co, driver=d, vehicle=v, started_at=timezone.now())
            t.points.create(recorded_at=timezone.now(), lat=lat, lng=lng)
        north, south, nowhere = self.new_delivery(lat=27.71, lng=84.42), self.new_delivery(lat=27.59, lng=84.42), self.new_delivery()
        plan = {r["delivery"]: r["driver"] for r in self.b.get("/api/deliveries/plan/").data}
        self.assertEqual((plan[north], plan[south]), (self.driver.pk, self.driver2.pk))
        self.assertIn(nowhere, plan)
        self.assertEqual(self.d.get("/api/deliveries/plan/").status_code, 403)
        items = [{"delivery": k, "driver": v} for k, v in plan.items()]
        self.assertEqual(self.b.post("/api/deliveries/plan/", {"items": items}, format="json").data["done"], list(plan))
        self.assertEqual(Delivery.objects.filter(company=self.co, status="assigned").count(), 3)
        theirs = client(self.stranger).post("/api/deliveries/plan/", {"items": items}, format="json")
        self.assertEqual(theirs.status_code, 400)


class RoadTests(Base):
    def test_estimate_without_a_server_and_roads_with_one(self):
        b = (30.3246, -97.7291)
        rough = roads.way(A, b)
        self.assertFalse(rough["roads"])
        self.assertAlmostEqual(rough["distance_m"], 7600, delta=400)
        answer = {"path": [[1, 2], [3, 4]], "distance_m": 9000, "minutes": 14, "roads": True}
        with override_settings(ROUTES_URL="https://roads.example"), mock.patch.object(roads, "ask", return_value=answer) as ask:
            self.assertEqual(roads.way(A, b), answer)
            roads.way(A, b)
            self.assertEqual(ask.call_count, 1)
            ask.side_effect = OSError
            self.assertFalse(roads.way((30.1, -97.7), b)["roads"])
        r = self.b.get("/api/way/", {"lat": A[0], "lng": A[1], "to_lat": b[0], "to_lng": b[1]})
        self.assertEqual(r.data["minutes"], rough["minutes"])


def says(*blocks, stop="tool_use"):
    return Obj(stop_reason=stop, content=[Obj(**b, model_dump=lambda b=b, **k: b) for b in blocks])


@override_settings(ANTHROPIC_API_KEY="test")
class AssistantTests(Base):
    def ask(self, *answers, who=None, text="Who is free?"):
        with mock.patch.object(assistant, "call", side_effect=answers) as call:
            r = (who or self.b).post("/api/ai/ask/", {"turns": [{"role": "user", "text": text}]}, format="json")
        return r, call

    def test_looks_up_and_suggests_but_changes_nothing(self):
        pk = self.new_delivery(customer_phone="9800000077")
        r, call = self.ask(
            says({"type": "tool_use", "id": "1", "name": "find_deliveries", "input": {"status": "pending"}}, {"type": "tool_use", "id": "2", "name": "suggest_assign", "input": {"number": pk, "driver_id": self.driver.pk}}),
            says({"type": "text", "text": "The card is ready."}, stop="end_turn"),
        )
        self.assertEqual(r.data["text"], "The card is ready.")
        self.assertEqual((r.data["cards"][0]["items"][0]["delivery"], r.data["cards"][0]["items"][0]["driver"]), (pk, self.driver.pk))
        self.assertEqual(Delivery.objects.get(pk=pk).status, "pending")
        sent = str(call.call_args_list[1].kwargs["messages"])
        self.assertIn("Maya", sent)
        self.assertNotIn("9800000077", sent)

    def test_every_tool_works_and_stays_in_the_company(self):
        mine, theirs = self.new_delivery(), Delivery.objects.create(company=self.other_co, customer_name="Secret", customer_phone="9800000001", address="Z")
        desk = assistant.Desk(self.boss)
        for name, given in (("overview", {}), ("find_deliveries", {}), ("delivery", {"number": mine}), ("drivers", {}), ("results", {"first": "2026-01-01", "last": "2026-12-31"}), ("suggest_plan", {})):
            self.assertNotIn("error", desk.use(name, given), name)
        self.assertNotIn("Secret", str(desk.use("find_deliveries", {"status": "open"})))
        self.assertIn("error", desk.use("delivery", {"number": theirs.pk}))
        self.assertIn("error", desk.use("suggest_assign", {"number": mine, "driver_id": self.their_driver.pk}))
        for name, given in (("ask", {}), ("__init__", {}), ("delivery", {"wrong": 1})):
            self.assertIn("error", desk.use(name, given))

    def test_off_limit_and_failure(self):
        self.assertEqual(self.ask(who=self.d)[0].status_code, 403)
        self.assertEqual(self.ask(ai.AIError())[0].status_code, 502)
        with override_settings(AI_DAILY_LIMIT=0):
            self.assertEqual(self.ask()[0].status_code, 429)
        with override_settings(ANTHROPIC_API_KEY=""):
            self.assertEqual(self.ask()[0].status_code, 503)

    def test_translation_is_for_members_and_asked_once(self):
        key = f"office-{self.driver.pk}"
        self.d.post(f"/api/chats/{key}/", {"client_id": "6f9f1c1e-6c0e-4d7e-9a51-3f3f6f1f2a12", "text": "Ya voy"}, format="json")
        pk = Message.objects.get().pk
        with mock.patch.object(assistant, "call", return_value=says({"type": "text", "text": "On my way"}, stop="end_turn")) as call:
            for _ in range(2):
                self.assertEqual(self.b.post(f"/api/messages/{pk}/translate/", {"to": "en"}, format="json").data, {"text": "On my way"})
            self.assertEqual(call.call_count, 1)
            self.assertEqual(client(self.driver2).post(f"/api/messages/{pk}/translate/", {"to": "en"}, format="json").status_code, 404)
