from django.utils import timezone

from .views import healthz


class HealthCheck:
    """Answers /healthz before the host name is checked, because a hosting company may ask by an inner address."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        timezone.deactivate()  # each request starts without the clock of the one before
        return healthz(request) if request.path == "/healthz" else self.get_response(request)
