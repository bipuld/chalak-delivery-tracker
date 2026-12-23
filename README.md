# Chalak (चालक)

[![Tests](https://github.com/bipuld/chalak-delivery-tracker/actions/workflows/tests.yml/badge.svg)](https://github.com/bipuld/chalak-delivery-tracker/actions/workflows/tests.yml)

A full-stack delivery and vehicle tracking system: one React Native app for **iOS, Android and the web**, with a **Django REST** backend and live updates over WebSockets.

Dispatchers assign deliveries and watch drivers move on a live map. Drivers work from their phone, even without internet. Customers follow their parcel from a link.

## Documentation

- **[Developer setup](docs/DEVELOPER_SETUP.md)**: install, run, settings, API, testing and common problems
- **[Use cases](docs/USE_CASES.md)**: who uses it and how, step by step, with a ten-minute demo
- **[Deploy to the cloud](docs/DEPLOY.md)**: Render or your own server, with HTTPS
- **[AI features](docs/AI.md)**: what they do, how they are checked, and their limits

## Screenshots

**For the office, in a browser**

<img src="docs/screenshots/desktop-overview.png" width="420" alt="Overview"> <img src="docs/screenshots/desktop-deliveries.png" width="420" alt="Dispatch board">

<img src="docs/screenshots/desktop-night.png" width="420" alt="Overview at night"> <img src="docs/screenshots/desktop-messages.png" width="420" alt="Messages">

**Control panel (Django admin)**

<img src="docs/screenshots/admin-dashboard.png" width="420" alt="Control panel dashboard"> <img src="docs/screenshots/admin-deliveries.png" width="420" alt="Deliveries in the control panel">

**On the phone**

<img src="docs/screenshots/driver-on-duty.png" width="200" alt="Driver's day"> <img src="docs/screenshots/driver-night.png" width="200" alt="Driver's day at night"> <img src="docs/screenshots/messages.png" width="200" alt="Messages between drivers"> <img src="docs/screenshots/call.png" width="200" alt="Incoming video call"> <img src="docs/screenshots/proof-of-delivery.png" width="200" alt="Photo proof"> <img src="docs/screenshots/rating.png" width="200" alt="Customer rating"> <img src="docs/screenshots/reports-nepali.png" width="200" alt="Reports in Nepali">

All names and numbers are invented demo data.

## Features

**Office (web, iOS, Android)**
- Overview of today and a list of what needs attention
- Live map that shows each vehicle as what it is (bicycle, scooter, motorbike, car, auto rickshaw, van, pickup, truck), where it is heading, and who drives it; tilts into 3D
- "You are here" on every map and the name of the place on the home screen
- Search for any place in Nepal: all 77 districts and their municipalities in English and Nepali, and streets and shops from OpenStreetMap
- Deliveries: create, edit, import from CSV, urgent, planned day, assign, cancel
- Drivers, vehicles, trips and routes
- Cash without gaps: what each driver collected, gave and still has to give; the office counts and confirms, the driver can object, and every step is a line in a cash book that nobody can change
- Reports with spreadsheet export

**Driver (iOS, Android)**
- Duty with live GPS, today's stops, best order, directions
- The cash really paid at the door, with a reason when it differs, which the customer sees too
- Photo proof and the name of who took the parcel
- Works without internet and sends everything later

**Customer (any browser)**
- Live tracking link with arrival time, call button and star rating

**Between all staff**
- Everyone in a company can write to and call everyone else, and there is one conversation for all
- Reactions to photos, messages and profile photos
- Photos, videos and files, ticks for sent, delivered and read, typing, and who is online
- Voice and HD video calls over the internet, straight between people, one to one or as a group of up to eight
- Profiles with a photo and a few words, changed by each person and shown everywhere at once
- Notifications the moment something happens: pop-ups with a photo and a quick reply, also during a call, and on Android with Reply, Answer and Decline while the app waits in the background
- A call shrinks to a small window, so work goes on beside it
- Identity check: licence, face photo and citizenship (front and back), national ID or passport, approved by the office

**Accounts and security**
- Sign in with phone number or email
- Password reset with a code from the office or an authenticator app (SMS optional), change password, accounts rest after ten wrong passwords
- Unlock the phone app with fingerprint, face or PIN
- Each company sees only its own data

**Look**
- Greeting by name, a sky that follows the time of day, and the weather where the work is (from [MET Norway](https://www.met.no/en), CC BY 4.0)
- Colleagues one tap away, with a ring when they are online
- Skeletons instead of spinners; what was seen last shows at once
- Day and night colours, English and Nepali

**Also**
- Control panel at `/admin/` with dashboard, filters, search and export
- Machine learning for arrival times and failure warnings, and AI that reads customer messages

## Built with

| Part | Technology |
|---|---|
| Mobile app | React Native, Expo, TypeScript, Expo Router, TanStack Query, Zustand, SQLite |
| Backend | Python, Django, Django REST Framework, Django Channels, JWT, Unfold |
| Data | PostgreSQL and Redis (SQLite for local development) |
| AI | Linear models trained in plain Python, Claude API (optional) |
| Calls | WebRTC, directly between the two people |
| Maps | MapLibre GL, OpenFreeMap and OpenStreetMap, no API key needed |
| Deployment | Docker Compose, EAS Build |

## Installation

You need [Python](https://www.python.org/downloads/) 3.12 or newer, [Node.js](https://nodejs.org/) 22 or newer, and a phone with Expo Go (or just a browser). Download the project with `git clone` or **Code > Download ZIP**.

### Quick start on Windows

Double-click **`setup.bat`** once, then **`start.bat`** whenever you want to run it. **`setup-postgres.bat`** moves it from SQLite to PostgreSQL. In VS Code, open the project folder and press `Ctrl+Shift+B`.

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

**Without an Expo account:** on GitHub open **Actions > Android test app > Run workflow**. After about 20 minutes the run has an APK to install. Type the address of your computer, such as `192.168.1.5`, on its sign-in screen.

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
| `backend/core/live.py` | WebSockets: live updates and call signals |
| `backend/core/rooms.py` | Who is in a conversation, ticks, who is online |
| `backend/core/talk.py` | Messages, calls and identity checks |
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

- Follow the checklist in [Deploy to the cloud](docs/DEPLOY.md).
- The map comes from [OpenFreeMap](https://openfreemap.org), free also for business but without a guarantee. For a guarantee, set `EXPO_PUBLIC_MAP_STYLE` and `MAP_STYLE` to a paid provider. Search for streets and shops uses the public [Photon](https://photon.komoot.io) server, which is for modest use: run your own and set `PLACES_URL` for a busy service.
- Group calls connect everyone with everyone, so they are for up to eight people.
- Have a native speaker read the Nepali text.
- Android phones from some makers stop background apps. Drivers may need to turn off battery saving for Chalak.

## Author

**Bipul Dawadi**, backend software developer, Nepal

## Data and credits

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), tiles by [OpenFreeMap](https://openfreemap.org) and [OpenMapTiles](https://openmaptiles.org), heights by [Tilezen](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Municipalities of Nepal from [nepal-geojson](https://github.com/Acesmndr/nepal-geojson) (MIT), towns from [GeoNames](https://www.geonames.org) (CC BY 4.0). Vehicle signs from [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache 2.0).
