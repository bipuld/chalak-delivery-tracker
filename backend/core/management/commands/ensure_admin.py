import os

from django.contrib.auth.password_validation import validate_password
from django.core.management.base import BaseCommand

from core.models import User


class Command(BaseCommand):
    help = "Make the first control panel account from ADMIN_PHONE and ADMIN_PASSWORD, if there is none yet."

    def handle(self, *args, **options):
        phone, password = os.environ.get("ADMIN_PHONE"), os.environ.get("ADMIN_PASSWORD")
        if not phone or not password or User.objects.filter(is_superuser=True).exists():
            return
        validate_password(password, User(phone=phone))
        User.objects.create_superuser(phone, password, name="Admin")
        self.stdout.write(f"Control panel account {phone} created.")
