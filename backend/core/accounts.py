"""Password guessing protection and password reset by SMS."""
import logging
import secrets
import threading
import urllib.parse
import urllib.request
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.backends import ModelBackend
from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from .models import ResetCode, User

log = logging.getLogger(__name__)

MAX_FAILURES, LOCK_SECONDS = 10, 15 * 60
CODE_MINUTES, CODE_TRIES, CODES_PER_HOUR = 10, 5, 3


def _key(phone):
    return f"login-failures:{str(phone)[:20]}"


def is_locked(phone):
    return cache.get(_key(phone), 0) >= MAX_FAILURES


class LockingBackend(ModelBackend):
    """After ten wrong passwords an account rests for 15 minutes, in the app and in /admin/."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        phone = username if username is not None else kwargs.get(User.USERNAME_FIELD)
        if phone is None or is_locked(phone):
            return None
        user = super().authenticate(request, username=phone, password=password)
        if user is None:
            cache.add(_key(phone), 0, LOCK_SECONDS)
            try:
                cache.incr(_key(phone))
            except ValueError:
                pass  # expired in between
        else:
            cache.delete(_key(phone))
        return user


# --- SMS ---


def sms_ready():
    return settings.DEBUG or bool(settings.SPARROW_SMS_TOKEN)


def send_sms(phone, text):
    if not settings.SPARROW_SMS_TOKEN:
        if settings.DEBUG:
            print(f"\n  SMS to {phone}: {text}\n", flush=True)  # local development only
        return
    data = urllib.parse.urlencode(
        {
            "token": settings.SPARROW_SMS_TOKEN, "from": settings.SPARROW_SMS_FROM,
            "to": phone.removeprefix("+977"), "text": text,
        }
    ).encode()

    def go():
        try:
            urllib.request.urlopen("https://api.sparrowsms.com/v2/sms/", data, timeout=10).close()
        except Exception as e:
            log.error("SMS could not be sent: %s", type(e).__name__)

    threading.Thread(target=go, daemon=True).start()


SMS_TEXT = {
    "en": "{code} is your Chalak code. It works for 10 minutes. Never share it.",
    "ne": "तपाईंको Chalak कोड {code} हो। १० मिनेटसम्म चल्छ। कसैलाई नदिनुहोस्।",
}


def send_code(phone):
    """Says nothing about whether the number has an account."""
    user = User.objects.filter(phone=phone, is_active=True).first()
    if user is None:
        return
    hour_ago = timezone.now() - timedelta(hours=1)
    if user.reset_codes.filter(created_at__gte=hour_ago).count() >= CODES_PER_HOUR:
        return
    code = f"{secrets.randbelow(10**6):06d}"
    ResetCode.objects.create(user=user, code_hash=make_password(code))
    send_sms(user.phone, SMS_TEXT[user.language].format(code=code))


def use_code(phone, code):
    """The user, if this is their newest code and it is still good."""
    with transaction.atomic():
        entry = (
            ResetCode.objects.select_for_update()
            .filter(
                user__phone=phone, user__is_active=True,
                created_at__gte=timezone.now() - timedelta(minutes=CODE_MINUTES),
            )
            .order_by("-created_at").first()
        )
        if entry is None or entry.used or entry.tries >= CODE_TRIES:
            return None
        entry.tries += 1
        entry.save(update_fields=["tries"])
        return entry if check_password(code, entry.code_hash) else None


def set_password(user, password):
    """A new password signs out every other device (see CHECK_REVOKE_TOKEN)."""
    user.set_password(password)
    user.save(update_fields=["password"])
    user.reset_codes.update(used=True)
    cache.delete(_key(user.phone))
