from django.core.management.base import BaseCommand

from core import ml
from core.models import Company


class Command(BaseCommand):
    help = "Learn arrival times and failure risk from each company's finished deliveries. Run weekly."

    def handle(self, *args, **options):
        for company in Company.objects.order_by("pk"):
            for name, train in (("arrival time", ml.train_eta), ("failure risk", ml.train_risk)):
                result = train(company)
                verdict = "in use" if result.pop("kept") else "not used"
                details = ", ".join(f"{k}={v}" for k, v in result.items())
                self.stdout.write(f"{company.pk} {name}: {verdict} ({details})")
