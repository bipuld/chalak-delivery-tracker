"""Live updates over WebSockets: positions, deliveries, chat, notifications and calls.

A browser or phone cannot put an Authorization header on a WebSocket, and a
JWT in the URL ends up in access logs. So the client first asks the API for a
ticket: signed, valid for 60 seconds, useless for anything else.
"""
import asyncio
import time

from asgiref.sync import async_to_sync
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from channels.layers import get_channel_layer
from django.conf import settings
from django.core import signing
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.http import Http404
from urllib.parse import parse_qs

from .models import Call, CallMember, User

SALT = "live-ticket"
TICKET_SECONDS = 60
WAITING = set()  # keeps the short waits below alive


def make_ticket(user):
    return signing.dumps(user.pk, salt=SALT)


def read_ticket(ticket):
    try:
        pk = signing.loads(ticket, salt=SALT, max_age=TICKET_SECONDS)
    except signing.BadSignature:
        return None
    return User.objects.filter(pk=pk, is_active=True, company__isnull=False).first()


def group_name(company_id):
    return f"company_{company_id}"


def user_group(user_id):
    return f"user_{user_id}"


def _send(group, message):
    """Send once the database change is really saved."""

    def send():
        async_to_sync(get_channel_layer().group_send)(group, {"type": "push", "message": message})

    transaction.on_commit(send, robust=True)


def broadcast(company_id, message):
    """To every dispatcher of the company."""
    _send(group_name(company_id), message)


def tell(user_id, message):
    """To every open app of one person."""
    _send(user_group(user_id), message)


def tell_many(messages):
    """[(user id, message), ...] in one go, so a message to many people is not slower."""
    messages = list(messages)

    async def send():
        layer = get_channel_layer()
        await asyncio.gather(*(layer.group_send(user_group(u), {"type": "push", "message": m}) for u, m in messages))

    if messages:
        transaction.on_commit(lambda: async_to_sync(send)(), robust=True)


def staff_group(company_id):
    return f"staff_{company_id}"


def _ticket(scope):
    return parse_qs(scope["query_string"].decode()).get("ticket", [""])[0]


class LiveConsumer(AsyncJsonWebsocketConsumer):
    groups_joined = ()
    user = None
    window, count = 0.0, 0

    async def connect(self):
        user = await database_sync_to_async(read_ticket)(_ticket(self.scope))
        if user is None:
            await self.close(code=4401)
            return
        self.user = user
        self.groups_joined = [user_group(user.pk), staff_group(user.company_id)]
        if user.role == User.Role.DISPATCHER:  # drivers never see each other's positions
            self.groups_joined.append(group_name(user.company_id))
        for group in self.groups_joined:
            await self.channel_layer.group_add(group, self.channel_name)
        await self.accept()
        await self.hello()

    async def disconnect(self, code):
        for group in self.groups_joined:
            await self.channel_layer.group_discard(group, self.channel_name)
        if self.user:
            from . import rooms

            at = await database_sync_to_async(rooms.goodbye)(self.user)
            await self.presence(False, at.isoformat())

    async def hello(self):
        from . import rooms

        if await database_sync_to_async(rooms.hello)(self.user):
            await self.presence(True)

    async def presence(self, online, at=None):
        await self.channel_layer.group_send(staff_group(self.user.company_id), {
            "type": "push",
            "message": {"type": "presence", "user": self.user.pk, "role": self.user.role, "online": online, "last_seen": at},
        })

    async def receive(self, text_data=None, bytes_data=None, **kwargs):
        if text_data and len(text_data) < 500:
            await super().receive(text_data=text_data, **kwargs)

    async def receive_json(self, content, **kwargs):
        """Small signs of life: hello, typing, received and read."""
        now = time.monotonic()
        if now - self.window > 10:
            self.window, self.count = now, 0
        self.count += 1
        if self.count > 60 or not isinstance(content, dict):
            return
        if content.get("type") == "hello":
            await self.hello()
        elif content.get("type") in ("typing", "got", "read"):
            await database_sync_to_async(self.sign)(content)

    def sign(self, content):
        from . import rooms

        try:
            room = rooms.find(self.user, content.get("chat"))
        except Http404:
            return
        upto = content.get("id")
        if content["type"] == "typing":
            rooms.typing(self.user, room)
        elif type(upto) is int and 0 < upto < 2**63:
            rooms.mark(self.user, room, **{content["type"]: upto})

    async def push(self, event):
        await self.send_json(event["message"])


def in_call(user):
    """Calls this person takes part in now."""
    return (Q(caller=user) & ~Q(room__kind="team")) | Q(answered_by=user) | Q(members__in=CallMember.objects.filter(user=user, left_at=None))


def in_call_key(call_id, user_id):
    return f"in-call:{call_id}:{user_id}"


class CallConsumer(AsyncJsonWebsocketConsumer):
    """Passes connection details between the people in a call. Each message says who sent it,
    and may name the one person it is for. Sound and
    picture go directly between them, encrypted, and never through this server."""

    group = None
    GONE_SECONDS = 20  # time to come back after a lost connection

    async def connect(self):
        call_id = self.scope["url_route"]["kwargs"]["call"]
        user = await database_sync_to_async(read_ticket)(_ticket(self.scope))
        if user is None or not await database_sync_to_async(self.may_join)(user, call_id):
            await self.close(code=4401)
            return
        self.group, self.name, self.call_id = f"call_{call_id}", user.name, str(call_id)
        self.me = await database_sync_to_async(self.card)(user)
        # The same person on another device, or an old connection of this one, gives way.
        await self.channel_layer.group_send(self.group, {"type": "replaced", "by": self.channel_name, "user": user.pk})
        await self.channel_layer.group_add(self.group, self.channel_name)
        await cache.aset(in_call_key(call_id, user.pk), self.channel_name, 5 * 3600)
        await self.accept()
        await self.relay({"kind": "hello"})

    @staticmethod
    def may_join(user, call_id):
        return Call.objects.filter(pk=call_id, state=Call.State.ACTIVE).filter(in_call(user)).exists()

    @staticmethod
    def card(user):
        from .people import card

        return card(user)

    async def replaced(self, event):
        if event["user"] == self.me["id"] and event["by"] != self.channel_name:
            await self.send_json({"kind": "moved"})
            await self.close()

    async def disconnect(self, code):
        if self.group:
            await self.channel_layer.group_discard(self.group, self.channel_name)
            key = in_call_key(self.call_id, self.me["id"])
            if await cache.aget(key) == self.channel_name:
                await self.relay({"kind": "bye"})
                await cache.adelete(key)
                task = asyncio.create_task(self.gone(key))
                WAITING.add(task)
                task.add_done_callback(WAITING.discard)

    async def gone(self, key):
        await asyncio.sleep(self.GONE_SECONDS)
        if await cache.aget(key) is None:
            from .talk import vanished

            await database_sync_to_async(vanished)(self.call_id, self.me["id"])

    async def receive(self, text_data=None, bytes_data=None, **kwargs):
        if text_data and len(text_data) < 64_000:
            await super().receive(text_data=text_data, **kwargs)

    async def receive_json(self, content, **kwargs):
        if isinstance(content, dict) and content.get("kind") in ("hello", "offer", "answer", "ice", "leave", "cam"):
            await self.relay(content)
            if content["kind"] == "leave":
                from .talk import vanished

                await database_sync_to_async(vanished)(self.call_id, self.me["id"])
        elif settings.DEBUG and isinstance(content, dict) and content.get("kind") == "log":
            print(f"  Call: {self.name} {str(content.get('what'))[:80]!r}", flush=True)

    async def relay(self, message):
        await self.channel_layer.group_send(
            self.group, {"type": "signal", "from": self.channel_name, "message": {**message, "from": self.me}}
        )

    async def signal(self, event):
        if event["from"] != self.channel_name and event["message"].get("to") in (None, self.me["id"]):
            await self.send_json(event["message"])
