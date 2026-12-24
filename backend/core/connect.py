"""Connections with other systems: shops send orders with an API key, and webhooks tell them what happens."""
import hashlib
import hmac
import http.client
import ipaddress
import json
import logging
import secrets
import socket
import ssl
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit

from django.conf import settings
from django.db import IntegrityError, close_old_connections, transaction
from django.db.models import F
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.extensions import OpenApiAuthenticationExtension
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import generics, serializers
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ApiKey, Delivery, User, Webhook
from .regions import zone

log = logging.getLogger(__name__)
MAX_KEYS, MAX_HOOKS = 10, 5
RETRIES = (10, 60, 600)  # seconds
GIVE_UP = 100  # failures one after another, then the webhook is switched off
pool = ThreadPoolExecutor(max_workers=8, thread_name_prefix="webhook")


# --- Keys -------------------------------------------------------------------


class Machine:
    """Who is asking when an API key is used: a company, but no person."""

    is_authenticated, is_active, role, language = True, True, "machine", "en"

    def __init__(self, key):
        self.pk = self.id = f"key-{key.pk}"
        self.company, self.company_id = key.company, key.company_id


def fingerprint(key):
    return hashlib.sha256(key.encode()).hexdigest()


class KeyAuth(BaseAuthentication):
    def authenticate(self, request):
        given = request.headers.get("X-Api-Key", "")
        if not given:
            return None
        key = ApiKey.objects.select_related("company").filter(fingerprint=fingerprint(given)).first()
        if key is None:
            raise AuthenticationFailed("Unknown API key.")
        now = timezone.now()
        if not key.last_used_at or (now - key.last_used_at).total_seconds() > 60:
            ApiKey.objects.filter(pk=key.pk).update(last_used_at=now)
        timezone.activate(zone(key.company))
        return Machine(key), key

    def authenticate_header(self, request):
        return "X-Api-Key"


class KeyAuthScheme(OpenApiAuthenticationExtension):
    target_class = KeyAuth
    name = "ApiKey"

    def get_security_definition(self, auto_schema):
        return {"type": "apiKey", "in": "header", "name": "X-Api-Key"}


class HasKey(BasePermission):
    def has_permission(self, request, view):
        return isinstance(request.user, Machine)


class IsOffice(BasePermission):
    def has_permission(self, request, view):
        u = request.user
        return bool(u.is_authenticated and u.company_id and u.role == User.Role.DISPATCHER and not u.needs_email)


class KeySerializer(serializers.ModelSerializer):
    class Meta:
        model = ApiKey
        fields = ["id", "name", "start", "created_at", "last_used_at"]
        read_only_fields = ["start", "last_used_at"]


class KeysView(generics.ListCreateAPIView):
    """The key itself is in the answer once, when it is made. After that nobody can see it again."""

    permission_classes, serializer_class, pagination_class = [IsOffice], KeySerializer, None

    def get_queryset(self):
        return ApiKey.objects.filter(company=self.request.user.company)

    def create(self, request, *args, **kwargs):
        body = self.get_serializer(data=request.data)
        body.is_valid(raise_exception=True)
        if self.get_queryset().count() >= MAX_KEYS:
            raise ValidationError({"name": [f"At most {MAX_KEYS} keys. Remove one first."]})
        key = f"chalak_{secrets.token_urlsafe(32)}"
        body.save(company=request.user.company, created_by=request.user, start=key[:13], fingerprint=fingerprint(key))
        return Response({**body.data, "key": key}, status=201)


class KeyView(generics.DestroyAPIView):
    permission_classes, serializer_class = [IsOffice], KeySerializer

    def get_queryset(self):
        return ApiKey.objects.filter(company=self.request.user.company)


# --- Webhooks ---------------------------------------------------------------


def secret_of(hook):
    """Made from the server's own secret, so it is not in the database."""
    return "whsec_" + hmac.new(settings.SECRET_KEY.encode(), f"webhook:{hook.pk}".encode(), hashlib.sha256).hexdigest()


def outside(host, port):
    """An address on the open internet. Never the server's own network, whatever the name says."""
    found = {a[4][0] for a in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)}
    if not found or not all(ipaddress.ip_address(a.split("%")[0]).is_global for a in found):
        raise ValueError("not a public address")
    return sorted(found)[0]


class Pinned(http.client.HTTPSConnection):
    """Connects to the address that was checked, so that the name cannot lead elsewhere a moment later."""

    def __init__(self, host, port, address):
        super().__init__(host, port, timeout=8, context=ssl.create_default_context())
        self.address = address

    def connect(self):
        raw = socket.create_connection((self.address, self.port), self.timeout)
        self.sock = self._context.wrap_socket(raw, server_hostname=self.host)


def post(url, body, headers):
    """The status code. Redirects are not followed."""
    at = urlsplit(url)
    port = at.port or 443
    link = Pinned(at.hostname, port, outside(at.hostname, port))
    try:
        link.request("POST", (at.path or "/") + (f"?{at.query}" if at.query else ""), body, headers)
        return link.getresponse().status
    finally:
        link.close()


def sign(secret, stamp, body):
    return hmac.new(secret.encode(), f"{stamp}.".encode() + body, hashlib.sha256).hexdigest()


def deliver(hook, body, tries=0):
    stamp = str(int(time.time()))
    headers = {
        "Content-Type": "application/json", "User-Agent": "Chalak-Webhook/1",
        "X-Chalak-Time": stamp, "X-Chalak-Signature": sign(secret_of(hook), stamp, body),
    }
    try:
        code = post(hook.url, body, headers)
        ok, result = 200 <= code < 300, f"HTTP {code}"
    except Exception as e:
        ok, result = False, type(e).__name__
    mine = Webhook.objects.filter(pk=hook.pk)
    mine.update(last_at=timezone.now(), last_result=result[:60], failures=0 if ok else F("failures") + 1)
    if not ok:
        mine.filter(failures__gte=GIVE_UP).update(active=False)
    return ok, result


def work(hook, body, tries=0):
    close_old_connections()
    try:
        ok, _ = deliver(hook, body)
        if not ok and tries < len(RETRIES):
            later = threading.Timer(RETRIES[tries], pool.submit, (work, hook, body, tries + 1))
            later.daemon = True
            later.start()
    except Exception as e:
        log.warning("A webhook could not be sent: %s", type(e).__name__)
    finally:
        close_old_connections()


def tell_others(delivery):
    """Called for every new line in a delivery's history."""
    hooks = list(Webhook.objects.filter(company_id=delivery.company_id, active=True))
    if not hooks:
        return
    body = json.dumps({
        "event": f"delivery.{delivery.status}", "at": timezone.now().isoformat(),
        "delivery": {
            "id": delivery.pk, "reference": delivery.reference, "status": delivery.status,
            "driver": delivery.driver.name if delivery.driver else None, "tracking_path": f"/track/{delivery.tracking_token}/",
            "recipient_name": delivery.recipient_name, "cash_collected": str(delivery.cash_collected) if delivery.cash_collected is not None else None,
        },
    }).encode()
    for hook in hooks:
        transaction.on_commit(lambda hook=hook: pool.submit(work, hook, body))


class HookSerializer(serializers.ModelSerializer):
    secret = serializers.SerializerMethodField()

    class Meta:
        model = Webhook
        fields = ["id", "url", "active", "secret", "last_at", "last_result", "failures"]
        read_only_fields = ["last_at", "last_result", "failures"]

    def get_secret(self, hook) -> str:
        return secret_of(hook)

    def validate_url(self, url):
        at = urlsplit(url)
        if at.scheme != "https" or at.username or not at.hostname:
            raise serializers.ValidationError("Use an address that starts with https://")
        return url

    def update(self, hook, data):
        if data.get("active"):
            hook.failures = 0
        return super().update(hook, data)


class HooksView(generics.ListCreateAPIView):
    permission_classes, serializer_class, pagination_class = [IsOffice], HookSerializer, None

    def get_queryset(self):
        return Webhook.objects.filter(company=self.request.user.company)

    def perform_create(self, serializer):
        if self.get_queryset().count() >= MAX_HOOKS:
            raise ValidationError({"url": [f"At most {MAX_HOOKS} webhooks. Remove one first."]})
        serializer.save(company=self.request.user.company)


class HookView(generics.UpdateAPIView, generics.DestroyAPIView):
    permission_classes, serializer_class = [IsOffice], HookSerializer
    http_method_names = ["patch", "delete", "options"]

    def get_queryset(self):
        return Webhook.objects.filter(company=self.request.user.company)


class HookTestView(APIView):
    permission_classes = [IsOffice]
    throttle_scope = "ai"

    @extend_schema(request=None, responses=OpenApiTypes.OBJECT)
    def post(self, request, pk):
        hook = get_object_or_404(Webhook, company=request.user.company, pk=pk)
        ok, result = deliver(hook, json.dumps({"event": "test", "at": timezone.now().isoformat(), "delivery": None}).encode())
        return Response({"ok": ok, "result": result})


# --- Orders -----------------------------------------------------------------


def order_serializer():
    from .serializers import DeliverySerializer  # it needs the models of this app first

    class OrderSerializer(DeliverySerializer):
        """An order as another system sees it."""

        class Meta(DeliverySerializer.Meta):
            fields = [
                "id", "reference", "status", "customer_name", "customer_phone", "address", "lat", "lng", "notes", "cod_amount",
                "urgent", "scheduled_for", "driver_name", "recipient_name", "cash_collected", "created_at", "closed_at", "tracking_url",
            ]
            read_only_fields = ["status", "closed_at", "recipient_name", "cash_collected"]

    return OrderSerializer


class OrdersMixin:
    authentication_classes, permission_classes, throttle_scope = [KeyAuth], [HasKey], "orders"

    def get_serializer_class(self):
        return order_serializer()

    def get_queryset(self):
        qs = Delivery.objects.select_related("driver").filter(company=self.request.user.company)
        q = self.request.query_params
        if q.get("reference"):
            qs = qs.filter(reference=q["reference"][:80])
        if q.get("status"):
            qs = qs.filter(status=q["status"][:10])
        return qs


class OrdersView(OrdersMixin, generics.ListCreateAPIView):
    """Sending the same `reference` again gives back the order that is there, so a retry never makes two."""

    @extend_schema(parameters=[OpenApiParameter("reference", str), OpenApiParameter("status", str)])
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        from . import services

        body = self.get_serializer(data=request.data)
        reference = str(request.data.get("reference") or "")[:80]
        mine = Delivery.objects.select_related("driver").filter(company=request.user.company, reference=reference).exclude(reference="")
        if not mine.exists():
            body.is_valid(raise_exception=True)
            try:
                with transaction.atomic():
                    order = body.save(company=request.user.company)
                    services.created(order, None)
                return Response(self.get_serializer(order).data, status=201)
            except IntegrityError:
                if not mine.exists():
                    raise
        return Response(self.get_serializer(mine.first()).data)


class OrderView(OrdersMixin, generics.RetrieveAPIView):
    pass


class OrderCancelView(OrdersMixin, generics.GenericAPIView):
    @extend_schema(request=None)
    def post(self, request, pk):
        from . import services

        try:
            services.cancel(self.get_object().pk, None)
        except services.Rejected as e:
            return Response({"code": e.code}, status=409)
        return Response(self.get_serializer(self.get_object()).data)
