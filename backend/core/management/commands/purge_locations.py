from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from core.models import LocationPoint


class Command(BaseCommand):
    help = "Delete old GPS points. Trip distances and delivery history are kept."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=90)

    def handle(self, *args, days, **options):
        cutoff = timezone.now() - timedelta(days=days)
        n, _ = LocationPoint.objects.filter(recorded_at__lt=cutoff, trip__ended_at__isnull=False).delete()
        self.stdout.write(f"Deleted {n} points older than {days} days.")
