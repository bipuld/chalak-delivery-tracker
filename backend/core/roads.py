"""The way from one place to another: along the roads when a routing server is set, otherwise a fair estimate."""
import json
import logging
import urllib.request

from django.conf import settings
from django.core.cache import cache
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from . import geo
from .views import IsMember
from .weather import AGENT

log = logging.getLogger(__name__)
DETOUR = 1.35  # roads are longer than a straight line
KMH = {"cycle": 14, "truck": 26}  # in a town, with lights and parking
USUAL_KMH = 32


def estimate(a, b, kind=None):
    metres = geo.metres(*a, *b) * DETOUR
    # Longer ways are mostly highway.
    speed = KMH.get(kind, USUAL_KMH) if metres < 12000 or kind == "cycle" else 62
    return {"path": [list(a), list(b)], "distance_m": round(metres), "minutes": max(1, round(metres / 1000 / speed * 60)), "roads": False}


def ask(a, b):
    url = f"{settings.ROUTES_URL.rstrip('/')}/route/v1/driving/{a[1]},{a[0]};{b[1]},{b[0]}?overview=simplified&geometries=geojson"
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": AGENT}), timeout=4) as r:
        route = json.load(r)["routes"][0]
    return {
        "path": [[lat, lng] for lng, lat in route["geometry"]["coordinates"]], "distance_m": round(route["distance"]),
        "minutes": max(1, round(route["duration"] / 60)), "roads": True,
    }


def way(a, b, kind=None):
    """{path, distance_m, minutes, roads}. Asked once for each hundred metres."""
    if not settings.ROUTES_URL or geo.metres(*a, *b) > 300_000:
        return estimate(a, b, kind)
    a3, b3 = tuple(round(x, 3) for x in a), tuple(round(x, 4) for x in b)
    key = f"way:{a3}:{b3}".replace(" ", "")
    found = cache.get(key)
    if found is None:
        try:
            found = ask(a, b)
            cache.set(key, found, 1800)
        except Exception as e:
            log.warning("No route: %s", type(e).__name__)
            found = {}
            cache.set(key, found, 60)
    if not found:
        return estimate(a, b, kind)
    if kind == "cycle":
        return {**found, "minutes": max(1, round(found["distance_m"] / 1000 / KMH["cycle"] * 60))}
    return found


class WayView(APIView):
    """The road between two places, for the map."""

    permission_classes = [IsMember]
    throttle_scope = "routes"

    @extend_schema(parameters=[OpenApiParameter(n, float) for n in ("lat", "lng", "to_lat", "to_lng")], responses=OpenApiTypes.OBJECT)
    def get(self, request):
        def read(name, limit):
            return serializers.FloatField(min_value=-limit, max_value=limit).run_validation(request.query_params.get(name))

        return Response(way((read("lat", 90), read("lng", 180)), (read("to_lat", 90), read("to_lng", 180)), request.query_params.get("kind")))
