"""The rules of the business. Views and the sync endpoint both go through here."""
import uuid
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from . import connect, geo, trust
from .live import broadcast
from .models import Delivery, DeliveryEvent, LocationPoint, Proof, Trip, User, Vehicle
from .notify import notify

S = Delivery.Status

# What a driver may do, by current status.
DRIVER_MOVES = {
    S.ASSIGNED: {S.ON_THE_WAY, S.DELIVERED, S.FAILED},
    S.ON_THE_WAY: {S.DELIVERED, S.FAILED},
}


# News about driving is only news while it is fresh, not when a phone was offline for an hour.
FRESH = timedelta(minutes=10)
MOVING_M = 150  # so far from the start means driving, not a wandering GPS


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
    connect.tell_others(delivery)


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
    if actor is None:  # from a shop or website, so nobody in the office knows of it yet
        notify(dispatchers(delivery.company_id), "ordered", delivery)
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
    delivery.flags, delivery.checked_at, delivery.checked_by, delivery.code_tries = {}, None, None, 0
    delivery.save(update_fields=["driver", "status", "closed_at", "flags", "checked_at", "checked_by", "code_tries"])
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
def driver_status(driver, op_id, at, delivery_id, status, note="", lat=None, lng=None, recipient="", cash=None, cash_note="", code="", mocked=False):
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
    if driver.locked and not Trip.objects.filter(driver=driver, started_at__lte=at).filter(Q(ended_at=None) | Q(ended_at__gte=at)).exists():
        raise Rejected("not_verified")  # only what was done on duty still counts
    if status in (S.DELIVERED, S.FAILED):
        delivery.flags, delivery.checked_at, delivery.checked_by = trust.look(delivery, status, at, lat, lng, mocked, code), None, None
    delivery.status = status
    delivery.closed_at = at if status in (S.DELIVERED, S.FAILED) else None
    if status == S.DELIVERED:
        delivery.recipient_name = recipient.strip()
        delivery.cash_collected = delivery.cod_amount if cash is None else cash
        delivery.cash_note = cash_note.strip()
    delivery.save(update_fields=["status", "closed_at", "recipient_name", "cash_collected", "cash_note", "flags", "checked_at", "checked_by"])
    _log(delivery, driver, note=note.strip(), op_id=op_id, at=at, lat=lat, lng=lng)
    if status == S.ON_THE_WAY and timezone.now() - at < FRESH:
        trip = Trip.objects.filter(driver=driver, ended_at=None).select_related("vehicle").first()
        notify(dispatchers(driver.company_id), "set_off", delivery, name=driver.name, person=driver.pk, vehicle_kind=trip.vehicle.kind if trip and trip.vehicle else None)
        if trip and trip.moved_at is None:
            Trip.objects.filter(pk=trip.pk).update(moved_at=at)  # one alert is enough
    if status in (S.DELIVERED, S.FAILED):
        notify(
            dispatchers(driver.company_id), str(status), delivery,
            driver=driver.name, person=driver.pk, reason=note.strip(),
        )
        trust.ring(delivery)
    if status == S.DELIVERED:
        from . import cash as book

        book.collected(delivery, delivery.cash_collected, delivery.cash_note, at)
    announce(delivery)


@transaction.atomic
def add_proof(driver, delivery_id, photo):
    delivery = Delivery.objects.filter(pk=delivery_id, driver=driver, status=S.DELIVERED).first()
    if delivery is None:
        raise Rejected("not_yours")
    Proof.objects.get_or_create(delivery=delivery, defaults={"photo": photo})  # first photo stands
    announce(delivery)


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
    if driver.needs_email:
        raise Rejected("no_email")
    if driver.company.require_verification and driver.licence_expires and driver.licence_expires < timezone.localdate():
        raise Rejected("licence_expired")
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
    if timezone.now() - at < FRESH:
        notify(dispatchers(driver.company_id), "duty_on", name=driver.name, person=driver.pk, vehicle=vehicle.plate, vehicle_kind=vehicle.kind)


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
    made_up = [p.pop("mocked", False) for p in points]
    if any(made_up) and not trip.fake_gps:
        trip.fake_gps = True
        trip.save(update_fields=["fake_gps"])
        notify(dispatchers(driver.company_id), "fake_gps", name=driver.name, person=driver.pk)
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
    if last and trip.moved_at is None and trip.ended_at is None and trip.distance_m >= MOVING_M:
        trip.moved_at = last.recorded_at
        trip.save(update_fields=["moved_at"])
        if timezone.now() - last.recorded_at < FRESH:
            open_stops = Delivery.objects.filter(driver=driver, status__in=(S.ASSIGNED, S.ON_THE_WAY)).count()
            notify(
                dispatchers(driver.company_id), "driving", name=driver.name, person=driver.pk, stops=open_stops,
                vehicle=trip.vehicle.plate if trip.vehicle else "", vehicle_kind=trip.vehicle.kind if trip.vehicle else None,
            )
    if last and trip.ended_at is None:
        broadcast(
            driver.company_id,
            {
                "type": "location", "driver": driver.pk, "trip": str(trip.pk),
                "lat": last.lat, "lng": last.lng, "speed": last.speed,
                "at": last.recorded_at.isoformat(), "distance_m": trip.distance_m,
            },
        )
