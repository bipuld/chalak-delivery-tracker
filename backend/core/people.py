"""Profiles: the photo, name and line about themselves that everyone in a company sees."""
import secrets

from django.db import transaction
from django.db.models import Q
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from . import rooms
from .live import _send, staff_group
from .models import ProfilePhoto, User
from .serializers import UserSerializer, jpeg
from .views import IsMember, IsStaff


def photo_path(user):
    return f"/api/photo/{user.photo}/" if user and user.photo else ""


def card(user):
    """What colleagues may see. Phone numbers are added for the office alone."""
    return {"id": user.pk, "name": user.name, "role": user.role, "about": user.about, "photo": photo_path(user)}


def liked(user):
    return [{"user": r.user_id, "sign": r.sign} for r in user.photo_reactions.all()]


def show(user):
    """Every open app of the company changes at once."""
    _send(staff_group(user.company_id), {"type": "person", "person": {**card(user), "reactions": liked(user)}})


class PeopleView(APIView):
    permission_classes = [IsStaff]

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        me = request.user
        staff = User.objects.filter(company=me.company_id)
        if me.locked:
            staff = staff.filter(Q(role=User.Role.DISPATCHER) | Q(pk=me.pk))
        staff = staff.prefetch_related("photo_reactions")
        here = rooms.online([u.pk for u in staff])
        office = me.role == User.Role.DISPATCHER
        return Response([
            {
                **card(u), "reactions": liked(u), "phone": u.phone if office or u == me else "",
                "email": (u.email or "") if office or u == me else "", "verified": u.identity == User.Identity.VERIFIED,
                "active": u.is_active, "online": u.pk in here, "last_seen": u.last_seen, "since": u.date_joined,
            }
            for u in staff
        ])


class MyPhotoView(APIView):
    permission_classes = [IsStaff]
    throttle_scope = "media"

    @extend_schema(request=inline_serializer("ProfilePhoto", {"photo": serializers.CharField()}), responses=UserSerializer)
    @transaction.atomic
    def put(self, request):
        me = request.user
        data = jpeg(serializers.CharField(max_length=900_000).run_validation(request.data.get("photo")))
        ProfilePhoto.objects.update_or_create(user=me, defaults={"data": data})
        me.photo = secrets.token_urlsafe(16)
        me.photo_reactions.all().delete()  # they were for the old photo
        return self.done(me)

    @extend_schema(responses=UserSerializer)
    @transaction.atomic
    def delete(self, request):
        ProfilePhoto.objects.filter(user=request.user).delete()
        request.user.photo = ""
        request.user.photo_reactions.all().delete()
        return self.done(request.user)

    @staticmethod
    def done(me):
        me.save(update_fields=["photo"])
        show(me)
        return Response(UserSerializer(me).data)


class PhotoReactView(APIView):
    """A sign for a colleague's profile photo."""

    permission_classes = [IsMember]

    @extend_schema(request=inline_serializer("PhotoReact", {"sign": serializers.CharField()}), responses=OpenApiTypes.OBJECT)
    @transaction.atomic
    def put(self, request, person):
        from .talk import give

        person = get_object_or_404(User.objects.exclude(photo=""), pk=person, company=request.user.company_id)
        sign = serializers.CharField(allow_blank=True, max_length=8).run_validation(request.data.get("sign"))
        give(request.user, sign, person=person)
        show(person)
        return Response(liked(person))


def photo_file(request, token):
    """Images cannot sign in, so the address itself is the key. It stops working when the photo changes."""
    data = ProfilePhoto.objects.filter(user__photo=token).values_list("data", flat=True).first()
    if data is None:
        raise Http404
    r = HttpResponse(bytes(data), content_type="image/jpeg")
    r["Cache-Control"] = "private, max-age=31536000, immutable"
    r["Cross-Origin-Resource-Policy"] = "cross-origin"
    r["Access-Control-Allow-Origin"] = "*"
    return r
