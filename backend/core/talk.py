"""Messages and calls between everyone in a company, and identity checks."""
import base64
import hashlib
import hmac
import re
import time as clock
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.contrib.staticfiles import finders
from django.core import signing
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.db.models.functions import Substr
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
from django.utils.http import content_disposition_header
from django.views.decorators.clickjacking import xframe_options_exempt
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, extend_schema_serializer, inline_serializer
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from . import mail, rooms
from .live import in_call, in_call_key, make_ticket, tell_many
from .models import Attachment, Call, CallMember, IdentityDocument, Message, Reaction, Room, User
from .notify import notify, push
from .people import card
from .serializers import jpeg
from .services import dispatchers
from .views import IsDispatcher, IsDriver, IsStaff, is_dispatcher

RING_SECONDS = 45
GROUP_LIMIT = 8  # everyone sends to everyone, so more would be too much for a phone


def own_driver(user, pk):
    """A driver of this office, or the driver themself. Drivers never see each other's documents."""
    if not is_dispatcher(user) and user.pk != pk:
        raise Http404
    return get_object_or_404(User, pk=pk, company=user.company, role=User.Role.DRIVER)


# --- Chat -------------------------------------------------------------------


@extend_schema_serializer(component_name="ChatMessage")
class MessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.CharField(source="sender.name", default="")

    class Meta:
        model = Message
        fields = [
            "id", "client_id", "sender", "sender_name", "text", "created_at",
            "media", "media_name", "media_size", "media_width", "media_height", "media_seconds",
        ]
        read_only_fields = [f for f in fields if f not in ("client_id", "text")]
        extra_kwargs = {
            "client_id": {"validators": [], "required": True}, "text": {"required": True, "allow_blank": False},
        }


def message_data(message, key):
    data = MessageSerializer(message).data
    return {**data, "client_id": str(data["client_id"]), "chat": key, "reactions": reactions(message)}


def reactions(target):
    rows = target.reactions if isinstance(target, Message) else target.photo_reactions
    return [{"user": r.user_id, "sign": r.sign} for r in rows.all()]


def give(user, sign, **target):
    """One sign per person. Another replaces it, and none takes it back."""
    if sign not in ("", *Reaction.SIGNS):
        raise ValidationError({"sign": ["Choose one of the signs."]})
    if sign:
        Reaction.objects.update_or_create(user=user, **target, defaults={"sign": sign})
    else:
        Reaction.objects.filter(user=user, **target).delete()


class ChatsView(APIView):
    """Every conversation the person can have, with unread counts and who is online."""

    permission_classes = [IsStaff]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(rooms.overview(request.user, message_data))


class MessagesView(APIView):
    permission_classes = [IsStaff]
    PAGE = 50

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, key):
        room = rooms.find(request.user, key)
        rows = Message.objects.filter(room=room).select_related("sender").prefetch_related("reactions") if room.pk else Message.objects.none()
        before = request.query_params.get("before", "")
        if before.isdecimal():
            rows = rows.filter(id__lt=int(before))
        rows = list(rows[: self.PAGE + 1])
        return Response({
            "messages": [message_data(m, key) for m in rows[: self.PAGE]], "more": len(rows) > self.PAGE,
            **rooms.ticks(room, request.user),
        })

    @extend_schema(request=MessageSerializer, responses=MessageSerializer)
    def post(self, request, key):
        room = rooms.find(request.user, key)
        body = MessageSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return post_message(request.user, room, body.validated_data["client_id"], text=body.validated_data["text"])


MEDIA_WORDS = {
    "en": {"photo": "Photo", "video": "Video", "file": "File"}, "ne": {"photo": "फोटो", "video": "भिडियो", "file": "फाइल"},
    "es": {"photo": "Foto", "video": "Video", "file": "Archivo"},
}


def post_message(me, room, client_id, file=None, **values):
    """Saves a message once, however often it is sent, and tells everyone in the conversation."""
    with transaction.atomic():
        room = rooms.saved(room)
        message, new = Message.objects.get_or_create(client_id=client_id, defaults={"room": room, "sender": me, **values})
        if message.sender_id != me.pk or message.room_id != room.pk:
            raise ValidationError({"client_id": ["Already used."]})
        if new:
            if file:
                Attachment.objects.create(message=message, content_type=file[0], size=len(file[1]), data=file[1])
            people = rooms.members(room)
            tell_many(
                (u.pk, {
                    "type": "message", "message": message_data(message, rooms.key_for(room, u)),
                    "name": rooms.name_for(room, u) if room.kind != Room.Kind.TEAM else "",
                })
                for u in people
            )
            for u in people:
                if u.pk != me.pk:
                    title = f"{me.name}, {room.company.name}" if room.kind == Room.Kind.TEAM else me.name
                    chat = rooms.key_for(room, u)
                    push(
                        u, title, message.text or MEDIA_WORDS[u.language][message.media], {"chat": chat}, photo=me.photo, url=f"/chat/{chat}",
                        image=media_path(message) if message.media == "photo" else "",
                    )
        data = message_data(message, rooms.key_for(room, me))
    return Response(data, status=201 if new else 200)


MAX_PHOTO = 3_000_000
SECRET = "chat-media"
LINK_SECONDS = 2 * 3600


def media_type(data):
    """What the first bytes say it is. The name and type a phone claims are not trusted."""
    if data.startswith(b"\xff\xd8\xff"):
        return "photo", "image/jpeg"
    if data[4:8] == b"ftyp" and data[8:12] not in (b"heic", b"heix", b"mif1", b"avif"):
        return "video", "video/mp4"  # also what iPhones call QuickTime
    if data.startswith(b"\x1a\x45\xdf\xa3"):
        return "video", "video/webm"
    return None, None


class MediaValues(serializers.Serializer):
    as_file = serializers.BooleanField(default=False)
    name = serializers.CharField(max_length=150, allow_blank=True, default="")
    client_id = serializers.UUIDField()
    text = serializers.CharField(max_length=2000, allow_blank=True, default="")
    width = serializers.IntegerField(min_value=0, max_value=20000, default=0)
    height = serializers.IntegerField(min_value=0, max_value=20000, default=0)
    seconds = serializers.IntegerField(min_value=0, max_value=36000, default=0)


class SendMediaView(APIView):
    """A message with a photo (JPEG), a video or any file. The body is the file itself."""

    permission_classes = [IsStaff]
    throttle_scope = "media"

    @extend_schema(parameters=[MediaValues], request={"application/octet-stream": bytes}, responses=MessageSerializer)
    def post(self, request, key):
        room = rooms.find(request.user, key)
        values = MediaValues(data=request.query_params)
        values.is_valid(raise_exception=True)
        v = values.validated_data
        limit = settings.MAX_VIDEO_MB * 1_000_000
        length = request.META.get("CONTENT_LENGTH") or "0"
        data = b"" if length.isdecimal() and int(length) > limit else request._request.read(limit + 1)
        if not data or len(data) > limit:
            return Response({"code": "too_large", "limit_mb": settings.MAX_VIDEO_MB}, status=413)
        # Files are only ever downloaded, never opened as a page of this site.
        kind, content_type = ("file", "application/octet-stream") if v["as_file"] else media_type(data)
        if kind is None or (kind == "photo" and len(data) > MAX_PHOTO):
            return Response({"code": "not_supported"}, status=415)
        return post_message(
            request.user, room, v["client_id"], file=(content_type, data), text=v["text"], media=kind,
            media_name=v["name"] if kind == "file" else "", media_size=len(data),
            media_width=v["width"], media_height=v["height"], media_seconds=v["seconds"],
        )


class MediaLinkView(APIView):
    """An address that a video player can open for two hours, because players cannot sign in."""

    permission_classes = [IsStaff]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, message):
        message = get_object_or_404(Message.objects.select_related("room"), pk=message, attachment__isnull=False)
        if request.user.pk not in {u.pk for u in rooms.members(message.room)}:
            raise Http404
        return Response({"path": media_path(message)})


def media_path(message):
    return f"/api/media/{signing.dumps(message.pk, salt=SECRET)}/"


class FilesView(APIView):
    """What was shared in a conversation: the newest photos and videos, and the newest files."""

    permission_classes = [IsStaff]
    MOST = 24

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, key):
        room = rooms.find(request.user, key)
        rows = Message.objects.filter(room=room).select_related("sender").prefetch_related("reactions") if room.pk else Message.objects.none()
        return Response({
            "pictures": [message_data(m, key) for m in rows.filter(media__in=("photo", "video"))[: self.MOST]],
            "files": [message_data(m, key) for m in rows.filter(media="file")[: self.MOST]],
        })


def media_file(request, token):
    """The bytes, in pieces when asked, so a video starts at once and can be skipped through."""
    try:
        pk = signing.loads(token, salt=SECRET, max_age=LINK_SECONDS)
    except signing.BadSignature:
        raise Http404
    rows = Attachment.objects.filter(message=pk)
    size, content_type, name = rows.values_list("size", "content_type", "message__media_name").first() or (None, None, "")
    if size is None:
        raise Http404
    start, end, status = 0, size - 1, 200
    asked = re.fullmatch(r"bytes=(\d*)-(\d*)", request.headers.get("Range", ""))
    if asked and any(asked.groups()):
        first, last = asked.groups()
        if first:
            start, end = int(first), min(int(last or size - 1), size - 1)
        else:
            start = max(size - int(last), 0)
        if start > end:
            return HttpResponse(status=416, headers={"Content-Range": f"bytes */{size}"})
        end, status = min(end, start + 2_000_000 - 1), 206
    piece = rows.annotate(piece=Substr("data", start + 1, end - start + 1)).values_list("piece", flat=True).get()
    r = HttpResponse(bytes(piece), content_type=content_type, status=status)
    r["Accept-Ranges"], r["Cache-Control"] = "bytes", "private, max-age=7200"
    if content_type == "application/octet-stream":
        r["Content-Disposition"] = content_disposition_header(True, re.sub(r"[\x00-\x1f/\\]", "_", name) or "file")
    r["Cross-Origin-Resource-Policy"] = "cross-origin"
    if status == 206:
        r["Content-Range"] = f"bytes {start}-{end}/{size}"
    return r


def message_for(user, pk):
    """A message, for someone who is in its conversation."""
    message = get_object_or_404(Message.objects.select_related("room__driver", "room__a", "room__b"), pk=pk)
    if user.pk not in {u.pk for u in rooms.members(message.room)}:
        raise Http404
    return message


class ReactView(APIView):
    """A sign for a message, from anyone in the conversation."""

    permission_classes = [IsStaff]

    @extend_schema(request=inline_serializer("React", {"sign": serializers.CharField()}), responses=OpenApiTypes.OBJECT)
    @transaction.atomic
    def put(self, request, message):
        message = get_object_or_404(Message.objects.select_related("room__driver", "room__a", "room__b"), pk=message)
        people = rooms.members(message.room)
        if request.user.pk not in {u.pk for u in people}:
            raise Http404
        sign = serializers.CharField(allow_blank=True, max_length=8).run_validation(request.data.get("sign"))
        give(request.user, sign, message=message)
        now = reactions(message)
        tell_many(
            (u.pk, {
                "type": "reactions", "chat": rooms.key_for(message.room, u), "id": message.pk, "reactions": now,
                "by": request.user.pk, "name": request.user.name, "sign": sign, "mine": message.sender_id == u.pk, "media": message.media,
            })
            for u in people
        )
        return Response(now)


class ReadView(APIView):
    """For apps without a live link at the moment. Otherwise reading goes over the live link."""

    permission_classes = [IsStaff]

    @extend_schema(request=None, responses={204: None})
    @transaction.atomic
    def post(self, request, key):
        room = rooms.find(request.user, key)
        rooms.mark(request.user, room, read=2**62)
        return Response(status=204)


# --- Calls ------------------------------------------------------------------


def inside(call):
    """The ids of everyone in a group call now."""
    return [m.user_id for m in call.members.all() if m.left_at is None]


def call_data(call, viewer):
    room = call.room
    name = rooms.name_for(room, viewer)
    if room.driver_id == viewer.pk:  # the driver sees which dispatcher it is, once that is known
        name = call.caller.name if call.caller_id != viewer.pk else call.answered_by.name if call.answered_by else name
    group = room.kind == Room.Kind.TEAM
    if room.kind == Room.Kind.OFFICE and viewer.pk != room.driver_id:
        other = room.driver_id
    else:
        other = call.answered_by_id if call.caller_id == viewer.pk else call.caller_id
        if room.kind == Room.Kind.DIRECT:
            other = room.b_id if room.a_id == viewer.pk else room.a_id
    return {
        "group": group, "members": inside(call) if group else [], "person": None if group else other,
        "age": max(0, int((timezone.now() - call.created_at).total_seconds())),
        "id": str(call.pk), "chat": rooms.key_for(room, viewer), "name": name, "caller": call.caller_id,
        "video": call.video, "state": call.state, "answered_by": call.answered_by_id,
        "answered_by_name": call.answered_by.name if call.answered_by else "", "created_at": call.created_at.isoformat(),
        "seconds": int((call.ended_at - call.answered_at).total_seconds()) if call.ended_at and call.answered_at else 0,
    }


def announce_call(call):
    tell_many([(u.pk, {"type": "call", "call": call_data(call, u)}) for u in rooms.members(call.room)])


def callees(call):
    ids = set(rooms.across(call.room, call.caller))
    return [u for u in rooms.members(call.room) if u.pk in ids]


def finish(call, state):
    call.state, call.ended_at = state, timezone.now()
    call.save(update_fields=["state", "ended_at"])
    if state == Call.State.MISSED:
        notify(callees(call), "missed_call", name=call.caller.name, person=call.caller_id)
    announce_call(call)


CALL_PARTS = ("room__company", "room__driver", "room__a", "room__b", "caller", "answered_by")


def enter(call, user):
    CallMember.objects.update_or_create(call=call, user=user, defaults={"joined_at": timezone.now(), "left_at": None})
    _forget(call)
    announce_call(call)


def leave(call, user):
    """The last person to leave ends a group call."""
    call.members.filter(user=user, left_at=None).update(left_at=timezone.now())
    _forget(call)
    if inside(call):
        announce_call(call)
    else:
        finish(call, Call.State.ENDED)


def _forget(call):
    getattr(call, "_prefetched_objects_cache", {}).pop("members", None)


def vanished(call_id, user_id):
    """An app that closed without saying goodbye does not stay in the call."""
    with transaction.atomic():
        call = Call.objects.select_for_update(of=("self",)).select_related(*CALL_PARTS).filter(pk=call_id, state=Call.State.ACTIVE).first()
        if call and call.room.kind == Room.Kind.TEAM and user_id in inside(call):
            leave(call, User.objects.get(pk=user_id))


def expire(company):
    """Calls nobody answered, and calls whose apps vanished, do not stay open for ever."""
    now = timezone.now()
    old = Q(state=Call.State.RINGING, created_at__lt=now - timedelta(seconds=RING_SECONDS)) | Q(
        state=Call.State.ACTIVE, answered_at__lt=now - timedelta(hours=4)
    )
    for call in Call.objects.select_for_update(of=("self",)).select_related(*CALL_PARTS).filter(old, company=company):
        finish(call, Call.State.MISSED if call.state == Call.State.RINGING else Call.State.ENDED)
    # Group calls whose people are all gone, for example after the server was restarted.
    for call in Call.objects.select_for_update(of=("self",)).select_related(*CALL_PARTS).filter(
        company=company, state=Call.State.ACTIVE, room__kind=Room.Kind.TEAM
    ):
        for m in call.members.filter(left_at=None, joined_at__lt=now - timedelta(minutes=2)).select_related("user"):
            if not cache.get(in_call_key(call.pk, m.user_id)):
                leave(call, m.user)


def busy(ids):
    return Call.objects.filter(state__in=(Call.State.RINGING, Call.State.ACTIVE)).filter(
        Q(members__in=CallMember.objects.filter(user__in=ids, left_at=None)) |
        (Q(caller__in=ids) & ~Q(room__kind=Room.Kind.TEAM)) | Q(answered_by__in=ids) | Q(room__driver__in=ids) | Q(room__a__in=ids) | Q(room__b__in=ids)
    ).exists()


class CallsView(APIView):
    permission_classes = [IsStaff]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        """Recent calls, and whatever is ringing for someone who has just opened the app."""
        me = request.user
        with transaction.atomic():
            expire(me.company)
        mine = Q(room__kind=Room.Kind.TEAM) | Q(room__a=me) | Q(room__b=me) | (Q(room__kind=Room.Kind.OFFICE) if is_dispatcher(me) else Q(room__driver=me))
        calls = Call.objects.filter(mine, company=me.company).select_related(*CALL_PARTS).prefetch_related("members")
        return Response([call_data(c, me) for c in calls[:30]])

    @extend_schema(
        request=inline_serializer("NewCall", {"chat": serializers.CharField(), "video": serializers.BooleanField()}),
        responses=OpenApiTypes.OBJECT,
    )
    @transaction.atomic
    def post(self, request):
        me = request.user
        room = rooms.find(me, serializers.CharField().run_validation(request.data.get("chat")))
        if room.kind == Room.Kind.TEAM:
            return self.group(me, rooms.saved(room), bool(request.data.get("video")))
        # One call per person at a time. The office as a whole is never busy, because others can answer.
        people = sorted({me.pk, *(x for x in (room.driver_id, room.a_id, room.b_id) if x)})
        list(User.objects.select_for_update().filter(pk__in=people).order_by("pk"))
        expire(me.company)
        if busy(people):
            return Response({"code": "busy"}, status=409)
        call = Call.objects.create(company=me.company, room=rooms.saved(room), caller=me, video=bool(request.data.get("video")))
        announce_call(call)
        for user in callees(call):
            push(user, me.name, {"en": "is calling you", "ne": "कल गर्दै हुनुहुन्छ", "es": "le está llamando"}[user.language], {"call": str(call.pk)}, photo=me.photo, url="/inbox" if user.role == User.Role.DISPATCHER else "/messages")
        return Response(call_data(call, me), status=201)


    @staticmethod
    def group(me, room, video):
        """Starts a call for all staff, or joins the one that is running."""
        list(Room.objects.select_for_update().filter(pk=room.pk))
        list(User.objects.select_for_update().filter(pk=me.pk))
        expire(me.company)
        call = Call.objects.select_related(*CALL_PARTS).filter(room=room, state=Call.State.ACTIVE).first()
        if call:
            return join_group(call, me)
        if busy([me.pk]):
            return Response({"code": "busy"}, status=409)
        call = Call.objects.create(company=me.company, room=room, caller=me, video=video, state=Call.State.ACTIVE, answered_at=timezone.now())
        enter(call, me)
        for user in callees(call):
            push(user, me.company.name, {"en": f"{me.name} started a group call", "ne": f"{me.name} ले समूह कल सुरु गर्नुभयो", "es": f"{me.name} inició una llamada grupal"}[user.language], {"call": str(call.pk)}, photo=me.photo, url="/inbox" if user.role == User.Role.DISPATCHER else "/messages")
        return Response(call_data(call, me), status=201)


def join_group(call, me):
    now = inside(call)
    if me.pk not in now:
        if busy([me.pk]):
            return Response({"code": "busy"}, status=409)
        if len(now) >= GROUP_LIMIT:
            return Response({"code": "full"}, status=409)
        enter(call, me)
    return Response(call_data(call, me))


class CallActionView(APIView):
    permission_classes = [IsStaff]

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    @transaction.atomic
    def post(self, request, call, action):
        me = request.user
        call = get_object_or_404(
            Call.objects.select_for_update(of=("self",)).select_related(*CALL_PARTS), pk=call, company=me.company
        )
        if me.pk not in {u.pk for u in rooms.members(call.room)}:
            raise Http404
        if call.room.kind == Room.Kind.TEAM:
            if action == "answer":
                return join_group(call, me) if call.state == Call.State.ACTIVE else Response({"code": "over"}, status=409)
            if action == "end" and call.state == Call.State.ACTIVE and me.pk in inside(call):
                leave(call, me)
            return Response(call_data(call, me))
        ringing, mine = call.state == Call.State.RINGING, call.caller_id == me.pk
        called = {u.pk for u in callees(call)}
        if action == "answer":
            if not ringing or me.pk not in called:
                return Response({"code": "over"}, status=409)  # someone was faster, or the caller gave up
            call.state, call.answered_by, call.answered_at = Call.State.ACTIVE, me, timezone.now()
            call.save(update_fields=["state", "answered_by", "answered_at"])
            announce_call(call)
        elif action == "decline":
            # One dispatcher declining does not stop the others' phones, if there are others.
            if ringing and called == {me.pk}:
                finish(call, Call.State.DECLINED)
        elif ringing and mine:
            finish(call, Call.State.MISSED)
        elif call.state == Call.State.ACTIVE and me.pk in (call.caller_id, call.answered_by_id):
            finish(call, Call.State.ENDED)
        return Response(call_data(call, me))


def ice_servers(user):
    """How two phones find each other. TURN carries the call when their networks block a direct path."""
    servers = [{"urls": settings.STUN_URL}] if settings.STUN_URL else []
    if settings.TURN_URL and settings.TURN_SECRET:
        name = f"{int(clock.time()) + 4 * 3600}:{user.pk}"  # a password that expires by itself
        password = base64.b64encode(hmac.new(settings.TURN_SECRET.encode(), name.encode(), hashlib.sha1).digest()).decode()
        servers.append({"urls": [u.strip() for u in settings.TURN_URL.split(",")], "username": name, "credential": password})
    return servers


class CallSetupView(APIView):
    """What the call page needs, for the two people in an answered call."""

    permission_classes = [IsStaff]

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, call):
        call = get_object_or_404(
            Call.objects.filter(in_call(request.user)).distinct(), pk=call, state=Call.State.ACTIVE
        )
        return Response(
            {"ticket": make_ticket(request.user), "ice": ice_servers(request.user), "video": call.video,
             "first": call.caller_id == request.user.pk, "me": card(request.user), "group": call.room.kind == Room.Kind.TEAM}
        )


@xframe_options_exempt
def call_page(request, call):
    """Holds no data: the app hands it the ticket after opening it."""
    context = {"call": call}
    if "app" in request.GET:  # the phone app keeps the page itself, script included
        context["script"] = Path(finders.find("core/call.js")).read_text(encoding="utf-8")
    response = render(request, "core/call.html", context)
    response["Permissions-Policy"] = "camera=(self), microphone=(self)"
    response["X-Robots-Tag"] = "noindex"
    return response


# --- Identity check -----------------------------------------------------------


def identity_data(user):
    return {
        "state": user.identity, "note": user.identity_note, "licence_expires": user.licence_expires,
        "checked_at": user.identity_checked_at, "checked_by": user.identity_checked_by.name if user.identity_checked_by else "",
        "documents": list(user.documents.values_list("kind", flat=True)), "required": IdentityDocument.required(user),
        "id_type": user.id_type,
    }


class MyIdentityView(APIView):
    permission_classes = [IsDriver]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(identity_data(request.user))

    @extend_schema(
        request=inline_serializer("Document", {"kind": serializers.CharField(), "photo": serializers.CharField()}),
        responses=OpenApiTypes.OBJECT,
    )
    def put(self, request):
        """One photo. A checked identity must be checked again when a photo changes."""
        me = request.user
        kind = serializers.ChoiceField(IdentityDocument.Kind.choices).run_validation(request.data.get("kind"))
        photo = jpeg(serializers.CharField(max_length=900_000).run_validation(request.data.get("photo")))
        if me.identity == User.Identity.PENDING:
            raise ValidationError({"photo": ["Your documents are being checked."]})
        IdentityDocument.objects.update_or_create(user=me, kind=kind, defaults={"photo": photo})
        if me.identity == User.Identity.VERIFIED:
            me.identity = User.Identity.NONE
            me.save(update_fields=["identity"])
        return Response(identity_data(me))

    @extend_schema(request=inline_serializer("IdType", {"id_type": serializers.CharField()}), responses=OpenApiTypes.OBJECT)
    @transaction.atomic
    def patch(self, request):
        """Another kind of ID needs new photos of it."""
        me = request.user
        kind = serializers.ChoiceField(User.IdType.choices).run_validation(request.data.get("id_type"))
        if me.identity == User.Identity.PENDING:
            raise ValidationError({"id_type": ["Your documents are being checked."]})
        if kind != me.id_type:
            me.documents.filter(kind__in=(IdentityDocument.Kind.ID_CARD, IdentityDocument.Kind.ID_BACK)).delete()
            me.id_type = kind
            me.save(update_fields=["id_type"])
        return Response(identity_data(me))

    @extend_schema(request=inline_serializer("Submit", {"licence_expires": serializers.DateField()}), responses=OpenApiTypes.OBJECT)
    def post(self, request):
        me = request.user
        expires = serializers.DateField().run_validation(request.data.get("licence_expires"))
        if expires < timezone.localdate():
            raise ValidationError({"licence_expires": ["This licence has expired."]})
        have = set(me.documents.values_list("kind", flat=True))
        if not have.issuperset(IdentityDocument.required(me)):
            raise ValidationError({"documents": ["Add every photo first."]})
        with transaction.atomic():
            me.identity, me.identity_note, me.licence_expires = User.Identity.PENDING, "", expires
            me.save(update_fields=["identity", "identity_note", "licence_expires"])
            notify(dispatchers(me.company_id), "identity_new", name=me.name, person=me.pk)
        return Response(identity_data(me))


class IdentityView(APIView):
    """The office checks a driver by looking. No computer decides who someone is."""

    permission_classes = [IsDispatcher]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, driver):
        return Response(identity_data(own_driver(request.user, driver)))

    @extend_schema(
        request=inline_serializer("Review", {"approve": serializers.BooleanField(), "note": serializers.CharField()}),
        responses=OpenApiTypes.OBJECT,
    )
    @transaction.atomic
    def post(self, request, driver):
        person = User.objects.select_for_update().get(pk=own_driver(request.user, driver).pk)
        approve = serializers.BooleanField().run_validation(request.data.get("approve"))
        note = serializers.CharField(max_length=255, allow_blank=True).run_validation(request.data.get("note", ""))
        if person.identity != User.Identity.PENDING:
            raise ValidationError({"detail": "There is nothing to check."})
        if not approve and not note:
            raise ValidationError({"note": ["Say what is wrong, so the driver can fix it."]})
        person.identity = User.Identity.VERIFIED if approve else User.Identity.REJECTED
        person.identity_note = "" if approve else note
        person.identity_checked_at, person.identity_checked_by = timezone.now(), request.user
        person.save(update_fields=["identity", "identity_note", "identity_checked_at", "identity_checked_by"])
        notify([person], "identity_ok" if approve else "identity_no", reason=note)
        if person.email_verified and mail.ready():
            link = request.build_absolute_uri("/get/" if approve else "/identity")
            transaction.on_commit(lambda: mail.later(
                person.email, "verified" if approve else "papers", person.language, link, name=person.name, company=person.company.name, reason=note.rstrip(". "), who=mail.person(person),
            ))
        return Response(identity_data(person))

    @extend_schema(responses={204: None})
    def delete(self, request, driver):
        """Removes the photos and keeps the result, once they are no longer needed."""
        person = own_driver(request.user, driver)
        if person.identity == User.Identity.PENDING:
            raise ValidationError({"detail": "Check the documents first."})
        person.documents.all().delete()
        return Response(status=204)


class DocumentPhotoView(APIView):
    permission_classes = [IsStaff]

    @extend_schema(responses={(200, "image/jpeg"): OpenApiTypes.BINARY})
    def get(self, request, driver, kind):
        document = own_driver(request.user, driver).documents.filter(kind=kind).first()
        if document is None:
            raise Http404
        response = HttpResponse(bytes(document.photo), content_type="image/jpeg")
        response["Cache-Control"] = "no-store"
        return response
