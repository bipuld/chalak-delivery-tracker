from django.utils import timezone
from rest_framework_simplejwt.authentication import JWTAuthentication

from .regions import zone


class CompanyAuth(JWTAuthentication):
    """Also sets the clock: "today" is the company's today."""

    def authenticate(self, request):
        found = super().authenticate(request)
        if found and found[0].company_id:
            timezone.activate(zone(found[0].company))
        return found
