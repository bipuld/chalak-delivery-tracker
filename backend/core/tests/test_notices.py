import base64
import json
import os
import urllib.error
from unittest import mock

import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.test import TestCase

from core import webpush
from core.models import Notification, User, WebDevice

from .test_api import Base, client

GOOGLE = "https://fcm.googleapis.com/fcm/send/abc"


class Browser:
    """The browser's side: it alone can read what the server locked."""

    def __init__(self):
        self.key, self.auth = ec.generate_private_key(ec.SECP256R1()), os.urandom(16)
        self.card = {"endpoint": GOOGLE, "p256dh": webpush.text64(webpush.point(self.key.public_key())), "auth": webpush.text64(self.auth)}

    def read(self, box):
        salt, size = box[:16], box[20]
        them = box[21:21 + size]
        shared = self.key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), them))
        secret = webpush.stretch(self.auth, shared, b"WebPush: info\0" + webpush.point(self.key.public_key()) + them, 32)
        key, nonce = webpush.stretch(salt, secret, b"Content-Encoding: aes128gcm\0", 16), webpush.stretch(salt, secret, b"Content-Encoding: nonce\0", 12)
        text = AESGCM(key).decrypt(nonce, box[21 + size:], None)
        assert text[-1] == 2
        return json.loads(text[:-1])


class Rfc(TestCase):
    def test_the_example_of_rfc_8291(self):
        """The numbers printed in the standard, so other people's browsers can read ours."""
        raw = webpush.raw64
        mine = ec.derive_private_key(int.from_bytes(raw("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"), "big"), ec.SECP256R1())
        with mock.patch.object(webpush.ec, "generate_private_key", return_value=mine), mock.patch.object(webpush.os, "urandom", return_value=raw("DGv6ra1nlYgDCS1FRnbzlw")):
            box = webpush.lock(b"When I grow up, I want to be a watermelon", "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "BTBZMqHH6r4Tts7J_aSIgg")
        self.assertEqual(base64.urlsafe_b64encode(box).rstrip(b"=").decode(), (
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"))


class NoticeTests(Base):
    def test_a_browser_hears_even_when_chalak_is_closed(self):
        browser = Browser()
        self.assertEqual(self.b.post("/api/web-push/", browser.card, format="json").status_code, 204)
        with mock.patch.object(webpush.urllib.request, "urlopen") as door, self.captureOnCommitCallbacks(execute=True):
            pk = self.new_delivery(driver=self.driver.pk, lat=27.7, lng=84.4)
            self.sync(self.op("status", delivery=pk, status="delivered", lat=27.7, lng=84.4))
        wish = door.call_args[0][0]
        news = browser.read(wish.data)
        self.assertEqual((news["kind"], news["person"], news["url"], news["title"]), ("delivered", self.driver.pk, f"/delivery/{pk}", "Delivered"))
        ticket = wish.headers["Authorization"].split("t=")[1].split(",")[0]
        self.assertEqual(jwt.decode(ticket, webpush.server_key().public_key(), algorithms=["ES256"], audience="https://fcm.googleapis.com")["aud"], "https://fcm.googleapis.com")
        self.assertEqual(self.b.get("/api/web-push/").data["key"], webpush.text64(webpush.point(webpush.server_key().public_key())))

    def test_only_real_push_services(self):
        for bad in ("http://fcm.googleapis.com/x", "https://localhost/x", "https://fcm.googleapis.com.evil.com/x", "https://a@fcm.googleapis.com/x", "https://evilnotify.windows.com/x", "https://fcm.googleapis.com:8443/x"):
            self.assertEqual(self.b.post("/api/web-push/", {**Browser().card, "endpoint": bad}, format="json").status_code, 400, bad)
        self.assertEqual(self.b.post("/api/web-push/", {**Browser().card, "p256dh": "abcd"}, format="json").status_code, 400)

    def test_a_browser_that_is_gone_and_a_shared_computer(self):
        card = Browser().card
        for who in (self.b, self.d):
            who.post("/api/web-push/", card, format="json")
        device = WebDevice.objects.get()
        self.assertEqual(device.user, self.driver)
        with mock.patch.object(webpush.urllib.request, "urlopen", side_effect=urllib.error.HTTPError(GOOGLE, 503, "", {}, None)):
            self.assertFalse(webpush.send(device, {}, 60))
        with mock.patch.object(webpush.urllib.request, "urlopen", side_effect=urllib.error.HTTPError(GOOGLE, 410, "", {}, None)):
            self.assertTrue(webpush.send(device, {}, 60))
        self.assertFalse(WebDevice.objects.exists())

    def test_quiet_groups_filters_and_deleting(self):
        self.assertEqual(self.b.patch("/api/me/", {"muted": ["alert"]}, format="json").status_code, 400)
        self.assertEqual(self.b.patch("/api/me/", {"muted": ["work"]}, format="json").data["muted"], ["work"])
        self.b.post("/api/web-push/", Browser().card, format="json")
        with mock.patch.object(webpush, "send") as send, self.captureOnCommitCallbacks(execute=True):
            pk = self.new_delivery(driver=self.driver.pk, lat=27.7, lng=84.4)
            self.sync(self.op("status", delivery=pk, status="delivered", lat=27.8, lng=84.4))
        self.assertEqual([c.args[1]["kind"] for c in send.call_args_list], ["check"])  # "delivered" is only in the list
        ask = lambda q="": [n["kind"] for n in self.b.get(f"/api/notifications/{q}").data["results"]]
        self.assertEqual((ask(), ask("?group=work"), ask("?group=alert")), (["check", "delivered"], ["delivered"], ["check"]))
        first = self.b.get("/api/notifications/").data["results"][0]
        self.assertEqual(first["person"], self.driver.pk)
        self.assertEqual(self.d.delete(f"/api/notifications/{first['id']}/").status_code, 404)
        self.assertEqual(self.b.delete(f"/api/notifications/{first['id']}/").status_code, 204)
        theirs = Notification.objects.filter(user=self.driver).count()
        self.b.post("/api/notifications/clear/")
        self.assertEqual((ask(), Notification.objects.count()), ([], theirs))

    def test_what_was_shared(self):
        self.assertEqual(self.b.get("/api/chats/team/files/").data, {"pictures": [], "files": []})
        self.assertEqual(client(self.stranger).get(f"/api/chats/office-{self.driver.pk}/files/").status_code, 404)
