# Developer setup

Everything a new developer needs to run, change and test Chalak. For what the system does, see [Use cases](USE_CASES.md).

## 1. What to install

| Tool | Version | Needed for |
|---|---|---|
| Git | any recent | Getting the code |
| Python | 3.12 or newer | Backend |
| Node.js | 22 or newer | Mobile app |
| Expo Go, on a phone | latest | Trying the app on a phone (a browser also works) |
| Docker | optional | Running with PostgreSQL and Redis |

Check them:

```bash
git --version
python --version
node --version
```

## 2. Get the code

```bash
git clone https://github.com/bipuld/chalak-delivery-tracker.git
cd chalak-delivery-tracker
```

```
backend/            Django project
  config/           settings, URLs, ASGI entry point
  core/             models, rules, API, live updates, tests
mobile/             Expo app for iOS, Android and web
  src/app/          screens (the file name is the route)
  src/components/   shared interface parts and the map
  src/lib/          API client, offline queue, tracking, translations
docs/               this guide, use cases, screenshots
docker-compose.yml  backend with PostgreSQL and Redis
```

**On Windows,** `setup.bat` does sections 3 and 4 for you, and `start.bat` runs everything. If something fails, look in `setup.log`.

**In VS Code,** open the `chalak-delivery-tracker` folder. `Ctrl+Shift+B` starts the backend and the app. **Terminal > Run Task** has the other commands, and `F5` starts the backend with breakpoints (choose the project's Python first with **Python: Select Interpreter**).

## 3. Run the backend

### Option A: SQLite (quickest)

Windows, in Command Prompt:

```bat
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
set DEBUG=1
python manage.py migrate
python manage.py seed
python manage.py train_models
python manage.py runserver 0.0.0.0:8000
```

macOS and Linux:

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
export DEBUG=1
python manage.py migrate
python manage.py seed
python manage.py train_models
python manage.py runserver 0.0.0.0:8000
```

`DEBUG` lasts only for the current terminal. Set it again in each new one.

### PostgreSQL on Windows

Run `setup-postgres.bat`. It installs PostgreSQL if needed, makes a database and account for Chalak, and writes the connection to `backend/.env`. Your SQLite data is not copied; the demo data is made again. Remove the `DATABASE_URL` line to go back.

### Option B: Docker with PostgreSQL and Redis

Copy `.env.example` to `.env` in the project root, change the two secret values, and keep `DEBUG=1` on your own computer.

```bash
docker compose up --build
docker compose exec api python manage.py seed
docker compose exec api python manage.py train_models
```

Run the last two commands in another terminal, once the first is running. Migrations run by themselves.

### Check it

| Address | What you should see |
|---|---|
| <http://localhost:8000/healthz> | `{"ok": true}` |
| <http://localhost:8000/api/docs/> | Interactive API documentation |
| <http://localhost:8000/admin/> | Admin site, after `python manage.py createsuperuser` |

## 4. Run the app

In a second terminal, from the project root:

```bash
cd mobile
npm install
npx expo start
```

- **Browser:** press `w`.
- **Phone:** connect to the same Wi-Fi as the computer and scan the code.
- **Simulator:** press `a` for Android or `i` for iOS (macOS only).

The app looks for the backend on port 8000 of the computer running Expo. To use another server, copy `mobile/.env.example` to `mobile/.env`, set `EXPO_PUBLIC_API_URL`, and restart Expo.

## 5. Sign in

The password for every demo account is `demo-chalak-1`.

| Role | Phone number |
|---|---|
| Dispatcher | `9800000000` |
| Drivers | `9800000001`, `9800000002`, `9800000003` |

To see both sides, sign in as the dispatcher in the browser and as a driver on the phone. A private browser window also works as the second person.

To move a vehicle without driving, open a third terminal in `backend`, activate the environment, set `DEBUG=1` and run:

```bash
python manage.py simulate
```

## 6. Settings

The backend reads environment variables. Docker Compose reads them from `.env` in the project folder, and `python manage.py` from `backend/.env`. Real environment variables win.

| Variable | Default | Meaning |
|---|---|---|
| `DEBUG` | `0` | `1` for local development only |
| `SECRET_KEY` | none | Required when `DEBUG` is off |
| `DATABASE_URL` | SQLite file | For example `postgres://user:password@localhost:5432/chalak` |
| `REDIS_URL` | none | Needed when more than one server process runs |
| `ALLOWED_HOSTS` | none | Server names, separated by commas |
| `CORS_ALLOWED_ORIGINS` | none | Web addresses allowed to call the API |
| `CSRF_TRUSTED_ORIGINS` | none | Needed for the admin site behind HTTPS |
| `NUM_PROXIES` | `0` | Proxies in front of the server, for correct rate limits |
| `PUSH_ENABLED` | `0` | `1` to send push notifications |
| `ANTHROPIC_API_KEY` | none | Switches on reading customer messages. See [AI features](AI.md) |
| `AI_MODEL` | `claude-haiku-5-5` | Model that reads the messages |
| `SPARROW_SMS_TOKEN`, `SPARROW_SMS_FROM` | none | Optional: password reset codes by SMS. Without them the office or an authenticator app gives the code |
| `ADMIN_PHONE`, `ADMIN_PASSWORD` | none | First control panel account, in Docker |
| `MAX_VIDEO_MB` | `50` | Largest video in a message |
| `STUN_URL` | Google's public server | Helps two phones find each other for a call |
| `TURN_URL`, `TURN_SECRET` | none | Passes calls on when networks block a direct path. See [Deploy](DEPLOY.md) |
| `TIME_ZONE` | `Asia/Kathmandu` | Decides where each day starts in reports |
| `MAP_STYLE`, `MAP_STYLE_DARK` | OpenFreeMap | Vector map for the customer page |
| `MAP_TILE_URL` | OpenStreetMap | Shown only when the vector map cannot be reached |
| `PLACES_URL` | Photon | Search for streets and shops. Empty turns it off; Nepal's municipalities are built in |

The app reads `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_MAP_STYLE`, `EXPO_PUBLIC_MAP_STYLE_DARK` and `EXPO_PUBLIC_TILE_URL` from `mobile/.env`. They are built into the app, so never put a secret there. After changing `mobile/scripts/map-engine.js`, run `npm run map`.

## 7. API basics

Get a token:

```bash
curl -X POST http://localhost:8000/api/auth/login/ \
  -H "Content-Type: application/json" \
  -d '{"phone": "9800000000", "password": "demo-chalak-1"}'
```

Send the `access` value with every other request:

```bash
curl "http://localhost:8000/api/deliveries/?status=open" \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

In Windows Command Prompt, write each command on one line and use `\"` inside the JSON, or use `/api/docs/` instead.

| Endpoint | Who | Purpose |
|---|---|---|
| `POST /api/auth/register/` | anyone | Create a company and its first dispatcher |
| `POST /api/auth/login/`, `refresh/`, `logout/` | anyone | Sessions |
| `POST /api/auth/forgot/`, `reset/`, `change-password/` | anyone, signed in for the last | Passwords |
| `GET /api/overview/` | dispatcher | Today at a glance |
| `/api/cash/` | dispatcher (drivers see their own) | Cash held and handovers |
| `POST /api/deliveries/import/` | dispatcher | Many deliveries from CSV |
| `GET /api/deliveries/{id}/photo/` | dispatcher, own driver | Photo proof |
| `POST /api/track/{token}/rate/` | anyone with the link | Stars from the customer |
| `GET, PATCH /api/me/` | everyone | Own name and language |
| `/api/drivers/` | dispatcher | List, add and change drivers |
| `/api/vehicles/` | dispatcher (drivers can list) | Vehicles |
| `/api/deliveries/` | dispatcher (drivers see their own) | List, create, change |
| `POST /api/deliveries/{id}/assign/` | dispatcher | Give to a driver, or `null` to take off |
| `POST /api/deliveries/{id}/cancel/` | dispatcher | Cancel |
| `POST /api/sync/` | driver | Everything a driver does, in batches |
| `GET /api/trips/`, `/api/trips/{id}/points/` | everyone (drivers see their own) | Trips and routes |
| `GET /api/live/` | dispatcher | Current positions |
| `POST /api/live/ticket/`, then `/ws/live/?ticket=` | everyone | Live updates, messages, notices and ringing |
| `GET /api/chats/` | everyone | Own conversations, unread counts, who is online |
| `GET, POST /api/chats/{key}/`, `POST .../read/` | members | Messages. The key is `office-{driver}`, `direct-{person}` or `team` |
| `POST /api/chats/{key}/media/` | members | Photo (JPEG), video, or any file with `as_file=1`; the body is the file |
| `GET /api/messages/{id}/media/` | members | A two-hour address for the photo or video |
| `GET, POST /api/calls/`, `POST /api/calls/{id}/answer/`, `decline/`, `end/`, `setup/` | everyone | Voice and video calls between two people |
| `GET, PUT, POST /api/identity/` | driver | Own identity documents |
| `GET, POST, DELETE /api/identity/{driver}/` | dispatcher | Check a driver's documents |
| `GET, POST, PUT, DELETE /api/auth/authenticator/` | everyone | Authenticator app for password reset |
| `POST /api/drivers/{id}/reset-code/` | dispatcher | A code for a driver who forgot the password |
| `GET, PATCH /api/company/` | dispatcher | Company phone and rules |
| `/api/notifications/` | everyone | Own notifications |
| `GET /api/reports/`, `/api/reports/csv/` | dispatcher | Totals and spreadsheet |
| `GET /api/ai/` | dispatcher | Which AI features are on, and how well the models did |
| `POST /api/ai/read-message/` | dispatcher | Turn a customer's message into form values |
| `GET /api/track/{token}/` | anyone with the link | Customer tracking |

An access token lasts 30 minutes. A refresh token lasts 30 days and works once; each refresh returns a new pair.

## 8. Change something

| I want to... | Start here |
|---|---|
| Change a delivery or trip rule | `backend/core/services.py` |
| Add a field | `core/models.py`, `core/serializers.py`, then `makemigrations` and `migrate` |
| Add an endpoint | `core/views.py` and `core/urls.py` |
| Change what the predictions look at | `core/ml.py`, then `train_models` |
| Change the control panel | `core/admin.py` |
| Change notification wording | `core/notify.py` |
| Add a screen | A new file in `mobile/src/app/`, and `_layout.tsx` to say who may open it |
| Change or add text | `mobile/src/lib/i18n.ts`, in both languages |
| Change colours, for day and night | `mobile/src/lib/theme.ts` |
| Change buttons or fields | `mobile/src/components/ui.tsx` |
| Change how often positions are recorded | `startUpdates` in `mobile/src/lib/tracking.ts` |

TypeScript reports an error if a text exists in English but not in Nepali.

## 9. Test before you push

```bash
cd backend
python manage.py test

cd ../mobile
npm test
npm run typecheck
npx expo export --platform all
```

Then work on a branch:

```bash
git checkout -b my-change
git add .
git commit -m "Describe the change"
git push -u origin my-change
```

Open a pull request on GitHub.

## 10. Common problems

| Problem | What to do |
|---|---|
| `Set SECRET_KEY (or DEBUG=1...)` | Set `DEBUG=1` again in this terminal |
| `python` is not recognized | Reinstall Python with "Add to PATH" ticked |
| The app says it cannot reach the server | Same Wi-Fi, backend started with `0.0.0.0:8000`, and Python allowed through the firewall |
| Expo Go does not support this SDK | Use the browser, or make a development build |
| Port 8000 is already in use | Stop the other program. The app expects port 8000 unless `EXPO_PUBLIC_API_URL` is set |
| Too many sign-in attempts | Wait one minute |
| Start again with clean data (SQLite) | Stop the server, delete `backend/db.sqlite3`, then `migrate`, `seed` and `train_models` |
| Position stops when the screen is off | Expected in Expo Go. Make a development build |
| Calls say a secure address is needed | Browsers give the microphone only to `https://` and `localhost`. On a phone, use the app (Expo Go), or a server with HTTPS |
| A call rings but never connects | One network blocks direct calls. Set up TURN, see [Deploy](DEPLOY.md) |
| No push notifications | They need a development build, an EAS project and `PUSH_ENABLED=1`. The list in the app still works |

Building for phones and preparing a server are covered in the [README](../README.md).
