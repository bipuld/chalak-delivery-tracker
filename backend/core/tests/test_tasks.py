import json
import urllib.error
from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from kombu.exceptions import OperationalError

from core import jobs, mail, notify, tasks
from core.models import Company, EmailCode, Invitation, User, Webhook

from .test_api import PW, client


@override_settings(BREVO_API_KEY="k", DEFAULT_FROM_EMAIL="Chalak <office@example.com>")
class Work(TestCase):
    def setUp(self):
        cache.clear()

    def ask(self):
        return client().post("/api/auth/register/code/", {"email": "bo@example.com"}, format="json").data

    def failed(self, ticket):
        return client().post("/api/auth/code-sent/", ticket, format="json").data["failed"]

    def refusal(self, code):
        return urllib.error.HTTPError("https://api.brevo.com", code, "no", {}, None)

    def test_a_mail_that_fails_for_a_moment_is_sent_again(self):
        with mock.patch.object(mail.urllib.request, "urlopen", side_effect=[OSError, self.refusal(503), mock.DEFAULT]) as door:
            ticket = self.ask()
        self.assertEqual((door.call_count, self.failed(ticket)), (3, False))

    def test_a_refused_mail_is_not_tried_again_and_does_not_count(self):
        with mock.patch.object(mail.urllib.request, "urlopen", side_effect=self.refusal(401)) as door:
            ticket = self.ask()
        self.assertEqual((door.call_count, self.failed(ticket), EmailCode.objects.count()), (1, True, 0))
        self.assertFalse(self.failed({"ticket": "made up"}))

    def test_an_invitation_knows_that_it_arrived(self):
        boss = User.objects.create_user("+15125550100", PW, name="Boss", company=Company.objects.create(name="K", country="US"), email="b@example.com", email_verified=True)
        with mock.patch.object(mail.urllib.request, "urlopen", side_effect=OSError):
            made = client(boss).post("/api/invitations/", {"name": "Ana", "email": "ana@example.com"}, format="json").data
        self.assertEqual((made["delivered"], made["sending"]), (False, True))
        Invitation.objects.update(sent_at=timezone.now() - timedelta(minutes=5))
        self.assertFalse(client(boss).get("/api/invitations/").data[0]["sending"])
        with mock.patch.object(mail.urllib.request, "urlopen"):
            self.assertTrue(client(boss).post(f"/api/invitations/{made['id']}/").data["delivered"])

    def test_push_and_webhooks_are_tried_again(self):
        with mock.patch.object(notify, "_send", side_effect=[OSError, None]) as door:
            jobs.run(tasks.send_push, [{"to": "x"}])
        self.assertEqual(door.call_count, 2)
        hook = Webhook.objects.create(company=Company.objects.create(name="K"), url="https://example.com/x")
        with mock.patch("core.connect.post", side_effect=[500, 200]) as door:
            jobs.run(tasks.send_webhook, str(hook.pk), json.dumps({"event": "x"}))
        self.assertEqual(door.call_count, 2)
        Webhook.objects.update(active=False)
        with mock.patch("core.connect.post") as door:
            jobs.run(tasks.send_webhook, str(hook.pk), "{}")
        door.assert_not_called()

    def test_work_is_done_even_when_the_queue_is_away(self):
        with mock.patch.object(tasks.send_push, "apply_async", side_effect=OperationalError), mock.patch.object(tasks.send_push, "apply") as here, mock.patch.object(jobs.threading, "Thread") as thread:
            jobs.run(tasks.send_push, [])
            thread.call_args.kwargs["target"](*thread.call_args.kwargs["args"])
        here.assert_called_once_with(([],))

    def test_the_night(self):
        code = EmailCode.objects.create(email="a@example.com", purpose="register", code_hash="x")
        tasks.tidy.delay()
        self.assertEqual(EmailCode.objects.count(), 1)
        EmailCode.objects.filter(pk=code.pk).update(created_at=timezone.now() - timedelta(days=3))
        with override_settings(KEEP_DAYS={"purge_media": 0, "purge_locations": 30}), mock.patch.object(tasks, "call_command") as command:
            tasks.tidy.delay()
        self.assertEqual(EmailCode.objects.count(), 0)
        self.assertEqual([c.args[0] for c in command.call_args_list], ["flushexpiredtokens", "purge_locations"])
