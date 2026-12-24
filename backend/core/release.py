"""The newest Android app, so that an installed one can say that there is a new version."""
import http.client
import logging
import re

from django.conf import settings
from django.core.cache import cache
from django.shortcuts import redirect
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

log = logging.getLogger(__name__)
NONE = {"build": 0, "url": ""}


def look(repo):
    """GitHub answers with the address of the newest release, which ends with our build number."""
    link = http.client.HTTPSConnection("github.com", timeout=4)
    try:
        link.request("HEAD", f"/{repo}/releases/latest", headers={"User-Agent": "Chalak/1.0"})
        found = re.search(r"/releases/tag/app-(\d{1,9})$", link.getresponse().getheader("Location") or "")
    finally:
        link.close()
    if not found:
        return NONE
    build = int(found[1])
    return {"build": build, "url": f"https://github.com/{repo}/releases/download/app-{build}/chalak.apk"}


def newest():
    repo = settings.APP_RELEASES
    if not re.fullmatch(r"[\w.-]+/[\w.-]+", repo):
        return NONE
    known = cache.get("app-release")
    if known is None:
        try:
            known = look(repo)
            cache.set("app-release-last", known, 7 * 24 * 3600)
            cache.set("app-release", known, 600)
        except Exception as e:
            log.warning("The newest app could not be looked up: %s", type(e).__name__)
            known = cache.get("app-release-last", NONE)
            cache.set("app-release", known, 120)
    return known


def get_app(request):
    """One link for every device: an Android phone gets the app, all others the web version."""
    url = newest()["url"] if "Android" in request.headers.get("User-Agent", "") else ""
    answer = redirect(url or "/")
    answer["Cache-Control"] = "no-store"
    answer["Vary"] = "User-Agent"
    return answer


class AppView(APIView):
    permission_classes, authentication_classes, throttle_scope = [AllowAny], [], "public"

    @extend_schema(responses=OpenApiTypes.OBJECT)
    def get(self, request):
        return Response(newest())
