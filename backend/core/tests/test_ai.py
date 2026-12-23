import random
from datetime import timedelta
from types import SimpleNamespace
from unittest import mock

import anthropic
from django.test import override_settings
from django.utils import timezone

from core import ai, linear, ml
from core.models import Delivery, DeliveryEvent, LocationPoint, PredictionModel, Trip

from .test_api import Base, client

S = Delivery.Status
RIDGE = [4.15329, 4.70473, 9.12066, 18.75303, 9.6721, 16.59619]
LOGISTIC = [-0.99305, 0.22048, -1.14755, 1.90925, 0.06598, 0.18626]


class History(Base):
    def history(self, n=400, learnable=True):
        """Deliveries where distance decides the time and some customers are often out."""
        rng, now = random.Random(3), timezone.now()
        t0 = now - timedelta(hours=n + 5)
        Trip.objects.create(company=self.co, driver=self.driver, vehicle=self.bike, started_at=t0, ended_at=now - timedelta(hours=1))
        for i in range(n):
            at, km, who = t0 + timedelta(hours=i + 1), rng.uniform(0.3, 6), rng.randrange(30)
            minutes = 4 + 3 * km + rng.uniform(-1, 1) if learnable else rng.uniform(5, 40)
            bad = rng.random() < (0.6 if who < 6 and learnable else 0.08)
            closed = at + timedelta(minutes=minutes)
            d = Delivery.objects.create(
                company=self.co, driver=self.driver, status=S.FAILED if bad else S.DELIVERED, customer_name="x",
                customer_phone=f"98000{who:05d}", address="x", lat=27.7 + km / 111.2, lng=84.4, created_at=at, closed_at=closed)
            DeliveryEvent.objects.create(delivery=d, actor=self.driver, status=S.ON_THE_WAY, occurred_at=at, lat=27.7, lng=84.4)


class PredictionTests(History):
    def test_learns_and_shows_arrival_time_and_risk(self):
        self.history()
        eta, risk = ml.train_eta(self.co), ml.train_risk(self.co)
        self.assertTrue(eta["kept"], eta)
        self.assertLess(eta["error_minutes"], eta["simple_guess_minutes"])
        self.assertTrue(risk["kept"], risk)

        now = timezone.now()
        trip = Trip.objects.create(company=self.co, driver=self.driver, vehicle=self.bike, started_at=now - timedelta(minutes=5))
        point = LocationPoint.objects.create(trip=trip, recorded_at=now, lat=27.7, lng=84.4)
        kw = dict(company=self.co, driver=self.driver, customer_name="x", address="x", lat=27.7 + 4 / 111.2, lng=84.4)
        d = Delivery.objects.create(status=S.ON_THE_WAY, customer_phone="9811111100", **kw)
        self.assertAlmostEqual(self.b.get(f"/api/deliveries/{d.pk}/").data["eta_minutes"], 16, delta=2)
        self.assertAlmostEqual(client().get(f"/api/track/{d.tracking_token}/").data["eta_minutes"], 16, delta=2)
        self.assertIsNone(self.d.get(f"/api/deliveries/{d.pk}/").data["eta_minutes"])

        often_out = Delivery.objects.create(status=S.ASSIGNED, customer_phone="9800000001", **kw)
        fine = Delivery.objects.create(status=S.ASSIGNED, customer_phone="9800000020", **kw)
        self.assertEqual(self.b.get(f"/api/deliveries/{often_out.pk}/").data["risk"], {"reason": "missed_before"})
        self.assertIsNone(self.b.get(f"/api/deliveries/{fine.pk}/").data["risk"])
        self.assertIsNone(self.d.get(f"/api/deliveries/{often_out.pk}/").data["risk"])

        # Better no arrival time than a misleading one.
        other = Delivery.objects.create(status=S.ON_THE_WAY, customer_phone="9811111100", **kw)
        self.assertIsNone(ml.predict_eta(d))
        other.delete()
        LocationPoint.objects.filter(pk=point.pk).update(recorded_at=now - timedelta(minutes=30))
        self.assertIsNone(ml.predict_eta(d))
        # Another company never uses this model.
        self.assertFalse(PredictionModel.objects.filter(company=self.other_co).exists())
        self.assertEqual(client(self.stranger).get("/api/ai/").data["models"], {})

    def test_model_is_dropped_when_it_does_not_help(self):
        self.history(learnable=False)
        PredictionModel.objects.create(company=self.co, kind="eta", params={}, metrics={})
        self.assertFalse(ml.train_eta(self.co)["kept"])
        self.assertFalse(PredictionModel.objects.filter(kind="eta").exists())

    def test_too_little_data(self):
        self.history(20)
        self.assertFalse(ml.train_eta(self.co)["kept"])
        self.assertFalse(ml.train_risk(self.co)["kept"])

    def test_training_gives_the_known_answers(self):
        """Expected numbers come from scikit-learn, on inputs scaled the same way."""
        x = [[1, 5], [2, 1], [3, 8], [9, 2], [4, 4], [7, 7]]
        for model, expected in (
            (linear.fit_ridge(x, [3, 4, 9, 20, 9, 18]), RIDGE),
            (linear.fit_logistic(x, [0, 1, 0, 1, 0, 1]), LOGISTIC),
        ):
            for got, want in zip([linear.score(model, r) for r in x], expected):
                self.assertAlmostEqual(got, want, places=3)
        self.assertEqual(linear.auc([0, 0, 1, 1], [0.1, 0.4, 0.35, 0.8]), 0.75)


@override_settings(ANTHROPIC_API_KEY="test")
class ReadMessageTests(Base):
    url = "/api/ai/read-message/"

    def ask(self, **fields):
        draft = ai.Draft(**{"customer_name": "", "customer_phone": "", "address": "", "cash_to_collect": 0, "notes": "", **fields})
        reply = SimpleNamespace(stop_reason=self.stop, parsed_output=draft)
        with mock.patch.object(anthropic.resources.messages.Messages, "parse", return_value=reply) as parse:
            r = self.b.post(self.url, {"text": "hello"}, format="json")
        self.sent = parse.call_args
        return r

    stop = "end_turn"

    def test_fills_and_cleans(self):
        r = self.ask(customer_name=" Maya ", customer_phone="९८४५-०१२३४५", cash_to_collect=1500, address="Chowk")
        self.assertEqual(r.data, {"customer_name": "Maya", "customer_phone": "9845012345", "address": "Chowk", "cod_amount": "1500.00", "notes": ""})
        self.assertFalse(Delivery.objects.exists())
        r = self.ask(customer_phone="12", cash_to_collect=-5)
        self.assertEqual((r.data["customer_phone"], r.data["cod_amount"]), ("", ""))

    def test_failures_and_limits(self):
        self.stop = "max_tokens"
        self.assertEqual(self.ask().status_code, 502)
        with mock.patch.object(anthropic.resources.messages.Messages, "parse", side_effect=anthropic.AnthropicError("x")):
            self.assertEqual(self.b.post(self.url, {"text": "a"}, format="json").status_code, 502)
        self.assertEqual(self.d.post(self.url, {"text": "a"}, format="json").status_code, 403)
        for bad in ("", "x" * 2001, None):
            self.assertEqual(self.b.post(self.url, {"text": bad}, format="json").status_code, 400)
        with override_settings(ANTHROPIC_API_KEY=""):
            self.assertEqual(self.b.post(self.url, {"text": "a"}, format="json").status_code, 503)
            self.assertFalse(self.b.get("/api/ai/").data["read_message"])
