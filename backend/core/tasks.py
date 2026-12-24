"""The work that runs in the background. Every task can be tried again without harm."""
import logging
from datetime import timedelta

from celery import shared_task, signals
from django.conf import settings
from django.core.management import call_command
from django.db import close_old_connections
from django.utils import timezone

log = logging.getLogger(__name__)
CODE_WAITS = (3, 15, 45)  # seconds; someone is looking at the screen
MAIL_WAITS = (10, 60, 600, 3600)
SMS_WAITS = (3, 20)
PUSH_WAITS = (5, 60)


@signals.task_prerun.connect
@signals.task_postrun.connect
def fresh_connection(**kwargs):
    """A thread that has slept for hours must not use a dead connection to the database."""
    if not settings.CELERY_TASK_ALWAYS_EAGER:
        close_old_connections()


def again(task, waits):
    """The pause before the next try, or None when it was the last one."""
    done = task.request.retries
    return waits[done] if done < len(waits) else None


@shared_task(bind=True, max_retries=None)
def send_mail(self, args, words, mark=None):
    """`mark` names the code or invitation this email carries, to note there how it went."""
    from . import mail
    from .models import EmailCode, Invitation

    result = mail.attempt(*args, **words)
    kind, key = mark or (None, None)
    pause = again(self, CODE_WAITS if kind == "code" else MAIL_WAITS)
    if result == "later" and pause is not None:
        raise self.retry(countdown=pause)
    if kind == "invitation" and result == "sent":
        Invitation.objects.filter(fingerprint=key).update(delivered=True)
    if kind == "code" and result != "sent":
        EmailCode.objects.filter(pk=key).delete()  # an email that never left does not count as one of the five


@shared_task(bind=True, max_retries=None)
def send_sms(self, phone, text):
    from . import accounts

    pause = again(self, SMS_WAITS)
    if not accounts.sms_now(phone, text) and pause is not None:
        raise self.retry(countdown=pause)


@shared_task(bind=True, max_retries=None)
def send_push(self, messages):
    from . import notify

    pause = again(self, PUSH_WAITS)
    if not notify._send_all(messages) and pause is not None:
        raise self.retry(countdown=pause)


@shared_task(bind=True, max_retries=None)
def send_browser(self, device, payload, seconds):
    from . import webpush
    from .models import WebDevice

    found = WebDevice.objects.filter(pk=device).first()
    pause = again(self, PUSH_WAITS)
    if found and not webpush.send(found, payload, seconds) and pause is not None:
        raise self.retry(countdown=pause)


@shared_task(bind=True, max_retries=None)
def send_webhook(self, hook, body):
    from . import connect
    from .models import Webhook

    found = Webhook.objects.filter(pk=hook, active=True).first()
    if found is None:
        return
    ok, _ = connect.deliver(found, body.encode())
    pause = again(self, connect.RETRIES)
    if not ok and pause is not None:
        raise self.retry(countdown=pause)


# --- By the clock (CELERY_BEAT_SCHEDULE) ---


@shared_task
def tidy():
    """Every night: used codes and dead tokens. Old positions, papers and media only where KEEP_..._DAYS is set."""
    from .models import EmailCode, ResetCode

    old = timezone.now() - timedelta(days=2)
    EmailCode.objects.filter(created_at__lt=old).delete()
    ResetCode.objects.filter(created_at__lt=old).delete()
    call_command("flushexpiredtokens")
    for command, days in settings.KEEP_DAYS.items():
        if days > 0:
            call_command(command, days=days)


@shared_task
def learn():
    """Every week: arrival times and failure warnings, from the deliveries that were finished."""
    call_command("train_models")
