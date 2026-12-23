import base64
import uuid
from datetime import timedelta
from io import StringIO
from urllib.parse import urlencode

from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from django.core.management import call_command
from django.test import TransactionTestCase, override_settings
from django.utils import timezone

from config.asgi import application
from core.live import make_ticket
from core.models import Call, Company, Message, User

from .test_api import PW, Base, client

JPEG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"x" * 50).decode()


class ChatTests(Base):
    def say(self, who, text, thread=None, id=None):
        return client(who).post(f"/api/threads/{thread or self.driver.pk}/", {"client_id": id or str(uuid.uuid4()), "text": text}, format="json")

    def test_thread(self):
        one = str(uuid.uuid4())
        self.assertEqual([self.say(self.driver, "At the gate", id=one).status_code for _ in range(2)], [201, 200])
        self.say(self.driver, "Hello?")
        t = self.b.get("/api/threads/").data
        self.assertEqual((t["unread"], t["threads"][0]["name"], t["threads"][0]["last"]["text"]), (2, "Dri", "Hello?"))
        self.b.post(f"/api/threads/{self.driver.pk}/read/")
        self.assertEqual(self.b.get("/api/threads/").data["unread"], 0)
        self.say(self.boss, "Coming")
        self.assertEqual(self.d.get("/api/threads/").data["unread"], 1)
        rows = self.d.get(f"/api/threads/{self.driver.pk}/").data
        self.assertEqual([m["text"] for m in rows["messages"]], ["Coming", "Hello?", "At the gate"])
        self.assertEqual(self.say(self.boss, "stolen id", id=one).status_code, 400)
        self.assertEqual(self.say(self.boss, "").status_code, 400)

    def test_nobody_else_gets_in(self):
        for who in (self.driver2, self.stranger, self.their_driver):
            self.assertEqual(self.say(who, "x").status_code, 404)
            self.assertEqual(client(who).get(f"/api/threads/{self.driver.pk}/").status_code, 404)
        self.assertFalse(Message.objects.exists())


class MediaTests(Base):
    VIDEO = b"\x00\x00\x00\x18ftypmp42" + bytes(range(256)) * 20

    def send(self, who, data, thread=None, **query):
        query = urlencode({"client_id": str(uuid.uuid4()), **query})
        return client(who).generic(
            "POST", f"/api/threads/{thread or self.driver.pk}/media/?{query}", data, content_type="application/octet-stream"
        )

    def test_photo_with_words(self):
        r = self.send(self.driver, base64.b64decode(JPEG), text="Broken box", width=800, height=600)
        self.assertEqual((r.status_code, r.data["media"], r.data["text"], r.data["media_width"]), (201, "photo", "Broken box", 800))
        link = self.b.get(f"/api/messages/{r.data['id']}/media/").data["path"]
        got = client().get(link)
        self.assertEqual((got.status_code, got["Content-Type"], got.content), (200, "image/jpeg", base64.b64decode(JPEG)))

    def test_video_in_pieces(self):
        r = self.send(self.boss, self.VIDEO, seconds=4)
        self.assertEqual((r.data["media"], r.data["text"]), ("video", ""))
        link = self.d.get(f"/api/messages/{r.data['id']}/media/").data["path"]
        part = client().get(link, HTTP_RANGE="bytes=10-19")
        self.assertEqual((part.status_code, part.content), (206, self.VIDEO[10:20]))
        self.assertEqual(part["Content-Range"], f"bytes 10-19/{len(self.VIDEO)}")
        self.assertEqual(client().get(link, HTTP_RANGE="bytes=-5").content, self.VIDEO[-5:])
        self.assertEqual(client().get(link, HTTP_RANGE="bytes=99999-").status_code, 416)

    def test_who_and_what_is_refused(self):
        for who in (self.driver2, self.stranger, self.their_driver):
            self.assertEqual(self.send(who, self.VIDEO).status_code, 404)
        pk = self.send(self.driver, self.VIDEO).data["id"]
        for who in (self.driver2, self.stranger, self.their_driver):
            self.assertEqual(client(who).get(f"/api/messages/{pk}/media/").status_code, 404)
        self.assertEqual(client().get("/api/media/made-up/").status_code, 404)
        self.assertEqual(self.send(self.driver, b"<html><script>").status_code, 415)
        with override_settings(MAX_VIDEO_MB=0):
            self.assertEqual(self.send(self.driver, self.VIDEO).status_code, 413)

    def test_sent_twice_is_one_message(self):
        one = str(uuid.uuid4())
        self.assertEqual([self.send(self.driver, self.VIDEO, client_id=one).status_code for _ in range(2)], [201, 200])

    def test_old_files_are_deleted_but_not_messages(self):
        pk = self.send(self.driver, self.VIDEO).data["id"]
        Message.objects.update(created_at=timezone.now() - timedelta(days=200))
        call_command("purge_media", stdout=StringIO())
        self.assertTrue(Message.objects.filter(pk=pk).exists())
        self.assertEqual(self.d.get(f"/api/messages/{pk}/media/").status_code, 404)


class CallTests(Base):
    def call(self, who, **kw):
        return client(who).post("/api/calls/", kw, format="json")

    def act(self, who, call, action):
        return client(who).post(f"/api/calls/{call}/{action}/")

    def test_office_calls_driver(self):
        r = self.call(self.boss, driver=self.driver.pk, video=True)
        pk = r.data["id"]
        self.assertEqual(self.call(self.driver).status_code, 409)
        self.assertEqual(self.act(self.boss, pk, "answer").status_code, 409)
        self.assertEqual(self.act(self.boss, pk, "setup").status_code, 404)  # not answered yet
        self.assertEqual(self.act(self.driver, pk, "answer").data["state"], "active")
        self.assertTrue(self.act(self.boss, pk, "setup").data["first"])
        self.assertFalse(self.act(self.driver, pk, "setup").data["first"])
        for who in (self.driver2, self.stranger):
            self.assertEqual(self.act(who, pk, "setup").status_code, 404)
            self.assertEqual(self.act(who, pk, "end").status_code, 404)
        self.assertEqual(self.act(self.driver, pk, "end").data["state"], "ended")
        self.assertEqual(client().get(f"/call/{pk}/").status_code, 200)

    def test_driver_calls_office_first_answer_wins(self):
        second = User.objects.create_user("9877777777", PW, name="Two", company=self.co)
        pk = self.call(self.driver).data["id"]
        self.assertEqual(self.act(second, pk, "decline").data["state"], "ringing")
        self.assertEqual(self.act(self.boss, pk, "answer").status_code, 200)
        self.assertEqual(self.act(second, pk, "answer").status_code, 409)
        self.assertEqual(self.act(second, pk, "setup").status_code, 404)

    def test_missed_and_declined(self):
        pk = self.call(self.boss, driver=self.driver.pk).data["id"]
        Call.objects.update(created_at=timezone.now() - timedelta(minutes=2))
        self.assertEqual(self.d.get("/api/calls/").data[0]["state"], "missed")
        self.assertEqual(self.driver.notifications.get().kind, "missed_call")
        self.assertEqual(self.act(self.driver, pk, "answer").status_code, 409)
        pk = self.call(self.boss, driver=self.driver.pk).data["id"]
        self.assertEqual(self.act(self.driver, pk, "decline").data["state"], "declined")
        # The office has one dispatcher here, so a no from them is a no.
        pk = self.call(self.driver).data["id"]
        self.assertEqual(self.act(self.boss, pk, "decline").data["state"], "declined")

    def test_company_settings_are_for_the_office(self):
        self.assertFalse(self.b.get("/api/company/").data["require_verification"])
        self.assertEqual(self.d.get("/api/company/").status_code, 403)

    @override_settings(TURN_URL="turn:t.example:3478", TURN_SECRET="s")
    def test_turn_password_is_temporary(self):
        pk = self.call(self.boss, driver=self.driver.pk).data["id"]
        self.act(self.driver, pk, "answer")
        turn = self.act(self.driver, pk, "setup").data["ice"][-1]
        self.assertTrue(turn["username"].endswith(f":{self.driver.pk}"))
        self.assertEqual(len(base64.b64decode(turn["credential"])), 20)


class IdentityTests(Base):
    def put(self, kind, who=None):
        return client(who or self.driver).put("/api/identity/", {"kind": kind, "photo": JPEG}, format="json")

    def test_check(self):
        self.co.require_verification = True
        self.co.save()
        start = lambda: self.sync(self.op("trip_start", trip=str(uuid.uuid4()), vehicle=self.bike.pk))
        self.driver.refresh_from_db()
        self.assertEqual(start(), ["not_verified"])
        day = str(timezone.localdate() + timedelta(days=300))
        send = lambda d=day: self.d.post("/api/identity/", {"licence_expires": d}, format="json")
        self.put("licence")
        self.assertEqual(send().status_code, 400)
        self.put("id_card"), self.put("selfie")
        self.assertEqual(send("2020-01-01").status_code, 400)
        self.assertEqual(send().data["state"], "pending")
        self.assertEqual(self.boss.notifications.get().kind, "identity_new")
        self.driver.refresh_from_db()
        self.assertEqual(self.put("selfie").status_code, 400)
        url = f"/api/identity/{self.driver.pk}/"
        self.assertEqual(self.b.get(url + "selfie/")["Cache-Control"], "no-store")
        for who in (self.driver2, self.stranger):
            self.assertIn(client(who).get(url + "selfie/").status_code, (403, 404))
            self.assertIn(client(who).post(url, {"approve": True}, format="json").status_code, (403, 404))
        self.assertEqual(self.d.post(url, {"approve": True}, format="json").status_code, 403)  # not by yourself
        self.assertEqual(self.b.post(url, {"approve": False}, format="json").status_code, 400)
        self.assertEqual(self.b.post(url, {"approve": True}, format="json").data["state"], "verified")
        self.driver.refresh_from_db()
        self.driver.company.refresh_from_db()
        self.assertEqual(start(), ["ok"])
        self.assertEqual(self.b.delete(url).status_code, 204)
        self.assertEqual(self.b.get(url).data["documents"], [])
        self.assertEqual(self.put("licence").data["state"], "none")  # a new photo means a new check


class LiveTalkTests(TransactionTestCase):
    def test_message_notice_and_signalling_reach_the_right_people(self):
        co = Company.objects.create(name="A")
        boss = User.objects.create_user("9811111111", PW, name="B", company=co)
        driver = User.objects.create_user("9811111113", PW, name="D", company=co, role="driver")
        other = User.objects.create_user("9811111114", PW, name="E", company=co, role="driver")
        live = lambda u: WebsocketCommunicator(application, f"/ws/live/?ticket={make_ticket(u)}")
        say = sync_to_async(lambda: client(boss).post(f"/api/threads/{driver.pk}/", {"client_id": str(uuid.uuid4()), "text": "Hi"}, format="json"))
        give = sync_to_async(lambda: client(boss).post("/api/deliveries/", {"customer_name": "M", "customer_phone": "9800000009", "address": "C", "driver": driver.pk}, format="json"))

        def ring():
            pk = client(boss).post("/api/calls/", {"driver": driver.pk}, format="json").data["id"]
            client(driver).post(f"/api/calls/{pk}/answer/")
            return pk

        async def go():
            mine, theirs = live(driver), live(other)
            await mine.connect(), await theirs.connect()
            await say()
            self.assertEqual((await mine.receive_json_from())["message"]["text"], "Hi")
            await give()
            self.assertEqual((await mine.receive_json_from())["kind"], "assigned")
            self.assertTrue(await theirs.receive_nothing())
            pk = await sync_to_async(ring)()
            join = lambda u: WebsocketCommunicator(application, f"/ws/call/{pk}/?ticket={make_ticket(u)}")
            self.assertFalse((await join(other).connect())[0])
            a, b = join(boss), join(driver)
            self.assertTrue((await a.connect())[0] and (await b.connect())[0])
            self.assertEqual(await a.receive_json_from(), {"kind": "hello"})
            await a.send_json_to({"kind": "offer", "sdp": 1})
            self.assertEqual((await b.receive_json_from())["sdp"], 1)
            await b.send_json_to({"kind": "nonsense"})
            self.assertTrue(await a.receive_nothing())
            for ws in (a, b, mine, theirs):
                await ws.disconnect()

        async_to_sync(go)()
