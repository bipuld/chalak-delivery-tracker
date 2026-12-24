"""Who should take which delivery. Plain arithmetic on this server: no AI, no cost, and the same answer every time.

Each waiting stop goes where it makes the total way longest by the least, with
a small price for every stop a driver already has, so the work is shared.
"""
from django.db import transaction
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from . import geo, services
from .models import Delivery, LocationPoint, Trip, User, cleared
from .views import IsDispatcher

S = Delivery.Status
STOP_PRICE_M = 900
MOST = 60


def crew(company):
    """Drivers on duty, or everyone when nobody has started yet: where each one is and what they already have."""
    active = User.objects.filter(cleared(company), company=company, role=User.Role.DRIVER, is_active=True)
    trips = {t.driver_id: t for t in Trip.objects.filter(company=company, ended_at=None).select_related("vehicle")}
    on_duty = [d for d in active if d.pk in trips]
    out = []
    for d in on_duty or active:
        trip = trips.get(d.pk)
        last = trip and LocationPoint.objects.filter(trip=trip).order_by("-recorded_at").first()
        stops = list(
            Delivery.objects.filter(driver=d, status__in=(S.ASSIGNED, S.ON_THE_WAY), lat__isnull=False).order_by("pk").values_list("lat", "lng")
        )
        load = Delivery.objects.filter(driver=d, status__in=(S.ASSIGNED, S.ON_THE_WAY)).count()
        out.append({"driver": d, "on_duty": bool(trip), "kind": trip.vehicle.kind if trip and trip.vehicle else None,
                    "at": (last.lat, last.lng) if last else None, "stops": stops, "load": load})
    return out


def extra(route, stop):
    """Metres added when this stop is put at its best place in the route."""
    if not route:
        return 0
    best = geo.metres(*route[-1], *stop)
    for a, b in zip(route, route[1:]):
        best = min(best, geo.metres(*a, *stop) + geo.metres(*stop, *b) - geo.metres(*a, *b))
    return best


def plan(company, only=None):
    today = timezone.localdate()
    waiting = Delivery.objects.filter(company=company, status=S.PENDING).order_by("-urgent", "scheduled_for", "created_at")
    waiting = [d for d in waiting if (only and d.pk in only) or (not only and (d.scheduled_for is None or d.scheduled_for <= today))][:MOST]
    people = crew(company)
    if not people:
        return []
    out, left = [], list(waiting)
    # Stops with a place first, the hardest to reach for everyone last to move: cheapest insertion.
    while True:
        best = None
        for d in left:
            if d.lat is None:
                continue
            for p in people:
                route = ([p["at"]] if p["at"] else []) + p["stops"]
                far = extra(route, (d.lat, d.lng))
                price = far + p["load"] * STOP_PRICE_M - (4000 if d.urgent else 0)
                if best is None or price < best[0]:
                    best = (price, far, d, p)
        if best is None:
            break
        _, far, d, p = best
        p["stops"].append((d.lat, d.lng))
        p["load"] += 1
        left.remove(d)
        out.append(row(d, p, round(far)))
    for d in left:  # without a pin nothing is known but the work each one has
        p = min(people, key=lambda x: x["load"])
        p["load"] += 1
        out.append(row(d, p, None))
    return out


def row(d, p, far):
    return {"delivery": d.pk, "customer_name": d.customer_name, "address": d.address, "urgent": d.urgent,
            "driver": p["driver"].pk, "driver_name": p["driver"].name, "extra_m": far, "stops": p["load"], "on_duty": p["on_duty"]}


class PlanView(APIView):
    """GET suggests, POST does what the dispatcher has agreed to."""

    permission_classes = [IsDispatcher]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(plan(request.user.company))

    @extend_schema(
        request=inline_serializer("PlanItems", {"items": serializers.ListField(child=serializers.DictField())}), responses=OpenApiTypes.OBJECT,
    )
    def post(self, request):
        items = serializers.ListField(child=serializers.DictField(child=serializers.IntegerField()), max_length=MOST, min_length=1).run_validation(request.data.get("items"))
        company = request.user.company
        drivers = {d.pk: d for d in User.objects.filter(cleared(company), company=company, role=User.Role.DRIVER, is_active=True)}
        mine = set(Delivery.objects.filter(company=company, pk__in=[i.get("delivery") for i in items]).values_list("pk", flat=True))
        if any(i.get("driver") not in drivers or i.get("delivery") not in mine for i in items):
            raise ValidationError({"items": ["Choose your own deliveries and active drivers."]})
        done, skipped = [], []
        for i in items:
            try:
                with transaction.atomic():
                    services.assign(i["delivery"], drivers[i["driver"]], request.user)
                done.append(i["delivery"])
            except services.Rejected:
                skipped.append(i["delivery"])  # someone was faster
        return Response({"done": done, "skipped": skipped})
