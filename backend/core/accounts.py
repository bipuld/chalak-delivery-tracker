"""Password guessing protection, and three ways back in after a forgotten password:
a code from the office, a code from an authenticator app, or a code by SMS."""
import base64
import hashlib
import hmac
import logging
import math
import secrets
import struct
import time
import urllib.parse
import urllib.request
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.backends import ModelBackend
from django.contrib.auth.hashers import check_password, make_password
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone

from rest_framework_simplejwt.tokens import RefreshToken

from . import mail
from .live import tell
from .models import ResetCode, User
from .regions import DIALS, clean_phone
from .notify import notify

log = logging.getLogger(__name__)

MAX_FAILURES, LOCK_SECONDS = 10, 15 * 60
CODE_MINUTES, CODE_TRIES, CODES_PER_HOUR = 10, 5, 5


def phone_of(typed, password=None):
    """The phone number behind what was typed. Wrong passwords count per person, however they sign in.

    A number typed the way it is dialled at home fits accounts in several countries at most rarely.
    Then the password decides, and without one the person has to type the country code.
    """
    typed = str(typed or "").strip()
    if "@" not in typed:
        phone = clean_phone(typed)
        if User.objects.filter(phone=phone).exists():
            return phone
        if phone.startswith("+"):
            short = phone.removeprefix("+977")
            return short if User.objects.filter(phone=short).exists() else phone
        digits = phone.lstrip("0")
        if not digits.isdecimal() or not 5 <= len(digits) <= 14:
            return phone
        wish = [f"+{dial}{digits}" for dial in DIALS] + ([f"+{phone}"] if phone == digits else [])
        found = list(User.objects.filter(phone__in=wish)[:5])
        if len(found) == 1:
            return found[0].phone
        if password:
            return next((u.phone for u in found if not is_locked(u.phone) and u.check_password(password)), phone)
        return phone
    return User.objects.filter(email=typed.lower()).values_list("phone", flat=True).first() or typed.lower()


def _key(phone):
    return f"login-failures:{str(phone)[:20]}"


def is_locked(phone):
    return cache.get(_key(phone), 0) >= MAX_FAILURES


class LockingBackend(ModelBackend):
    """After ten wrong passwords an account rests for 15 minutes, in the app and in /admin/."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        phone = username if username is not None else kwargs.get(User.USERNAME_FIELD)
        phone = phone_of(phone, password)
        if not phone or is_locked(phone):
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


def _provider(phone):
    """Sparrow SMS reaches Nepal, Twilio the rest of the world."""
    if not phone.startswith("+") or phone.startswith("+977"):
        return "sparrow" if settings.SPARROW_SMS_TOKEN and settings.SPARROW_SMS_FROM else None
    return "twilio" if settings.TWILIO_SID and settings.TWILIO_TOKEN and settings.TWILIO_FROM else None


def sms_ready():
    return bool(_provider("98") or _provider("+1"))


def send_sms(phone, text):
    from . import jobs, tasks

    jobs.run(tasks.send_sms, phone, text)


def sms_now(phone, text):
    """True when the SMS service took it."""
    if _provider(phone) == "twilio":
        door = base64.b64encode(f"{settings.TWILIO_SID}:{settings.TWILIO_TOKEN}".encode()).decode()
        wish = urllib.request.Request(
            f"https://api.twilio.com/2010-04-01/Accounts/{settings.TWILIO_SID}/Messages.json",
            urllib.parse.urlencode({"To": phone, "From": settings.TWILIO_FROM, "Body": text}).encode(),
            {"Authorization": f"Basic {door}"},
        )
    else:
        wish = urllib.request.Request("https://api.sparrowsms.com/v2/sms/", urllib.parse.urlencode({
            "token": settings.SPARROW_SMS_TOKEN, "from": settings.SPARROW_SMS_FROM, "to": phone.removeprefix("+977"), "text": text,
        }).encode())

    try:
        urllib.request.urlopen(wish, timeout=10).close()
    except Exception as e:
        log.error("SMS could not be sent: %s", type(e).__name__)
        return False
    return True


SMS_TEXT = {
    "es": "{code} es su código de Chalak. Sirve por 10 minutos. No lo comparta.",
    "en": "{code} is your Chalak code. It works for 10 minutes. Never share it.",
    "ne": "तपाईंको Chalak कोड {code} हो। १० मिनेटसम्म चल्छ। कसैलाई नदिनुहोस्।",
}


def too_many(typed):
    """Minutes to wait after five codes in an hour, else None. Counts what was typed, so it says nothing about accounts."""
    key = "forgot:" + hashlib.sha256(typed.strip().lower().encode()).hexdigest()
    now = timezone.now().timestamp()
    asked = [t for t in cache.get(key, []) if t > now - 3600]
    if len(asked) >= CODES_PER_HOUR:
        return max(1, math.ceil((asked[0] + 3600 - now) / 60))
    cache.set(key, [*asked, now], 3600)
    return None


def forgot(phone):
    """Says nothing about whether the number has an account."""
    user = User.objects.filter(phone=phone, is_active=True).first()
    if user is None:
        return
    if user.email_verified and mail.ready():
        hour_ago = timezone.now() - timedelta(hours=1)
        if user.reset_codes.filter(created_at__gte=hour_ago).count() < 2 * CODES_PER_HOUR:  # too_many() is what people meet
            mail.later(user.email, "reset", user.language, code=new_code(user), name=user.name, who=mail.person(user))
    elif _provider(user.phone):
        hour_ago = timezone.now() - timedelta(hours=1)
        if user.reset_codes.filter(created_at__gte=hour_ago).count() < 2 * CODES_PER_HOUR:  # too_many() is what people meet
            send_sms(user.phone, SMS_TEXT[user.language].format(code=new_code(user)))
    elif user.role == User.Role.DRIVER and cache.add(f"reset-ask:{user.pk}", 1, 10 * 60):
        office = User.objects.filter(company=user.company, role=User.Role.DISPATCHER, is_active=True)
        notify(office, "reset_ask", name=user.name, person=user.pk)


def new_code(user):
    code = f"{secrets.randbelow(10**6):06d}"
    ResetCode.objects.create(user=user, code_hash=make_password(code))
    return code


def use_code(phone, code):
    """The user, if this is their newest code or one from their authenticator app."""
    with transaction.atomic():
        entry = (
            ResetCode.objects.select_for_update()
            .filter(
                user__phone=phone, user__is_active=True,
                created_at__gte=timezone.now() - timedelta(minutes=CODE_MINUTES),
            )
            .order_by("-created_at").first()
        )
        if entry and not entry.used and entry.tries < CODE_TRIES:
            entry.tries += 1
            entry.save(update_fields=["tries"])
            if check_password(code, entry.code_hash):
                return entry.user
    user = User.objects.filter(phone=phone, is_active=True, totp_on=True).first()
    if user is None:
        return None
    # Few tries a day, because these codes alone open the account.
    key = f"totp-tries:{user.pk}"
    cache.add(key, 0, 24 * 3600)
    try:
        tries = cache.incr(key)
    except ValueError:
        return None  # expired in between: try again
    if tries > TOTP_TRIES_PER_DAY or not check_totp(user, code):
        return None
    cache.delete(key)
    return user


# --- Authenticator app (RFC 6238: SHA-1, 6 digits, 30 seconds, as every such app expects) ---

TOTP_TRIES_PER_DAY = 10


def new_totp_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode()


def totp(secret, step):
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    at = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[at:at + 4])[0] & 0x7FFFFFFF) % 10**6:06d}"


def check_totp(user, code):
    """Allows a clock that is half a minute off. The same code never works twice."""
    now = int(time.time()) // 30
    for step in (now - 1, now, now + 1):
        if hmac.compare_digest(totp(user.totp_secret, step).encode(), code.encode()):
            # The database decides, so two requests at once cannot both win.
            return bool(User.objects.filter(pk=user.pk, totp_last__lt=step).update(totp_last=step))
    return False


def totp_link(user):
    label = urllib.parse.quote(f"Chalak:{user.phone}")
    return f"otpauth://totp/{label}?secret={user.totp_secret}&issuer=Chalak"


def open_session(user, same_device=False):
    """New tokens. A driver's older ones stop working, and the office hears of the other device."""
    if user.role == User.Role.DRIVER and user.company_id:
        before, user.session = user.session, secrets.token_urlsafe(16)
        user.save(update_fields=["session"])
        if before and not same_device:
            tell(user.pk, {"type": "session"})
            office = User.objects.filter(company=user.company, role=User.Role.DISPATCHER, is_active=True)
            notify(office, "new_device", name=user.name, person=user.pk)
    token = RefreshToken.for_user(user)
    token["sid"] = user.session
    return token


def set_password(user, password):
    """A new password signs out every other device (see CHECK_REVOKE_TOKEN)."""
    user.set_password(password)
    user.save(update_fields=["password"])
    user.reset_codes.update(used=True)
    cache.delete(_key(user.phone))
    if user.email_verified and mail.ready():
        mail.later(user.email, "password", user.language, name=user.name, who=mail.person(user))
