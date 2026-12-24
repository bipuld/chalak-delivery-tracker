"""Checks that make it hard for a driver to tell the office something untrue.

Nothing here decides that somebody lied: a weak signal or a wrong pin looks the same.
A delivery that does not fit together is marked, and a person looks at it.
"""
import hashlib
import hmac
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.http import Http404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from . import geo
from .models import Delivery, Trip

FAR_M = 500  # from the pin on the map
LATE = timedelta(hours=2)  # between the driver's tap and its arrival here
TRIES = 5  # at the customer's code
OBJECT_DAYS = 14

# Loud ones reach the office at once. The others are only marked: no signal is not a crime.
LOUD = ("not_received", "wrong_code", "no_code", "fake_gps", "far")
TO_CHECK = ~Q(flags={}) & Q(checked_at=None)


def door_code(delivery):
    """Four digits only the customer and the office can see. Worked out, so there is nothing to steal from the database."""
    digest = hmac.new(settings.SECRET_KEY.encode(), f"door-code:{delivery.pk}:{delivery.tracking_token}".encode(), hashlib.sha256).digest()
    return f"{int.from_bytes(digest[:8], 'big') % 10_000:04d}"


def try_code(delivery, code):
    """Under the lock of the delivery. After five wrong ones no code is right any more."""
    if delivery.code_tries >= TRIES:
        return False
    if hmac.compare_digest(door_code(delivery).encode(), str(code).strip().encode()):
        return True
    delivery.code_tries += 1
    Delivery.objects.filter(pk=delivery.pk).update(code_tries=delivery.code_tries)
    return False


def look(delivery, status, at, lat, lng, mocked, code):
    """What does not fit about a delivery the driver has just closed."""
    flags = {}
    if lat is None or lng is None:
        flags["no_place"] = True
    elif delivery.lat is not None:
        away = round(geo.metres(lat, lng, delivery.lat, delivery.lng))
        if away > FAR_M:
            flags["far"] = away
    trip = Trip.objects.filter(driver=delivery.driver_id, started_at__lte=at).order_by("-started_at").first()
    if mocked or (trip and trip.fake_gps):
        flags["fake_gps"] = True
    if timezone.now() - at > LATE:
        flags["late"] = int((timezone.now() - at).total_seconds() // 60)
    if status == Delivery.Status.DELIVERED and delivery.company.delivery_code:
        if not code.strip():
            flags["no_code"] = True
        elif not try_code(delivery, code):
            flags["wrong_code"] = True
    return flags


def ring(delivery):
    """Tells the office about the loud ones."""
    from .notify import notify
    from .services import dispatchers

    why = [f for f in LOUD if f in delivery.flags]
    if why:
        notify(dispatchers(delivery.company_id), "check", delivery, driver=delivery.driver.name if delivery.driver else "", person=delivery.driver_id, why=why)


class CodeView(APIView):
    """The driver's phone asks at the door whether the customer's code is right."""

    throttle_scope = "login"

    def get_permissions(self):
        from .views import IsDriver, IsMember

        return [IsDriver(), IsMember()]

    @extend_schema(request=inline_serializer("DoorCode", {"code": serializers.CharField()}), responses=OpenApiTypes.OBJECT)
    @transaction.atomic
    def post(self, request, pk):
        code = serializers.CharField(max_length=10).run_validation(request.data.get("code"))
        delivery = Delivery.objects.select_for_update().filter(pk=pk, driver=request.user, status__in=Delivery.OPEN).first()
        if delivery is None:
            raise Http404
        return Response({"ok": try_code(delivery, code), "left": max(0, TRIES - delivery.code_tries)})


class CheckedView(APIView):
    """Someone in the office has looked into it."""

    def get_permissions(self):
        from .views import IsDispatcher

        return [IsDispatcher()]

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        from .services import announce

        if not Delivery.objects.filter(company=request.user.company, pk=pk).exists():
            raise Http404
        Delivery.objects.filter(TO_CHECK, pk=pk).update(checked_at=timezone.now(), checked_by=request.user)
        delivery = Delivery.objects.select_related("checked_by").get(pk=pk)
        announce(delivery)
        return Response({"checked_at": delivery.checked_at, "checked_by": delivery.checked_by.name if delivery.checked_by else ""})


class NotReceivedView(APIView):
    """The customer says that the parcel never came."""

    permission_classes, authentication_classes, throttle_scope = [AllowAny], [], "public"

    @extend_schema(request=None, responses={204: None})
    @transaction.atomic
    def post(self, request, token):
        from .services import announce

        delivery = Delivery.objects.select_for_update().filter(
            tracking_token=token, status=Delivery.Status.DELIVERED, closed_at__gte=timezone.now() - timedelta(days=OBJECT_DAYS),
        ).first()
        if delivery is None:
            raise ValidationError({"detail": "This delivery cannot be reported."})
        if "not_received" not in delivery.flags:
            delivery.flags["not_received"] = True
            delivery.checked_at = delivery.checked_by = None
            delivery.save(update_fields=["flags", "checked_at", "checked_by"])
            ring(delivery)
            announce(delivery)
        return Response(status=204)
