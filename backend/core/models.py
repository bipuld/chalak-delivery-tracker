import secrets
import uuid
from decimal import Decimal

from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models
from django.db.models import Q
from django.utils import timezone

from .regions import REGIONS


def known_country(code):
    if code not in REGIONS:
        raise ValidationError("Unknown country.")


phone_validator = RegexValidator(r"^\+?\d{7,15}$", "Enter a valid phone number, digits only.")
LAT = [MinValueValidator(-90), MaxValueValidator(90)]
LNG = [MinValueValidator(-180), MaxValueValidator(180)]


def tracking_token():
    return secrets.token_urlsafe(16)


class Company(models.Model):
    """One business. Every other record belongs to exactly one company."""

    name = models.CharField(max_length=120)
    # Shown to customers on the tracking page.
    phone = models.CharField(max_length=16, blank=True, validators=[phone_validator])
    # Drivers may only use the system once the office has checked who they are.
    require_verification = models.BooleanField(default=False)
    # The customer has a code, and the driver needs it to finish a delivery.
    delivery_code = models.BooleanField(default=False)
    # Decide money, miles or kilometres, and where places are searched.
    country = models.CharField(max_length=2, default="NP", validators=[known_country])
    time_zone = models.CharField(max_length=40, blank=True, help_text="Empty: the usual one of the country.")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name_plural = "companies"

    def __str__(self):
        return self.name


def cleared(company):
    """For lists of drivers: those who may work."""
    from . import mail

    return (Q(identity="verified") if company.require_verification else Q()) & (Q(email_verified=True) if mail.works() else Q())


class UserManager(BaseUserManager):
    def create_user(self, phone, password=None, **extra):
        user = self.model(phone=phone, **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, phone, password=None, **extra):
        return self.create_user(phone, password, is_staff=True, is_superuser=True, **extra)


class User(AbstractUser):
    class Role(models.TextChoices):
        DISPATCHER = "dispatcher"
        DRIVER = "driver"

    class Language(models.TextChoices):
        ENGLISH = "en"
        NEPALI = "ne"
        SPANISH = "es"

    class Identity(models.TextChoices):
        NONE = "none"
        PENDING = "pending"
        VERIFIED = "verified"
        REJECTED = "rejected"

    username = first_name = last_name = None
    # A second way to sign in, if the person has one. The phone number stays the account.
    email = models.EmailField(null=True, blank=True, unique=True)
    # Only a proven address can reset the password.
    email_verified = models.BooleanField(default=False)
    phone = models.CharField(max_length=16, unique=True, validators=[phone_validator])
    name = models.CharField(max_length=120)
    role = models.CharField(max_length=12, choices=Role, default=Role.DISPATCHER)
    language = models.CharField(max_length=2, choices=Language, default=Language.ENGLISH)
    identity = models.CharField(max_length=8, choices=Identity, default=Identity.NONE)
    class IdType(models.TextChoices):
        CITIZENSHIP = "citizenship"
        NATIONAL_ID = "national_id", "National ID card"
        PASSPORT = "passport"
        STATE_ID = "state_id", "State ID"

    id_type = models.CharField("kind of ID", max_length=12, choices=IdType, default=IdType.CITIZENSHIP)
    identity_note = models.CharField(max_length=255, blank=True)
    identity_checked_at = models.DateTimeField(null=True, blank=True)
    identity_checked_by = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    last_seen = models.DateTimeField(null=True, editable=False)
    # A driver is signed in on one device at a time, so nobody lends an account to someone else.
    session = models.CharField(max_length=32, blank=True, editable=False)
    # Codes from an authenticator app, to reset a forgotten password without SMS.
    totp_secret = models.CharField(max_length=32, blank=True, editable=False)
    totp_on = models.BooleanField("authenticator app", default=False)
    totp_last = models.BigIntegerField(default=0, editable=False)  # a code works once
    licence_expires = models.DateField(null=True, blank=True)
    # Groups of notifications that only go to the list, without a sound or a pop-up. See core/notify.py.
    muted = models.JSONField(default=list, blank=True)
    about = models.CharField(max_length=160, blank=True)
    # The hard-to-guess part of the photo's address. A new photo has a new one, so no app shows an old copy.
    photo = models.CharField(max_length=32, blank=True, editable=False, db_index=True)
    company = models.ForeignKey(
        Company, on_delete=models.CASCADE, related_name="users", null=True, blank=True
    )

    USERNAME_FIELD = "phone"
    REQUIRED_FIELDS = ["name"]
    objects = UserManager()

    def __str__(self):
        return f"{self.name} ({self.phone})"

    def clean(self):
        self.email = (self.email or "").strip().lower() or None

    def save(self, *args, **kwargs):
        self.email = (self.email or "").strip().lower() or None
        super().save(*args, **kwargs)

    @property
    def needs_email(self):
        """Everyone of a company proves an email address, once email is known to work on this server."""
        from . import mail

        return bool(self.company_id and not self.email_verified and mail.works())

    @property
    def locked(self):
        """A driver who has not proven the email address, or whose identity the office has not confirmed where the company asks for it.

        Someone who is on duty is not cut off in the middle of the road.
        """
        if self.role != self.Role.DRIVER or not self.company:
            return False
        if not self.needs_email and (self.identity == self.Identity.VERIFIED or not self.company.require_verification):
            return False
        return not self.trips.filter(ended_at=None).exists()

    def get_full_name(self):
        return self.name

    get_short_name = get_full_name


class ProfilePhoto(models.Model):
    """A square JPEG. Kept in the database, so any host works without file storage."""

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile_photo")
    data = models.BinaryField()


class Vehicle(models.Model):
    class Kind(models.TextChoices):
        BIKE = "bike"
        SCOOTER = "scooter"
        CYCLE = "cycle", "Bicycle"
        CAR = "car"
        AUTO = "auto", "Auto rickshaw"
        VAN = "van"
        PICKUP = "pickup"
        TRUCK = "truck"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="vehicles")
    plate = models.CharField(max_length=32)
    kind = models.CharField(max_length=8, choices=Kind, default=Kind.BIKE)
    active = models.BooleanField(default=True)

    class Meta:
        ordering = ["plate"]
        constraints = [
            models.UniqueConstraint(fields=["company", "plate"], name="unique_plate_per_company")
        ]

    def __str__(self):
        return self.plate


class Delivery(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending"  # no driver yet
        ASSIGNED = "assigned"
        ON_THE_WAY = "on_the_way"
        DELIVERED = "delivered"
        FAILED = "failed"
        CANCELLED = "cancelled"

    OPEN = (Status.PENDING, Status.ASSIGNED, Status.ON_THE_WAY)

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="deliveries")
    driver = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True, related_name="deliveries"
    )
    status = models.CharField(max_length=10, choices=Status, default=Status.PENDING)
    # The number of the order in the shop or system it came from.
    reference = models.CharField(max_length=80, blank=True)
    customer_name = models.CharField(max_length=120)
    customer_phone = models.CharField(max_length=16, validators=[phone_validator])
    address = models.CharField(max_length=255)
    lat = models.FloatField(null=True, blank=True, validators=LAT)
    lng = models.FloatField(null=True, blank=True, validators=LNG)
    notes = models.TextField(blank=True, max_length=1000)
    # Cash the driver must collect at the door.
    cod_amount = models.DecimalField(
        max_digits=10, decimal_places=2, default=0, validators=[MinValueValidator(0)]
    )
    # What the customer really paid, as the driver recorded it at the door.
    cash_collected = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    cash_note = models.CharField(max_length=255, blank=True)
    urgent = models.BooleanField(default=False)
    scheduled_for = models.DateField(null=True, blank=True)
    recipient_name = models.CharField(max_length=120, blank=True)  # who took the parcel
    rating = models.PositiveSmallIntegerField(
        null=True, blank=True, validators=[MinValueValidator(1), MaxValueValidator(5)]
    )
    rating_comment = models.CharField(max_length=500, blank=True)
    tracking_token = models.CharField(
        max_length=32, unique=True, default=tracking_token, editable=False
    )
    created_at = models.DateTimeField(default=timezone.now, editable=False)
    closed_at = models.DateTimeField(null=True, blank=True)
    # What does not fit together, for the office to look at. See core/trust.py.
    flags = models.JSONField(default=dict, blank=True, editable=False)
    checked_at = models.DateTimeField(null=True, editable=False)
    checked_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, editable=False, related_name="+")
    code_tries = models.PositiveSmallIntegerField(default=0, editable=False)

    class Meta:
        ordering = ["-created_at", "-id"]
        verbose_name_plural = "deliveries"
        constraints = [
            models.UniqueConstraint(fields=["company", "reference"], condition=~models.Q(reference=""), name="unique_reference_per_company")
        ]
        indexes = [
            models.Index(fields=["company", "status"]),
            models.Index(fields=["driver", "status"]),
            models.Index(fields=["company", "closed_at"]),
        ]

    def __str__(self):
        return f"#{self.pk} {self.customer_name}"


class DeliveryEvent(models.Model):
    """History of a delivery. `op_id` comes from the phone, so a retry is recognised."""

    op_id = models.UUIDField(unique=True, default=uuid.uuid4)
    delivery = models.ForeignKey(Delivery, on_delete=models.CASCADE, related_name="events")
    actor = models.ForeignKey(User, on_delete=models.SET_NULL, null=True)
    status = models.CharField(max_length=10, choices=Delivery.Status)
    note = models.CharField(max_length=255, blank=True)
    lat = models.FloatField(null=True, blank=True)
    lng = models.FloatField(null=True, blank=True)
    occurred_at = models.DateTimeField()
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["occurred_at", "id"]


class Proof(models.Model):
    """A photo from the door. Kept in the database, so any host works without file storage."""

    delivery = models.OneToOneField(Delivery, on_delete=models.CASCADE, related_name="proof")
    photo = models.BinaryField()  # JPEG, made small on the phone
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Photo for #{self.delivery_id}"


class CashHandover(models.Model):
    """Cash a driver gives to the office. It counts only once the office has confirmed it."""

    class Status(models.TextChoices):
        WAITING = "waiting"
        CONFIRMED = "confirmed"
        REJECTED = "rejected"
        WITHDRAWN = "withdrawn"
        VOID = "void"

    op_id = models.UUIDField(unique=True, default=uuid.uuid4, editable=False)
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="handovers")
    driver = models.ForeignKey(User, on_delete=models.PROTECT, related_name="handovers")
    amount = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    declared = models.DecimalField(max_digits=10, decimal_places=2, null=True)  # what the driver said, if the office counted less
    status = models.CharField(max_length=9, choices=Status, default=Status.CONFIRMED)
    note = models.CharField(max_length=255, blank=True)
    reason = models.CharField(max_length=255, blank=True)  # why it was refused, changed or taken back
    objection = models.CharField(max_length=255, blank=True)  # the driver says this is not right
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name="+")
    received_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    answered_at = models.DateTimeField(null=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.driver.name}: {self.amount}"


class CashEntry(models.Model):
    """One line of a driver's cash. Lines are added, never changed: a mistake gets a line that puts it right."""

    class Kind(models.TextChoices):
        COLLECTED = "collected"
        HANDED_OVER = "handed_over"
        CORRECTION = "correction"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="cash_entries")
    driver = models.ForeignKey(User, on_delete=models.PROTECT, related_name="cash_entries")
    kind = models.CharField(max_length=11, choices=Kind)
    amount = models.DecimalField(max_digits=10, decimal_places=2)  # plus: the driver holds more; minus: less
    delivery = models.ForeignKey(Delivery, on_delete=models.SET_NULL, null=True, related_name="+")
    handover = models.ForeignKey(CashHandover, on_delete=models.PROTECT, null=True, related_name="entries")
    actor = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name="+")
    note = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-id"]
        verbose_name_plural = "cash entries"
        indexes = [models.Index(fields=["driver", "-id"])]
        constraints = [
            models.UniqueConstraint(fields=["delivery"], name="one_collection_per_delivery"),
        ]

    def __str__(self):
        return f"{self.driver.name}: {self.amount}"


class ResetCode(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="reset_codes")
    code_hash = models.CharField(max_length=128)
    tries = models.PositiveSmallIntegerField(default=0)
    used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class Trip(models.Model):
    """One stretch of duty. Location is only ever recorded inside a trip."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4)  # made on the phone
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="trips")
    driver = models.ForeignKey(User, on_delete=models.CASCADE, related_name="trips")
    vehicle = models.ForeignKey(Vehicle, on_delete=models.SET_NULL, null=True, related_name="trips")
    started_at = models.DateTimeField()
    ended_at = models.DateTimeField(null=True, blank=True)
    distance_m = models.PositiveIntegerField(default=0)
    moved_at = models.DateTimeField(null=True, editable=False)  # when the office was told that the wheels turn
    fake_gps = models.BooleanField(default=False, editable=False)  # an app on the phone made positions up

    def __str__(self):
        return f"{self.driver.name}, {timezone.localtime(self.started_at):%d %b %H:%M}"

    class Meta:
        ordering = ["-started_at"]
        indexes = [models.Index(fields=["company", "started_at"])]
        constraints = [
            models.UniqueConstraint(
                fields=["driver"], condition=Q(ended_at__isnull=True), name="one_open_trip_per_driver"
            )
        ]


class LocationPoint(models.Model):
    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name="points")
    recorded_at = models.DateTimeField()
    lat = models.FloatField()
    lng = models.FloatField()
    accuracy = models.FloatField(null=True)
    speed = models.FloatField(null=True)  # metres per second

    class Meta:
        ordering = ["recorded_at"]
        constraints = [
            models.UniqueConstraint(fields=["trip", "recorded_at"], name="unique_point_time")
        ]


class Notification(models.Model):
    class Kind(models.TextChoices):
        ORDERED = "ordered"
        ASSIGNED = "assigned"
        UNASSIGNED = "unassigned"
        CANCELLED = "cancelled"
        DELIVERED = "delivered"
        FAILED = "failed"
        MISSED_CALL = "missed_call"
        IDENTITY_NEW = "identity_new"
        IDENTITY_OK = "identity_ok"
        IDENTITY_NO = "identity_no"
        RESET_ASK = "reset_ask"
        CASH_GIVEN = "cash_given"
        CASH_GOT = "cash_got"
        CASH_OK = "cash_ok"
        CASH_DIFF = "cash_diff"
        CASH_NO = "cash_no"
        CASH_VOID = "cash_void"
        CASH_WRONG = "cash_wrong"
        CASH_SETTLED = "cash_settled"
        CASH_SHORT = "cash_short"
        DUTY_ON = "duty_on"
        SET_OFF = "set_off"
        DRIVING = "driving"
        CHECK = "check"
        FAKE_GPS = "fake_gps"
        NEW_DEVICE = "new_device"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="notifications")
    kind = models.CharField(max_length=12, choices=Kind)
    delivery = models.ForeignKey(Delivery, on_delete=models.CASCADE, null=True)
    params = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["user", "read_at"])]


class Room(models.Model):
    """A conversation. Everyone in a company can reach everyone else:

    office: one driver and every dispatcher; direct: two people with the same
    role; team: all staff of the company.
    """

    class Kind(models.TextChoices):
        OFFICE = "office"
        DIRECT = "direct"
        TEAM = "team"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="rooms")
    kind = models.CharField(max_length=6, choices=Kind)
    driver = models.ForeignKey(User, on_delete=models.CASCADE, null=True, related_name="+")  # office
    a = models.ForeignKey(User, on_delete=models.CASCADE, null=True, related_name="+")  # direct, the lower id
    b = models.ForeignKey(User, on_delete=models.CASCADE, null=True, related_name="+")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["driver"], name="one_office_room"),
            models.UniqueConstraint(fields=["a", "b"], name="one_direct_room"),
            models.UniqueConstraint(fields=["company"], condition=models.Q(kind="team"), name="one_team_room"),
        ]


class Message(models.Model):
    id = models.BigAutoField(primary_key=True)
    client_id = models.UUIDField(unique=True, default=uuid.uuid4)  # a retry is not a second message
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name="+")
    text = models.TextField(max_length=2000, blank=True)  # empty only beside a photo, video or file
    media = models.CharField(max_length=5, choices=[("photo", "Photo"), ("video", "Video"), ("file", "File")], blank=True)
    media_name = models.CharField(max_length=150, blank=True)
    media_size = models.PositiveIntegerField(default=0)
    media_width = models.PositiveIntegerField(default=0)
    media_height = models.PositiveIntegerField(default=0)
    media_seconds = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        indexes = [models.Index(fields=["room", "-id"])]


class Attachment(models.Model):
    """The photo, video or file of a message. Kept in the database, so any host works without file storage."""

    message = models.OneToOneField(Message, on_delete=models.CASCADE, related_name="attachment")
    content_type = models.CharField(max_length=60)
    size = models.PositiveIntegerField()
    data = models.BinaryField()


class Reaction(models.Model):
    """One sign from one person, for a message or for someone's profile photo."""

    SIGNS = ("❤️", "😂", "😮", "😢", "👍", "🙏")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    message = models.ForeignKey(Message, on_delete=models.CASCADE, null=True, related_name="reactions")
    person = models.ForeignKey(User, on_delete=models.CASCADE, null=True, related_name="photo_reactions")
    sign = models.CharField(max_length=8)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(fields=["user", "message"], name="one_reaction_per_message"),
            models.UniqueConstraint(fields=["user", "person"], name="one_reaction_per_photo"),
        ]


class Mark(models.Model):
    """How far one person has received and read a conversation."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="marks")
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="marks")
    got_id = models.BigIntegerField(default=0)
    read_id = models.BigIntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "room"], name="one_mark")]


class Call(models.Model):
    """A voice or video call, between two people or for all staff. Only its times are kept, never sound or picture."""

    class State(models.TextChoices):
        RINGING = "ringing"
        ACTIVE = "active"
        ENDED = "ended"
        DECLINED = "declined"
        MISSED = "missed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="calls")
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="calls")
    caller = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    answered_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    video = models.BooleanField(default=False)
    state = models.CharField(max_length=8, choices=State, default=State.RINGING)
    created_at = models.DateTimeField(auto_now_add=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class CallMember(models.Model):
    """Who is, or was, in a group call."""

    call = models.ForeignKey(Call, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    joined_at = models.DateTimeField()
    left_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["call", "user"], name="once_in_a_call")]


class IdentityDocument(models.Model):
    """Photos for the identity check. Only the driver and their own office can open them."""

    class Kind(models.TextChoices):
        LICENCE = "licence"
        ID_CARD = "id_card", "ID, front"
        ID_BACK = "id_back", "ID, back"
        SELFIE = "selfie"
        VEHICLE = "vehicle"

    @classmethod
    def required(cls, user):
        """A passport has one page to check, the others have a front and a back."""
        K = cls.Kind
        return [K.SELFIE, K.LICENCE, K.ID_CARD, *([] if user.id_type == User.IdType.PASSPORT else [K.ID_BACK])]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="documents")
    kind = models.CharField(max_length=8, choices=Kind)
    photo = models.BinaryField()
    created_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "kind"], name="one_document_per_kind")]


class PredictionModel(models.Model):
    """What was learned from one company's deliveries. Companies never share data."""

    class Kind(models.TextChoices):
        ETA = "eta"
        RISK = "risk"

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="models")
    kind = models.CharField(max_length=4, choices=Kind)
    params = models.JSONField()
    metrics = models.JSONField()
    trained_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["company", "kind"], name="one_model_per_kind")
        ]


class PushDevice(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="devices")
    token = models.CharField(max_length=200, unique=True)
    updated_at = models.DateTimeField(auto_now=True)
    # What this phone plays and vibrates for each kind of news, as the phone itself named it.
    # channels: Android channel names ({"call": "ringing-ring-buzz", ...}); sounds: file names, or None for silence.
    channels = models.JSONField(default=dict, blank=True, editable=False)
    sounds = models.JSONField(default=dict, blank=True, editable=False)


class WebDevice(models.Model):
    """A browser that wants notifications, also while Chalak is closed there."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="browsers")
    endpoint = models.CharField(max_length=600, unique=True)
    p256dh = models.CharField(max_length=120)
    auth = models.CharField(max_length=40)
    created_at = models.DateTimeField(auto_now_add=True)


# --- Email ------------------------------------------------------------------


class EmailCode(models.Model):
    email = models.EmailField(db_index=True)
    purpose = models.CharField(max_length=10)  # register or change
    user = models.ForeignKey(User, on_delete=models.CASCADE, null=True)
    code_hash = models.CharField(max_length=128)
    tries = models.PositiveSmallIntegerField(default=0)
    used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class Invitation(models.Model):
    """Someone who may join a company. The link in the email is kept only as a fingerprint."""

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="invitations")
    invited_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True)
    name = models.CharField(max_length=80)
    email = models.EmailField()
    phone = models.CharField(max_length=16, blank=True, validators=[phone_validator])
    role = models.CharField(max_length=10, choices=User.Role, default=User.Role.DRIVER)
    language = models.CharField(max_length=2, choices=User.Language, default=User.Language.ENGLISH)
    fingerprint = models.CharField(max_length=64, unique=True)
    sends = models.PositiveSmallIntegerField(default=0)
    sent_at = models.DateTimeField()
    delivered = models.BooleanField(default=False)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    accepted_at = models.DateTimeField(null=True)

    class Meta:
        ordering = ["-id"]
        constraints = [models.UniqueConstraint(fields=["company", "email"], condition=models.Q(accepted_at=None), name="one_waiting_invitation")]

    def __str__(self):
        return self.name


# --- Connections with other systems -----------------------------------------


class ApiKey(models.Model):
    """Lets a shop or another system send orders. Only a fingerprint of the key is kept."""

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="api_keys")
    name = models.CharField(max_length=60)
    start = models.CharField(max_length=16)  # the first letters, to recognise it in the list
    fingerprint = models.CharField(max_length=64, unique=True)
    created_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(null=True)

    class Meta:
        ordering = ["-id"]
        verbose_name = "API key"

    def __str__(self):
        return f"{self.name} ({self.start}...)"


class Webhook(models.Model):
    """An address that hears about every change of a delivery."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name="webhooks")
    url = models.URLField(max_length=300)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_at = models.DateTimeField(null=True)
    last_result = models.CharField(max_length=60, blank=True)
    failures = models.PositiveIntegerField(default=0)  # one after another

    class Meta:
        ordering = ["created_at"]

    def __str__(self):
        return self.url
