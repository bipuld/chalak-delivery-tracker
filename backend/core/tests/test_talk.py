import base64
import json
import uuid
from datetime import timedelta
from io import StringIO
from urllib.parse import urlencode

from asgiref.sync import async_to_sync, sync_to_async
from channels.layers import channel_layers
from channels.testing import WebsocketCommunicator
from unittest import mock

from django.core.management import call_command
from django.test import TransactionTestCase, override_settings
from django.utils import timezone

from config.asgi import application
from core import rooms
from core.live import make_ticket
from core.models import Call, CallMember, Company, Message, User

from .test_api import PW, Base, client

JPEG = base64.b64encode(b"\xff\xd8\xff\xe0" + b"x" * 50).decode()


class ChatTests(Base):
    def say(self, who, text, chat=None, id=None):
        return client(who).post(f"/api/chats/{chat or f'office-{self.driver.pk}'}/", {"client_id": id or str(uuid.uuid4()), "text": text}, format="json")

    def test_thread(self):
        one = str(uuid.uuid4())
        self.assertEqual([self.say(self.driver, "At the gate", id=one).status_code for _ in range(2)], [201, 200])
        self.say(self.driver, "Hello?")
        t = self.b.get("/api/chats/").data
        self.assertEqual((t["unread"], t["chats"][0]["name"], t["chats"][0]["last"]["text"]), (2, "Dri", "Hello?"))
        self.b.post(f"/api/chats/office-{self.driver.pk}/read/")
        self.assertEqual(self.b.get("/api/chats/").data["unread"], 0)
        self.say(self.boss, "Coming")
        self.assertEqual(self.d.get("/api/chats/").data["unread"], 1)
        rows = self.d.get(f"/api/chats/office-{self.driver.pk}/").data
        self.assertEqual([m["text"] for m in rows["messages"]], ["Coming", "Hello?", "At the gate"])
        self.assertEqual(self.say(self.boss, "stolen id", id=one).status_code, 400)
        self.assertEqual(self.say(self.boss, "").status_code, 400)

    def test_nobody_else_gets_in(self):
        for who in (self.driver2, self.stranger, self.their_driver):
            self.assertEqual(self.say(who, "x").status_code, 404)
            self.assertEqual(client(who).get(f"/api/chats/office-{self.driver.pk}/").status_code, 404)
        self.assertFalse(Message.objects.exists())

    def test_everyone_reaches_everyone(self):
        d1, d2 = self.driver, self.driver2
        two = User.objects.create_user("9877777777", PW, name="Two", company=self.co)
        keys = lambda who: {c["key"] for c in client(who).get("/api/chats/").data["chats"]}
        self.assertEqual(keys(d1), {f"office-{d1.pk}", "team", f"direct-{d2.pk}"})
        self.assertEqual(keys(self.boss), {f"office-{d1.pk}", f"office-{d2.pk}", "team", f"direct-{two.pk}"})
        # Each side sees the same conversation under the other person's key.
        self.assertEqual(self.say(d1, "Take one parcel?", f"direct-{d2.pk}").status_code, 201)
        self.assertEqual(self.say(d2, "Yes", f"direct-{d1.pk}").data["chat"], f"direct-{d1.pk}")
        rows = client(d1).get(f"/api/chats/direct-{d2.pk}/").data["messages"]
        self.assertEqual([(m["text"], m["chat"]) for m in rows], [("Yes", f"direct-{d2.pk}"), ("Take one parcel?", f"direct-{d2.pk}")])
        # Private: not even the office reads it, and nobody writes to other companies or themselves.
        for who, key in ((self.boss, f"direct-{d2.pk}"), (d1, f"direct-{self.their_driver.pk}"), (d1, f"direct-{d1.pk}"),
                         (d1, f"direct-{self.boss.pk}"), (d1, "direct-x"), (d1, "nonsense"), (d1, "team-1")):
            self.assertEqual(self.say(who, "x", key).status_code, 404, key)
        self.say(self.boss, "Hello all", "team")
        self.assertEqual(client(d2).get("/api/chats/team/").data["messages"][0]["text"], "Hello all")
        self.assertEqual(client(self.stranger).get("/api/chats/team/").data["messages"], [])

    def test_ticks(self):
        key = f"office-{self.driver.pk}"
        first = self.say(self.boss, "One").data["id"]
        look = lambda: [self.b.get(f"/api/chats/{key}/").data[k] for k in ("got", "read")]
        self.assertEqual(look(), [0, 0])
        self.d.get("/api/chats/")  # the app opened: it has arrived
        self.assertEqual(look(), [first, 0])
        self.d.post(f"/api/chats/{key}/read/")
        self.assertEqual(look(), [first, first])
        rooms.mark(self.driver, rooms.find(self.driver, key), got=1, read=10**9)  # never back, never ahead
        self.assertEqual(look(), [first, first])


class MediaTests(Base):
    VIDEO = b"\x00\x00\x00\x18ftypmp42" + bytes(range(256)) * 20

    def send(self, who, data, chat=None, **query):
        query = urlencode({"client_id": str(uuid.uuid4()), **query})
        return client(who).generic(
            "POST", f"/api/chats/{chat or f'office-{self.driver.pk}'}/media/?{query}", data, content_type="application/octet-stream"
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

    def test_any_file_is_a_download(self):
        r = self.send(self.driver, b"<script>alert(1)</script>", chat=f"direct-{self.driver2.pk}", as_file=1, name="bill ७.html")
        self.assertEqual((r.data["media"], r.data["media_name"], r.data["media_size"]), ("file", "bill ७.html", 25))
        self.assertEqual(self.b.get(f"/api/messages/{r.data['id']}/media/").status_code, 404)
        got = client().get(client(self.driver2).get(f"/api/messages/{r.data['id']}/media/").data["path"])
        self.assertEqual(got["Content-Type"], "application/octet-stream")
        self.assertTrue(got["Content-Disposition"].startswith("attachment"))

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
    def call(self, who, chat=None, **kw):
        kw["chat"] = chat or f"office-{self.driver.pk}"
        return client(who).post("/api/calls/", kw, format="json")

    def act(self, who, call, action):
        return client(who).post(f"/api/calls/{call}/{action}/")

    def test_office_calls_driver(self):
        r = self.call(self.boss, video=True)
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

    def test_two_drivers_and_two_dispatchers(self):
        for a, b in ((self.driver, self.driver2), (self.boss, User.objects.create_user("9877777777", PW, name="Two", company=self.co))):
            r = self.call(a, f"direct-{b.pk}", video=True)
            self.assertEqual((r.status_code, r.data["name"]), (201, b.name))
            pk = r.data["id"]
            seen = client(b).get("/api/calls/").data[0]
            self.assertEqual((seen["name"], seen["chat"]), (a.name, f"direct-{a.pk}"))
            self.assertEqual(self.act(self.stranger, pk, "answer").status_code, 404)
            self.assertEqual(self.act(b, pk, "answer").data["state"], "active")
            self.act(a, pk, "end")

    def test_group_call(self):
        r = self.call(self.driver, "team", video=True)
        pk = r.data["id"]
        self.assertEqual((r.status_code, r.data["group"], r.data["members"], r.data["state"]), (201, True, [self.driver.pk], "active"))
        self.assertEqual(self.act(self.boss, pk, "setup").status_code, 404)  # not inside yet
        self.assertEqual(self.act(self.boss, pk, "answer").data["members"], [self.driver.pk, self.boss.pk])
        joined = self.call(self.driver2, "team")  # calling the group again joins the same call
        self.assertEqual((joined.data["id"], len(joined.data["members"])), (pk, 3))
        self.assertEqual(self.act(self.stranger, pk, "answer").status_code, 404)
        self.assertTrue(self.act(self.driver2, pk, "setup").data["group"])
        self.assertEqual(self.call(self.boss).status_code, 409)  # in a call already
        self.assertEqual(len(self.act(self.driver, pk, "end").data["members"]), 2)  # goes on without its starter
        self.act(self.boss, pk, "end")
        self.assertEqual(self.act(self.driver2, pk, "end").data["state"], "ended")
        self.assertEqual(self.act(self.boss, pk, "answer").status_code, 409)
        self.assertEqual(self.call(self.boss).status_code, 201)

    def test_a_group_call_of_apps_that_are_gone_ends(self):
        pk = self.call(self.driver, "team").data["id"]
        with mock.patch("core.talk.GROUP_LIMIT", 1):
            self.assertEqual(self.act(self.boss, pk, "answer").data["code"], "full")
        CallMember.objects.update(joined_at=timezone.now() - timedelta(minutes=5))
        self.assertEqual(self.b.get("/api/calls/").data[0]["state"], "ended")

    def test_someone_in_a_call_is_busy_for_everyone(self):
        self.call(self.driver, f"direct-{self.driver2.pk}")
        for who, chat in ((self.boss, f"office-{self.driver.pk}"), (self.boss, f"office-{self.driver2.pk}"), (self.driver2, f"direct-{self.driver.pk}")):
            self.assertEqual(self.call(who, chat).status_code, 409)

    def test_driver_calls_office_first_answer_wins(self):
        second = User.objects.create_user("9877777777", PW, name="Two", company=self.co)
        pk = self.call(self.driver).data["id"]
        self.assertEqual(self.act(second, pk, "decline").data["state"], "ringing")
        self.assertEqual(self.act(self.boss, pk, "answer").status_code, 200)
        self.assertEqual(self.act(second, pk, "answer").status_code, 409)
        self.assertEqual(self.act(second, pk, "setup").status_code, 404)

    def test_missed_and_declined(self):
        pk = self.call(self.boss).data["id"]
        Call.objects.update(created_at=timezone.now() - timedelta(minutes=2))
        self.assertEqual(self.d.get("/api/calls/").data[0]["state"], "missed")
        self.assertEqual(self.driver.notifications.get().kind, "missed_call")
        self.assertEqual(self.act(self.driver, pk, "answer").status_code, 409)
        pk = self.call(self.boss).data["id"]
        self.assertEqual(self.act(self.driver, pk, "decline").data["state"], "declined")
        # The office has one dispatcher here, so a no from them is a no.
        pk = self.call(self.driver).data["id"]
        self.assertEqual(self.act(self.boss, pk, "decline").data["state"], "declined")

    def test_company_settings_are_for_the_office(self):
        self.assertFalse(self.b.get("/api/company/").data["require_verification"])
        self.assertEqual(self.d.get("/api/company/").status_code, 403)

    @override_settings(TURN_URL="turn:t.example:3478", TURN_SECRET="s")
    def test_turn_password_is_temporary(self):
        pk = self.call(self.boss).data["id"]
        self.act(self.driver, pk, "answer")
        turn = self.act(self.driver, pk, "setup").data["ice"][-1]
        self.assertTrue(turn["username"].endswith(f":{self.driver.pk}"))
        self.assertEqual(len(base64.b64decode(turn["credential"])), 20)


class PeopleTests(Base):
    def test_photo_and_words_are_seen_by_the_company_alone(self):
        self.assertEqual(self.d.put("/api/me/photo/", {"photo": "aGk="}, format="json").status_code, 400)
        first = self.d.put("/api/me/photo/", {"photo": JPEG}, format="json").data["photo"]
        self.d.patch("/api/me/", {"about": "Always on time", "photo": "x"}, format="json")
        seen = {p["id"]: p for p in self.b.get("/api/people/").data}
        self.assertEqual((seen[self.driver.pk]["photo"], seen[self.driver.pk]["about"]), (first, "Always on time"))
        self.assertTrue(seen[self.driver.pk]["phone"])
        self.assertEqual({p["phone"] for p in self.d.get("/api/people/").data if p["id"] != self.driver.pk}, {""})
        self.assertNotIn(self.driver.pk, [p["id"] for p in client(self.stranger).get("/api/people/").data])
        self.assertEqual(client().get(first)["Content-Type"], "image/jpeg")
        second = self.d.put("/api/me/photo/", {"photo": JPEG}, format="json").data["photo"]
        self.assertNotEqual(first, second)
        self.assertEqual(client().get(first).status_code, 404)  # an old address stops working
        self.assertEqual(self.d.delete("/api/me/photo/").data["photo"], "")
        self.assertEqual(client().get(second).status_code, 404)


class ReactionTests(Base):
    def test_one_sign_each_live_for_the_conversation(self):
        chat = f"/api/chats/office-{self.driver.pk}/"
        pk = self.b.post(chat, {"client_id": str(uuid.uuid4()), "text": "Hi"}, format="json").data["id"]
        react = lambda c, sign: c.put(f"/api/messages/{pk}/react/", {"sign": sign}, format="json")
        react(self.b, "❤️"), react(self.d, "👍")
        self.assertEqual(react(self.d, "😂").data, [{"user": self.boss.pk, "sign": "❤️"}, {"user": self.driver.pk, "sign": "😂"}])
        self.assertEqual(react(self.d, "<b>").status_code, 400)
        for who in (self.driver2, self.stranger):
            self.assertEqual(react(client(who), "👍").status_code, 404)
        react(self.b, "")
        self.assertEqual(self.b.get(chat).data["messages"][0]["reactions"], [{"user": self.driver.pk, "sign": "😂"}])

    def test_profile_photo(self):
        url = f"/api/people/{self.driver.pk}/react/"
        self.assertEqual(self.b.put(url, {"sign": "❤️"}, format="json").status_code, 404)  # no photo yet
        self.d.put("/api/me/photo/", {"photo": JPEG}, format="json")
        self.assertEqual(self.b.put(url, {"sign": "❤️"}, format="json").data, [{"user": self.boss.pk, "sign": "❤️"}])
        self.assertEqual(client(self.stranger).put(url, {"sign": "❤️"}, format="json").status_code, 404)
        self.d.put("/api/me/photo/", {"photo": JPEG}, format="json")
        self.assertEqual([p["reactions"] for p in self.b.get("/api/people/").data if p["id"] == self.driver.pk], [[]])


class PlaceTests(Base):
    PHOTON = {"features": [
        {"properties": {"name": "Hakim Chowk", "countrycode": "NP", "city": "Bharatpur"}, "geometry": {"coordinates": [84.43, 27.68]}},
        {"properties": {"name": "Hakim", "countrycode": "IN"}, "geometry": {"coordinates": [84.4, 26.5]}},
    ]}

    def test_all_of_nepal(self):
        with mock.patch("urllib.request.urlopen", side_effect=OSError):  # works without the outside search
            for q, name in (("pokhara", "Pokhara"), ("दशरथचन्द", "Dasharathchanda"), ("dasharath baitadi", "Dasharathchanda")):
                self.assertTrue(self.d.get("/api/places/", {"q": q}).data[0]["name"].startswith(name), q)
            self.assertEqual(self.d.get("/api/places/", {"q": "x"}).data, [])
        with mock.patch("urllib.request.urlopen") as get:
            get.return_value.__enter__.return_value = StringIO(json.dumps(self.PHOTON))
            for _ in range(2):
                self.assertEqual([p["name"] for p in self.d.get("/api/places/", {"q": "hakim ch"}).data], ["Hakim Chowk"])
            self.assertEqual(get.call_count, 1)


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
        self.assertEqual(send().status_code, 400)  # citizenship has a back page too
        passport = self.d.patch("/api/identity/", {"id_type": "passport"}, format="json").data
        self.assertEqual((passport["required"], "id_card" in passport["documents"]), (["selfie", "licence", "id_card"], False))
        self.d.patch("/api/identity/", {"id_type": "citizenship"}, format="json")
        self.put("id_card"), self.put("id_back")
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
    def setUp(self):
        super().setUp()
        channel_layers.backends.clear()  # each test has its own event loop, so its own connection

    def test_message_notice_and_signalling_reach_the_right_people(self):
        co = Company.objects.create(name="A")
        boss = User.objects.create_user("9811111111", PW, name="B", company=co)
        driver = User.objects.create_user("9811111113", PW, name="D", company=co, role="driver")
        other = User.objects.create_user("9811111114", PW, name="E", company=co, role="driver")
        live = lambda u: WebsocketCommunicator(application, f"/ws/live/?ticket={make_ticket(u)}")
        say = sync_to_async(lambda: client(boss).post(f"/api/chats/office-{driver.pk}/", {"client_id": str(uuid.uuid4()), "text": "Hi"}, format="json"))
        give = sync_to_async(lambda: client(boss).post("/api/deliveries/", {"customer_name": "M", "customer_phone": "9800000009", "address": "C", "driver": driver.pk}, format="json"))

        def ring():
            pk = client(boss).post("/api/calls/", {"chat": f"office-{driver.pk}"}, format="json").data["id"]
            client(driver).post(f"/api/calls/{pk}/answer/")
            return pk

        async def go():
            mine, theirs = live(driver), live(other)
            await mine.connect(), await theirs.connect()
            on = await mine.receive_json_from()
            while on["user"] != other.pk:
                on = await mine.receive_json_from()
            self.assertEqual((on["type"], on["online"]), ("presence", True))
            while not await theirs.receive_nothing():
                await theirs.receive_json_from()
            await say()
            got = await mine.receive_json_from()
            self.assertEqual((got["message"]["text"], got["message"]["chat"]), ("Hi", f"office-{driver.pk}"))
            desk = live(boss)
            await desk.connect()
            while not await desk.receive_nothing():
                await desk.receive_json_from()
            await mine.send_json_to({"type": "read", "chat": f"office-{driver.pk}", "id": got["message"]["id"]})
            self.assertEqual((await desk.receive_json_from())["read"], got["message"]["id"])
            await mine.send_json_to({"type": "typing", "chat": f"office-{driver.pk}"})
            self.assertEqual((await desk.receive_json_from())["name"], "D")
            await theirs.send_json_to({"type": "typing", "chat": f"office-{driver.pk}"})  # not their conversation
            await theirs.send_json_to({"type": "read", "chat": 5, "id": "x"})
            self.assertTrue(await desk.receive_nothing())
            await desk.disconnect()
            while not await mine.receive_nothing():
                await mine.receive_json_from()
            while not await theirs.receive_nothing():
                await theirs.receive_json_from()
            await give()
            self.assertEqual((await mine.receive_json_from())["kind"], "assigned")
            self.assertTrue(await theirs.receive_nothing())
            pk = await sync_to_async(ring)()
            join = lambda u: WebsocketCommunicator(application, f"/ws/call/{pk}/?ticket={make_ticket(u)}")
            self.assertFalse((await join(other).connect())[0])
            a, b = join(boss), join(driver)
            self.assertTrue((await a.connect())[0] and (await b.connect())[0])
            hello = await a.receive_json_from()
            self.assertEqual((hello["kind"], hello["from"]["id"]), ("hello", driver.pk))
            await a.send_json_to({"kind": "ice", "to": 999})  # for someone else
            await a.send_json_to({"kind": "offer", "sdp": 1})
            self.assertEqual((await b.receive_json_from())["sdp"], 1)
            await b.send_json_to({"kind": "nonsense"})
            self.assertTrue(await a.receive_nothing())
            for ws in (a, b, mine, theirs):
                await ws.disconnect()

        async_to_sync(go)()
