from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from core.models import IdentityDocument, User


class Command(BaseCommand):
    help = "Delete identity photos some time after a driver was verified. The result is kept."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=90)

    def handle(self, *args, days, **options):
        n, _ = IdentityDocument.objects.filter(
            user__identity=User.Identity.VERIFIED, user__identity_checked_at__lt=timezone.now() - timedelta(days=days)
        ).delete()
        self.stdout.write(f"Deleted {n} photos.")
