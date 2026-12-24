"""Puts slow work into Celery, so nobody waits for a mail server, a push service or a webhook.

Two ways to run it, the same tasks in both:

- Inside: without CELERY_BROKER_URL the server process works through its own queue in the background.
  Nothing to install, which suits a Windows computer and a free host with a single process.
  What is waiting is lost when the process stops.
- Worker: with CELERY_BROKER_URL (Redis), `celery -A config worker -B` does it in a process of its own.
"""
import logging
import threading

from celery import current_app
from django.conf import settings
from kombu.exceptions import OperationalError

log = logging.getLogger(__name__)
THREADS = 4
_lock = threading.Lock()
_inside = None


def start():
    """The worker and the clock inside this process, once."""
    global _inside
    if not settings.CELERY_INSIDE:
        return
    with _lock:
        if _inside is not None and _inside.is_alive():
            return
        from celery.beat import EmbeddedService, Scheduler

        current_app.loader.import_default_modules()
        worker = current_app.WorkController(
            hostname="inside@chalak", pool="threads", concurrency=THREADS, loglevel="WARNING", quiet=True,
            without_heartbeat=True, without_mingle=True, without_gossip=True, optimization="fair",
        )
        _inside = threading.Thread(target=worker.start, name="celery", daemon=True)
        _inside.start()
        clock = EmbeddedService(current_app, thread=True, scheduler_cls=Scheduler)
        clock.daemon = True
        clock.start()


def state():
    if not settings.CELERY_INSIDE:
        return "worker"
    return "inside" if _inside is not None and _inside.is_alive() else "stopped"


def run(task, *args, **options):
    """Hands the work over and returns at once. If the queue cannot be reached, a thread does it instead."""
    start()
    try:
        # Codes and links are in the arguments, so nothing that shows tasks gets to see them.
        task.apply_async(args, argsrepr="(hidden)", kwargsrepr="{}", **options)
    except (OperationalError, OSError) as e:
        log.error("The task queue is not reachable: %s", type(e).__name__)
        threading.Thread(target=task.apply, args=(args,), daemon=True).start()
