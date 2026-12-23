from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from core.models import Attachment


class Command(BaseCommand):
    help = "Delete old photos and videos from messages. The messages themselves stay."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=180)

    def handle(self, *args, days, **options):
        n, _ = Attachment.objects.filter(message__created_at__lt=timezone.now() - timedelta(days=days)).delete()
        self.stdout.write(f"Deleted {n} photos and videos.")
