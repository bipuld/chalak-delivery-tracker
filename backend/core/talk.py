"""Chat, calls and identity checks between drivers and their office."""
import base64
import hashlib
import hmac
import re
import time as clock
from datetime import timedelta

from django.conf import settings
from django.core import signing
from django.db import transaction
from django.db.models import Count, F, Max, OuterRef, Q, Subquery
from django.db.models.functions import Substr
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
from django.views.decorators.clickjacking import xframe_options_exempt
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .live import broadcast, make_ticket, tell
from .models import Attachment, Call, IdentityDocument, Message, ThreadRead, User
from .notify import notify, push
from .serializers import jpeg
from .services import dispatchers
from .views import IsDispatcher, IsDriver, IsMember, is_dispatcher

RING_SECONDS = 45


def thread_driver(user, driver_id):
    """The driver a thread or call belongs to, if this person may take part."""
    if not is_dispatcher(user):
        if driver_id not in (None, user.pk):
            raise Http404
        return user
    return get_object_or_404(User, pk=driver_id, company=user.company, role=User.Role.DRIVER)


def to_both(driver, message):
    tell(driver.pk, message)
    broadcast(driver.company_id, message)


# --- Chat -------------------------------------------------------------------


class MessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.CharField(source="sender.name", default="")

    class Meta:
        model = Message
        fields = [
            "id", "client_id", "driver", "sender", "sender_name", "text", "created_at",
            "media", "media_width", "media_height", "media_seconds",
        ]
        read_only_fields = ["driver", "sender", "created_at", "media", "media_width", "media_height", "media_seconds"]
        extra_kwargs = {
            "client_id": {"validators": [], "required": True}, "text": {"required": True, "allow_blank": False},
        }


class ThreadsView(APIView):
    """For the office: every driver, newest conversation first. For a driver: how many are unread."""

    permission_classes = [IsMember]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        me = request.user
        mark = ThreadRead.objects.filter(user=me, driver=OuterRef("driver")).values("last_id")[:1]
        unread = {
            r["driver"]: r["n"]
            for r in Message.objects.filter(driver__company=me.company).exclude(sender=me).order_by()
            .annotate(seen=Subquery(mark)).filter(Q(seen=None) | Q(id__gt=F("seen")))
            .values("driver").annotate(n=Count("id"))
        }
        if not is_dispatcher(me):
            return Response({"unread": unread.get(me.pk, 0), "threads": []})
        drivers = me.company.users.filter(role=User.Role.DRIVER).annotate(last=Max("thread__id"))
        last = {m.pk: m for m in Message.objects.filter(pk__in=[d.last for d in drivers if d.last]).select_related("sender")}
        threads = [
            {
                "driver": d.pk, "name": d.name, "on_duty": d.on_duty, "unread": unread.get(d.pk, 0),
                "last": MessageSerializer(last[d.last]).data if d.last else None,
            }
            for d in drivers.annotate(on_duty=Count("trips", filter=Q(trips__ended_at=None), distinct=True))
            if d.is_active or d.last
        ]
        threads.sort(key=lambda t: (-(t["last"]["id"] if t["last"] else 0), t["name"]))
        return Response({"unread": sum(unread.values()), "threads": threads})


class MessagesView(APIView):
    permission_classes = [IsMember]
    PAGE = 50

    @extend_schema(responses=MessageSerializer(many=True))
    def get(self, request, driver):
        person = thread_driver(request.user, driver)
        rows = Message.objects.filter(driver=person).select_related("sender")
        before = request.query_params.get("before", "")
        if before.isdecimal():
            rows = rows.filter(id__lt=int(before))
        rows = list(rows[: self.PAGE + 1])
        return Response({"messages": MessageSerializer(rows[: self.PAGE], many=True).data, "more": len(rows) > self.PAGE})

    @extend_schema(request=MessageSerializer, responses=MessageSerializer)
    def post(self, request, driver):
        person = thread_driver(request.user, driver)
        body = MessageSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return post_message(
            request.user, person, body.validated_data["client_id"], text=body.validated_data["text"]
        )


MEDIA_WORDS = {"en": {"photo": "Photo", "video": "Video"}, "ne": {"photo": "फोटो", "video": "भिडियो"}}


def post_message(me, person, client_id, file=None, **values):
    """Saves a message once, however often it is sent, and tells both sides."""
    with transaction.atomic():
        message, new = Message.objects.get_or_create(
            client_id=client_id, defaults={"driver": person, "sender": me, **values}
        )
        if message.sender_id != me.pk or message.driver_id != person.pk:
            raise ValidationError({"client_id": ["Already used."]})
        data = MessageSerializer(message).data
        if new:
            if file:
                Attachment.objects.create(message=message, content_type=file[0], size=len(file[1]), data=file[1])
            event = {"type": "message", "message": {**data, "client_id": str(data["client_id"])}, "thread_name": person.name}
            transaction.on_commit(lambda: to_both(person, event))
            for user in dispatchers(me.company_id) if me == person else [person]:
                push(user, me.name, message.text or MEDIA_WORDS[user.language][message.media], {"thread": person.pk})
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
    client_id = serializers.UUIDField()
    text = serializers.CharField(max_length=2000, allow_blank=True, default="")
    width = serializers.IntegerField(min_value=0, max_value=20000, default=0)
    height = serializers.IntegerField(min_value=0, max_value=20000, default=0)
    seconds = serializers.IntegerField(min_value=0, max_value=36000, default=0)


class SendMediaView(APIView):
    """A message with a photo (JPEG) or video. The body is the file itself."""

    permission_classes = [IsMember]
    throttle_scope = "media"

    @extend_schema(parameters=[MediaValues], request={"application/octet-stream": bytes}, responses=MessageSerializer)
    def post(self, request, driver):
        person = thread_driver(request.user, driver)
        values = MediaValues(data=request.query_params)
        values.is_valid(raise_exception=True)
        v = values.validated_data
        limit = settings.MAX_VIDEO_MB * 1_000_000
        length = request.META.get("CONTENT_LENGTH") or "0"
        data = b"" if length.isdecimal() and int(length) > limit else request._request.read(limit + 1)
        if not data or len(data) > limit:
            return Response({"code": "too_large", "limit_mb": settings.MAX_VIDEO_MB}, status=413)
        kind, content_type = media_type(data)
        if kind is None or (kind == "photo" and len(data) > MAX_PHOTO):
            return Response({"code": "not_supported"}, status=415)
        return post_message(
            request.user, person, v["client_id"], file=(content_type, data), text=v["text"], media=kind,
            media_width=v["width"], media_height=v["height"], media_seconds=v["seconds"],
        )


class MediaLinkView(APIView):
    """An address that a video player can open for two hours, because players cannot sign in."""

    permission_classes = [IsMember]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, message):
        message = get_object_or_404(Message, pk=message, attachment__isnull=False)
        thread_driver(request.user, message.driver_id)
        return Response({"path": f"/api/media/{signing.dumps(message.pk, salt=SECRET)}/"})


def media_file(request, token):
    """The bytes, in pieces when asked, so a video starts at once and can be skipped through."""
    try:
        pk = signing.loads(token, salt=SECRET, max_age=LINK_SECONDS)
    except signing.BadSignature:
        raise Http404
    rows = Attachment.objects.filter(message=pk)
    size, content_type = rows.values_list("size", "content_type").first() or (None, None)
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
    r["Cross-Origin-Resource-Policy"] = "cross-origin"
    if status == 206:
        r["Content-Range"] = f"bytes {start}-{end}/{size}"
    return r


class ReadView(APIView):
    permission_classes = [IsMember]

    @extend_schema(request=None, responses={204: None})
    def post(self, request, driver):
        person = thread_driver(request.user, driver)
        last = Message.objects.filter(driver=person).aggregate(m=Max("id"))["m"] or 0
        ThreadRead.objects.update_or_create(user=request.user, driver=person, defaults={"last_id": last})
        return Response(status=204)


# --- Calls ------------------------------------------------------------------


def call_data(call):
    return {
        "id": str(call.pk), "driver": call.driver_id, "driver_name": call.driver.name, "caller": call.caller_id,
        "caller_name": call.caller.name, "video": call.video, "state": call.state, "answered_by": call.answered_by_id,
        "answered_by_name": call.answered_by.name if call.answered_by else "", "created_at": call.created_at.isoformat(),
        "seconds": int((call.ended_at - call.answered_at).total_seconds()) if call.ended_at and call.answered_at else 0,
    }


def announce_call(call):
    to_both(call.driver, {"type": "call", "call": call_data(call)})


def callees(call):
    return dispatchers(call.company_id) if call.caller_id == call.driver_id else [call.driver]


def finish(call, state):
    call.state, call.ended_at = state, timezone.now()
    call.save(update_fields=["state", "ended_at"])
    if state == Call.State.MISSED:
        notify(callees(call), "missed_call", name=call.caller.name)
    announce_call(call)


def expire(company):
    """Calls nobody answered, and calls whose apps vanished, do not stay open for ever."""
    now = timezone.now()
    old = Q(state=Call.State.RINGING, created_at__lt=now - timedelta(seconds=RING_SECONDS)) | Q(
        state=Call.State.ACTIVE, answered_at__lt=now - timedelta(hours=4)
    )
    for call in Call.objects.select_for_update().filter(old, company=company):
        finish(call, Call.State.MISSED if call.state == Call.State.RINGING else Call.State.ENDED)


class CallsView(APIView):
    permission_classes = [IsMember]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        """Recent calls, and whatever is ringing for someone who has just opened the app."""
        with transaction.atomic():
            expire(request.user.company)
        calls = Call.objects.filter(company=request.user.company).select_related("driver", "caller", "answered_by")
        if not is_dispatcher(request.user):
            calls = calls.filter(driver=request.user)
        return Response([call_data(c) for c in calls[:30]])

    @extend_schema(
        request=inline_serializer("NewCall", {"driver": serializers.IntegerField(), "video": serializers.BooleanField()}),
        responses=OpenApiTypes.OBJECT,
    )
    @transaction.atomic
    def post(self, request):
        me = request.user
        raw = request.data.get("driver")
        driver = thread_driver(me, serializers.IntegerField().run_validation(raw) if raw is not None else None)
        User.objects.select_for_update().get(pk=driver.pk)  # one call per driver at a time
        expire(me.company)
        if Call.objects.filter(driver=driver, state__in=(Call.State.RINGING, Call.State.ACTIVE)).exists():
            return Response({"code": "busy"}, status=409)
        call = Call.objects.create(company=me.company, driver=driver, caller=me, video=bool(request.data.get("video")))
        announce_call(call)
        for user in callees(call):
            push(user, me.name, {"en": "is calling you", "ne": "कल गर्दै हुनुहुन्छ"}[user.language], {"call": str(call.pk)})
        return Response(call_data(call), status=201)


class CallActionView(APIView):
    permission_classes = [IsMember]

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    @transaction.atomic
    def post(self, request, call, action):
        me = request.user
        call = get_object_or_404(Call.objects.select_for_update(of=("self",)).select_related("driver", "caller"), pk=call, company=me.company)
        if not is_dispatcher(me) and call.driver_id != me.pk:
            raise Http404
        ringing, mine = call.state == Call.State.RINGING, call.caller_id == me.pk
        called = not mine and (call.driver_id == me.pk or call.caller_id == call.driver_id)
        if action == "answer":
            if not ringing or not called:
                return Response({"code": "over"}, status=409)  # someone was faster, or the caller gave up
            call.state, call.answered_by, call.answered_at = Call.State.ACTIVE, me, timezone.now()
            call.save(update_fields=["state", "answered_by", "answered_at"])
            announce_call(call)
        elif action == "decline":
            # One dispatcher declining does not stop the others' phones, if there are others.
            others = User.objects.filter(
                company=me.company, role=User.Role.DISPATCHER, is_active=True
            ).exclude(pk=me.pk)
            if ringing and called and (call.driver_id == me.pk or not others.exists()):
                finish(call, Call.State.DECLINED)
        elif ringing and mine:
            finish(call, Call.State.MISSED)
        elif call.state == Call.State.ACTIVE and me.pk in (call.caller_id, call.answered_by_id):
            finish(call, Call.State.ENDED)
        return Response(call_data(call))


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

    permission_classes = [IsMember]

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, call):
        call = get_object_or_404(
            Call.objects.filter(Q(caller=request.user) | Q(answered_by=request.user)), pk=call, state=Call.State.ACTIVE
        )
        return Response(
            {"ticket": make_ticket(request.user), "ice": ice_servers(request.user), "video": call.video,
             "first": call.caller_id == request.user.pk}
        )


@xframe_options_exempt
def call_page(request, call):
    """Holds no data: the app hands it the ticket after opening it."""
    response = render(request, "core/call.html", {"call": call})
    response["Permissions-Policy"] = "camera=(self), microphone=(self)"
    response["X-Robots-Tag"] = "noindex"
    return response


# --- Identity check -----------------------------------------------------------


def identity_data(user):
    return {
        "state": user.identity, "note": user.identity_note, "licence_expires": user.licence_expires,
        "checked_at": user.identity_checked_at, "checked_by": user.identity_checked_by.name if user.identity_checked_by else "",
        "documents": list(user.documents.values_list("kind", flat=True)), "required": list(IdentityDocument.REQUIRED),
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

    @extend_schema(request=inline_serializer("Submit", {"licence_expires": serializers.DateField()}), responses=OpenApiTypes.OBJECT)
    def post(self, request):
        me = request.user
        expires = serializers.DateField().run_validation(request.data.get("licence_expires"))
        if expires < timezone.localdate():
            raise ValidationError({"licence_expires": ["This licence has expired."]})
        have = set(me.documents.values_list("kind", flat=True))
        if not have.issuperset(IdentityDocument.REQUIRED):
            raise ValidationError({"documents": ["Add every photo first."]})
        with transaction.atomic():
            me.identity, me.identity_note, me.licence_expires = User.Identity.PENDING, "", expires
            me.save(update_fields=["identity", "identity_note", "licence_expires"])
            notify(dispatchers(me.company_id), "identity_new", name=me.name)
        return Response(identity_data(me))


class IdentityView(APIView):
    """The office checks a driver by looking. No computer decides who someone is."""

    permission_classes = [IsDispatcher]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request, driver):
        return Response(identity_data(thread_driver(request.user, driver)))

    @extend_schema(
        request=inline_serializer("Review", {"approve": serializers.BooleanField(), "note": serializers.CharField()}),
        responses=OpenApiTypes.OBJECT,
    )
    @transaction.atomic
    def post(self, request, driver):
        person = User.objects.select_for_update().get(pk=thread_driver(request.user, driver).pk)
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
        return Response(identity_data(person))

    @extend_schema(responses={204: None})
    def delete(self, request, driver):
        """Removes the photos and keeps the result, once they are no longer needed."""
        person = thread_driver(request.user, driver)
        if person.identity == User.Identity.PENDING:
            raise ValidationError({"detail": "Check the documents first."})
        person.documents.all().delete()
        return Response(status=204)


class DocumentPhotoView(APIView):
    permission_classes = [IsMember]

    @extend_schema(responses={(200, "image/jpeg"): OpenApiTypes.BINARY})
    def get(self, request, driver, kind):
        document = thread_driver(request.user, driver).documents.filter(kind=kind).first()
        if document is None:
            raise Http404
        response = HttpResponse(bytes(document.photo), content_type="image/jpeg")
        response["Cache-Control"] = "no-store"
        return response
