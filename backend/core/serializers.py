import base64
import binascii

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers

from . import ml
from .models import (
    LAT, LNG, CashHandover, Company, Delivery, DeliveryEvent, LocationPoint, Notification, Proof, Trip, User, Vehicle,
)
from .notify import render


def check_password(password, **who):
    try:
        validate_password(password, User(**who))
    except DjangoValidationError as e:
        raise serializers.ValidationError({"password": e.messages})


class EmailMixin(serializers.Serializer):
    email = serializers.EmailField(allow_null=True, allow_blank=True, required=False)

    def validate_email(self, email):
        email = (email or "").strip().lower() or None
        others = User.objects.exclude(pk=self.instance.pk) if self.instance else User.objects.all()
        if email and others.filter(email=email).exists():
            raise serializers.ValidationError("This email is already used.")
        return email


class UserSerializer(EmailMixin, serializers.ModelSerializer):
    company_name = serializers.CharField(source="company.name", read_only=True, default="")
    company_phone = serializers.CharField(source="company.phone", read_only=True, default="")

    must_verify = serializers.BooleanField(source="company.require_verification", read_only=True, default=False)
    photo = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "name", "phone", "email", "role", "language", "company_name", "company_phone", "identity", "must_verify", "about", "photo"]
        read_only_fields = ["phone", "role", "identity"]

    def get_photo(self, user) -> str:
        return f"/api/photo/{user.photo}/" if user.photo else ""


class RegisterSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(max_length=120)
    password = serializers.CharField(write_only=True, max_length=128)

    class Meta:
        model = User
        fields = ["company_name", "name", "phone", "password", "language"]

    def validate(self, data):
        check_password(data["password"], phone=data["phone"], name=data["name"])
        return data

    @transaction.atomic
    def create(self, data):
        company = Company.objects.create(name=data.pop("company_name"))
        return User.objects.create_user(company=company, role=User.Role.DISPATCHER, **data)


class DriverSerializer(EmailMixin, serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=False, max_length=128)

    class Meta:
        model = User
        fields = ["id", "name", "phone", "email", "password", "language", "is_active", "identity", "licence_expires"]
        read_only_fields = ["identity", "licence_expires"]

    def validate(self, data):
        if not self.instance and not data.get("password"):
            raise serializers.ValidationError({"password": ["This field is required."]})
        if data.get("password"):
            check_password(
                data["password"],
                phone=data.get("phone") or self.instance.phone,
                name=data.get("name") or self.instance.name,
            )
        return data

    def create(self, data):
        return User.objects.create_user(role=User.Role.DRIVER, **data)

    def update(self, user, data):
        password = data.pop("password", None)
        if password:
            user.set_password(password)
        return super().update(user, data)


class VehicleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Vehicle
        fields = ["id", "plate", "kind", "active"]

    def validate_plate(self, plate):
        plate = " ".join(plate.split())
        clash = Vehicle.objects.filter(
            company=self.context["request"].user.company, plate__iexact=plate
        )
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("This vehicle is already added.")
        return plate


class EventSerializer(serializers.ModelSerializer):
    actor_name = serializers.CharField(source="actor.name", default="")

    class Meta:
        model = DeliveryEvent
        fields = ["id", "status", "note", "occurred_at", "actor_name"]


class DeliverySerializer(serializers.ModelSerializer):
    driver_name = serializers.CharField(source="driver.name", read_only=True, default=None)
    tracking_url = serializers.SerializerMethodField()

    class Meta:
        model = Delivery
        fields = [
            "id", "status", "driver", "driver_name", "customer_name", "customer_phone",
            "address", "lat", "lng", "notes", "cod_amount", "created_at", "closed_at",
            "tracking_url", "urgent", "scheduled_for", "recipient_name", "rating", "rating_comment",
        ]
        read_only_fields = ["status", "closed_at", "recipient_name", "rating", "rating_comment"]

    def get_tracking_url(self, d) -> str:
        return self.context["request"].build_absolute_uri(f"/track/{d.tracking_token}/")

    def validate_driver(self, driver):
        me = self.context["request"].user
        if driver and (
            driver.company_id != me.company_id
            or driver.role != User.Role.DRIVER
            or not driver.is_active
        ):
            raise serializers.ValidationError("Choose one of your active drivers.")
        return driver

    def validate(self, data):
        if self.instance and "driver" in data:
            raise serializers.ValidationError({"driver": ["Use the assign action."]})
        if ("lat" in data or "lng" in data) and (
            (data.get("lat") is None) != (data.get("lng") is None)
        ):
            raise serializers.ValidationError({"lat": ["Send both lat and lng, or neither."]})
        return data


class DeliveryDetailSerializer(DeliverySerializer):
    events = EventSerializer(many=True, read_only=True)
    eta_minutes = serializers.SerializerMethodField()
    risk = serializers.SerializerMethodField()
    has_photo = serializers.SerializerMethodField()

    class Meta(DeliverySerializer.Meta):
        fields = [*DeliverySerializer.Meta.fields, "events", "eta_minutes", "risk", "has_photo"]

    def _for_dispatcher(self):
        return self.context["request"].user.role == User.Role.DISPATCHER

    def get_has_photo(self, d) -> bool:
        return Proof.objects.filter(delivery=d).exists()

    def get_eta_minutes(self, d) -> int | None:
        return ml.predict_eta(d) if self._for_dispatcher() else None

    def get_risk(self, d) -> dict | None:
        return ml.predict_risk(d) if self._for_dispatcher() else None


class TripSerializer(serializers.ModelSerializer):
    driver_name = serializers.CharField(source="driver.name")
    plate = serializers.CharField(source="vehicle.plate", default="")

    class Meta:
        model = Trip
        fields = ["id", "driver", "driver_name", "plate", "started_at", "ended_at", "distance_m"]


class NotificationSerializer(serializers.ModelSerializer):
    title = serializers.SerializerMethodField()
    body = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = ["id", "kind", "delivery", "title", "body", "created_at", "read_at"]

    def get_title(self, n) -> str:
        return render(n, self.context["request"].user.language)[0]

    def get_body(self, n) -> str:
        return render(n, self.context["request"].user.language)[1]


class PointSerializer(serializers.ModelSerializer):
    class Meta:
        model = LocationPoint
        fields = ["recorded_at", "lat", "lng", "accuracy", "speed"]
        extra_kwargs = {"lat": {"validators": LAT}, "lng": {"validators": LNG}}


# --- Offline sync: one serializer per kind of operation ---------------------


class TripStartOp(serializers.Serializer):
    trip = serializers.UUIDField()
    vehicle = serializers.IntegerField()


class TripEndOp(serializers.Serializer):
    trip = serializers.UUIDField()


class PointOp(PointSerializer):
    trip = serializers.UUIDField()

    class Meta(PointSerializer.Meta):
        fields = [*PointSerializer.Meta.fields, "trip"]
        validators = []  # a repeated point is a harmless retry, not an error


class StatusOp(serializers.Serializer):
    delivery = serializers.IntegerField()
    status = serializers.ChoiceField(
        [Delivery.Status.ON_THE_WAY, Delivery.Status.DELIVERED, Delivery.Status.FAILED]
    )
    note = serializers.CharField(max_length=255, allow_blank=True, default="")
    recipient = serializers.CharField(max_length=120, allow_blank=True, default="")
    lat = serializers.FloatField(min_value=-90, max_value=90, allow_null=True, default=None)
    lng = serializers.FloatField(min_value=-180, max_value=180, allow_null=True, default=None)


def jpeg(text):
    """Bytes of a base64 JPEG."""
    try:
        data = base64.b64decode(text, validate=True)
    except (binascii.Error, ValueError):
        raise serializers.ValidationError("Not base64.")
    if not data.startswith(b"\xff\xd8\xff"):
        raise serializers.ValidationError("Not a JPEG.")
    return data


class ProofOp(serializers.Serializer):
    delivery = serializers.IntegerField()
    photo = serializers.CharField(max_length=900_000)

    def validate_photo(self, text):
        return jpeg(text)


class SyncOp(serializers.Serializer):
    id = serializers.UUIDField()
    type = serializers.ChoiceField(["trip_start", "trip_end", "point", "status", "proof"])
    at = serializers.DateTimeField()
    data = serializers.DictField()


class SyncSerializer(serializers.Serializer):
    ops = serializers.ListField(child=serializers.DictField(), max_length=500)


# --- Account, cash and import ------------------------------------------------


class CompanySerializer(serializers.ModelSerializer):
    class Meta:
        model = Company
        fields = ["name", "phone", "require_verification"]


class HandoverSerializer(serializers.ModelSerializer):
    driver_name = serializers.CharField(source="driver.name", read_only=True)
    received_by_name = serializers.CharField(source="received_by.name", read_only=True, default="")

    class Meta:
        model = CashHandover
        fields = ["id", "driver", "driver_name", "amount", "note", "received_by_name", "created_at"]
        read_only_fields = ["created_at"]
