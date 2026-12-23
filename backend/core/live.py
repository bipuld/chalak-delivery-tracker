"""Live updates to dispatchers over a WebSocket.

A browser or phone cannot put an Authorization header on a WebSocket, and a
JWT in the URL ends up in access logs. So the client first asks the API for a
ticket: signed, valid for 30 seconds, useless for anything else.
"""
from asgiref.sync import async_to_sync
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from channels.layers import get_channel_layer
from django.core import signing
from django.db import transaction
from urllib.parse import parse_qs

from .models import User

SALT = "live-ticket"
TICKET_SECONDS = 30


def make_ticket(user):
    return signing.dumps(user.pk, salt=SALT)


def read_ticket(ticket):
    try:
        pk = signing.loads(ticket, salt=SALT, max_age=TICKET_SECONDS)
    except signing.BadSignature:
        return None
    return User.objects.filter(
        pk=pk, is_active=True, role=User.Role.DISPATCHER, company__isnull=False
    ).first()


def group_name(company_id):
    return f"company_{company_id}"


def broadcast(company_id, message):
    """Send once the database change is really saved."""

    def send():
        async_to_sync(get_channel_layer().group_send)(
            group_name(company_id), {"type": "push", "message": message}
        )

    transaction.on_commit(send, robust=True)


class LiveConsumer(AsyncJsonWebsocketConsumer):
    group = None

    async def connect(self):
        ticket = parse_qs(self.scope["query_string"].decode()).get("ticket", [""])[0]
        user = await database_sync_to_async(read_ticket)(ticket)
        if user is None:
            await self.close(code=4401)
            return
        self.group = group_name(user.company_id)
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        if self.group:
            await self.channel_layer.group_discard(self.group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        pass  # one-way channel

    async def push(self, event):
        await self.send_json(event["message"])
