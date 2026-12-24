from django.utils import timezone
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed

from .models import User
from .regions import zone


class CompanyAuth(JWTAuthentication):
    """Also sets the clock: "today" is the company's today. And a driver's older device is signed out."""

    def authenticate(self, request):
        found = super().authenticate(request)
        if found is None:
            return None
        user, token = found
        if user.role == User.Role.DRIVER and user.session and token.get("sid") != user.session:
            raise AuthenticationFailed("Signed in on another device.", code="other_device")
        if user.company_id:
            timezone.activate(zone(user.company))
        return found
