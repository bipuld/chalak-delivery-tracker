"""The control panel at /admin/. Staff here see every company, so give access sparingly."""
import base64
import csv
from datetime import timedelta

from django.contrib import admin, messages
from django.contrib.auth.admin import UserAdmin
from django.contrib.auth.models import Group
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse
from django.urls import reverse, reverse_lazy
from django.utils import timezone
from django.utils.html import format_html
from unfold.admin import ModelAdmin, TabularInline
from unfold.contrib.filters.admin import RangeDateTimeFilter
from unfold.decorators import display
from unfold.forms import AdminPasswordChangeForm, UserChangeForm, UserCreationForm

from . import services
from .models import (
    Call, CashEntry, CashHandover, Company, Delivery, DeliveryEvent, LocationPoint, Notification, PredictionModel, Proof,
    PushDevice, Trip, User, Vehicle,
)
from .views import csv_safe

S = Delivery.Status
STATUS_COLOURS = {
    S.PENDING: "warning", S.ASSIGNED: "info", S.ON_THE_WAY: "primary", S.DELIVERED: "success",
    S.FAILED: "danger", S.CANCELLED: "",
}


def navigation(request):
    def item(title, icon, model):
        return {
            "title": title, "icon": icon,
            "link": reverse_lazy(f"admin:core_{model}_changelist"),
            "permission": lambda r: r.user.has_perm(f"core.view_{model}"),
        }

    return [
        {"items": [{"title": "Dashboard", "icon": "dashboard", "link": reverse_lazy("admin:index")}]},
        {
            "title": "Work", "separator": True,
            "items": [
                item("Deliveries", "package_2", "delivery"), item("Trips", "route", "trip"),
                item("Cash handovers", "payments", "cashhandover"), item("Cash ledger", "receipt_long", "cashentry"), item("Calls", "call", "call"),
            ],
        },
        {
            "title": "Companies and people", "separator": True,
            "items": [
                item("Companies", "apartment", "company"), item("People", "group", "user"),
                item("Vehicles", "two_wheeler", "vehicle"),
            ],
        },
        {
            "title": "System", "separator": True, "collapsible": True,
            "items": [
                item("Notifications", "notifications", "notification"),
                item("Phones with push", "smartphone", "pushdevice"),
                item("Prediction models", "neurology", "predictionmodel"),
            ],
        },
    ]


def dashboard(request, context):
    today = timezone.localdate()
    start = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0)
    rows = Delivery.objects.aggregate(
        open=Count("pk", filter=Q(status__in=Delivery.OPEN)),
        delivered=Count("pk", filter=Q(status=S.DELIVERED, closed_at__gte=start)),
        failed=Count("pk", filter=Q(status=S.FAILED, closed_at__gte=start)),
        cash=Sum("cash_collected", filter=Q(status=S.DELIVERED, closed_at__gte=start)),
    )
    first = start - timedelta(days=13)
    by_day = {
        r["day"]: r
        for r in Delivery.objects.filter(closed_at__gte=first).order_by()
        .annotate(day=TruncDate("closed_at")).values("day")
        .annotate(done=Count("pk", filter=Q(status=S.DELIVERED)), failed=Count("pk", filter=Q(status=S.FAILED)))
    }
    days = []
    for i in range(14):
        day = today - timedelta(days=13 - i)
        r = by_day.get(day, {"done": 0, "failed": 0})
        days.append({"day": day, "done": r["done"], "failed": r["failed"]})
    top = max([d["done"] + d["failed"] for d in days] + [1])
    for d in days:
        d["done_height"], d["failed_height"] = d["done"] * 100 // top, d["failed"] * 100 // top
    link = reverse("admin:core_delivery_changelist")
    context.update(
        {
            "cards": [
                {"title": "Drivers on duty", "value": Trip.objects.filter(ended_at=None).count(),
                 "link": reverse("admin:core_trip_changelist") + "?on_duty=yes"},
                {"title": "Open deliveries", "value": rows["open"], "link": link + "?open=yes"},
                {"title": "Delivered today", "value": rows["delivered"], "link": link + "?status__exact=delivered"},
                {"title": "Failed today", "value": rows["failed"], "link": link + "?status__exact=failed"},
                {"title": "Cash collected today", "value": f"Rs {rows['cash'] or 0:,.0f}", "link": link},
                {"title": "Companies", "value": Company.objects.count(), "link": reverse("admin:core_company_changelist")},
            ],
            "days": days,
            "latest": Delivery.objects.select_related("driver", "company")[:8],
        }
    )
    return context


class OpenFilter(admin.SimpleListFilter):
    title, parameter_name = "open or closed", "open"

    def lookups(self, request, model_admin):
        return [("yes", "Open"), ("no", "Closed")]

    def queryset(self, request, qs):
        if self.value() == "yes":
            return qs.filter(status__in=Delivery.OPEN)
        return qs.exclude(status__in=Delivery.OPEN) if self.value() == "no" else qs


class OnDutyFilter(admin.SimpleListFilter):
    title, parameter_name = "on duty now", "on_duty"

    def lookups(self, request, model_admin):
        return [("yes", "On duty"), ("no", "Finished")]

    def queryset(self, request, qs):
        return qs.filter(ended_at__isnull=self.value() == "yes") if self.value() else qs


class ReadOnlyInline(TabularInline):
    extra = 0
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False

    def has_change_permission(self, request, obj=None):
        return False


class NoAdd:
    def has_add_permission(self, request):
        return False


admin.site.unregister(Group)


@admin.register(User)
class PersonAdmin(UserAdmin, ModelAdmin):
    form, add_form, change_password_form = UserChangeForm, UserCreationForm, AdminPasswordChangeForm
    ordering = ["name"]
    list_display = ["name", "phone", "role_label", "identity_label", "company", "is_active", "last_login"]
    list_filter = ["role", "identity", "is_active", "is_staff", "company"]
    search_fields = ["name", "phone", "email"]
    autocomplete_fields = ["company"]
    filter_horizontal = ["user_permissions"]
    fieldsets = [
        (None, {"fields": ["phone", "email", "password"]}),
        ("Profile", {"fields": ["name", "role", "company", "language"]}),
        ("Identity check", {"fields": ["identity", "identity_note", "licence_expires", "identity_checked_at", "identity_checked_by"]}),
        ("Access", {"fields": ["is_active", "is_staff", "is_superuser", "user_permissions"]}),
        ("Dates", {"fields": ["last_login", "date_joined"]}),
    ]
    readonly_fields = ["last_login", "date_joined", "identity_checked_at", "identity_checked_by"]
    add_fieldsets = [(None, {"classes": ["wide"], "fields": ["phone", "email", "name", "role", "company", "password1", "password2"]})]
    actions = ["switch_off", "switch_on"]

    @display(description="Role", ordering="role", label={"dispatcher": "primary", "driver": "info"})
    def role_label(self, user):
        return user.role

    @display(description="Identity", ordering="identity", label={"verified": "success", "pending": "warning", "rejected": "danger"})
    def identity_label(self, user):
        return user.identity if user.role == User.Role.DRIVER else None

    @admin.action(description="Switch off access")
    def switch_off(self, request, qs):
        n = qs.exclude(pk=request.user.pk).update(is_active=False)
        self.message_user(request, f"{n} people switched off.")

    @admin.action(description="Switch on access")
    def switch_on(self, request, qs):
        self.message_user(request, f"{qs.update(is_active=True)} people switched on.")


@admin.register(Company)
class CompanyAdmin(ModelAdmin):
    list_display = ["name", "phone", "people", "deliveries_total", "created_at"]
    search_fields = ["name", "phone"]

    def get_queryset(self, request):
        return super().get_queryset(request).annotate(
            n_people=Count("users", distinct=True), n_deliveries=Count("deliveries", distinct=True)
        )

    @admin.display(ordering="n_people")
    def people(self, c):
        return c.n_people

    @admin.display(description="Deliveries", ordering="n_deliveries")
    def deliveries_total(self, c):
        return c.n_deliveries


@admin.register(Vehicle)
class VehicleAdmin(ModelAdmin):
    list_display = ["plate", "kind", "company", "active"]
    list_filter = ["kind", "active", "company"]
    list_editable = ["active"]
    search_fields = ["plate"]
    autocomplete_fields = ["company"]


class EventInline(ReadOnlyInline):
    model = DeliveryEvent
    fields = readonly_fields = ["status", "note", "actor", "occurred_at"]


@admin.register(Delivery)
class DeliveryAdmin(NoAdd, ModelAdmin):
    """New deliveries and status changes go through the app, which tells the driver."""

    list_display = [
        "id", "customer_name", "status_label", "urgent", "driver", "company", "cod_amount", "scheduled_for",
        "rating", "created_at",
    ]
    list_display_links = ["id", "customer_name"]
    list_filter = [OpenFilter, "status", "urgent", "company", ("created_at", RangeDateTimeFilter), "rating"]
    list_filter_submit = True
    list_select_related = ["driver", "company"]
    list_per_page = 50
    date_hierarchy = "created_at"
    search_fields = ["=id", "customer_name", "customer_phone", "address"]
    readonly_fields = [
        "company", "status", "driver", "closed_at", "created_at", "recipient_name", "rating", "rating_comment",
        "tracking_page", "photo",
    ]
    fieldsets = [
        (None, {"fields": ["company", ("status", "urgent"), "driver", "scheduled_for"]}),
        ("Customer", {"fields": ["customer_name", "customer_phone", "address", ("lat", "lng"), "notes", "cod_amount"]}),
        ("Result", {"fields": ["created_at", "closed_at", "recipient_name", "photo", "rating", "rating_comment", "tracking_page"]}),
    ]
    inlines = [EventInline]
    actions = ["cancel_selected", "export_csv"]

    @display(description="Status", ordering="status", label=STATUS_COLOURS)
    def status_label(self, d):
        return d.status, d.get_status_display()

    @admin.display(description="Customer's page")
    def tracking_page(self, d):
        return format_html('<a href="{}" target="_blank">Open</a>', reverse("track-page", args=[d.tracking_token]))

    @admin.display(description="Photo from the door")
    def photo(self, d):
        proof = Proof.objects.filter(delivery=d).first()
        if proof is None:
            return "None"
        return format_html(
            '<img alt="Photo from the door" style="max-width:320px;border-radius:8px" src="data:image/jpeg;base64,{}">',
            base64.b64encode(bytes(proof.photo)).decode(),
        )

    @admin.action(description="Cancel and tell the driver", permissions=["change"])
    def cancel_selected(self, request, qs):
        done = skipped = 0
        for pk in qs.values_list("pk", flat=True):
            try:
                services.cancel(pk, request.user)
                done += 1
            except services.Rejected:
                skipped += 1
        self.message_user(request, f"{done} cancelled.", messages.SUCCESS)
        if skipped:
            self.message_user(request, f"{skipped} were already delivered.", messages.WARNING)

    @admin.action(description="Export as CSV")
    def export_csv(self, request, qs):
        response = HttpResponse("\ufeff", content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = 'attachment; filename="deliveries.csv"'
        out = csv.writer(response)
        fields = ["id", "company", "status", "driver", "customer_name", "customer_phone", "address", "cod_amount",
                  "rating", "created_at", "closed_at"]
        out.writerow(fields)
        for d in qs.select_related("company", "driver"):
            out.writerow([csv_safe(getattr(d, f)) for f in fields])
        return response


@admin.register(Trip)
class TripAdmin(NoAdd, ModelAdmin):
    list_display = ["driver", "vehicle", "company", "on_duty", "started_at", "ended_at", "km", "points_total"]
    list_filter = [OnDutyFilter, "company", ("started_at", RangeDateTimeFilter)]
    list_filter_submit = True
    list_select_related = ["driver", "vehicle", "company"]
    search_fields = ["driver__name", "vehicle__plate"]
    readonly_fields = ["id", "driver", "vehicle", "company", "started_at", "distance_m", "points_total"]
    fields = [*readonly_fields, "ended_at"]

    @display(description="On duty", boolean=True)
    def on_duty(self, t):
        return t.ended_at is None

    @admin.display(description="Distance", ordering="distance_m")
    def km(self, t):
        return f"{t.distance_m / 1000:.1f} km"

    @admin.display(description="Positions")
    def points_total(self, t):
        return LocationPoint.objects.filter(trip=t).count()


@admin.register(CashHandover)
class CashAdmin(NoAdd, ModelAdmin):
    """Handovers are recorded in the app, which checks the amount against what the driver holds."""

    list_display = ["driver", "amount", "status", "company", "received_by", "objection", "created_at"]
    list_filter = ["company", ("created_at", RangeDateTimeFilter)]
    list_filter_submit = True
    search_fields = ["driver__name", "note"]

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CashEntry)
class CashEntryAdmin(NoAdd, ModelAdmin):
    """The ledger. Nobody changes a line, not even here."""

    list_display = ["created_at", "driver", "kind", "amount", "delivery", "actor", "note"]
    list_filter = ["kind", "company", ("created_at", RangeDateTimeFilter)]
    list_filter_submit = True
    search_fields = ["driver__name", "note"]

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Call)
class CallAdmin(NoAdd, ModelAdmin):
    """Who called whom and for how long. Calls are never recorded, and chats are not shown here."""

    list_display = ["caller", "kind", "answered_by", "video", "state", "created_at", "answered_at", "ended_at"]
    list_filter = ["state", "video", "company"]
    list_select_related = ["room", "caller", "answered_by"]

    @display(description="Between")
    def kind(self, call):
        return call.room.get_kind_display()

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(Notification)
class NotificationAdmin(NoAdd, ModelAdmin):
    list_display = ["user", "kind", "delivery", "created_at", "read_at"]
    list_filter = ["kind", ("created_at", RangeDateTimeFilter)]
    list_filter_submit = True
    search_fields = ["user__name"]
    list_select_related = ["user", "delivery"]

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(PushDevice)
class PushDeviceAdmin(NoAdd, ModelAdmin):
    list_display = ["user", "updated_at"]
    search_fields = ["user__name"]
    fields = readonly_fields = ["user", "updated_at"]


@admin.register(PredictionModel)
class PredictionModelAdmin(NoAdd, ModelAdmin):
    list_display = ["company", "kind", "metrics", "trained_at"]
    list_filter = ["kind"]

    def has_change_permission(self, request, obj=None):
        return False
