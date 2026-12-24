from django.contrib import admin
from django.urls import include, path, re_path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.permissions import AllowAny
from rest_framework.renderers import TemplateHTMLRenderer

from core.release import get_app
from core.talk import call_page
from core.views import healthz, track_page, web_app


class DocsView(SpectacularSwaggerView):
    permission_classes = [AllowAny]
    renderer_classes = [TemplateHTMLRenderer]


urlpatterns = [
    path("admin/", admin.site.urls),
    path("healthz", healthz),
    path("api/", include("core.urls")),
    path("api/schema/", SpectacularAPIView.as_view(permission_classes=[AllowAny]), name="schema"),
    path("api/docs/", DocsView.as_view(url_name="schema")),
    path("get/", get_app),
    path("call/<uuid:call>/", call_page),
    path("track/<str:token>/", track_page, name="track-page"),
    # Everything else belongs to the web app, whose screens have their own addresses.
    re_path(r"^(?!api/|admin/|static/|track/|call/|ws/)(?P<path>.*)$", web_app),
]
