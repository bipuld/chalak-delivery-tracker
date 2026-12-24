from django.core.management.base import BaseCommand, CommandError

from core import mail


class Command(BaseCommand):
    help = "Sends a test email: python manage.py testmail you@example.com"

    def add_arguments(self, parser):
        parser.add_argument("to")

    def handle(self, *args, to, **options):
        if not mail.ready():
            raise CommandError("Email is not set up. Set EMAIL_HOST_USER and EMAIL_HOST_PASSWORD, or BREVO_API_KEY and EMAIL_FROM.")
        if not mail.send(to, "test"):
            raise CommandError("It could not be sent. The line above says why. Render's free plan blocks mail servers: use BREVO_API_KEY there.")
        self.stdout.write(self.style.SUCCESS("Sent."))
