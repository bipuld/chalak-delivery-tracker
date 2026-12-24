import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django_app = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402
from django.urls import path  # noqa: E402

from core import jobs  # noqa: E402
from core.live import CallConsumer, LiveConsumer  # noqa: E402

jobs.start()  # only where no separate worker is set up

application = ProtocolTypeRouter(
    {
        "http": django_app,
        "websocket": URLRouter([path("ws/live/", LiveConsumer.as_asgi()), path("ws/call/<uuid:call>/", CallConsumer.as_asgi())]),
    }
)
