import base64
import binascii

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers

from . import mail, ml, trust
from .models import (
    LAT, LNG, Company, Delivery, DeliveryEvent, LocationPoint, Notification, Proof, Trip, User, Vehicle,
)
from .notify import CAN_MUTE, render
from .regions import REGIONS, clean_phone, known_zone


def check_password(password, **who):
    try:
        validate_password(password, User(**who))
    except DjangoValidationError as e:
        raise serializers.ValidationError({"password": e.messages})


class CleanPhones:
    """Accepts a number the way people write it."""

    def to_internal_value(self, data):
        who = getattr(self.context.get("request"), "user", None)
        country = data.get("country") or getattr(getattr(who, "company", None), "country", None) or settings.DEFAULT_COUNTRY
        given = {k: clean_phone(data[k], country if country in REGIONS else None) for k in ("phone", "customer_phone") if isinstance(data.get(k), str)}
        return super().to_internal_value({**{k: data[k] for k in data}, **given})


def check_zone(name):
    if name and not known_zone(name):
        raise serializers.ValidationError("Unknown time zone.")
    return name


class EmailMixin(serializers.Serializer):
    email = serializers.EmailField(allow_null=True, allow_blank=True, required=False)

    def validate_email(self, email):
        email = (email or "").strip().lower() or None
        if self.instance and email == self.instance.email:
            return email
        if isinstance(self, UserSerializer) and mail.ready():
            raise serializers.ValidationError("Confirm this address with the code from it.")
        if not email:
            raise serializers.ValidationError("This field is required.")
        others = User.objects.exclude(pk=self.instance.pk) if self.instance else User.objects.all()
        if email and others.filter(email=email).exists():
            raise serializers.ValidationError("This email is already used.")
        return email

    def update(self, user, data):
        """Written by hand, an address is not proven."""
        old, proven = user.email, user.email_verified
        if "email" in data and data["email"] != old:
            user.email_verified = False
            if proven and mail.ready():
                mail.later(old, "moved", user.language, name=user.name, who=mail.person(user))
        return super().update(user, data)


class UserSerializer(EmailMixin, serializers.ModelSerializer):
    company_name = serializers.CharField(source="company.name", read_only=True, default="")
    company_phone = serializers.CharField(source="company.phone", read_only=True, default="")

    country = serializers.CharField(source="company.country", read_only=True, default="NP")
    must_verify = serializers.BooleanField(source="company.require_verification", read_only=True, default=False)
    needs_email = serializers.BooleanField(read_only=True)
    ask_code = serializers.BooleanField(source="company.delivery_code", read_only=True, default=False)
    photo = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "name", "phone", "email", "role", "language", "company_name", "company_phone", "country", "identity", "must_verify", "about", "photo", "email_verified", "needs_email", "ask_code", "muted"]
        read_only_fields = ["phone", "role", "identity", "email_verified"]

    def get_photo(self, user) -> str:
        return f"/api/photo/{user.photo}/" if user.photo else ""

    def validate_muted(self, groups):
        if not isinstance(groups, list) or any(g not in CAN_MUTE for g in groups):
            raise serializers.ValidationError("Unknown group.")
        return sorted(set(groups))

    def validate_name(self, name):
        """The office checked the papers of this name, so it cannot become another one afterwards."""
        checked = self.instance and self.instance.role == User.Role.DRIVER and self.instance.identity in (User.Identity.PENDING, User.Identity.VERIFIED)
        if checked and name != self.instance.name:
            raise serializers.ValidationError("Only the office can change a checked name.")
        return name


class RegisterSerializer(CleanPhones, serializers.ModelSerializer):
    company_name = serializers.CharField(max_length=120)
    country = serializers.ChoiceField(choices=[(c, r.name) for c, r in REGIONS.items()], required=False)
    time_zone = serializers.CharField(max_length=40, required=False, allow_blank=True, validators=[check_zone])
    password = serializers.CharField(write_only=True, max_length=128)
    email = serializers.EmailField()
    email_code = serializers.CharField(required=False, allow_blank=True, write_only=True, max_length=10)

    class Meta:
        model = User
        fields = ["company_name", "name", "phone", "email", "email_code", "password", "language", "country", "time_zone"]

    def validate(self, data):
        email, code = data.pop("email", "").strip().lower(), data.pop("email_code", "")
        if mail.ready():  # everyone who opens a company proves an address
            data["proof"] = (email, code)
        elif User.objects.filter(email=email).exists():
            raise serializers.ValidationError({"email": ["This email is already used."]})
        else:
            data["email"] = email
        check_password(data["password"], phone=data["phone"], name=data["name"])
        return data

    def create(self, data):
        if "proof" in data:
            # Outside the transaction, so that a wrong try is counted.
            from . import invites

            invites.use_code(data["proof"][0], "register", data["proof"][1])
            if invites.owner_of(data["proof"][0]):
                raise serializers.ValidationError({"email_code": ["This code is wrong or too old."]})
        with transaction.atomic():
            return self.make(data)

    def make(self, data):
        from . import invites

        company = Company.objects.create(
            name=data.pop("company_name"), require_verification=True, country=data.pop("country", settings.DEFAULT_COUNTRY), time_zone=data.pop("time_zone", ""),
        )
        email, code = data.pop("proof", (None, None))
        user = User.objects.create_user(company=company, role=User.Role.DISPATCHER, **data)
        if email:
            invites.give_email(user, email)
        return user


class DriverSerializer(CleanPhones, EmailMixin, serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=False, max_length=128)

    class Meta:
        model = User
        fields = ["id", "name", "phone", "email", "password", "language", "is_active", "identity", "licence_expires", "email_verified"]
        read_only_fields = ["identity", "licence_expires", "email_verified"]

    def validate(self, data):
        if not self.instance:
            missing = {k: ["This field is required."] for k in ("email", "password") if not data.get(k)}
            if missing:
                raise serializers.ValidationError(missing)
        if self.instance and mail.ready():
            if data.get("password"):
                raise serializers.ValidationError({"password": ["Only the driver can change the password."]})
            if self.instance.email_verified and "email" in data and data["email"] != self.instance.email:
                raise serializers.ValidationError({"email": ["Only the driver can change a confirmed address."]})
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
            if user.email_verified and mail.ready():
                mail.later(user.email, "password", user.language, name=user.name, who=mail.person(user))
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


class DeliverySerializer(CleanPhones, serializers.ModelSerializer):
    driver_name = serializers.CharField(source="driver.name", read_only=True, default=None)
    tracking_url = serializers.SerializerMethodField()
    to_check = serializers.SerializerMethodField()

    class Meta:
        model = Delivery
        fields = [
            "id", "status", "driver", "driver_name", "customer_name", "customer_phone",
            "address", "lat", "lng", "notes", "cod_amount", "created_at", "closed_at", "reference",
            "tracking_url", "urgent", "scheduled_for", "recipient_name", "rating", "rating_comment",
            "cash_collected", "cash_note", "to_check",
        ]
        read_only_fields = ["status", "closed_at", "reference", "recipient_name", "rating", "rating_comment", "cash_collected", "cash_note"]

    def get_tracking_url(self, d) -> str:
        """Never for the driver: the customer's page shows the code for the door and takes the stars."""
        if self._is_driver():
            return ""
        return self.context["request"].build_absolute_uri(f"/track/{d.tracking_token}/")

    def _is_driver(self):
        return getattr(self.context["request"].user, "role", None) == User.Role.DRIVER

    def get_to_check(self, d) -> bool:
        return bool(d.flags) and d.checked_at is None and not self._is_driver()

    def validate_driver(self, driver):
        me = self.context["request"].user
        if driver and (
            driver.company_id != me.company_id
            or driver.role != User.Role.DRIVER
            or not driver.is_active
        ):
            raise serializers.ValidationError("Choose one of your active drivers.")
        if driver and driver.locked:
            raise serializers.ValidationError("This driver's email address or identity is not confirmed yet.")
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
    flags = serializers.SerializerMethodField()
    checked_by_name = serializers.SerializerMethodField()
    door_code = serializers.SerializerMethodField()

    class Meta(DeliverySerializer.Meta):
        fields = [*DeliverySerializer.Meta.fields, "events", "eta_minutes", "risk", "has_photo", "flags", "checked_by_name", "door_code"]

    def get_flags(self, d) -> dict:
        return d.flags if self._for_dispatcher() else {}

    def get_checked_by_name(self, d) -> str:
        return d.checked_by.name if self._for_dispatcher() and d.checked_by else ""

    def get_door_code(self, d) -> str:
        return trust.door_code(d) if self._for_dispatcher() and d.company.delivery_code and d.status in Delivery.OPEN else ""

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

    person = serializers.SerializerMethodField()
    vehicle = serializers.SerializerMethodField()

    class Meta:
        model = Notification
        fields = ["id", "kind", "delivery", "title", "body", "person", "vehicle", "created_at", "read_at"]

    def get_person(self, n) -> int | None:
        return n.params.get("person")

    def get_vehicle(self, n) -> str | None:
        return n.params.get("vehicle_kind")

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
    mocked = serializers.BooleanField(default=False)  # Android says so when another app makes positions up

    class Meta(PointSerializer.Meta):
        fields = [*PointSerializer.Meta.fields, "trip", "mocked"]
        validators = []  # a repeated point is a harmless retry, not an error


class StatusOp(serializers.Serializer):
    delivery = serializers.IntegerField()
    status = serializers.ChoiceField(
        [Delivery.Status.ON_THE_WAY, Delivery.Status.DELIVERED, Delivery.Status.FAILED]
    )
    note = serializers.CharField(max_length=255, allow_blank=True, default="")
    recipient = serializers.CharField(max_length=120, allow_blank=True, default="")
    # What was really paid at the door. Apps from before this was asked send nothing: then it is the full price.
    cash = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0, allow_null=True, default=None)
    cash_note = serializers.CharField(max_length=255, allow_blank=True, default="")
    code = serializers.CharField(max_length=10, allow_blank=True, default="")  # from the customer
    mocked = serializers.BooleanField(default=False)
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


class CompanySerializer(CleanPhones, serializers.ModelSerializer):
    class Meta:
        model = Company
        fields = ["name", "phone", "require_verification", "delivery_code", "country", "time_zone"]
        extra_kwargs = {"time_zone": {"validators": [check_zone]}}


