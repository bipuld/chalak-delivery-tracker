"""In-app notifications, mirrored to the phone through Expo's push service."""
import json
import logging
import threading
import urllib.request

from django.conf import settings
from django.db import connection, transaction

from .live import tell
from .models import Notification, PushDevice

log = logging.getLogger(__name__)
EXPO_URL = "https://exp.host/--/api/v2/push/send"

TEXT = {
    "en": {
        "assigned": ("New delivery", "{customer}, {address}"),
        "unassigned": ("Delivery moved to someone else", "{customer}, {address}"),
        "cancelled": ("Delivery cancelled", "{customer}, {address}"),
        "delivered": ("Delivered", "{driver} delivered to {customer}"),
        "missed_call": ("Missed call", "{name} called you"),
        "identity_new": ("Identity check", "{name} sent documents to check"),
        "identity_ok": ("You are verified", "The office has confirmed your identity"),
        "identity_no": ("Documents not accepted", "{reason}"),
        "reset_ask": ("Password help", "{name} forgot the password. Open Team to give a code"),
        "cash_given": ("Cash to confirm", "{name} says: gave Rs {amount}. Count it and confirm"),
        "cash_got": ("Cash received", "{name} received Rs {amount} from you. Still to give: Rs {left}"),
        "cash_ok": ("Cash confirmed", "{name} received Rs {amount}. Still to give: Rs {left}"),
        "cash_diff": ("Cash counted differently", "You said Rs {due}, {name} counted Rs {amount}. Still to give: Rs {left}"),
        "cash_no": ("Cash not received", "{name} did not receive Rs {amount}: {reason}"),
        "cash_void": ("Handover taken back", "Rs {amount} counts as not given: {reason}. Still to give: Rs {left}"),
        "cash_wrong": ("Driver objects", "{name} says Rs {amount} is not right: {reason}"),
        "cash_settled": ("Objection answered", "Rs {amount}: {reason}"),
        "cash_short": ("Different amount paid", "{driver} got Rs {amount} of Rs {due} from {customer}: {reason}"),
        "failed": ("Delivery failed", "{driver} could not deliver to {customer}: {reason}"),
    },
    "ne": {
        "assigned": ("नयाँ डेलिभरी", "{customer}, {address}"),
        "unassigned": ("डेलिभरी अर्को चालकलाई दिइयो", "{customer}, {address}"),
        "cancelled": ("डेलिभरी रद्द भयो", "{customer}, {address}"),
        "delivered": ("डेलिभरी भयो", "{driver} ले {customer} लाई डेलिभरी गर्नुभयो"),
        "missed_call": ("छुटेको कल", "{name} ले कल गर्नुभएको थियो"),
        "identity_new": ("परिचय जाँच", "{name} ले कागजात पठाउनुभयो"),
        "identity_ok": ("तपाईं प्रमाणित हुनुभयो", "कार्यालयले तपाईंको परिचय पुष्टि गर्‍यो"),
        "identity_no": ("कागजात स्वीकृत भएन", "{reason}"),
        "reset_ask": ("पासवर्ड सहयोग", "{name} ले पासवर्ड बिर्सनुभयो। टिम खोलेर कोड दिनुहोस्"),
        "cash_given": ("नगद पुष्टि गर्नुहोस्", "{name}: रु {amount} बुझाएँ। गनेर पुष्टि गर्नुहोस्"),
        "cash_got": ("नगद बुझियो", "{name} ले तपाईंबाट रु {amount} बुझ्नुभयो। बुझाउन बाँकी: रु {left}"),
        "cash_ok": ("नगद पुष्टि भयो", "{name} ले रु {amount} बुझ्नुभयो। बुझाउन बाँकी: रु {left}"),
        "cash_diff": ("नगद फरक पर्‍यो", "तपाईंले रु {due} भन्नुभयो, {name} ले रु {amount} गन्नुभयो। बुझाउन बाँकी: रु {left}"),
        "cash_no": ("नगद बुझिएन", "{name} ले रु {amount} बुझ्नुभएन: {reason}"),
        "cash_void": ("बुझाएको रद्द भयो", "रु {amount} नबुझाएको मानियो: {reason}। बुझाउन बाँकी: रु {left}"),
        "cash_wrong": ("चालकको आपत्ति", "{name}: रु {amount} मिलेन। {reason}"),
        "cash_settled": ("आपत्तिको जवाफ", "रु {amount}: {reason}"),
        "cash_short": ("फरक रकम तिरियो", "{driver} ले {customer} बाट रु {due} मध्ये रु {amount} पाउनुभयो: {reason}"),
        "failed": ("डेलिभरी हुन सकेन", "{driver} ले {customer} लाई डेलिभरी गर्न सक्नुभएन: {reason}"),
    },
}


def render(notification, language):
    title, body = TEXT[language][notification.kind]
    params = {"customer": "", "address": "", "driver": "", "reason": "", "name": "", "amount": "", "due": "", "left": "", **notification.params}
    return title, body.format(**params)


def notify(users, kind, delivery=None, **extra):
    """In the list, on screen at once if the app is open, and as a push."""
    params = dict(extra)
    if delivery:
        params = {"customer": delivery.customer_name, "address": delivery.address, **extra}
    for user in users:
        n = Notification.objects.create(user=user, kind=kind, delivery=delivery, params=params)
        title, body = render(n, user.language)
        tell(user.pk, {
            "type": "notice", "kind": kind, "title": title, "body": body, "delivery": delivery.pk if delivery else None,
        })
        push(user, title, body, {"deliveryId": delivery.pk} if delivery else {"screen": kind})


def push(user, title, body, data):
    """A message can be answered and a call taken from the notification itself."""
    messages = [
        {"to": token, "title": title, "body": body[:180], "sound": "default", "channelId": "calls" if "call" in data else "messages" if "chat" in data else "deliveries",
         **({"categoryId": "call"} if "call" in data else {"categoryId": "message"} if "chat" in data else {}),
         "priority": "high", "data": data}
        for token in user.devices.values_list("token", flat=True)
    ]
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
