import random
import uuid
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from core import geo
from core.models import (
    CashEntry, CashHandover, Company, Delivery, DeliveryEvent, LocationPoint, Message, Notification, Room, Trip, User, Vehicle,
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

CASH = [0, 0, 450, 780, 1250, 2400, 3999]


def near(rng):
    place, lat, lng = rng.choice(PLACES)
    return place, lat + rng.uniform(-0.002, 0.002), lng + rng.uniform(-0.002, 0.002)


def travel_minutes(rng, here, there, at, kind):
    km = geo.metres(*here, *there) / 1000 * 1.35  # roads are longer than a straight line
    speed = 24 if kind == "bike" else 18
    if timezone.localtime(at).hour in (9, 10, 16, 17, 18):
        speed *= 0.65
    return max(2, (4 + km / speed * 60) * rng.lognormvariate(0, 0.2))


class Command(BaseCommand):
    help = "Create an example company with three months of invented activity (development only)."

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("The demo password is public, so seed only runs with DEBUG=1.")
        if User.objects.filter(phone="9800000000").exists():
            self.stdout.write("Demo data is already there.")
            return
        rng = random.Random(7)
        now = timezone.now()
        company = Company.objects.create(name="Narayani Express", phone="056500000")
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

        # Invented patterns, so the predictions have something to find: a few
        # customers are often out, and traffic is slower at rush hour.
        customers = [
            (rng.choice(PEOPLE), f"98{rng.randrange(10**7, 10**8)}", 0.5 if i < 8 else 0.05)
            for i in range(60)
        ]

        def delivery(status, driver, created, closed=None, who=None, place=None, cod=None, out=None, origin=None):
            name, phone, _ = who or rng.choice(customers)
            address, lat, lng = place or near(rng)
            d = Delivery.objects.create(
                company=company, driver=driver, status=status, customer_name=name,
                customer_phone=phone, address=address, lat=lat, lng=lng,
                cod_amount=rng.choice(CASH) if cod is None else cod,
                created_at=created, closed_at=closed,
            )
            steps = [(S.ASSIGNED if driver else S.PENDING, boss, created, "")]
            if status in (S.ON_THE_WAY, S.DELIVERED, S.FAILED):
                steps.append((S.ON_THE_WAY, driver, out or now - timedelta(minutes=12), ""))
            if closed:
                steps.append((status, driver, closed, "Customer not home" if status == S.FAILED else ""))
            for st, actor, at, note in steps:
                here = origin if st == S.ON_THE_WAY and origin else (None, None)
                DeliveryEvent.objects.create(
                    delivery=d, actor=actor, status=st, note=note, occurred_at=at, lat=here[0], lng=here[1]
                )
            return d

        noon = timezone.localtime(now).replace(hour=12, minute=0, second=0, microsecond=0)
        for back in range(90, 0, -1):
            day = noon - timedelta(days=back)
            for driver, vehicle in zip(drivers, vehicles):
                if rng.random() < 0.15:
                    continue
                start = day - timedelta(hours=3, minutes=rng.randrange(40))
                # Full GPS routes only for the last two weeks, to keep this quick.
                self.trip(rng, company, driver, vehicle, start, 110 if back < 14 else 0, open_=False)
                at, here = start + timedelta(minutes=10), near(rng)[1:]
                for _ in range(rng.randrange(3, 8)):
                    place, who, cod = near(rng), rng.choice(customers), rng.choice(CASH)
                    done = at + timedelta(minutes=travel_minutes(rng, here, place[1:], at, vehicle.kind))
                    status = S.FAILED if rng.random() < who[2] + (cod > 2000) * 0.06 else S.DELIVERED
                    delivery(status, driver, start - timedelta(hours=1), done, who, place, cod, at, here)
                    at, here = done + timedelta(minutes=rng.randrange(5, 70)), place[1:]

        r, s = drivers[0], drivers[1]
        office = {d.pk: Room.objects.create(company=company, kind="office", driver=d) for d in (r, s)}
        team = Room.objects.create(company=company, kind="team")
        pair = Room.objects.create(company=company, kind="direct", a=r, b=s)
        talk = [
            (office[s.pk], boss, 55, "The van is ready. Papers are in the glove box."),
            (office[s.pk], s, 52, "धन्यवाद, निस्किएँ।"),
            (team, boss, 45, "Good morning everyone. The bridge is busy until ten, please take the bypass."),
            (office[r.pk], boss, 38, "Morning Ramesh. Please do Lions Chowk first, the customer leaves at noon."),
            (office[r.pk], r, 36, "Okay, going there now."),
            (pair, r, 20, "Sita, can you take one parcel for Rambag?"),
            (pair, s, 18, "Yes, meet me at Hakim Chowk."),
            (office[r.pk], r, 9, "Road is closed near Pulchowk. I will be 10 minutes late."),
        ]
        for room, sender, ago, text in talk:
            m = Message.objects.create(room=room, sender=sender, text=text)
            Message.objects.filter(pk=m.pk).update(created_at=now - timedelta(minutes=ago))
        User.objects.filter(pk=drivers[0].pk).update(
            identity=User.Identity.VERIFIED, identity_checked_at=now - timedelta(days=30), identity_checked_by=boss,
            licence_expires=timezone.localdate() + timedelta(days=900),
        )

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
        # Older cash is handed over, and some customers left stars.
        for driver in drivers:
            done = company.deliveries.filter(driver=driver, status=S.DELIVERED)
            total = sum(d.cod_amount for d in done.filter(closed_at__lt=now - timedelta(days=2)))
            old = now - timedelta(days=2)
            for d in done.order_by("closed_at"):
                Delivery.objects.filter(pk=d.pk).update(cash_collected=d.cod_amount)
                if d.cod_amount:
                    CashEntry.objects.create(
                        company=company, driver=driver, kind="collected", amount=d.cod_amount, delivery=d, actor=driver, created_at=d.closed_at
                    )
            if total:
                h = CashHandover.objects.create(
                    company=company, driver=driver, amount=total, declared=total, received_by=boss, created_by=boss, created_at=old, answered_at=old
                )
                CashEntry.objects.create(
                    company=company, driver=driver, kind="handed_over", amount=-total, handover=h, actor=boss, created_at=old
                )
            for d in done:
                if rng.random() < 0.3:
                    Delivery.objects.filter(pk=d.pk).update(rating=rng.choice([3, 4, 4, 5, 5, 5, 5]))
        waiting = list(company.deliveries.filter(status__in=(S.PENDING, S.ASSIGNED)))
        Delivery.objects.filter(pk=waiting[0].pk).update(urgent=True)
        Delivery.objects.filter(pk=waiting[-1].pk).update(scheduled_for=timezone.localdate() - timedelta(days=1))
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
        if points:
            LocationPoint.objects.bulk_create(points)
            trip.distance_m = geo.path_length((p.recorded_at, p.lat, p.lng, 8) for p in points)
        else:
            at, trip.distance_m = start + timedelta(hours=7), rng.randrange(9000, 24000)
        trip.ended_at = None if open_ else at + timedelta(minutes=2)
        trip.save()
