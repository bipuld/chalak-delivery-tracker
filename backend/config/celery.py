"""The task queue. See core/jobs.py for how work gets into it, and core/tasks.py for the work itself."""
import os

from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

app = Celery("chalak")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()
