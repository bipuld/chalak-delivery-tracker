import json
import time
import urllib.request
import uuid

from django.core.management.base import BaseCommand
from django.utils import timezone

from .seed import DEMOS

ROUTE_OF = {code: [p[1:] for p in (*demo["places"][:7], demo["places"][0])] for code, demo in DEMOS.items()}


class Command(BaseCommand):
    help = "Drive a pretend vehicle around the demo city through the real API, to watch the live map."

    def add_arguments(self, parser):
        parser.add_argument("--url", default="http://localhost:8000")
        parser.add_argument("--phone", default="9800000003")
        parser.add_argument("--password", default="demo-chalak-1")
        parser.add_argument("--every", type=float, default=2, help="seconds between positions")
        parser.add_argument("--steps", type=int, default=40, help="positions per stretch of road")

    def call(self, path, body=None):
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        request = urllib.request.Request(
            self.url + path, json.dumps(body).encode() if body is not None else None, headers
        )
        return json.load(urllib.request.urlopen(request, timeout=10))

    def op(self, kind, **data):
        op = {"id": str(uuid.uuid4()), "type": kind, "at": timezone.now().isoformat(), "data": data}
        return self.call("/api/sync/", {"ops": [op]})["results"][0]

    def handle(self, *args, **o):
        self.url, self.token = o["url"].rstrip("/"), None
        self.token = self.call("/api/auth/login/", {"phone": o["phone"], "password": o["password"]})["access"]
        me = self.call("/api/me/")
        route = ROUTE_OF.get(me["country"], ROUTE_OF["NP"])
        # A US demo account starts with 512, so --phone 5125550103 drives around Austin.
        vehicle = next(v for v in self.call("/api/vehicles/") if v["active"])
        trip = str(uuid.uuid4())
        self.op("trip_start", trip=trip, vehicle=vehicle["id"])
        self.stdout.write(f"Driving {vehicle['plate']}. Press Ctrl+C to stop.")
        try:
            for (a, b), (c, d) in zip(route, route[1:]):
                for i in range(o["steps"]):
                    f = i / o["steps"]
                    self.op("point", trip=trip, lat=a + (c - a) * f, lng=b + (d - b) * f,
                            accuracy=6, speed=8, recorded_at=timezone.now().isoformat())
                    time.sleep(o["every"])
        except KeyboardInterrupt:
            pass
        self.op("trip_end", trip=trip)
        self.stdout.write("Trip ended.")
