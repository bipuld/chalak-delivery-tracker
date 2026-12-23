import json
import time
import urllib.request
import uuid

from django.core.management.base import BaseCommand
from django.utils import timezone

ROUTE = [(27.6990, 84.4250), (27.6935, 84.4275), (27.6840, 84.4335), (27.6770, 84.4360),
         (27.6800, 84.4210), (27.6935, 84.4275), (27.7090, 84.4120), (27.6990, 84.4250)]


class Command(BaseCommand):
    help = "Drive a pretend vehicle around Chitwan through the real API, to watch the live map."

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
        vehicle = next(v for v in self.call("/api/vehicles/") if v["active"])
        trip = str(uuid.uuid4())
        self.op("trip_start", trip=trip, vehicle=vehicle["id"])
        self.stdout.write(f"Driving {vehicle['plate']}. Press Ctrl+C to stop.")
        try:
            for (a, b), (c, d) in zip(ROUTE, ROUTE[1:]):
                for i in range(o["steps"]):
                    f = i / o["steps"]
                    self.op("point", trip=trip, lat=a + (c - a) * f, lng=b + (d - b) * f,
                            accuracy=6, speed=8, recorded_at=timezone.now().isoformat())
                    time.sleep(o["every"])
        except KeyboardInterrupt:
            pass
        self.op("trip_end", trip=trip)
        self.stdout.write("Trip ended.")
