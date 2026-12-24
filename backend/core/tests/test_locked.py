import uuid

from django.test import TestCase
from django.utils import timezone

from core import planner
from core.models import Company, Delivery, Trip, User

from .test_api import PW, client


class NotVerified(TestCase):
    """Until the office has confirmed who a driver is, the driver reaches only the office."""

    def setUp(self):
        self.company = Company.objects.create(name="A", require_verification=True)
        make = lambda n, name, role="driver": User.objects.create_user(f"980000000{n}", PW, name=name, role=role, company=self.company)
        self.boss, self.new, self.old = make(0, "Boss", "dispatcher"), make(1, "New"), make(2, "Old")
        User.objects.filter(pk=self.old.pk).update(identity="verified")
        self.delivery = Delivery.objects.create(company=self.company, driver=self.new, customer_name="C", customer_phone="9811111111", address="X", status="assigned", lat=27.7, lng=84.4)

    def test_nothing_of_the_company_is_visible(self):
        me = client(User.objects.get(pk=self.new.pk))
        for path in ("deliveries/", f"deliveries/{self.delivery.pk}/", "vehicles/", "trips/", "cash/", "places/?q=abc", "chats/team/", f"chats/direct-{self.old.pk}/"):
            self.assertIn(me.get(f"/api/{path}").status_code, (403, 404), path)
        self.assertEqual({p["name"] for p in me.get("/api/people/").data}, {"Boss", "New"})
        self.assertEqual([c["key"] for c in me.get("/api/chats/").data["chats"]], [f"office-{self.new.pk}"])

    def test_what_is_needed_to_get_in_works(self):
        me = client(User.objects.get(pk=self.new.pk))
        for path in ("me/", "identity/", "notifications/", "chats/"):
            self.assertEqual(me.get(f"/api/{path}").status_code, 200, path)
        said = me.post(f"/api/chats/office-{self.new.pk}/", {"client_id": str(uuid.uuid4()), "text": "Hello"}, format="json")
        self.assertEqual(said.status_code, 201)

    def test_no_work_for_them(self):
        boss = client(self.boss)
        self.assertIn("driver", boss.post(f"/api/deliveries/{self.delivery.pk}/assign/", {"driver": self.new.pk}, format="json").data)
        self.assertIn("driver", boss.post("/api/deliveries/", {"customer_name": "D", "customer_phone": "9822222222", "address": "Y", "driver": self.new.pk}, format="json").data)
        Delivery.objects.update(driver=None, status="pending")
        self.assertEqual({r["driver"] for r in planner.plan(self.company)}, {self.old.pk})

    def test_verified_or_on_the_road_goes_on(self):
        self.assertEqual(client(User.objects.get(pk=self.old.pk)).get("/api/deliveries/").status_code, 200)
        trip = Trip.objects.create(id=uuid.uuid4(), company=self.company, driver=self.new, started_at=timezone.now())
        self.assertEqual(client(User.objects.get(pk=self.new.pk)).get("/api/deliveries/").status_code, 200)
        trip.ended_at = timezone.now()
        trip.save()
        self.assertEqual(client(User.objects.get(pk=self.new.pk)).get("/api/deliveries/").status_code, 403)

    def test_a_new_company_asks_for_it(self):
        r = client().post("/api/auth/register/", {"company_name": "B", "name": "Bo", "phone": "9833333333", "email": "bo@example.com", "password": PW}, format="json")
        self.assertTrue(r.data["user"]["must_verify"])
