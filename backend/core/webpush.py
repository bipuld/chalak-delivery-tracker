"""Notifications for browsers, through the push service of each browser maker (RFC 8030, 8291 and 8292).

The text is encrypted for the one browser it goes to; Google, Mozilla, Apple or Microsoft only pass it on.
The server's key comes from SECRET_KEY, so there is nothing more to set up.
"""
import base64
import hashlib
import hmac
import json
import logging
import os
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit

import jwt
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from django.conf import settings
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import WebDevice

log = logging.getLogger(__name__)
CURVE_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
# Only the browser makers' own services, so nobody can make this server call another address.
SERVICES = ("fcm.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")
MOST = 8  # browsers of one person


def text64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def raw64(text):
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def server_key():
    seed = hmac.new(settings.SECRET_KEY.encode(), b"web-push", hashlib.sha512).digest()
    return ec.derive_private_key(int.from_bytes(seed, "big") % (CURVE_ORDER - 1) + 1, ec.SECP256R1())


def point(key):
    return key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def stretch(salt, secret, info, length):
    return HKDF(hashes.SHA256(), length, salt, info).derive(secret)


def lock(body, p256dh, auth):
    """RFC 8291: readable only with the keys inside that browser."""
    theirs = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw64(p256dh))
    mine, salt = ec.generate_private_key(ec.SECP256R1()), os.urandom(16)
    me = point(mine.public_key())
    secret = stretch(raw64(auth), mine.exchange(ec.ECDH(), theirs), b"WebPush: info\0" + point(theirs) + me, 32)
    key, nonce = stretch(salt, secret, b"Content-Encoding: aes128gcm\0", 16), stretch(salt, secret, b"Content-Encoding: nonce\0", 12)
    return salt + (4096).to_bytes(4, "big") + bytes([len(me)]) + me + AESGCM(key).encrypt(nonce, body + b"\x02", None)


def known_service(endpoint):
    at = urlsplit(endpoint)
    host = at.hostname or ""
    return at.scheme == "https" and at.port in (None, 443) and not at.username and any(host == s or (s[0] == "." and host.endswith(s)) for s in SERVICES)


def send(device, payload, seconds):
    """False when it is worth another try."""
    at = urlsplit(device.endpoint)
    key = server_key()
    about = settings.PUBLIC_URL if settings.PUBLIC_URL.startswith("https://") else "mailto:office@example.com"
    ticket = jwt.encode({"aud": f"{at.scheme}://{at.netloc}", "exp": int(time.time()) + 12 * 3600, "sub": about}, key, algorithm="ES256")
    wish = urllib.request.Request(
        device.endpoint, lock(json.dumps(payload, ensure_ascii=False).encode(), device.p256dh, device.auth), {
            "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": str(seconds), "Urgency": "high",
            "Authorization": f"vapid t={ticket}, k={text64(point(key.public_key()))}",
        },
    )
    try:
        urllib.request.urlopen(wish, timeout=10).close()
    except urllib.error.HTTPError as e:
        if e.code in (400, 401, 403, 404, 410):  # signed out, or notifications switched off there
            device.delete()
            return True
        log.warning("A browser notification was refused: HTTP %s", e.code)
        return e.code != 429 and e.code < 500
    except OSError as e:
        log.warning("A browser notification failed: %s", type(e).__name__)
        return False
    return True


class WebPushView(APIView):
    """This browser wants notifications (POST), or no longer (DELETE)."""

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response({"key": text64(point(server_key().public_key()))})

    @extend_schema(
        request=inline_serializer("Browser", {"endpoint": serializers.CharField(), "p256dh": serializers.CharField(), "auth": serializers.CharField()}), responses={204: None}
    )
    def post(self, request):
        text = lambda k, n: serializers.CharField(max_length=n).run_validation(request.data.get(k))
        endpoint, p256dh, auth = text("endpoint", 600), text("p256dh", 120), text("auth", 40)
        try:
            ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw64(p256dh))
            fits = len(raw64(auth)) == 16
        except ValueError:
            fits = False
        if not fits or not known_service(endpoint):
            raise ValidationError({"endpoint": ["Not a browser's push service."]})
        # A shared computer belongs to whoever signed in last.
        WebDevice.objects.update_or_create(endpoint=endpoint, defaults={"user": request.user, "p256dh": p256dh, "auth": auth})
        old = request.user.browsers.order_by("-id").values_list("pk", flat=True)[MOST:]
        WebDevice.objects.filter(pk__in=list(old)).delete()
        return Response(status=204)

    @extend_schema(responses={204: None})
    def delete(self, request):
        request.user.browsers.filter(endpoint=str(request.data.get("endpoint", ""))).delete()
        return Response(status=204)
