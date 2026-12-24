# Background work (Celery)

Sending an email, a push notification, a text message or a webhook takes a second or more, and sometimes fails. Chalak hands this work to [Celery](https://docs.celeryq.dev), so the screen answers at once and a failed try is repeated by itself.

## What runs in the background

| Task | When | If it fails |
|---|---|---|
| `send_mail` | Codes, invitations, account news | Codes again after 3, 15 and 45 seconds, others after 10 s, 1 min, 10 min and 1 hour. A refusal, such as a wrong key, is not repeated |
| `send_push` | Notifications to closed apps | After 5 s and 1 min. The notification is in the app anyway |
| `send_sms` | Codes by text message | After 3 and 20 s |
| `send_webhook` | News for other systems | After 10 s, 1 min and 10 min |
| `tidy` | Every night at 3:15 | Deletes used codes and dead sign-in tokens. Old positions, papers and media only if you say so, see below |
| `learn` | Saturdays at 2:30 | Trains arrival times and failure warnings |

Live positions, chat and calls do not go through the queue. They are sent straight away over WebSockets.

If an email with a code cannot be sent, the screen says so, and the code does not count toward the hourly limit. Under **Team**, an invitation shows *Sending...* and then whether it left.

## Two ways to run it

```mermaid
flowchart LR
    subgraph inside["Inside: your computer, Render's free plan"]
        A["Backend"] --> B["queue and worker<br>in the same process"]
    end
    subgraph apart["Worker: Docker, your own server"]
        C["Backend"] --> D[("Redis")] --> E["Celery worker<br>and clock"]
    end
```

| | Inside | Worker |
|---|---|---|
| Switched on by | Nothing to do | `CELERY_BROKER_URL=redis://...` |
| Needs | Nothing | Redis, and one more process |
| When the server restarts | Waiting work is lost, and tries that were still to come | Waiting work stays in Redis |
| Good for | Development, Windows, a small company | Many companies |

The tasks are the same. `http://localhost:8000/healthz` shows which way is in use: `"jobs": "inside"` or `"jobs": "worker"`.

## On your computer

Start the backend as always, with `start.bat` or in VS Code. The worker starts with it. You need no Redis and no second window.

## With Docker or on your own server

`docker compose up -d --build` starts Redis and the worker as well. Look at it with:

```bash
docker compose logs -f worker
docker compose exec worker celery -A config inspect active
```

More work at once: raise `--concurrency` in `docker-compose.yml`. Run only one worker with `-B`, because that is the clock. Others can run beside it without `-B`.

## On Render

The free plan has no background workers, so Chalak runs the queue inside the web service. A free service also sleeps when nobody uses it, and then the nightly work does not run.

On a paid plan, in this order:

1. **New > Key Value**, in the same region, with persistence. Copy its internal URL.
2. **New > Background Worker**, from this repository, with Docker. Command: `celery -A config worker -B -s /tmp/beat -l info --concurrency 2`. Give it the same environment as the web service, and `CELERY_BROKER_URL` with the URL.
3. Only when the worker runs, add the same `CELERY_BROKER_URL` to the web service. Without a worker, emails would wait in the queue.

## Settings

| Name | Default | What it is |
|---|---|---|
| `CELERY_BROKER_URL` | none | Redis for the queue. Empty: the backend does the work itself |
| `KEEP_LOCATIONS_DAYS`, `KEEP_DOCUMENTS_DAYS`, `KEEP_MEDIA_DAYS` | `0` | Every night, delete older positions, identity photos, and photos and videos of messages. `0` keeps everything |

Emails with codes and invitation links wait in Redis for a moment, so never open Redis to the internet. In `docker-compose.yml` only the other containers reach it.

## For developers

`backend/config/celery.py` is the app, `core/tasks.py` has the tasks, and `core/jobs.py` puts them into the queue:

```python
from core import jobs, tasks

jobs.run(tasks.send_push, messages)                                    # now
transaction.on_commit(lambda: jobs.run(tasks.send_push, messages))     # once the change is saved
```

If Redis cannot be reached, `jobs.run` does the work in a thread, so an email is not lost. In tests every task runs at once. Tests: `core/tests/test_tasks.py`.
