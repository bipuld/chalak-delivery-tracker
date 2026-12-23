from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import Company, Delivery, DeliveryEvent, Trip, User, Vehicle


@admin.register(User)
class ChalakUserAdmin(UserAdmin):
    ordering = ["name"]
    list_display = ["name", "phone", "role", "company", "is_active"]
    list_filter = ["role", "is_active"]
    search_fields = ["name", "phone"]
    fieldsets = [
        (None, {"fields": ["phone", "password"]}),
        ("Profile", {"fields": ["name", "role", "company", "language"]}),
        ("Access", {"fields": ["is_active", "is_staff", "is_superuser"]}),
    ]
    add_fieldsets = [
        (None, {"fields": ["phone", "name", "role", "company", "password1", "password2"]})
    ]


class EventInline(admin.TabularInline):
    model = DeliveryEvent
    extra = 0
    can_delete = False
    readonly_fields = ["status", "note", "actor", "occurred_at"]
    fields = readonly_fields

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(Delivery)
class DeliveryAdmin(admin.ModelAdmin):
    list_display = ["id", "customer_name", "status", "driver", "company", "created_at"]
    list_filter = ["status", "company"]
    search_fields = ["customer_name", "customer_phone", "address"]
    readonly_fields = ["status", "driver", "closed_at", "tracking_token"]  # change these in the app
    inlines = [EventInline]


@admin.register(Trip)
class TripAdmin(admin.ModelAdmin):
    list_display = ["driver", "vehicle", "started_at", "ended_at", "distance_m"]
    list_filter = ["company"]


admin.site.register([Company, Vehicle])
