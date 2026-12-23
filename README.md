# Chalak (चालक)

[![Tests](https://github.com/bipuld/chalak-delivery-tracker/actions/workflows/tests.yml/badge.svg)](https://github.com/bipuld/chalak-delivery-tracker/actions/workflows/tests.yml)

A full-stack delivery and vehicle tracking system: one React Native app for **iOS and Android**, with a **Django REST** backend and live updates over WebSockets.

Dispatchers assign deliveries and watch drivers move on a live map. Drivers work from their phone, even without internet. Customers follow their parcel from a link.

## Documentation

- **[Developer setup](docs/DEVELOPER_SETUP.md)**: install, run, settings, API, testing and common problems
- **[Use cases](docs/USE_CASES.md)**: who uses it and how, step by step, with a ten-minute demo
- **[AI features](docs/AI.md)**: what they do, how they are checked, and their limits

## Screenshots

| Live map | Driver on duty | Working offline |
|---|---|---|
| <img src="docs/screenshots/dispatcher-map.png" width="220" alt="Dispatcher's live map"> | <img src="docs/screenshots/driver-on-duty.png" width="220" alt="Driver on duty"> | <img src="docs/screenshots/offline.png" width="220" alt="Updates saved while offline"> |

| Reports | Nepali | Customer link |
|---|---|---|
| <img src="docs/screenshots/reports.png" width="220" alt="Reports"> | <img src="docs/screenshots/reports-nepali.png" width="220" alt="Reports in Nepali"> | <img src="docs/screenshots/customer-tracking.png" width="220" alt="Customer tracking page"> |

Map backgrounds are blank in these screenshots because they were taken without access to the map tile server.

## Features

- **Dispatcher**: live map, create and assign deliveries, manage drivers and vehicles, reports, spreadsheet export
- **Driver**: start and end duty, today's deliveries, directions, mark delivered or failed, trip history
- **Customer**: a tracking link that opens in any browser, no app needed
- **Offline first**: actions are stored on the phone and sent, in order, when the signal returns
- **Notifications** in the app, with push notifications through Expo
- **Machine learning**: predicts arrival times and warns about deliveries likely to fail, using the company's own history
- **Best order of stops**, worked out on the phone without internet
- **Generative AI**: paste a customer's message to fill in the delivery form
- **English and Nepali**, switchable at any time
- **Separate companies**: each one sees only its own data

## Built with

| Part | Technology |
|---|---|
| Mobile app | React Native, Expo, TypeScript, Expo Router, TanStack Query, Zustand, SQLite |
| Backend | Python, Django, Django REST Framework, Django Channels, JWT |
| Data | PostgreSQL and Redis (SQLite for local development) |
| AI | Linear models trained in plain Python, Claude API (optional) |
| Maps | Leaflet and OpenStreetMap, no API key needed |
| Deployment | Docker Compose, EAS Build |

## Installation

You need [Python](https://www.python.org/downloads/) 3.12 or newer, [Node.js](https://nodejs.org/) 22 or newer, and a phone with Expo Go (or just a browser). Download the project with `git clone` or **Code > Download ZIP**.

### Quick start on Windows

Double-click **`setup.bat`** once, then **`start.bat`** whenever you want to run it. In VS Code, open the project folder and press `Ctrl+Shift+B`.

To do it by hand, or on macOS and Linux, follow the steps below.

### 1. Backend

Windows (Command Prompt):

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

Check it at <http://localhost:8000/healthz>. This uses SQLite and needs nothing else. `seed` adds an example company with three months of invented data.

For PostgreSQL and Redis, copy `.env.example` to `.env`, run `docker compose up --build`, then `docker compose exec api python manage.py seed`.

### 2. App

In a second terminal:

```bash
cd mobile
npm install
npx expo start
```

Press `w` for the browser, or scan the code with a phone on the same Wi-Fi. The app finds the backend on the same computer by itself. If your Expo Go does not support this SDK version, use the browser or make a development build (below).

### 3. Sign in

The password for every demo account is `demo-chalak-1`.

| Role | Phone number |
|---|---|
| Dispatcher | `9800000000` |
| Drivers | `9800000001`, `9800000002`, `9800000003` |

To watch a vehicle move on the map, open a third terminal in `backend`, activate the environment, set `DEBUG=1` and run `python manage.py simulate`.

API docs are at `/api/docs/` and the admin site is at `/admin/` (first run `python manage.py createsuperuser`).

## Put it on phones properly

Two things do **not** work in Expo Go: sharing the position with the screen off, and push
notifications on Android. They need your own build:

```bash
cd mobile
npx eas-cli@latest init                       # creates the project id that push needs
npx eas-cli@latest build --profile development   # for testing with `npx expo start`
npx eas-cli@latest build --profile preview       # an APK you can send to people
```

- Change `com.bipul.chalak` in `app.json` before the first store build. It cannot change later.
- iPhone builds need a paid Apple Developer account.
- Android push needs Firebase (FCM) credentials: run `npx eas-cli@latest credentials`.
- For preview and production builds set `EXPO_PUBLIC_API_URL=https://your-server`. Release builds refuse plain `http`.
- Both stores ask why you use location. Answer: "to show a driver's position to their dispatcher, only while on duty".

## How it fits together

```
 Phone (driver)                      Backend                         Phone (dispatcher)
 GPS -> outbox (SQLite) -> POST /api/sync/ -> services.py -> database
                                          |-> Redis -> WebSocket ----> live map
                                          |-> Expo push -------------> notification
                                          |-> /track/<token>/ -------> customer's browser
```

| Where | What |
|---|---|
| `backend/core/services.py` | The rules: who may do what to a delivery or trip |
| `backend/core/views.py` | API endpoints |
| `backend/core/live.py` | WebSocket for the live map |
| `backend/core/geo.py` | Distance from noisy GPS |
| `mobile/src/app/` | Screens; the file name is the route |
| `mobile/src/lib/outbox.ts`, `sync.ts` | Offline queue |
| `mobile/src/lib/tracking.ts` | Duty and background location |
| `mobile/src/lib/i18n.ts` | All English and Nepali text |

**Offline.** Every driver action is saved on the phone with its own id and time, then sent in order.
It is deleted only after the server answers. Sending it twice changes nothing, because the server
recognises the id. If the dispatcher cancelled a delivery meanwhile, the server refuses the driver's
update and the app tells them why.

**Distance.** Points are joined in time order. Readings vaguer than 50 m, steps under 10 m (a parked
phone drifts) and jumps faster than 200 km/h are skipped.

**Privacy.** Positions are recorded only between Start duty and End duty. A customer sees the driver
only while their own parcel is on the way. `python manage.py purge_locations --days 90` deletes old
positions; run it daily on a server.

**Security.** Each company sees only its own data. Sign-in is rate limited, refresh tokens work once,
and a new driver password signs out their phone.

## Tests

```bash
cd backend && DEBUG=1 python manage.py test
cd mobile && npm test && npm run typecheck
```

## Before real use

- Set `DEBUG=0`, a random `SECRET_KEY`, `ALLOWED_HOSTS` and HTTPS (Caddy or nginx in front, passing `X-Forwarded-Proto` and WebSockets).
- OpenStreetMap's public tiles are for light use. For a busy app, set `EXPO_PUBLIC_TILE_URL` and `MAP_TILE_URL` to a tile provider.
- Have a native speaker read the Nepali text.
- There is no "forgot password" yet. A dispatcher can reset a driver; reset a dispatcher in `/admin/`.
- Android phones from some makers stop background apps. Drivers may need to turn off battery saving for Chalak.

## Author

**Bipul Dawadi**, backend software developer, Nepal
