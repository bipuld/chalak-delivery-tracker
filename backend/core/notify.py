"""In-app notifications, mirrored to the phone through Expo's push service."""
import json
import logging
import threading
import urllib.request

from django.conf import settings
from django.db import connection, transaction

from .models import Notification, PushDevice

log = logging.getLogger(__name__)
EXPO_URL = "https://exp.host/--/api/v2/push/send"

TEXT = {
    "en": {
        "assigned": ("New delivery", "{customer}, {address}"),
        "unassigned": ("Delivery moved to someone else", "{customer}, {address}"),
        "cancelled": ("Delivery cancelled", "{customer}, {address}"),
        "delivered": ("Delivered", "{driver} delivered to {customer}"),
        "failed": ("Delivery failed", "{driver} could not deliver to {customer}: {reason}"),
    },
    "ne": {
        "assigned": ("नयाँ डेलिभरी", "{customer}, {address}"),
        "unassigned": ("डेलिभरी अर्को चालकलाई दिइयो", "{customer}, {address}"),
        "cancelled": ("डेलिभरी रद्द भयो", "{customer}, {address}"),
        "delivered": ("डेलिभरी भयो", "{driver} ले {customer} लाई डेलिभरी गर्नुभयो"),
        "failed": ("डेलिभरी हुन सकेन", "{driver} ले {customer} लाई डेलिभरी गर्न सक्नुभएन: {reason}"),
    },
}


def render(notification, language):
    title, body = TEXT[language][notification.kind]
    params = {"customer": "", "address": "", "driver": "", "reason": "", **notification.params}
    return title, body.format(**params)


def notify(users, kind, delivery, **extra):
    params = {"customer": delivery.customer_name, "address": delivery.address, **extra}
    messages = []
    for user in users:
        n = Notification.objects.create(user=user, kind=kind, delivery=delivery, params=params)
        title, body = render(n, user.language)
        for token in user.devices.values_list("token", flat=True):
            messages.append(
                {
                    "to": token, "title": title, "body": body, "sound": "default",
                    "channelId": "deliveries", "data": {"deliveryId": delivery.pk},
                }
            )
    if messages and settings.PUSH_ENABLED:
        transaction.on_commit(lambda: _send_later(messages))


def _send_later(messages):
    """Off the request thread, so a slow push service never slows the app."""
    threading.Thread(target=_send_all, args=(messages,), daemon=True).start()


def _send_all(messages):
    try:
        for i in range(0, len(messages), 100):  # Expo accepts 100 per request
            _send(messages[i : i + 100])
    except Exception:
        log.exception("Push failed; the in-app notification is still there")
    finally:
        connection.close()


def _send(batch):
    request = urllib.request.Request(
        EXPO_URL,
        data=json.dumps(batch).encode(),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=10) as response:
        tickets = json.load(response).get("data", [])
    dead = [
        m["to"]
        for m, t in zip(batch, tickets)
        if t.get("details", {}).get("error") == "DeviceNotRegistered"
    ]
    if dead:
        PushDevice.objects.filter(token__in=dead).delete()
