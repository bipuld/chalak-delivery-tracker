from django.urls import include, path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenBlacklistView, TokenRefreshView

from . import cash, people, places, talk, views

router = DefaultRouter()
router.register("drivers", views.DriverViewSet, "driver")
router.register("vehicles", views.VehicleViewSet, "vehicle")
router.register("deliveries", views.DeliveryViewSet, "delivery")
router.register("trips", views.TripViewSet, "trip")
router.register("notifications", views.NotificationViewSet, "notification")

urlpatterns = [
    path("auth/register/", views.RegisterView.as_view()),
    path("auth/login/", views.LoginView.as_view()),
    path("auth/refresh/", TokenRefreshView.as_view()),
    path("auth/logout/", TokenBlacklistView.as_view()),
    path("auth/options/", views.AuthOptionsView.as_view()),
    path("auth/forgot/", views.ForgotView.as_view()),
    path("auth/reset/", views.ResetView.as_view()),
    path("auth/authenticator/", views.AuthenticatorView.as_view()),
    path("auth/change-password/", views.ChangePasswordView.as_view()),
    path("chats/", talk.ChatsView.as_view()),
    path("chats/<str:key>/", talk.MessagesView.as_view()),
    path("chats/<str:key>/media/", talk.SendMediaView.as_view()),
    path("messages/<int:message>/media/", talk.MediaLinkView.as_view()),
    path("messages/<int:message>/react/", talk.ReactView.as_view()),
    path("people/<int:person>/react/", people.PhotoReactView.as_view()),
    path("media/<str:token>/", talk.media_file),
    path("chats/<str:key>/read/", talk.ReadView.as_view()),
    path("calls/", talk.CallsView.as_view()),
    path("calls/<uuid:call>/setup/", talk.CallSetupView.as_view()),
    path("calls/<uuid:call>/<str:action>/", talk.CallActionView.as_view()),
    path("identity/", talk.MyIdentityView.as_view()),
    path("identity/<int:driver>/", talk.IdentityView.as_view()),
    path("identity/<int:driver>/<str:kind>/", talk.DocumentPhotoView.as_view()),
    path("weather/", views.WeatherView.as_view()),
    path("company/", views.CompanyView.as_view()),
    path("overview/", views.OverviewView.as_view()),
    path("cash/", cash.CashView.as_view()),
    path("cash/ledger/", cash.LedgerView.as_view()),
    path("cash/<int:pk>/<str:action>/", cash.CashActionView.as_view()),
    path("places/at/", places.PlaceAtView.as_view()),
    path("customers/", views.CustomerView.as_view()),
    path("me/", views.MeView.as_view()),
    path("me/photo/", people.MyPhotoView.as_view()),
    path("people/", people.PeopleView.as_view()),
    path("photo/<str:token>/", people.photo_file),
    path("places/", places.PlacesView.as_view()),
    path("push-device/", views.PushDeviceView.as_view()),
    path("live/", views.LiveView.as_view()),
    path("live/ticket/", views.LiveTicketView.as_view()),
    path("ai/", views.AIView.as_view()),
    path("ai/read-message/", views.ReadMessageView.as_view()),
    path("sync/", views.SyncView.as_view()),
    path("reports/", views.ReportView.as_view()),
    path("reports/csv/", views.ReportCsvView.as_view()),
    path("track/<str:token>/rate/", views.RateView.as_view()),
    path("track/<str:token>/", views.PublicTrackView.as_view()),
    path("", include(router.urls)),
]
