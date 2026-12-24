"""Settings. Everything that differs between machines comes from environment variables."""
import os
import re
import sys
from datetime import timedelta
from pathlib import Path

import dj_database_url
from celery.schedules import crontab
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent


def load_env_file(path):
    """backend/.env, for your own computer. Real environment variables win."""
    if not path.is_file() or "test" in sys.argv:
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        name, sep, value = line.partition("=")
        if sep and not name.lstrip().startswith("#"):
            os.environ.setdefault(name.strip(), value.strip().strip('"'))


def load_secret_files(folder):
    """One file for each setting, named after it: Render's Secret Files and Docker secrets."""
    try:
        files = [f for f in folder.iterdir() if re.fullmatch(r"[A-Z][A-Z0-9_]+", f.name) and f.is_file()]
    except OSError:
        return
    for file in files:
        try:
            value = file.read_text(encoding="utf-8-sig").strip()
        except (OSError, UnicodeDecodeError) as problem:
            print(f"Can't read the secret file {file.name}: {type(problem).__name__}", file=sys.stderr)
            continue
        value = value.removeprefix(f"{file.name}=").strip().strip("\"'")
        if value:
            os.environ.setdefault(file.name, value)


if "test" not in sys.argv:
    load_secret_files(Path("/etc/secrets"))
load_env_file(BASE_DIR / ".env")
# On Windows, lets the database driver find the libraries that came with PostgreSQL.
if os.environ.get("POSTGRES_BIN"):
    os.environ["PATH"] = os.environ["POSTGRES_BIN"] + os.pathsep + os.environ.get("PATH", "")


def env_bool(name, default=False):
    return os.environ.get(name, str(default)).lower() in {"1", "true", "yes", "on"}


def env_list(name, default=""):
    return [v.strip() for v in os.environ.get(name, default).split(",") if v.strip()]


DEBUG = env_bool("DEBUG", False)
SECRET_KEY = os.environ.get("SECRET_KEY", "")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("Set SECRET_KEY (or DEBUG=1 for local development).")
    SECRET_KEY = "local-development-only-key-never-use-this-on-a-server"

ALLOWED_HOSTS = env_list("ALLOWED_HOSTS", "*" if DEBUG else "")
CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS")
# Render tells the server its own name.
if os.environ.get("RENDER_EXTERNAL_HOSTNAME"):
    ALLOWED_HOSTS.append(os.environ["RENDER_EXTERNAL_HOSTNAME"])
    CSRF_TRUSTED_ORIGINS.append("https://" + os.environ["RENDER_EXTERNAL_HOSTNAME"])
CORS_ALLOWED_ORIGINS = env_list("CORS_ALLOWED_ORIGINS")
CORS_ALLOW_ALL_ORIGINS = DEBUG
CORS_EXPOSE_HEADERS = ["Content-Disposition"]

INSTALLED_APPS = [
    "daphne",
    "core",  # before unfold, so our dashboard replaces its start page
    "unfold",
    "unfold.contrib.filters",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "corsheaders",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "drf_spectacular",
    "channels",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "core.middleware.HealthCheck",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
ASGI_APPLICATION = "config.asgi.application"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]

DATABASES = {
    "default": dj_database_url.config(
        default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}", conn_max_age=60, conn_health_checks=True  # a cloud database may sleep and drop the line
    )
}
if DATABASES["default"]["ENGINE"].endswith("sqlite3"):
    DATABASES["default"].setdefault("OPTIONS", {}).update(
        {"transaction_mode": "IMMEDIATE", "timeout": 20}
    )

# Redis carries live updates between server processes. Without it everything
# still works, as long as only one server process runs (local development).
REDIS_URL = os.environ.get("REDIS_URL", "")
if REDIS_URL:
    CHANNEL_LAYERS = {
        "default": {
            "BACKEND": "channels_redis.core.RedisChannelLayer",
            # Waiting for a message takes up to 5 seconds, so the timeout must be longer.
            "CONFIG": {"hosts": [{"address": REDIS_URL, "socket_timeout": 20}]},
        }
    }
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": REDIS_URL,
        }
    }
else:
    CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}

# Slow work, see core/jobs.py. With CELERY_BROKER_URL a separate worker has to run; without it, this process does it.
CELERY_BROKER_URL = os.environ.get("CELERY_BROKER_URL", "") or "memory://"
CELERY_INSIDE = CELERY_BROKER_URL == "memory://" and "test" not in sys.argv
CELERY_TASK_ALWAYS_EAGER = "test" in sys.argv
CELERY_TASK_IGNORE_RESULT = True
CELERY_TASK_SOFT_TIME_LIMIT = None if CELERY_INSIDE else 120
CELERY_TASK_ACKS_LATE = True  # a worker that dies in the middle leaves the work for the next one
CELERY_TASK_REJECT_ON_WORKER_LOST = True
CELERY_WORKER_HIJACK_ROOT_LOGGER = False
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
CELERY_BROKER_CONNECTION_RETRY_ON_STARTUP = True
CELERY_TASK_PUBLISH_RETRY_POLICY = {"max_retries": 1, "interval_start": 0, "interval_max": 0.2}
# How often the inner queue is looked at. Redis tells the worker by itself.
CELERY_BROKER_TRANSPORT_OPTIONS = {"polling_interval": 0.1} if CELERY_BROKER_URL == "memory://" else {"socket_connect_timeout": 2, "visibility_timeout": 7200}
CELERY_TIMEZONE = os.environ.get("TIME_ZONE", "Asia/Kathmandu")
CELERY_BEAT_SCHEDULE = {
    "tidy": {"task": "core.tasks.tidy", "schedule": crontab(hour=3, minute=15)},
    "learn": {"task": "core.tasks.learn", "schedule": crontab(hour=2, minute=30, day_of_week="sat")},
}
# Deleted every night when older than this. 0 keeps everything.
KEEP_DAYS = {
    f"purge_{what}": int(os.environ.get(f"KEEP_{what.upper()}_DAYS", "0")) for what in ("locations", "documents", "media")
}

AUTH_USER_MODEL = "core.User"
AUTHENTICATION_BACKENDS = ["core.accounts.LockingBackend"]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
     "OPTIONS": {"user_attributes": ("phone", "name")}},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "core.auth.CompanyAuth"
    ],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 50,
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.ScopedRateThrottle"],
    "DEFAULT_THROTTLE_RATES": {
        "login": os.environ.get("LOGIN_RATE", "10/min"),
        "register": os.environ.get("REGISTER_RATE", "10/hour"),
        "code": os.environ.get("CODE_RATE", "30/hour"),
        "public": "60/min",
        "ai": "20/min",
        "media": "120/hour",
        "places": "60/minute",
        "routes": "120/minute",
        "orders": os.environ.get("ORDERS_RATE", "300/minute"),
    },
    # How many proxies sit in front of the server, so rate limits see real clients.
    "NUM_PROXIES": int(os.environ.get("NUM_PROXIES", "0")),
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=30),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": True,
    "CHECK_REVOKE_TOKEN": True,  # a new password signs out every device
}

SPECTACULAR_SETTINGS = {
    "TITLE": "Chalak API",
    "DESCRIPTION": "Delivery and vehicle tracking.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "ENUM_NAME_OVERRIDES": {"DeliveryStatusEnum": "core.models.Delivery.Status"},
}

LOGIN_REDIRECT_URL = "/admin/"  # only the control panel uses these sign-in pages
LANGUAGE_CODE = "en-us"
TIME_ZONE = os.environ.get("TIME_ZONE", "Asia/Kathmandu")
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
# The browser version of the app (`npm run build:web`), served from the same address.
WEB_APP = Path(os.environ.get("WEB_APP", BASE_DIR / "webapp"))
if WEB_APP.is_dir():
    WHITENOISE_ROOT = WEB_APP
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Push goes out through Expo's push service. Off by default so tests and local
# runs never call the network.
PUSH_ENABLED = env_bool("PUSH_ENABLED", False)
# Largest video in a message. Videos are kept in the database, so mind its size.
MAX_VIDEO_MB = int(os.environ.get("MAX_VIDEO_MB", "50"))

# Voice and video calls. STUN finds a direct path; TURN carries the call when
# there is none, which is common on mobile networks. See docs/DEPLOY.md.
STUN_URL = os.environ.get("STUN_URL", "stun:stun.l.google.com:19302")
TURN_URL = os.environ.get("TURN_URL", "")
TURN_SECRET = os.environ.get("TURN_SECRET", "")

# Optional: password reset codes by text message (sparrowsms.com). Without it the office
# gives drivers a code in the app, and everyone can use an authenticator app.
SPARROW_SMS_TOKEN = os.environ.get("SPARROW_SMS_TOKEN", "")
# This server's address, for the pictures in emails. Render says it by itself.
PUBLIC_URL = (os.environ.get("PUBLIC_URL") or os.environ.get("RENDER_EXTERNAL_URL", "")).rstrip("/")
# Email, see core/mail.py. For Gmail: your address and an app password, never the normal one.
EMAIL_HOST = os.environ.get("EMAIL_HOST", "smtp.gmail.com")
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "587"))
EMAIL_USE_SSL = EMAIL_PORT == 465
EMAIL_USE_TLS = not EMAIL_USE_SSL
EMAIL_TIMEOUT = 12
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "").strip()
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "").replace(" ", "")  # Google shows it in four groups
BREVO_API_KEY = os.environ.get("BREVO_API_KEY", "").strip()
DEFAULT_FROM_EMAIL = f"Chalak <{os.environ.get('EMAIL_FROM', '').strip() or EMAIL_HOST_USER or 'chalak@localhost'}>"
# Text messages outside Nepal, through twilio.com.
TWILIO_SID = os.environ.get("TWILIO_SID", "")
TWILIO_TOKEN = os.environ.get("TWILIO_TOKEN", "")
TWILIO_FROM = os.environ.get("TWILIO_FROM", "")
SPARROW_SMS_FROM = os.environ.get("SPARROW_SMS_FROM", "")

# Reading customer messages with a language model. Switched off without a key.
ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "")
AI_MODEL = os.environ.get("AI_MODEL", "claude-haiku-5-5")
# How many questions one company may ask the assistant in a day, so a bill never surprises.
AI_DAILY_LIMIT = int(os.environ.get("AI_DAILY_LIMIT", "300"))
# The country of a new company that does not choose one: NP or US.
DEFAULT_COUNTRY = os.environ.get("DEFAULT_COUNTRY", "NP")
# Roads and driving time from an OSRM server. The public demo server is only for trying things out.
ROUTES_URL = os.environ.get("ROUTES_URL", "https://router.project-osrm.org" if DEBUG and "test" not in sys.argv else "")
# Vector maps of the whole world, free also for business and without a key.
MAP_STYLE = os.environ.get("MAP_STYLE", "https://tiles.openfreemap.org/styles/liberty")
MAP_STYLE_DARK = os.environ.get("MAP_STYLE_DARK", "https://tiles.openfreemap.org/styles/dark")
# Search for streets and shops. Free for modest use: run your own Photon for a busy service, or leave empty.
# Where the Android app is published, as owner/repository on GitHub. Empty: the app never mentions new versions.
APP_RELEASES = os.environ.get("APP_RELEASES", "bipuld/chalak-delivery-tracker")
PLACES_URL = os.environ.get("PLACES_URL", "https://photon.komoot.io/api/")
# Used only when the vector map cannot be reached.
MAP_TILE_URL = os.environ.get("MAP_TILE_URL", "https://tile.openstreetmap.org/{z}/{x}/{y}.png")

if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_REDIRECT_EXEMPT = [r"^healthz$"]  # health checks come from inside, without HTTPS
    SECURE_SSL_REDIRECT = env_bool("SECURE_SSL_REDIRECT", True)
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = int(os.environ.get("SECURE_HSTS_SECONDS", "3600"))

UNFOLD = {
    "SITE_TITLE": "Chalak",
    "SITE_HEADER": "Chalak",
    "SITE_SUBHEADER": "Control panel",
    "SITE_SYMBOL": "local_shipping",
    "SITE_URL": "/",
    "SHOW_HISTORY": True,
    "DASHBOARD_CALLBACK": "core.admin.dashboard",
    "COLORS": {
        "primary": {
            "50": "#fff3ec", "100": "#ffe4d3", "200": "#ffc6a5", "300": "#ffa06a", "400": "#ff8a45",
            "500": "#e8611a", "600": "#bf4a0c", "700": "#9c3a08", "800": "#7b300c", "900": "#642a0e",
            "950": "#361304",
        }
    },
    "SIDEBAR": {"show_search": True, "navigation": "core.admin.navigation"},
}

if "test" in sys.argv:
    PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]  # speed only
    PUSH_ENABLED = False
    ANTHROPIC_API_KEY = ""
