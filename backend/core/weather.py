"""The weather where the work is, from MET Norway (free, also commercially, with credit: CC BY 4.0).

The server asks, not the phones: one question per place and half hour, and the
place is rounded to about a kilometre before it leaves this server.
"""
import json
import logging
import urllib.request

from django.core.cache import cache

from .models import Delivery, LocationPoint, User

log = logging.getLogger(__name__)
URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat={lat}&lon={lng}"
AGENT = "Chalak/1.0 github.com/bipuld/chalak-delivery-tracker"
KINDS = (  # the first part that fits the service's own word
    ("thunder", "thunder"), ("snow", "snow"), ("sleet", "snow"), ("rain", "rain"), ("fog", "fog"),
    ("partlycloudy", "partly"), ("cloudy", "cloudy"), ("fair", "partly"), ("clearsky", "clear"),
)


def place(user):
    points = LocationPoint.objects.filter(trip__company=user.company_id).order_by("-recorded_at")
    if user.role == User.Role.DRIVER:
        points = points.filter(trip__driver=user)
    spot = points.values_list("lat", "lng").first() or (
        Delivery.objects.filter(company=user.company_id, lat__isnull=False).order_by("-id").values_list("lat", "lng").first()
    )
    return spot and (round(spot[0], 2), round(spot[1], 2))


def read(data):
    now = data["properties"]["timeseries"][0]["data"]
    symbol = (now.get("next_1_hours") or now.get("next_6_hours") or {}).get("summary", {}).get("symbol_code", "")
    kind = next((k for word, k in KINDS if word in symbol), "cloudy")
    return {"temp": round(now["instant"]["details"]["air_temperature"]), "kind": kind}


def ask(lat, lng):
    request = urllib.request.Request(URL.format(lat=lat, lng=lng), headers={"User-Agent": AGENT})
    with urllib.request.urlopen(request, timeout=5) as r:
        return read(json.load(r))


def now(user):
    """{temp, kind}, or None without a place or an answer. Never a reason for anything else to fail."""
    spot = place(user)
    if spot is None:
        return None
    key = f"weather:{spot[0]}:{spot[1]}"
    known = cache.get(key)
    if known is None:
        try:
            known = ask(*spot)
            cache.set(key, known, 30 * 60)
        except Exception as e:
            log.warning("No weather: %s", type(e).__name__)
            known = {}
            cache.set(key, known, 5 * 60)
    return known or None
