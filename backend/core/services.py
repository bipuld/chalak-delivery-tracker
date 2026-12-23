"""The rules of the business. Views and the sync endpoint both go through here."""
import uuid
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from . import geo
from .live import broadcast
from .models import CashHandover, Delivery, DeliveryEvent, LocationPoint, Proof, Trip, User, Vehicle
from .notify import notify

S = Delivery.Status

# What a driver may do, by current status.
DRIVER_MOVES = {
    S.ASSIGNED: {S.ON_THE_WAY, S.DELIVERED, S.FAILED},
    S.ON_THE_WAY: {S.DELIVERED, S.FAILED},
}


class Rejected(Exception):
    """The request can never succeed, so the phone should drop it and say why."""

    def __init__(self, code):
        self.code = code
        super().__init__(code)


def sane_time(at):
    """Phone clocks can be wrong. Never accept a time in the future."""
    return min(at, timezone.now())


def announce(delivery):
    broadcast(
        delivery.company_id,
        {
            "type": "delivery",
            "id": delivery.pk,
            "status": delivery.status,
            "driver": delivery.driver_id,
        },
    )


def _log(delivery, actor, note="", op_id=None, at=None, lat=None, lng=None):
    DeliveryEvent.objects.create(
        op_id=op_id or uuid.uuid4(), delivery=delivery, actor=actor, status=delivery.status,
        note=note, occurred_at=at or timezone.now(), lat=lat, lng=lng,
    )


def dispatchers(company_id):
    return User.objects.filter(
        company_id=company_id, role=User.Role.DISPATCHER, is_active=True
    )


@transaction.atomic
def created(delivery, actor):
    delivery.status = S.ASSIGNED if delivery.driver_id else S.PENDING
    delivery.save(update_fields=["status"])
    _log(delivery, actor)
    if delivery.driver:
        notify([delivery.driver], "assigned", delivery)
    announce(delivery)


@transaction.atomic
def assign(delivery_id, driver, actor):
    delivery = Delivery.objects.select_for_update().get(pk=delivery_id)
    if delivery.status not in (*Delivery.OPEN, S.FAILED):
        raise Rejected("already_closed")
    before = delivery.driver
    if before == driver and delivery.status != S.FAILED:
        return delivery
    delivery.driver = driver
    delivery.status = S.ASSIGNED if driver else S.PENDING
    delivery.closed_at = None  # a failed delivery can be tried again
    delivery.save(update_fields=["driver", "status", "closed_at"])
    _log(delivery, actor, note=driver.name if driver else "")
    if before and before != driver:
        notify([before], "unassigned", delivery)
    if driver:
        notify([driver], "assigned", delivery)
    announce(delivery)
    return delivery


@transaction.atomic
def cancel(delivery_id, actor):
    delivery = Delivery.objects.select_for_update().get(pk=delivery_id)
    if delivery.status == S.CANCELLED:
        return delivery
    if delivery.status == S.DELIVERED:
        raise Rejected("already_closed")
    delivery.status = S.CANCELLED
    delivery.closed_at = timezone.now()
    delivery.save(update_fields=["status", "closed_at"])
    _log(delivery, actor)
    if delivery.driver:
        notify([delivery.driver], "cancelled", delivery)
    announce(delivery)
    return delivery


@transaction.atomic
def driver_status(driver, op_id, at, delivery_id, status, note="", lat=None, lng=None, recipient=""):
    seen = DeliveryEvent.objects.filter(op_id=op_id).first()
    if seen:
        if seen.actor_id != driver.pk:
            raise Rejected("not_yours")
        return  # a retry of something already saved
    delivery = (
        Delivery.objects.select_for_update()
        .filter(pk=delivery_id, company_id=driver.company_id)
        .first()
    )
    if delivery is None or delivery.driver_id != driver.pk:
        raise Rejected("not_yours")
    if status not in DRIVER_MOVES.get(delivery.status, ()):
        raise Rejected("already_closed")
    if status == S.FAILED and not note.strip():
        raise Rejected("reason_required")
    at = sane_time(at)
    delivery.status = status
    delivery.closed_at = at if status in (S.DELIVERED, S.FAILED) else None
    if status == S.DELIVERED:
        delivery.recipient_name = recipient.strip()
    delivery.save(update_fields=["status", "closed_at", "recipient_name"])
    _log(delivery, driver, note=note.strip(), op_id=op_id, at=at, lat=lat, lng=lng)
    if status in (S.DELIVERED, S.FAILED):
        notify(
            dispatchers(driver.company_id), str(status), delivery,
            driver=driver.name, reason=note.strip(),
        )
    announce(delivery)


@transaction.atomic
def add_proof(driver, delivery_id, photo):
    delivery = Delivery.objects.filter(pk=delivery_id, driver=driver, status=S.DELIVERED).first()
    if delivery is None:
        raise Rejected("not_yours")
    Proof.objects.get_or_create(delivery=delivery, defaults={"photo": photo})  # first photo stands
    announce(delivery)


def cash_held(company):
    """{driver id: rupees collected at doors and not handed over yet}"""
    held = {
        r["driver"]: r["total"]
        for r in Delivery.objects.filter(company=company, status=S.DELIVERED, driver__isnull=False)
        .order_by().values("driver").annotate(total=Sum("cod_amount"))
    }
    for r in CashHandover.objects.filter(company=company).order_by().values("driver").annotate(total=Sum("amount")):
        held[r["driver"]] = held.get(r["driver"], Decimal(0)) - r["total"]
    return held


@transaction.atomic
def hand_over(driver, amount, actor, note=""):
    User.objects.select_for_update().get(pk=driver.pk)  # one handover at a time
    if amount > cash_held(driver.company).get(driver.pk, Decimal(0)):
        raise Rejected("more_than_held")
    return CashHandover.objects.create(
        company=driver.company, driver=driver, amount=amount, received_by=actor, note=note
    )


@transaction.atomic
def start_trip(driver, at, trip_id, vehicle_id):
    existing = Trip.objects.filter(pk=trip_id).first()
    if existing:
        if existing.driver_id != driver.pk:
            raise Rejected("not_yours")
        return
    vehicle = Vehicle.objects.filter(
        pk=vehicle_id, company_id=driver.company_id, active=True
    ).first()
    if vehicle is None:
        raise Rejected("vehicle_unavailable")
    if driver.company.require_verification and driver.identity != User.Identity.VERIFIED:
        raise Rejected("not_verified")
    at = sane_time(at)
    # A trip left open (dead battery, reinstalled app) ends where its data ends.
    for old in Trip.objects.select_for_update().filter(driver=driver, ended_at=None):
        last = old.points.last()
        old.ended_at = last.recorded_at if last else max(old.started_at, min(at, timezone.now()))
        old.save(update_fields=["ended_at"])
    Trip.objects.create(
        pk=trip_id, company_id=driver.company_id, driver=driver, vehicle=vehicle, started_at=at
    )
    broadcast(driver.company_id, {"type": "trip", "driver": driver.pk, "active": True})


@transaction.atomic
def end_trip(driver, at, trip_id):
    trip = Trip.objects.select_for_update().filter(pk=trip_id, driver=driver).first()
    if trip is None:
        raise Rejected("not_yours")
    if trip.ended_at is None:
        trip.ended_at = max(sane_time(at), trip.started_at)
        trip.save(update_fields=["ended_at"])
        broadcast(driver.company_id, {"type": "trip", "driver": driver.pk, "active": False})


@transaction.atomic
def add_points(driver, trip_id, points):
    """Points may arrive late, twice or out of order, so distance is worked out afresh."""
    trip = Trip.objects.select_for_update().filter(pk=trip_id, driver=driver).first()
    if trip is None:
        raise Rejected("not_yours")
    latest_allowed = timezone.now() + timedelta(minutes=5)
    earliest = trip.started_at - timedelta(minutes=5)
    rows = [
        LocationPoint(trip=trip, **p) for p in points if earliest <= p["recorded_at"] <= latest_allowed
    ]
    LocationPoint.objects.bulk_create(rows, ignore_conflicts=True)
    trip.distance_m = geo.path_length(
        trip.points.order_by("recorded_at")
        .values_list("recorded_at", "lat", "lng", "accuracy")
        .iterator()
    )
    trip.save(update_fields=["distance_m"])
    last = trip.points.last()
    if last and trip.ended_at is None:
        broadcast(
            driver.company_id,
            {
                "type": "location", "driver": driver.pk, "trip": str(trip.pk),
                "lat": last.lat, "lng": last.lng, "speed": last.speed,
                "at": last.recorded_at.isoformat(), "distance_m": trip.distance_m,
            },
        )
