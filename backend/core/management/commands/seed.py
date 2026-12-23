import random
import uuid
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from core import geo
from core.models import (
    Company, Delivery, DeliveryEvent, LocationPoint, Notification, Trip, User, Vehicle,
)

PASSWORD = "demo-chalak-1"
S = Delivery.Status
# Rough points around Narayangadh, Bharatpur and Gaindakot.
PLACES = [
    ("Pulchowk, Narayangadh", 27.6990, 84.4250), ("Lions Chowk, Narayangadh", 27.6935, 84.4275),
    ("Hakim Chowk, Bharatpur", 27.6840, 84.4335), ("Bharatpur Height", 27.6770, 84.4360),
    ("Gaindakot 2, Nawalpur", 27.7090, 84.4120), ("Gaindakot 5, Nawalpur", 27.7030, 84.3990),
    ("Kshetrapur, Bharatpur", 27.6905, 84.4400), ("Belchowk, Narayangadh", 27.6968, 84.4305),
    ("Rambag, Bharatpur", 27.6800, 84.4210), ("Sharadpur, Bharatpur", 27.6655, 84.4290),
]
PEOPLE = ["Anita Poudel", "Bishnu Gurung", "Chandra Adhikari", "Deepa Thapa", "Ganesh Mahato",
          "Hira Chaudhary", "Isha Regmi", "Kamal Sapkota", "Laxmi Rana", "Manoj Kandel"]


class Command(BaseCommand):
    help = "Create an example company with two weeks of activity (development only)."

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("The demo password is public, so seed only runs with DEBUG=1.")
        if User.objects.filter(phone="9800000000").exists():
            self.stdout.write("Demo data is already there.")
            return
        rng = random.Random(7)
        now = timezone.now()
        company = Company.objects.create(name="Narayani Express")
        boss = User.objects.create_user("9800000000", PASSWORD, name="Demo Dispatcher", company=company)
        drivers = [
            User.objects.create_user(
                f"980000000{i}", PASSWORD, name=name, company=company, role=User.Role.DRIVER
            )
            for i, name in enumerate(["Ramesh Tharu", "Sita Magar", "Prakash BK"], 1)
        ]
        vehicles = [
            Vehicle.objects.create(company=company, plate=p, kind=k)
            for p, k in [("ना ५ प ४२१८", "bike"), ("ग १ च ७०३", "van"), ("ना २ ख ११५६", "pickup")]
        ]

        def delivery(status, driver, created, closed=None):
            place, lat, lng = rng.choice(PLACES)
            d = Delivery.objects.create(
                company=company, driver=driver, status=status, customer_name=rng.choice(PEOPLE),
                customer_phone=f"98{rng.randrange(10**7, 10**8)}", address=place,
                lat=lat + rng.uniform(-0.002, 0.002), lng=lng + rng.uniform(-0.002, 0.002),
                cod_amount=rng.choice([0, 0, 450, 780, 1250, 2400, 3999]),
                created_at=created, closed_at=closed,
            )
            steps = [(S.ASSIGNED if driver else S.PENDING, boss, created, "")]
            if status in (S.ON_THE_WAY, S.DELIVERED, S.FAILED):
                out = closed - timedelta(minutes=25) if closed else now - timedelta(minutes=12)
                steps.append((S.ON_THE_WAY, driver, out, ""))
            if closed:
                steps.append((status, driver, closed, "Customer not home" if status == S.FAILED else ""))
            for st, who, at, note in steps:
                DeliveryEvent.objects.create(
                    delivery=d, actor=who, status=st, note=note, occurred_at=at
                )
            return d

        noon = timezone.localtime(now).replace(hour=12, minute=0, second=0, microsecond=0)
        for back in range(1, 14):
            day = noon - timedelta(days=back)
            for driver, vehicle in zip(drivers, vehicles):
                if rng.random() < 0.15:
                    continue
                start = day - timedelta(hours=2, minutes=rng.randrange(40))
                self.trip(rng, company, driver, vehicle, start, 36, open_=False)
                for n in range(rng.randrange(2, 7)):
                    done = start + timedelta(minutes=35 + n * 32)
                    status = S.FAILED if rng.random() < 0.13 else S.DELIVERED
                    delivery(status, driver, start - timedelta(hours=2), done)

        for i, driver in enumerate(drivers[:2]):
            self.trip(rng, company, driver, vehicles[i], now - timedelta(minutes=50), 10, open_=True)
        delivery(S.ON_THE_WAY, drivers[0], now - timedelta(hours=2))
        delivery(S.ON_THE_WAY, drivers[1], now - timedelta(hours=2))
        for driver in (drivers[0], drivers[0], drivers[1], drivers[2]):
            d = delivery(S.ASSIGNED, driver, now - timedelta(hours=1))
            Notification.objects.create(
                user=driver, kind="assigned", delivery=d,
                params={"customer": d.customer_name, "address": d.address},
            )
        for _ in range(3):
            delivery(S.PENDING, None, now - timedelta(minutes=20))
        failed = company.deliveries.filter(status=S.FAILED).first()
        if failed:
            Notification.objects.create(
                user=boss, kind="failed", delivery=failed,
                params={"customer": failed.customer_name, "driver": failed.driver.name,
                        "reason": "Customer not home"},
            )
        self.stdout.write(
            f"Dispatcher 9800000000, drivers 9800000001 to 9800000003, password {PASSWORD}"
        )

    @staticmethod
    def trip(rng, company, driver, vehicle, start, steps, open_):
        trip = Trip.objects.create(
            pk=uuid.UUID(int=rng.getrandbits(128), version=4), company=company, driver=driver,
            vehicle=vehicle, started_at=start,
        )
        stops = [rng.choice(PLACES)[1:] for _ in range(5)]
        points, at = [], start
        for (a, b), (c, d) in zip(stops, stops[1:]):
            for i in range(steps):
                f = i / steps
                at += timedelta(seconds=60)
                points.append(
                    LocationPoint(trip=trip, recorded_at=at, lat=a + (c - a) * f, lng=b + (d - b) * f,
                                  accuracy=8, speed=7)
                )
        LocationPoint.objects.bulk_create(points)
        trip.distance_m = geo.path_length((p.recorded_at, p.lat, p.lng, 8) for p in points)
        trip.ended_at = None if open_ else at + timedelta(minutes=2)
        trip.save()
