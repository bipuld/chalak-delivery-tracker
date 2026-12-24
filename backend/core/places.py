"""Finding places in Nepal: every local level comes with this server, and smaller
places, streets and shops come from OpenStreetMap through Photon."""
import json
import logging
import math
import re
import unicodedata
import urllib.parse
import urllib.request
from functools import lru_cache
from pathlib import Path

from django.conf import settings
from django.core.cache import cache
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from .regions import REGIONS
from .views import IsMember
from . import weather
from .weather import AGENT

log = logging.getLogger(__name__)
LIMIT = 8


def plain(text):
    """Small letters without accents. Nepali vowel signs are kept."""
    text = unicodedata.normalize("NFKD", text.lower())
    return " ".join("".join(c for c in text if not "\u0300" <= c <= "\u036f").split())


@lru_cache(maxsize=1)
def known():
    rows = json.loads((Path(__file__).parent / "data" / "nepal_places.json").read_text(encoding="utf-8"))
    return [(plain(f"{n} {d}"), ne, {"name": n, "name_ne": ne, "area": d, "lat": lat, "lng": lng, "zoom": z}) for n, ne, d, lat, lng, z in rows]


def at_home(q):
    q = plain(q)
    found = [
        (not name.startswith(q), not ne.startswith(q), -p["zoom"], p["name"], i, p)
        for i, (name, ne, p) in enumerate(known())
        if all(re.search(rf"(^|\s){re.escape(w)}", name) for w in q.split()) or q in ne
    ]
    return [f[-1] for f in sorted(found)[:LIMIT]]


def ask(q, country, near=None):
    wish = {'q': q, 'limit': LIMIT, 'bbox': REGIONS[country].box, 'lang': 'en'}
    if near:  # there is a Main Street in every town: the closest first
        wish |= {'lat': near[0], 'lon': near[1], 'zoom': 11}
    url = f"{settings.PLACES_URL}?{urllib.parse.urlencode(wish)}"
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=4) as r:
        features = json.load(r)["features"]
    out = []
    for f in features:
        p, (lng, lat) = f["properties"], f["geometry"]["coordinates"]
        name = p.get("name") or " ".join(filter(None, [p.get("housenumber"), p.get("street")]))
        if p.get("countrycode") != country or not name:
            continue
        area = ", ".join(dict.fromkeys(x for x in (p.get("street"), p.get("district"), p.get("city"), p.get("county") if country == "NP" else p.get("state"), None if country == "NP" else p.get("postcode")) if x and x != name))
        out.append({"name": name, "name_ne": "", "area": area, "lat": lat, "lng": lng, "zoom": 16})
    return out


def outside(q, country="NP", near=None):
    if not settings.PLACES_URL:
        return []
    near = near and (round(near[0], 1), round(near[1], 1))
    key = f"places:{country}:{near}:".replace(" ", "") + urllib.parse.quote(plain(q))[:200]
    known_answer = cache.get(key)
    if known_answer is None:
        try:
            known_answer = ask(q, country, near)
            cache.set(key, known_answer, 24 * 3600)
        except Exception as e:
            log.warning("No place search: %s", type(e).__name__)
            known_answer = []
            cache.set(key, known_answer, 60)
    return known_answer


class PlacesView(APIView):
    permission_classes = [IsMember]
    throttle_scope = "places"

    @extend_schema(parameters=[OpenApiParameter("q", str)], responses=OpenApiTypes.OBJECT)
    def get(self, request):
        q = request.query_params.get("q", "").strip()[:80]
        if len(q) < 2:
            return Response([])
        country = request.user.company.country
        rows = at_home(q) if country == "NP" else []
        if len(q) >= 3:
            rows += [p for p in outside(q, country, None if country == "NP" else weather.place(request.user)) if not any(abs(p["lat"] - r["lat"]) + abs(p["lng"] - r["lng"]) < 0.02 and p["name"] == r["name"] for r in rows)]
        return Response(rows[: LIMIT + 4])


def nearest(lat, lng):
    """The local level whose middle is closest, from the list that comes with this server."""
    scale = math.cos(math.radians(lat))
    best = min(known(), key=lambda k: (k[2]["lat"] - lat) ** 2 + ((k[2]["lng"] - lng) * scale) ** 2)[2]
    far = math.hypot(best["lat"] - lat, (best["lng"] - lng) * scale) * 111
    return best if far < 40 else None


def name_at(lat, lng):
    """The place in words. The position leaves this server only to about a hundred metres."""
    lat, lng = round(lat, 3), round(lng, 3)
    key = f"place-at:{lat}:{lng}"
    found = cache.get(key)
    if found is not None:
        return found
    town = nearest(lat, lng)
    found = {"name": town["name"], "name_ne": town["name_ne"], "area": town["area"]} if town else {}
    keep = 24 * 3600
    if settings.PLACES_URL:
        try:
            url = settings.PLACES_URL.rstrip("/").removesuffix("/api") + f"/reverse?lat={lat}&lon={lng}&lang=en"
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=4) as r:
                p = (json.load(r)["features"] or [{}])[0].get("properties", {})
            near = p.get("street") or p.get("locality") or p.get("district") or p.get("name")
            area = p.get("city") or p.get("county") or p.get("state") or found.get("name", "")
            if near:
                found = {"name": near, "name_ne": "", "area": "" if area == near else area}
        except Exception as e:
            log.warning("No place name: %s", type(e).__name__)
            keep = 300
    cache.set(key, found, keep)
    return found


class PlaceAtView(APIView):
    """Where a position is, in words."""

    permission_classes = [IsMember]
    throttle_scope = "places"

    @extend_schema(parameters=[OpenApiParameter("lat", float), OpenApiParameter("lng", float)], responses=OpenApiTypes.OBJECT)
    def get(self, request):
        lat = serializers.FloatField(min_value=-90, max_value=90).run_validation(request.query_params.get("lat"))
        lng = serializers.FloatField(min_value=-180, max_value=180).run_validation(request.query_params.get("lng"))
        return Response(name_at(lat, lng))
