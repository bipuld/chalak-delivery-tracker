import re
import csv
from datetime import datetime, time, timedelta
from itertools import groupby

import segno
from django.conf import settings
from django.db import connection
from django.db import transaction
from django.db.models import Avg, Count, DurationField, ExpressionWrapper, F, OuterRef, Q, Subquery, Sum
from django.db.models.functions import Coalesce, Now, TruncDate
from django.http import Http404, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, Throttled, ValidationError
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.views import TokenBlacklistView, TokenObtainPairView

from . import accounts, ai, importer, mail, ml, regions, services, trust, weather
from .live import make_ticket
from .models import Delivery, LocationPoint, Notification, PredictionModel, Proof, PushDevice, Trip, User, Vehicle
from .notify import GROUPS
from .serializers import (
    CompanySerializer, DeliveryDetailSerializer, DeliverySerializer, DriverSerializer,
    NotificationSerializer, PointOp, PointSerializer, ProofOp, RegisterSerializer, StatusOp, SyncOp, SyncSerializer, TripEndOp,
    TripSerializer, TripStartOp, UserSerializer, VehicleSerializer, check_password,
)


class IsDispatcher(BasePermission):
    message = None

    def has_permission(self, request, view):
        u = request.user
        if not (u.is_authenticated and u.company_id and u.role == User.Role.DISPATCHER):
            return False
        return not no_email(self, u)


def no_email(permission, user):
    if user.needs_email:
        permission.message, permission.code = "Confirm your email address first.", "email_needed"
        return True
    return False


class IsDriver(BasePermission):
    def has_permission(self, request, view):
        u = request.user
        return bool(u.is_authenticated and u.company_id and u.role == User.Role.DRIVER)


class IsStaff(BasePermission):
    """Everyone of a company, also a driver who is not verified yet: for one's own account and the office."""

    def has_permission(self, request, view):
        return bool(request.user.is_authenticated and request.user.company_id)


class IsMember(IsStaff):
    message = "The office has to confirm your identity first."
    code = "not_verified"

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        u = request.user
        if u.role == User.Role.DRIVER:
            if not u.locked:
                return True
            no_email(self, u)
            return False
        return not no_email(self, u)


def is_dispatcher(user):
    return user.role == User.Role.DISPATCHER


def conflict(error):
    return Response({"code": error.code}, status=status.HTTP_409_CONFLICT)


# --- Account ----------------------------------------------------------------


class LoginSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        by_email = "@" in str(attrs[self.username_field])
        attrs[self.username_field] = accounts.phone_of(attrs[self.username_field], attrs.get("password"))
        if accounts.is_locked(attrs[self.username_field]):
            raise Throttled(detail="Too many wrong passwords.")
        data = super().validate(attrs)
        # Said only to someone who knows the password.
        if self.user.role == User.Role.DISPATCHER and self.user.company_id and self.user.email_verified and not by_email and mail.ready():
            raise ValidationError({"phone": ["The office signs in with the email address."]})
        return {**data, "user": UserSerializer(self.user).data}


    @classmethod
    def get_token(cls, user):
        return accounts.open_session(user)


class LogoutView(TokenBlacklistView):
    """Also forgets which device a driver was on, so that the next sign-in is nothing special."""

    def post(self, request, *args, **kwargs):
        try:
            token = RefreshToken(request.data.get("refresh"))
            User.objects.filter(pk=token["user_id"], session=token.get("sid") or "-").update(session="")
        except (TokenError, KeyError):
            pass  # the answer below says so
        return super().post(request, *args, **kwargs)


class LoginView(TokenObtainPairView):
    serializer_class = LoginSerializer
    throttle_scope = "login"


class RegisterView(APIView):
    """Creates a company and its first dispatcher. Drivers are added from inside the app."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "register"

    @extend_schema(request=RegisterSerializer, responses={201: UserSerializer})
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        answer = signed_in(user)
        answer.status_code = 201
        return answer


def signed_in(user, same_device=False):
    refresh = accounts.open_session(user, same_device)
    return Response(
        {"access": str(refresh.access_token), "refresh": str(refresh), "user": UserSerializer(user).data}
    )


class AuthOptionsView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response({"sms_reset": accounts.sms_ready(), "email": mail.ready()})


class ForgotView(APIView):
    """Texts a code, or asks the driver's office to give one. The answer is the same whether or not the number has an account."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "code"

    @extend_schema(request=inline_serializer("Forgot", {"phone": serializers.CharField()}), responses={204: None})
    def post(self, request):
        phone = serializers.CharField(max_length=254).run_validation(request.data.get("phone"))
        if wait := accounts.too_many(phone):
            raise ValidationError({"phone": [f"Too many codes. Try again in {wait} min."], "wait": [str(wait)]})
        accounts.forgot(accounts.phone_of(phone))
        return Response(status=204)


class ResetView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "login"

    @extend_schema(
        request=inline_serializer(
            "Reset",
            {"phone": serializers.CharField(), "code": serializers.CharField(), "password": serializers.CharField()},
        ),
        responses=UserSerializer,
    )
    def post(self, request):
        text = serializers.CharField(max_length=254)
        phone, code, password = (text.run_validation(request.data.get(k)) for k in ("phone", "code", "password"))
        phone = accounts.phone_of(phone)
        check_password(password, phone=phone)  # before the code, so a weak password costs no try
        user = accounts.use_code(phone, code)
        if user is None:
            raise ValidationError({"code": ["This code is wrong or too old."]})
        accounts.set_password(user, password)
        return signed_in(user)


class AuthenticatorView(APIView):
    """Links an authenticator app, to reset a forgotten password with its codes."""

    throttle_scope = "login"

    def initial(self, request, *args, **kwargs):
        if request.method == "GET":
            self.throttle_scope = None
        super().initial(request, *args, **kwargs)

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response({"on": request.user.totp_on})

    @extend_schema(
        request=inline_serializer("AuthenticatorStart", {"password": serializers.CharField()}),
        responses=OpenApiTypes.OBJECT,
    )
    def post(self, request):
        """A new secret. It counts only after a first code (PUT)."""
        user = self.owner(request)
        if user.totp_on:
            return Response({"code": "already_on"}, status=409)
        user.totp_secret, user.totp_last = accounts.new_totp_secret(), 0
        user.save(update_fields=["totp_secret", "totp_last"])
        link = accounts.totp_link(user)
        return Response(
            {"secret": user.totp_secret, "link": link, "qr": segno.make(link, error="m").png_data_uri(scale=6, border=4)}
        )

    @extend_schema(
        request=inline_serializer("AuthenticatorCode", {"code": serializers.CharField()}), responses=OpenApiTypes.OBJECT
    )
    def put(self, request):
        code = serializers.CharField(max_length=10).run_validation(request.data.get("code"))
        if not request.user.totp_secret or not accounts.check_totp(request.user, code):
            raise ValidationError({"code": ["This code is wrong or too old."]})
        request.user.totp_on = True
        request.user.save(update_fields=["totp_on"])
        return Response({"on": True})

    @extend_schema(
        request=inline_serializer("AuthenticatorOff", {"password": serializers.CharField()}),
        responses=OpenApiTypes.OBJECT,
    )
    def delete(self, request):
        user = self.owner(request)
        user.totp_secret, user.totp_on = "", False
        user.save(update_fields=["totp_secret", "totp_on"])
        return Response({"on": False})

    @staticmethod
    def owner(request):
        password = serializers.CharField(max_length=128).run_validation(request.data.get("password"))
        if not request.user.check_password(password):
            raise ValidationError({"password": ["This is not your current password."]})
        return request.user


class ChangePasswordView(APIView):
    throttle_scope = "login"

    @extend_schema(
        request=inline_serializer("ChangePassword", {"old": serializers.CharField(), "new": serializers.CharField()}),
        responses=UserSerializer,
    )
    def post(self, request):
        text = serializers.CharField(max_length=128)
        old, new = (text.run_validation(request.data.get(k)) for k in ("old", "new"))
        if not request.user.check_password(old):
            raise ValidationError({"old": ["This is not your current password."]})
        check_password(new, phone=request.user.phone, name=request.user.name)
        accounts.set_password(request.user, new)
        return signed_in(request.user, same_device=True)


class WeatherView(APIView):
    permission_classes = [IsMember]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response({"now": weather.now(request.user), "credit": "MET Norway"})


class CompanyView(APIView):
    permission_classes = [IsDispatcher]

    @extend_schema(responses=CompanySerializer)
    def get(self, request):
        return Response(CompanySerializer(request.user.company).data)

    @extend_schema(request=CompanySerializer, responses=CompanySerializer)
    def patch(self, request):
        serializer = CompanySerializer(request.user.company, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class MeView(APIView):
    @extend_schema(responses=UserSerializer)
    def get(self, request):
        return Response(UserSerializer(request.user).data)

    @extend_schema(request=UserSerializer, responses=UserSerializer)
    def patch(self, request):
        serializer = UserSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        if {"name", "about"} & serializer.validated_data.keys():
            from .people import show

            show(user)
        return Response(serializer.data)


KINDS = ("call", "message", "news")


def _channels(raw):
    """Android channel names the phone made for its own tunes. Anything else is left out."""
    if not isinstance(raw, dict):
        return {}
    return {k: v for k in KINDS if isinstance(v := raw.get(k), str) and re.fullmatch(r"[A-Za-z0-9_-]{1,60}", v)}


def _sounds(raw):
    """File names of the sounds the phone plays for each kind; None means silence."""
    if not isinstance(raw, dict):
        return {}
    out = {}
    for k in KINDS:
        if k not in raw:
            continue
        v = raw[k]
        out[k] = None if v in (None, False, "") else v if isinstance(v, str) and re.fullmatch(r"[a-z_]{1,30}\.wav", v) else "default"
    return out


class PushDeviceView(APIView):
    serializer_class = inline_serializer("PushToken", {"token": serializers.CharField()})

    def post(self, request):
        token = str(request.data.get("token", ""))
        if not token.startswith(("ExponentPushToken[", "ExpoPushToken[")) or len(token) > 200:
            raise ValidationError({"token": ["Not an Expo push token."]})
        # A shared phone belongs to whoever signed in last.
        defaults = {"user": request.user}
        if "channels" in request.data or "sounds" in request.data:
            defaults |= {"channels": _channels(request.data.get("channels")), "sounds": _sounds(request.data.get("sounds"))}
        PushDevice.objects.update_or_create(token=token, defaults=defaults)
        return Response(status=204)

    def delete(self, request):
        request.user.devices.filter(token=str(request.data.get("token", ""))).delete()
        return Response(status=204)


# --- Fleet ------------------------------------------------------------------


class CompanyMixin:
    """Every query starts from the signed-in user's own company."""

    def get_queryset(self):
        return super().get_queryset().filter(company=self.request.user.company)

    def perform_create(self, serializer):
        serializer.save(company=self.request.user.company)


NOT_CHECKED = "This driver's email address or identity is not confirmed yet."


class DriverViewSet(
    CompanyMixin, mixins.ListModelMixin, mixins.CreateModelMixin, mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin, viewsets.GenericViewSet,
):
    queryset = User.objects.filter(role=User.Role.DRIVER).order_by("name")
    serializer_class = DriverSerializer
    permission_classes = [IsDispatcher]
    pagination_class = None

    def perform_create(self, serializer):
        # Whoever holds the address chooses the password, so nobody in the office ever knows it.
        if mail.ready():
            raise ValidationError({"detail": "Invite the driver by email instead."})
        super().perform_create(serializer)

    def perform_update(self, serializer):
        from .people import show

        show(serializer.save())

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    @action(detail=True, methods=["post"], url_path="reset-code")
    def reset_code(self, request, pk=None):
        """A code to tell a driver who forgot the password. Shown once, good for ten minutes."""
        driver = self.get_object()
        if driver.email_verified and mail.ready():
            raise ValidationError({"detail": "This driver gets the code by email, on Forgot password."})
        if not driver.is_active:
            raise ValidationError({"detail": "This driver cannot sign in."})
        return Response({"code": accounts.new_code(driver), "minutes": accounts.CODE_MINUTES})


class VehicleViewSet(
    CompanyMixin, mixins.ListModelMixin, mixins.CreateModelMixin, mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    queryset = Vehicle.objects.all()
    serializer_class = VehicleSerializer
    pagination_class = None

    def get_permissions(self):
        return [IsMember()] if self.action == "list" else [IsDispatcher()]


class DeliveryViewSet(
    CompanyMixin, mixins.ListModelMixin, mixins.CreateModelMixin, mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin, viewsets.GenericViewSet,
):
    queryset = Delivery.objects.select_related("driver")

    def get_permissions(self):
        return [IsMember()] if self.action in ("list", "retrieve", "photo") else [IsDispatcher()]

    def get_serializer_class(self):
        return DeliveryDetailSerializer if self.action == "retrieve" else DeliverySerializer

    def get_queryset(self):
        qs = super().get_queryset()
        if not is_dispatcher(self.request.user):
            qs = qs.filter(driver=self.request.user)
        if self.action == "retrieve":
            qs = qs.prefetch_related("events__actor")
        if self.action == "list":
            q = self.request.query_params
            if q.get("status") == "late":
                qs = qs.filter(status__in=(Delivery.Status.PENDING, Delivery.Status.ASSIGNED), scheduled_for__lt=timezone.localdate())
            elif q.get("status") == "open":
                qs = qs.filter(status__in=Delivery.OPEN).order_by(
                    "-urgent", F("scheduled_for").asc(nulls_last=True), "-created_at"
                )
            elif q.get("status") == "check" and is_dispatcher(self.request.user):
                qs = qs.filter(trust.TO_CHECK).order_by("-closed_at")
            elif q.get("status") == "closed":
                qs = qs.exclude(status__in=Delivery.OPEN)
            elif q.get("status"):
                qs = qs.filter(status=q["status"])
            if q.get("driver", "").isdecimal():
                qs = qs.filter(driver=q["driver"])
            if q.get("search"):
                s = q["search"][:80]
                match = Q(customer_name__icontains=s) | Q(address__icontains=s) | Q(
                    customer_phone__icontains=regions.clean_phone(s) if s[:1].isdecimal() or s[:1] in "+(" else s
                ) | Q(reference__icontains=s)
                if s.lstrip("#").isdecimal() and len(s) < 12:
                    match |= Q(pk=int(s.lstrip("#")))
                qs = qs.filter(match)
        return qs

    @extend_schema(
        parameters=[
            OpenApiParameter("status", str, description="open, closed or one exact status"),
            OpenApiParameter("search", str, description="customer, address, phone or number"),
        ]
    )
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        super().perform_create(serializer)
        services.created(serializer.instance, self.request.user)

    @transaction.atomic
    def perform_update(self, serializer):
        # Looked at again under a lock: the driver may be closing it at this moment.
        if Delivery.objects.select_for_update().get(pk=serializer.instance.pk).status not in Delivery.OPEN:
            raise ValidationError({"detail": "This delivery is closed."})
        # Save only what was sent, so a driver's status change at the same moment survives.
        for name, value in serializer.validated_data.items():
            setattr(serializer.instance, name, value)
        serializer.instance.save(update_fields=list(serializer.validated_data))
        services.announce(serializer.instance)

    def _full(self, pk):
        d = Delivery.objects.select_related("driver").prefetch_related("events__actor").get(pk=pk)
        return Response(DeliveryDetailSerializer(d, context=self.get_serializer_context()).data)

    @extend_schema(
        request=inline_serializer("Assign", {"driver": serializers.IntegerField(allow_null=True)}),
        responses=DeliveryDetailSerializer,
    )
    @action(detail=True, methods=["post"])
    def assign(self, request, pk=None):
        delivery = self.get_object()
        driver = None
        if request.data.get("driver") is not None:
            driver = User.objects.filter(
                company=request.user.company, role=User.Role.DRIVER, is_active=True,
                pk=serializers.IntegerField().run_validation(request.data["driver"]),
            ).first()
            if driver is None:
                raise ValidationError({"driver": ["Choose one of your active drivers."]})
            if driver.locked:
                raise ValidationError({"driver": [NOT_CHECKED]})
        try:
            services.assign(delivery.pk, driver, request.user)
        except services.Rejected as e:
            return conflict(e)
        return self._full(delivery.pk)

    @extend_schema(responses={(200, "image/jpeg"): OpenApiTypes.BINARY})
    @action(detail=True, permission_classes=[IsMember])
    def photo(self, request, pk=None):
        proof = Proof.objects.filter(delivery=self.get_object()).first()
        if proof is None:
            raise Http404
        response = HttpResponse(bytes(proof.photo), content_type="image/jpeg")
        response["Cache-Control"] = "private, max-age=86400"
        return response

    @extend_schema(
        request=inline_serializer("Import", {"csv": serializers.CharField(), "check_only": serializers.BooleanField()}),
        responses=OpenApiTypes.OBJECT,
    )
    @action(detail=False, methods=["post"], url_path="import")
    def import_csv(self, request):
        """All rows or none, so a corrected file can simply be sent again."""
        text = serializers.CharField(max_length=500_000, trim_whitespace=False).run_validation(request.data.get("csv"))
        rows, errors = importer.read(text, self.get_serializer_context())
        if errors:
            return Response({"errors": errors[:50]}, status=400)
        if not request.data.get("check_only"):
            importer.save(rows, request.user)
        return Response({"count": len(rows)})

    @extend_schema(request=None, responses=DeliveryDetailSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        delivery = self.get_object()
        try:
            services.cancel(delivery.pk, request.user)
        except services.Rejected as e:
            return conflict(e)
        return self._full(delivery.pk)


class TripViewSet(CompanyMixin, viewsets.ReadOnlyModelViewSet):
    queryset = Trip.objects.select_related("driver", "vehicle")
    serializer_class = TripSerializer
    permission_classes = [IsMember]

    def get_queryset(self):
        qs = super().get_queryset()
        return qs if is_dispatcher(self.request.user) else qs.filter(driver=self.request.user)

    @extend_schema(responses=PointSerializer(many=True))
    @action(detail=True, pagination_class=None)
    def points(self, request, pk=None):
        return Response(PointSerializer(self.get_object().points.all(), many=True).data)


class LiveView(APIView):
    """Where every driver on duty is now: the map's first paint, before live updates."""

    permission_classes = [IsDispatcher]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        last = LocationPoint.objects.filter(trip=OuterRef("pk")).order_by("-recorded_at")
        trips = (
            Trip.objects.filter(company=request.user.company, ended_at=None)
            .select_related("driver", "vehicle")
            .annotate(
                lat=Subquery(last.values("lat")[:1]), lng=Subquery(last.values("lng")[:1]),
                speed=Subquery(last.values("speed")[:1]),
                at=Subquery(last.values("recorded_at")[:1]),
            )
        )
        return Response(
            [
                {
                    "driver": t.driver_id, "driver_name": t.driver.name, "phone": t.driver.phone,
                    "plate": t.vehicle.plate if t.vehicle else "",
                    "kind": t.vehicle.kind if t.vehicle else "van",
                    "trip": t.pk, "lat": t.lat, "lng": t.lng, "speed": t.speed, "at": t.at,
                    "started_at": t.started_at, "distance_m": t.distance_m,
                }
                for t in trips
            ]
        )


class LiveTicketView(APIView):
    permission_classes = [IsMember]

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        return Response({"ticket": make_ticket(request.user)})


# --- AI ---------------------------------------------------------------------


class AIView(APIView):
    """What is switched on, and how well each trained model did on unseen deliveries."""

    permission_classes = [IsMember]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        if request.user.role != "dispatcher":
            return Response({"translate": ai.available()})
        models = PredictionModel.objects.filter(company=request.user.company)
        return Response(
            {
                "read_message": ai.available(), "ask": ai.available(), "translate": ai.available(),
                "models": {m.kind: {"trained_at": m.trained_at, **m.metrics} for m in models},
            }
        )


class ReadMessageView(APIView):
    """Reads a customer's message and suggests form values. Saves nothing."""

    permission_classes = [IsDispatcher]
    throttle_scope = "ai"

    @extend_schema(
        request=inline_serializer("Message", {"text": serializers.CharField(max_length=ai.MAX_TEXT)}),
        responses=OpenApiTypes.OBJECT,
    )
    def post(self, request):
        text = serializers.CharField(max_length=ai.MAX_TEXT).run_validation(request.data.get("text"))
        if not ai.available():
            return Response({"code": "not_set_up"}, status=503)
        try:
            return Response(ai.draft_from_text(text, request.user.company))
        except ai.AIError:
            return Response({"code": "ai_failed"}, status=502)


# --- Offline sync -----------------------------------------------------------

OP_DATA = {
    "trip_start": TripStartOp, "trip_end": TripEndOp, "point": PointOp, "status": StatusOp, "proof": ProofOp,
}


class SyncView(APIView):
    """Takes everything a driver's phone did while offline, in order.

    Each operation is applied on its own and answered on its own: "ok" or
    "rejected" with a code. Both mean the phone can forget it. Sending the same
    operation again is always safe.
    """

    permission_classes = [IsDriver]

    @extend_schema(request=SyncSerializer, responses=OpenApiTypes.OBJECT)
    def post(self, request):
        body = SyncSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        results, ready = [], []
        for raw in body.validated_data["ops"]:
            op = SyncOp(data=raw)
            data = None
            if op.is_valid():
                data = OP_DATA[op.validated_data["type"]](data=op.validated_data["data"])
            if data is None or not data.is_valid():
                results.append({"id": raw.get("id"), "result": "rejected", "code": "invalid"})
                continue
            ready.append((op.validated_data, dict(data.validated_data)))

        # Runs of points for the same trip are saved together.
        def key(item):
            op, data = item
            return ("point", data["trip"]) if op["type"] == "point" else (op["id"],)

        for _, group in groupby(ready, key):
            group = list(group)
            try:
                self.apply(request.user, group)
                answer = {"result": "ok"}
            except services.Rejected as e:
                answer = {"result": "rejected", "code": e.code}
            results += [{"id": str(op["id"]), **answer} for op, _ in group]
        return Response({"results": results, "server_time": timezone.now()})

    @staticmethod
    def apply(driver, group):
        op, data = group[0]
        if op["type"] == "point":
            trip = data["trip"]
            points = [{k: v for k, v in d.items() if k != "trip"} for _, d in group]
            services.add_points(driver, trip, points)
        elif op["type"] == "trip_start":
            services.start_trip(driver, op["at"], data["trip"], data["vehicle"])
        elif op["type"] == "trip_end":
            services.end_trip(driver, op["at"], data["trip"])
        elif op["type"] == "proof":
            services.add_proof(driver, data["delivery"], data["photo"])
        else:
            services.driver_status(
                driver, op["id"], op["at"], data["delivery"], data["status"],
                data["note"], data["lat"], data["lng"], data["recipient"], data["cash"], data["cash_note"], data["code"], data["mocked"],
            )


# --- Notifications ----------------------------------------------------------


class NotificationViewSet(mixins.ListModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    queryset = Notification.objects.none()
    serializer_class = NotificationSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        mine = self.request.user.notifications.all()
        kinds = GROUPS.get(self.request.query_params.get("group", "")) if self.action == "list" else None
        return mine.filter(kind__in=kinds) if kinds else mine

    @extend_schema(request=None, responses={204: None})
    @action(detail=False, methods=["post"])
    def clear(self, request):
        """Empties the list. What happened stays in the deliveries, the cash book and the reports."""
        self.get_queryset().delete()
        return Response(status=204)

    @extend_schema(responses=OpenApiTypes.OBJECT)
    @action(detail=False, pagination_class=None)
    def unread(self, request):
        return Response({"count": self.get_queryset().filter(read_at=None).count()})

    @extend_schema(request=None, responses={204: None})
    @action(detail=False, methods=["post"])
    def read(self, request):
        self.get_queryset().filter(read_at=None).update(read_at=timezone.now())
        return Response(status=204)


# --- Office -----------------------------------------------------------------


class OverviewView(APIView):
    """Today at a glance, and what needs a person."""

    permission_classes = [IsDispatcher]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        company, today = request.user.company, timezone.localdate()
        start = timezone.make_aware(datetime.combine(today, time.min))
        S = Delivery.Status
        mine = Delivery.objects.filter(company=company)
        waiting = Q(status__in=(S.PENDING, S.ASSIGNED))
        late = waiting & Q(scheduled_for__lt=today)
        unassigned = Q(status=S.PENDING) & (Q(scheduled_for=None) | Q(scheduled_for__lte=today))
        failed = Q(status=S.FAILED, closed_at__gte=start)
        counts = mine.aggregate(
            open=Count("pk", filter=Q(status__in=Delivery.OPEN)),
            on_the_way=Count("pk", filter=Q(status=S.ON_THE_WAY)),
            unassigned=Count("pk", filter=unassigned),
            late=Count("pk", filter=late),
            delivered_today=Count("pk", filter=Q(status=S.DELIVERED, closed_at__gte=start)),
            failed_today=Count("pk", filter=failed),
            to_check=Count("pk", filter=trust.TO_CHECK),
            stars=Avg("rating", filter=Q(closed_at__gte=start - timedelta(days=30))),
            ratings=Count("rating", filter=Q(closed_at__gte=start - timedelta(days=30))),
        )
        stars = counts.pop("stars")
        attention = []
        for reason, query in (("failed", failed), ("late", late), ("unassigned", unassigned)):
            for d in mine.filter(query).order_by("-urgent", "created_at")[:6]:
                if all(a["id"] != d.pk for a in attention):
                    attention.append(
                        {"id": d.pk, "reason": reason, "urgent": d.urgent, "customer_name": d.customer_name,
                         "address": d.address}
                    )
        from . import cash as book

        held = book.held(company)
        return Response(
            {
                **counts,
                "rating": round(stars, 1) if stars else None,
                "on_duty": Trip.objects.filter(company=company, ended_at=None).count(),
                "cash_held": f"{sum(held.values()) if held else 0:.2f}",
                "attention": attention[:10],
            }
        )


class CustomerView(APIView):
    """Earlier customers, to fill in the form again."""

    permission_classes = [IsDispatcher]

    @extend_schema(parameters=[OpenApiParameter("search", str)], responses=OpenApiTypes.OBJECT)
    def get(self, request):
        s = request.query_params.get("search", "").strip()[:60]
        if len(s) < 2:
            return Response([])
        found = {}
        rows = Delivery.objects.filter(company=request.user.company).filter(
            Q(customer_name__icontains=s) | Q(customer_phone__icontains=s)
        )
        for d in rows.values("customer_name", "customer_phone", "address", "lat", "lng")[:200]:
            found.setdefault(d["customer_phone"], d)
        return Response(list(found.values())[:6])


# --- Reports ----------------------------------------------------------------


def report_range(request):
    today = timezone.localdate()
    days = {}
    for name, default in (("from", today - timedelta(days=6)), ("to", today)):
        raw = request.query_params.get(name)
        try:
            days[name] = parse_date(raw) if raw else default
        except ValueError:
            days[name] = None
        if days[name] is None:
            raise ValidationError({name: ["Use YYYY-MM-DD."]})
    if days["from"] > days["to"] or (days["to"] - days["from"]).days > 366:
        raise ValidationError({"from": ["Choose a range of up to one year."]})
    tz = timezone.get_current_timezone()
    start = datetime.combine(days["from"], time.min, tz)
    end = datetime.combine(days["to"] + timedelta(days=1), time.min, tz)
    return days["from"], days["to"], start, end


DELIVERED = Q(status=Delivery.Status.DELIVERED)
FAILED = Q(status=Delivery.Status.FAILED)
RANGE_PARAMS = [
    OpenApiParameter("from", OpenApiTypes.DATE), OpenApiParameter("to", OpenApiTypes.DATE)
]


class ReportView(APIView):
    """Deliveries count on the day they were delivered or failed; trips on the day they began."""

    permission_classes = [IsDispatcher]

    @extend_schema(parameters=RANGE_PARAMS, responses=OpenApiTypes.OBJECT)
    def get(self, request):
        first, last, start, end = report_range(request)
        company = request.user.company
        closed = Delivery.objects.filter(
            company=company, closed_at__gte=start, closed_at__lt=end
        ).filter(DELIVERED | FAILED)
        trips = Trip.objects.filter(company=company, started_at__gte=start, started_at__lt=end)
        counts = {
            "delivered": Count("pk", filter=DELIVERED), "failed": Count("pk", filter=FAILED), "flagged": Count("pk", filter=~Q(flags={})),
        }
        cash = {"cash": Sum("cash_collected", filter=DELIVERED)}
        on_duty = Sum(
            ExpressionWrapper(
                Coalesce(F("ended_at"), Now()) - F("started_at"), output_field=DurationField()
            )
        )

        by_day = {
            r["day"]: r
            for r in closed.order_by().annotate(day=TruncDate("closed_at")).values("day").annotate(**counts)
        }
        days = []
        for i in range((last - first).days + 1):
            day = first + timedelta(days=i)
            r = by_day.get(day, {})
            days.append(
                {"day": day, "delivered": r.get("delivered", 0), "failed": r.get("failed", 0)}
            )

        drivers = {
            u.pk: {
                "id": u.pk, "name": u.name, "delivered": 0, "failed": 0, "flagged": 0, "cash": "0.00",
                "distance_m": 0, "minutes": 0, "is_active": u.is_active,
            }
            for u in company.users.filter(role=User.Role.DRIVER).order_by("name")
        }
        for r in closed.order_by().values("driver").annotate(**counts, **cash):
            if r["driver"] in drivers:
                drivers[r["driver"]].update(
                    delivered=r["delivered"], failed=r["failed"], flagged=r["flagged"], cash=f"{r['cash'] or 0:.2f}"
                )
        for r in trips.order_by().values("driver").annotate(m=Sum("distance_m"), t=on_duty):
            if r["driver"] in drivers:
                drivers[r["driver"]].update(
                    distance_m=r["m"] or 0, minutes=int(r["t"].total_seconds() // 60) if r["t"] else 0
                )
        total = closed.aggregate(**counts, **cash)
        return Response(
            {
                "from": first, "to": last,
                "totals": {
                    "delivered": total["delivered"], "failed": total["failed"],
                    "cash": f"{total['cash'] or 0:.2f}",
                    "distance_m": trips.aggregate(m=Sum("distance_m"))["m"] or 0,
                },
                "days": days,
                "drivers": [
                    d for d in drivers.values()
                    if d["is_active"] or d["delivered"] or d["failed"] or d["distance_m"]
                ],
            }
        )


def csv_safe(value):
    """Stop spreadsheets from running customer-typed text as a formula."""
    text = "" if value is None else str(value)
    return f"'{text}" if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


class ReportCsvView(APIView):
    permission_classes = [IsDispatcher]

    @extend_schema(parameters=RANGE_PARAMS, responses={(200, "text/csv"): OpenApiTypes.STR})
    def get(self, request):
        sign = regions.of(request.user.company).sign.strip()
        first, last, start, end = report_range(request)
        rows = Delivery.objects.filter(
            company=request.user.company, created_at__lt=end
        ).filter(Q(closed_at__gte=start, closed_at__lt=end) | Q(created_at__gte=start)).select_related("driver")
        response = HttpResponse(content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="deliveries_{first}_{last}.csv"'
        response.write("\ufeff")  # lets Excel read Nepali text
        out = csv.writer(response)
        out.writerow(
            ["Number", "Status", "Customer", "Phone", "Address", "Driver", f"Cash on delivery ({sign})",
             f"Cash received ({sign})", "Cash note", "Created", "Closed", "To look at"]
        )

        def local(at):
            return timezone.localtime(at).strftime("%Y-%m-%d %H:%M") if at else ""

        for d in rows.iterator():
            out.writerow(
                map(csv_safe, [
                    d.pk, d.status, d.customer_name, d.customer_phone, d.address,
                    d.driver.name if d.driver else "", d.cod_amount,
                    d.cash_collected, d.cash_note, local(d.created_at), local(d.closed_at), ", ".join(d.flags),
                ])
            )
        return response


# --- Customer's tracking link ----------------------------------------------


def public_state(delivery):
    """Only what the customer needs. The driver shows on the map only while on the way."""
    state = {
        "number": delivery.pk, "status": delivery.status, "company": delivery.company.name,
        "company_phone": delivery.company.phone, "scheduled_for": delivery.scheduled_for, "rating": delivery.rating,
        "driver": None, "driver_photo": "", "vehicle": None, "position": None, "destination": None, "eta_minutes": None,
        "closed_at": delivery.closed_at, "country": delivery.company.country, "time_zone": str(regions.zone(delivery.company)), "path": None,
        "money": {"sign": regions.of(delivery.company).sign, "lakh": regions.of(delivery.company).lakh},
        "home": [float(x) for x in regions.of(delivery.company).box.split(",")],
        # The customer sees what the driver wrote down, so a wrong amount comes to light.
        "paid": f"{delivery.cash_collected:.2f}" if delivery.status == Delivery.Status.DELIVERED and delivery.cash_collected else None,
        "code": trust.door_code(delivery) if delivery.company.delivery_code and delivery.status in Delivery.OPEN else None,
        "not_received": "not_received" in delivery.flags,
        "to_pay": f"{delivery.cod_amount:.2f}" if delivery.status in Delivery.OPEN and delivery.cod_amount else None,
    }
    if delivery.status == Delivery.Status.ON_THE_WAY and delivery.driver:
        state["driver"] = delivery.driver.name
        state["driver_photo"] = f"/api/photo/{delivery.driver.photo}/" if delivery.driver.photo else ""
        trip = Trip.objects.filter(driver=delivery.driver, ended_at=None).select_related("vehicle").first()
        if trip and trip.vehicle:
            state["vehicle"] = {"kind": trip.vehicle.kind, "plate": trip.vehicle.plate}
        if delivery.lat is not None:
            state["destination"] = [delivery.lat, delivery.lng]
        point = (
            LocationPoint.objects.filter(trip__driver=delivery.driver, trip__ended_at=None)
            .order_by("-recorded_at").first()
        )
        if point:
            state["position"] = {"lat": point.lat, "lng": point.lng, "at": point.recorded_at}
            if delivery.lat is not None:
                from .roads import way

                found = way((point.lat, point.lng), (delivery.lat, delivery.lng), trip.vehicle.kind if trip and trip.vehicle else None)
                state["path"] = found["path"] if found["roads"] else None
        state["eta_minutes"] = ml.predict_eta(delivery)
    return state


class PublicTrackView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "public"

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, token):
        delivery = get_object_or_404(
            Delivery.objects.select_related("company", "driver"), tracking_token=token
        )
        return Response(public_state(delivery))


class RateView(APIView):
    """The customer's stars, once, after the parcel has arrived."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = "public"

    @extend_schema(
        request=inline_serializer("Rating", {"stars": serializers.IntegerField(), "comment": serializers.CharField()}),
        responses={204: None},
    )
    def post(self, request, token):
        stars = serializers.IntegerField(min_value=1, max_value=5).run_validation(request.data.get("stars"))
        comment = serializers.CharField(max_length=500, allow_blank=True).run_validation(request.data.get("comment", ""))
        saved = Delivery.objects.filter(
            tracking_token=token, status=Delivery.Status.DELIVERED, rating=None
        ).update(rating=stars, rating_comment=comment)
        if not saved:
            raise ValidationError({"stars": ["This delivery cannot be rated."]})
        return Response(status=204)


def web_app(request, path=""):
    """The browser version of the app, when it has been built into this server."""
    page = settings.WEB_APP / "index.html"
    if not page.is_file():
        if path:
            raise Http404
        return redirect("/api/docs/")
    response = HttpResponse(page.read_bytes(), content_type="text/html; charset=utf-8")
    response["Cache-Control"] = "no-cache"
    response["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


def track_page(request, token):
    get_object_or_404(Delivery, tracking_token=token)
    response = render(request, "core/track.html", {
        "token": token, "map": {"light": settings.MAP_STYLE, "dark": settings.MAP_STYLE_DARK, "tiles": settings.MAP_TILE_URL},
    })
    response["Referrer-Policy"] = "strict-origin-when-cross-origin"  # map tiles need the origin
    response["X-Robots-Tag"] = "noindex"
    return response


def healthz(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    from .jobs import state

    return JsonResponse({"ok": True, "jobs": state()})
