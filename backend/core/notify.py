"""In-app notifications, mirrored to the phone through Expo's push service."""
import json
import logging
import urllib.request
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.db import transaction

from .live import tell
from .models import Notification, PushDevice, User
from .regions import amount

log = logging.getLogger(__name__)
EXPO_URL = "https://exp.host/--/api/v2/push/send"

TEXT = {
    "en": {
        "assigned": ("New delivery", "{customer}, {address}"),
        "ordered": ("New order", "{customer}, {address}. Choose a driver"),
        "unassigned": ("Delivery moved to someone else", "{customer}, {address}"),
        "cancelled": ("Delivery cancelled", "{customer}, {address}"),
        "delivered": ("Delivered", "{driver} delivered to {customer}"),
        "missed_call": ("Missed call", "{name} called you"),
        "identity_new": ("Identity check", "{name} sent documents to check"),
        "identity_ok": ("You are verified", "The office has confirmed your identity"),
        "identity_no": ("Documents not accepted", "{reason}"),
        "reset_ask": ("Password help", "{name} forgot the password. Open Team to give a code"),
        "cash_given": ("Cash to confirm", "{name} says: gave {amount}. Count it and confirm"),
        "cash_got": ("Cash received", "{name} received {amount} from you. Still to give: {left}"),
        "cash_ok": ("Cash confirmed", "{name} received {amount}. Still to give: {left}"),
        "cash_diff": ("Cash counted differently", "You said {due}, {name} counted {amount}. Still to give: {left}"),
        "cash_no": ("Cash not received", "{name} did not receive {amount}: {reason}"),
        "cash_void": ("Handover taken back", "{amount} counts as not given: {reason}. Still to give: {left}"),
        "cash_wrong": ("Driver objects", "{name} says {amount} is not right: {reason}"),
        "cash_settled": ("Objection answered", "{amount}: {reason}"),
        "cash_short": ("Different amount paid", "{driver} got {amount} of {due} from {customer}: {reason}"),
        "duty_on": ("{name} is on duty", "Started with {vehicle}"),
        "set_off": ("{name} is on the way", "Driving to {customer}, {address}"),
        "driving": ("{name} started driving", "{vehicle} is moving. {stops}"),
        "check": ("Check this delivery", "{driver}, {customer}: {why}"),
        "fake_gps": ("Location is not real", "An app on {name}'s phone makes up its position"),
        "new_device": ("{name} signed in on another device", "The device before was signed out. Not expected? Call the driver"),
        "failed": ("Delivery failed", "{driver} could not deliver to {customer}: {reason}"),
    },
    "ne": {
        "assigned": ("नयाँ डेलिभरी", "{customer}, {address}"),
        "ordered": ("नयाँ अर्डर", "{customer}, {address}। चालक छान्नुहोस्"),
        "unassigned": ("डेलिभरी अर्को चालकलाई दिइयो", "{customer}, {address}"),
        "cancelled": ("डेलिभरी रद्द भयो", "{customer}, {address}"),
        "delivered": ("डेलिभरी भयो", "{driver} ले {customer} लाई डेलिभरी गर्नुभयो"),
        "missed_call": ("छुटेको कल", "{name} ले कल गर्नुभएको थियो"),
        "identity_new": ("परिचय जाँच", "{name} ले कागजात पठाउनुभयो"),
        "identity_ok": ("तपाईं प्रमाणित हुनुभयो", "कार्यालयले तपाईंको परिचय पुष्टि गर्‍यो"),
        "identity_no": ("कागजात स्वीकृत भएन", "{reason}"),
        "reset_ask": ("पासवर्ड सहयोग", "{name} ले पासवर्ड बिर्सनुभयो। टिम खोलेर कोड दिनुहोस्"),
        "cash_given": ("नगद पुष्टि गर्नुहोस्", "{name}: {amount} बुझाएँ। गनेर पुष्टि गर्नुहोस्"),
        "cash_got": ("नगद बुझियो", "{name} ले तपाईंबाट {amount} बुझ्नुभयो। बुझाउन बाँकी: {left}"),
        "cash_ok": ("नगद पुष्टि भयो", "{name} ले {amount} बुझ्नुभयो। बुझाउन बाँकी: {left}"),
        "cash_diff": ("नगद फरक पर्‍यो", "तपाईंले {due} भन्नुभयो, {name} ले {amount} गन्नुभयो। बुझाउन बाँकी: {left}"),
        "cash_no": ("नगद बुझिएन", "{name} ले {amount} बुझ्नुभएन: {reason}"),
        "cash_void": ("बुझाएको रद्द भयो", "{amount} नबुझाएको मानियो: {reason}। बुझाउन बाँकी: {left}"),
        "cash_wrong": ("चालकको आपत्ति", "{name}: {amount} मिलेन। {reason}"),
        "cash_settled": ("आपत्तिको जवाफ", "{amount}: {reason}"),
        "cash_short": ("फरक रकम तिरियो", "{driver} ले {customer} बाट {due} मध्ये {amount} पाउनुभयो: {reason}"),
        "duty_on": ("{name} ड्युटीमा", "{vehicle} मा सुरु गर्नुभयो"),
        "set_off": ("{name} बाटोमा", "{customer}, {address} तर्फ जाँदै"),
        "driving": ("{name} ले चलाउन थाल्नुभयो", "{vehicle} चल्दैछ। {stops}"),
        "check": ("यो डेलिभरी जाँच्नुहोस्", "{driver}, {customer}: {why}"),
        "fake_gps": ("स्थान साँचो होइन", "{name} को फोनको एउटा एपले नक्कली स्थान देखाउँदैछ"),
        "new_device": ("{name} ले अर्को यन्त्रबाट साइन इन गर्नुभयो", "पहिलेको यन्त्र साइन आउट भयो। थाहा नभएको भए चालकलाई फोन गर्नुहोस्"),
        "failed": ("डेलिभरी हुन सकेन", "{driver} ले {customer} लाई डेलिभरी गर्न सक्नुभएन: {reason}"),
    },
    "es": {
        "assigned": ("Nueva entrega", "{customer}, {address}"),
        "ordered": ("Nuevo pedido", "{customer}, {address}. Elija un conductor"),
        "unassigned": ("La entrega pasó a otra persona", "{customer}, {address}"),
        "cancelled": ("Entrega cancelada", "{customer}, {address}"),
        "delivered": ("Entregado", "{driver} entregó a {customer}"),
        "missed_call": ("Llamada perdida", "{name} le llamó"),
        "identity_new": ("Verificar identidad", "{name} envió documentos para revisar"),
        "identity_ok": ("Identidad verificada", "La oficina confirmó su identidad"),
        "identity_no": ("Documentos no aceptados", "{reason}"),
        "reset_ask": ("Ayuda con la contraseña", "{name} olvidó la contraseña. Abra Equipo para darle un código"),
        "cash_given": ("Efectivo por confirmar", "{name} dice que entregó {amount}. Cuéntelo y confirme"),
        "cash_got": ("Efectivo recibido", "{name} recibió {amount} de usted. Falta entregar: {left}"),
        "cash_ok": ("Efectivo confirmado", "{name} recibió {amount}. Falta entregar: {left}"),
        "cash_diff": ("El efectivo no coincide", "Usted dijo {due}, {name} contó {amount}. Falta entregar: {left}"),
        "cash_no": ("Efectivo no recibido", "{name} no recibió {amount}: {reason}"),
        "cash_void": ("Entrega de efectivo anulada", "{amount} cuenta como no entregado: {reason}. Falta entregar: {left}"),
        "cash_wrong": ("El conductor objeta", "{name} dice que {amount} no es correcto: {reason}"),
        "cash_settled": ("Objeción respondida", "{amount}: {reason}"),
        "cash_short": ("Se pagó otra cantidad", "{driver} recibió {amount} de {due} de {customer}: {reason}"),
        "duty_on": ("{name} está en turno", "Empezó con {vehicle}"),
        "set_off": ("{name} va en camino", "Hacia {customer}, {address}"),
        "driving": ("{name} empezó a conducir", "{vehicle} está en movimiento. {stops}"),
        "check": ("Revise esta entrega", "{driver}, {customer}: {why}"),
        "fake_gps": ("La ubicación no es real", "Una aplicación en el teléfono de {name} inventa su posición"),
        "new_device": ("{name} inició sesión en otro dispositivo", "Se cerró la sesión del anterior. ¿No lo esperaba? Llame al conductor"),
        "failed": ("Entrega fallida", "{driver} no pudo entregar a {customer}: {reason}"),
    },
}


# In the order of core/trust.py.
WHY = {
    "en": {"not_received": "the customer says it never came", "wrong_code": "wrong customer code", "no_code": "no customer code", "fake_gps": "the location was made up", "far": "far from the address"},
    "ne": {"not_received": "ग्राहकले पाइनँ भन्नुभयो", "wrong_code": "ग्राहकको कोड गलत", "no_code": "ग्राहकको कोड छैन", "fake_gps": "नक्कली स्थान", "far": "ठेगानाबाट टाढा"},
    "es": {"not_received": "el cliente dice que no llegó", "wrong_code": "código del cliente incorrecto", "no_code": "sin código del cliente", "fake_gps": "la ubicación era inventada", "far": "lejos de la dirección"},
}


MONEY = ("amount", "due", "left")


def money(value, company, language):
    """Older notifications hold the amount as it was written then."""
    try:
        text = amount(Decimal(str(value).replace(",", "")), company)
    except InvalidOperation:
        return value
    return text.replace("Rs", "रु") if language == "ne" else text


def render(notification, language):
    title, body = TEXT[language][notification.kind]
    params = {"customer": "", "address": "", "driver": "", "reason": "", "name": "", "amount": "", "due": "", "left": "", "vehicle": "", **notification.params}
    params |= {k: money(params[k], notification.user.company, language) for k in MONEY if params[k] != ""}
    if "why" in params:
        params["why"] = ", ".join(WHY[language][w] for w in params["why"] if w in WHY[language])
    if "stops" in params:
        n = params["stops"]
        many = "" if n == 1 else "s"
        params["stops"] = {"ne": f"{n} वटा बाँकी", "es": f"Faltan {n} entregas" if many else "Falta 1 entrega"}.get(language, f"{n} stop{many} to go") if n else ""
    return title.format(**params), body.format(**params).strip()


# What belongs together, for the filters and for what someone does not want to hear. "alert" cannot be muted.
GROUPS = {
    "work": ("ordered", "assigned", "unassigned", "cancelled", "delivered", "failed"),
    "road": ("duty_on", "set_off", "driving"),
    "money": ("cash_given", "cash_got", "cash_ok", "cash_diff", "cash_no", "cash_void", "cash_wrong", "cash_settled", "cash_short"),
    "people": ("identity_new", "identity_ok", "identity_no", "reset_ask", "new_device", "missed_call"),
    "alert": ("check", "fake_gps"),
}
GROUP_OF = {kind: group for group, kinds in GROUPS.items() for kind in kinds}
CAN_MUTE = ("work", "road", "money", "people")


def place(kind, delivery=None, person=None):
    """Where a tap leads in the web app."""
    if delivery and not kind.startswith("cash"):
        return f"/delivery/{delivery.pk}"
    if kind.startswith("cash"):
        return "/cash"
    if kind in ("duty_on", "driving", "fake_gps"):
        return f"/map?driver={person}" if person else "/map"
    if kind == "missed_call" and person:
        return f"/person/{person}"
    if kind == "identity_new" and person:
        return f"/identity-check/{person}"
    return {"identity_new": "/team", "reset_ask": "/team", "new_device": "/team", "identity_ok": "/", "identity_no": "/identity"}.get(kind, "/notices")


def notify(users, kind, delivery=None, **extra):
    """In the list, on screen at once if the app is open, and as a push."""
    params = dict(extra)
    if delivery:
        params = {"customer": delivery.customer_name, "address": delivery.address, **extra}
    person = extra.get("person")
    face = User.objects.filter(pk=person).values_list("photo", flat=True).first() if person else ""
    for user in users:
        quiet = GROUP_OF.get(kind) in user.muted
        n = Notification.objects.create(user=user, kind=kind, delivery=delivery, params=params)
        title, body = render(n, user.language)
        tell(user.pk, {
            "type": "notice", "kind": kind, "title": title, "body": body, "delivery": delivery.pk if delivery else None,
            "person": extra.get("person"), "vehicle": extra.get("vehicle_kind"), "quiet": quiet,
        })
        if quiet:
            continue
        data = {"kind": kind, **({"person": person} if person else {}), **({"deliveryId": delivery.pk} if delivery else {"screen": kind})}
        push(user, title, body, data, photo=face, vehicle=extra.get("vehicle_kind"), url=place(kind, delivery, person))


def push(user, title, body, data, photo="", **look):
    """A message can be answered and a call taken from the notification itself."""
    from . import jobs, tasks

    kind = "call" if "call" in data else "message" if "chat" in data else "news"
    # Each phone names its own channel (its tune and vibration); the defaults are for phones that have not said.
    messages = [
        {"to": device.token, "title": title, "body": body[:180],
         "sound": device.sounds[kind] if kind in device.sounds else "default",
         "channelId": device.channels.get(kind) or {"call": "calls", "message": "messages", "news": "deliveries"}[kind],
         **({"categoryId": "call"} if kind == "call" else {"categoryId": "message"} if kind == "message" else {}),
         "priority": "high", "data": data}
        for device in user.devices.all()
    ]
    browsers = list(user.browsers.values_list("pk", flat=True))
    if browsers:
        payload = {"title": title, "body": body[:240], "lang": user.language, "photo": f"/api/photo/{photo}/" if photo else "", **{k: v for k, v in look.items() if v}, **data}
        # A call is over soon; other news may wait until the computer is switched on again.
        transaction.on_commit(lambda: [jobs.run(tasks.send_browser, b, payload, 40 if "call" in data else 12 * 3600) for b in browsers])
    if messages and settings.PUSH_ENABLED:
        transaction.on_commit(lambda: _send_later(messages))


def _send_later(messages):
    from . import jobs, tasks

    jobs.run(tasks.send_push, messages)


def _send_all(messages):
    """True when the push service took them. The in-app notification is there in any case."""
    try:
        for i in range(0, len(messages), 100):  # Expo accepts 100 per request
            _send(messages[i : i + 100])
    except Exception as e:
        log.warning("Push failed: %s", type(e).__name__)
        return False
    return True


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
