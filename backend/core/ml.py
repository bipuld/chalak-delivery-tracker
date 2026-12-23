"""Predictions learned from a company's own finished deliveries.

Two small linear models: how many minutes a stop takes, and how likely a
delivery is to fail. scikit-learn trains them (`manage.py train_models`). What
is stored is only a list of numbers, so predicting needs no ML library, no
pickle files, and every prediction can be explained.

A model is kept only if it beats a simple guess on deliveries it has not seen.
"""
from datetime import timedelta
from math import exp, log1p
from statistics import median

from django.utils import timezone

from . import geo
from .models import Delivery, LocationPoint, PredictionModel, Trip

S = Delivery.Status
ETA, RISK = PredictionModel.Kind.ETA, PredictionModel.Kind.RISK
MIN_ETA_ROWS = 100
MIN_RISK_ROWS, MIN_FAILURES = 200, 25
TWO_WHEELERS = ("bike", "scooter")


# --- What the models look at. Never the customer's name, area or the driver. ---

ETA_FEATURES = ["km", "rush", "km_in_rush", "two_wheeler", "km_two_wheeler", "saturday"]
RISK_FEATURES = ["missed_before", "known_customer", "cash", "no_pin"]


def eta_features(km, at, vehicle_kind):
    local = timezone.localtime(at)
    rush = float(local.hour in (9, 10, 16, 17, 18))
    two = float(vehicle_kind in TWO_WHEELERS)
    return [km, rush, km * rush, two, km * two, float(local.weekday() == 5)]


def risk_features(delivered_before, failed_before, cash, has_pin):
    past = delivered_before + failed_before
    # A new customer starts at an ordinary 10%, and one miss does not mean 100%.
    missed = (failed_before + 0.2) / (past + 2)
    return [missed, log1p(past), min(float(cash), 10000) / 1000, float(not has_pin)]


# --- Predicting: plain arithmetic ---


def score(params, row):
    return params["intercept"] + sum(c * x for c, x in zip(params["coef"], row))


def _params(company_id, kind):
    model = PredictionModel.objects.filter(company_id=company_id, kind=kind).first()
    return model.params if model else None


def predict_eta(delivery):
    """Minutes until this delivery arrives, or None when a guess would mislead."""
    if delivery.status != S.ON_THE_WAY or delivery.lat is None or not delivery.driver_id:
        return None
    # With several stops under way, the driver may be going to another one first.
    if Delivery.objects.filter(driver_id=delivery.driver_id, status=S.ON_THE_WAY).count() > 1:
        return None
    params = _params(delivery.company_id, ETA)
    if params is None:
        return None
    now = timezone.now()
    point = (
        LocationPoint.objects.filter(
            trip__driver_id=delivery.driver_id, trip__ended_at=None,
            recorded_at__gte=now - timedelta(minutes=10),
        )
        .select_related("trip__vehicle").order_by("-recorded_at").first()
    )
    if point is None:
        return None
    km = geo.metres(point.lat, point.lng, delivery.lat, delivery.lng) / 1000
    if km > params["max_km"] * 1.2:
        return None  # further than anything it learned from
    vehicle = point.trip.vehicle
    minutes = score(params, eta_features(km, now, vehicle.kind if vehicle else None))
    return max(1, round(minutes))


def predict_risk(delivery):
    """{"reason": ...} when this delivery deserves a call first, otherwise None."""
    if delivery.status not in (S.PENDING, S.ASSIGNED):
        return None
    params = _params(delivery.company_id, RISK)
    if params is None:
        return None
    past = Delivery.objects.filter(
        company_id=delivery.company_id, customer_phone=delivery.customer_phone
    ).exclude(pk=delivery.pk)
    row = risk_features(
        past.filter(status=S.DELIVERED).count(), past.filter(status=S.FAILED).count(),
        delivery.cod_amount, delivery.lat is not None,
    )
    chance = 1 / (1 + exp(-score(params, row)))
    if chance < params["alert_at"]:
        return None
    # The input that pushed this one furthest above an average delivery.
    push = {
        name: c * (x - mean)
        for name, c, x, mean in zip(RISK_FEATURES, params["coef"], row, params["mean"])
    }
    return {"reason": max(push, key=push.get)}


# --- Training ---


def eta_rows(company):
    """(features, minutes) from "set off" to "delivered", oldest first."""
    trips = {}
    for t in Trip.objects.filter(company=company).select_related("vehicle").order_by("started_at"):
        trips.setdefault(t.driver_id, []).append(t)
    rows = []
    done = (
        Delivery.objects.filter(company=company, status=S.DELIVERED, lat__isnull=False)
        .order_by("closed_at").prefetch_related("events")
    )
    for d in done:
        out = next((e for e in reversed(d.events.all()) if e.status == S.ON_THE_WAY), None)
        if out is None or out.lat is None or d.closed_at is None:
            continue
        minutes = (d.closed_at - out.occurred_at).total_seconds() / 60
        if not 1 <= minutes <= 180:
            continue  # forgotten taps, not journeys
        trip = next(
            (t for t in reversed(trips.get(d.driver_id, []))
             if t.started_at <= out.occurred_at and (not t.ended_at or out.occurred_at <= t.ended_at)),
            None,
        )
        kind = trip.vehicle.kind if trip and trip.vehicle else None
        km = geo.metres(out.lat, out.lng, d.lat, d.lng) / 1000
        rows.append((eta_features(km, out.occurred_at, kind), minutes))
    return rows


def risk_rows(company):
    """(features, failed) using only what was known when each delivery was created."""
    closed = list(
        Delivery.objects.filter(company=company, status__in=(S.DELIVERED, S.FAILED), closed_at__isnull=False)
        .order_by("created_at", "pk")
        .values("customer_phone", "status", "created_at", "closed_at", "cod_amount", "lat")
    )
    history = {}
    for d in closed:
        history.setdefault(d["customer_phone"], []).append((d["closed_at"], d["status"]))
    rows = []
    for d in closed:
        before = [s for at, s in history[d["customer_phone"]] if at < d["created_at"]]
        rows.append((
            risk_features(before.count(S.DELIVERED), before.count(S.FAILED), d["cod_amount"], d["lat"] is not None),
            int(d["status"] == S.FAILED),
        ))
    return rows


def _split(rows):
    """Learn from the older 80%, test on the newest 20%, as in real use."""
    cut = int(len(rows) * 0.8)
    (x, y), (x_new, y_new) = zip(*rows[:cut]), zip(*rows[cut:])
    return list(x), list(y), list(x_new), list(y_new)


def _plain(pipeline):
    """Fold the scaling into the weights, leaving one number per feature."""
    scaler, model = pipeline[0], pipeline[-1]
    weights = model.coef_.ravel() / scaler.scale_
    intercept = float(model.intercept_ if model.coef_.ndim == 1 else model.intercept_[0])
    return {
        "coef": [float(w) for w in weights],
        "intercept": intercept - float((weights * scaler.mean_).sum()),
        "mean": [float(m) for m in scaler.mean_],
    }


def _keep(company, kind, better, params, metrics):
    metrics["kept"] = better
    if better:
        PredictionModel.objects.update_or_create(
            company=company, kind=kind, defaults={"params": params, "metrics": metrics}
        )
    else:
        PredictionModel.objects.filter(company=company, kind=kind).delete()
    return metrics


def train_eta(company):
    rows = eta_rows(company)
    if len(rows) < MIN_ETA_ROWS:
        return {"kept": False, "rows": len(rows), "needed": MIN_ETA_ROWS}
    from sklearn.linear_model import Ridge
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    x, y, x_new, y_new = _split(rows)

    def error(guesses):
        return sum(abs(g - t) for g, t in zip(guesses, y_new)) / len(y_new)

    pace = median(t / max(r[0], 0.2) for r, t in zip(x, y))
    simple = min(error([median(y)] * len(y_new)), error([pace * max(r[0], 0.2) for r in x_new]))
    ours = error(make_pipeline(StandardScaler(), Ridge()).fit(x, y).predict(x_new))
    x, y = x + x_new, y + y_new
    params = _plain(make_pipeline(StandardScaler(), Ridge()).fit(x, y))
    params["max_km"] = max(r[0] for r in x)
    return _keep(company, ETA, bool(ours < simple * 0.95), params, {
        "rows": len(rows), "error_minutes": round(float(ours), 2), "simple_guess_minutes": round(simple, 2),
    })


def train_risk(company):
    rows = risk_rows(company)
    failures = sum(y for _, y in rows)
    if len(rows) < MIN_RISK_ROWS or failures < MIN_FAILURES or failures == len(rows):
        return {"kept": False, "rows": len(rows), "failures": failures,
                "needed": MIN_RISK_ROWS, "failures_needed": MIN_FAILURES}
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import log_loss, roc_auc_score
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    x, y, x_new, y_new = _split(rows)
    if len(set(y)) < 2 or sum(y_new) < 5 or len(set(y_new)) < 2:
        return _keep(company, RISK, False, {}, {"rows": len(rows), "failures": failures})
    usual = sum(y) / len(y)
    chances = make_pipeline(StandardScaler(), LogisticRegression()).fit(x, y).predict_proba(x_new)[:, 1]
    alert_at = max(0.2, 1.5 * usual)  # a phone call is cheap, a wasted trip is not
    flagged = [t for c, t in zip(chances, y_new) if c >= alert_at]
    ours, simple = log_loss(y_new, chances), log_loss(y_new, [usual] * len(y_new))
    auc = roc_auc_score(y_new, chances)
    x, y = x + x_new, y + y_new
    params = _plain(make_pipeline(StandardScaler(), LogisticRegression()).fit(x, y))
    params["alert_at"] = alert_at
    return _keep(company, RISK, bool(ours < simple and auc > 0.6), params, {
        "rows": len(rows), "failures": failures, "auc": round(float(auc), 3),
        "log_loss": round(float(ours), 3), "simple_guess_log_loss": round(float(simple), 3),
        "tested_on": len(y_new), "flagged": len(flagged), "flagged_that_failed": sum(flagged),
        "failed_in_test": sum(y_new),
    })
