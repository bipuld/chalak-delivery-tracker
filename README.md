# Chalak (चालक)

[![Tests](https://github.com/bipuld/chalak-delivery-tracker/actions/workflows/tests.yml/badge.svg)](https://github.com/bipuld/chalak-delivery-tracker/actions/workflows/tests.yml)

Delivery and vehicle tracking for businesses in any country: one React Native app for **iOS, Android and the web**, with a **Django REST** backend and live updates over WebSockets.

- **Dispatchers** assign deliveries, watch every vehicle on a live map, and account for every bit of cash.
- **Drivers** work from their phone, even without internet.
- **Customers** follow their parcel from a link, with nothing to install.

<img src="docs/screenshots/desktop-overview.png" width="850" alt="The office on a computer: numbers of the day, live map with 3D vehicles, and what needs attention">

## Contents

[Screenshots](#screenshots) · [Features](#features) · [Built with](#built-with) · [Installation](#installation) · [Cloud](#put-it-online-free) · [Phone app](#put-it-on-phones) · [How it works](#how-it-works) · [Tests](#tests) · [Limits](#limits) · [Credits](#data-and-credits)

## Documentation

| Read this | To |
|---|---|
| [Use cases](docs/USE_CASES.md) | Learn how the office, drivers and customers use it, step by step, with a ten-minute demo |
| [Accounts and trust](docs/TRUST.md) | See who gets in, and how dishonest deliveries come to light |
| [Cash](docs/CASH.md) | Understand cash collection and handover, and the rules that close the gaps |
| [Developer setup](docs/DEVELOPER_SETUP.md) | Install, run, change and test it |
| [Architecture](docs/ARCHITECTURE.md) | See how the parts fit together: data, live updates, offline work, calls, security |
| [API](docs/API.md) | Find every endpoint, who may use it, and the live events |
| [AI features](docs/AI.md) | See what the assistant and the predictions do, how they are checked, and their limits |
| [Background work](docs/JOBS.md) | See what Celery does, and how to run it on each kind of server |
| [Connect other systems](docs/CONNECT.md) | Send orders from a shop or website, and get news back |
| [Deploy](docs/DEPLOY.md) | Put it online: free with Render and Neon, or on your own server |
| [Changelog](CHANGELOG.md) | See what was added and when |

## Screenshots

The people and deliveries are invented demo data. In these pictures the streets are drawn; the app shows real maps.

**The driver's phone**

<img src="docs/screenshots/driver-ready.png" width="200" alt="Choose a vehicle and start duty"> <img src="docs/screenshots/driver-next.png" width="200" alt="Next stop, slide to start driving"> <img src="docs/screenshots/driver-day.png" width="200" alt="On duty"> <img src="docs/screenshots/driver-night.png" width="200" alt="At night">

**The office, on a phone**

<img src="docs/screenshots/office-phone.png" width="200" alt="Home of the office"> <img src="docs/screenshots/office-alert.png" width="200" alt="A driver started driving"> <img src="docs/screenshots/vehicles.png" width="200" alt="Vehicles in 3D"> <img src="docs/screenshots/track.png" width="200" alt="The customer's page">

**The office, on a computer**

<img src="docs/screenshots/desktop-map.png" width="420" alt="Live map with one driver chosen"> <img src="docs/screenshots/desktop-night.png" width="420" alt="Overview at night">

<img src="docs/screenshots/desktop-deliveries.png" width="420" alt="Dispatch board"> <img src="docs/screenshots/desktop-messages.png" width="420" alt="Messages">

<img src="docs/screenshots/desktop-popups.png" width="420" alt="Pop-ups with photo, vehicle and buttons"> <img src="docs/screenshots/notices-phone.png" width="200" alt="Notifications on a phone"> <img src="docs/screenshots/notices-choose.png" width="200" alt="Choosing what may ring">

**Trust: the customer's code, and deliveries the office should look at**

<img src="docs/screenshots/customer-code.png" width="200" alt="The customer has a 4-digit code"> <img src="docs/screenshots/door-code.png" width="200" alt="The driver types the code at the door"> <img src="docs/screenshots/not-received.png" width="200" alt="The customer can say that the parcel never came"> <img src="docs/screenshots/to-check.png" width="200" alt="The office looks at a delivery that does not fit">

**Cash, from the door to the office**

<img src="docs/screenshots/cash-at-the-door.png" width="200" alt="Driver writes the cash really received"> <img src="docs/screenshots/cash-give.png" width="200" alt="Driver gives cash to the office"> <img src="docs/screenshots/cash-office.png" width="200" alt="Office counts and confirms"> <img src="docs/screenshots/cash-book.png" width="200" alt="Cash book">

**Working together**

<img src="docs/screenshots/choose-driver.png" width="200" alt="Choosing a driver by photo and name"> <img src="docs/screenshots/profile.png" width="200" alt="Profile with reactions"> <img src="docs/screenshots/reactions.png" width="200" alt="Reactions to messages"> <img src="docs/screenshots/group-call-phone.png" width="200" alt="Group call on a phone">

**Control panel**

<img src="docs/screenshots/admin-dashboard.png" width="420" alt="Control panel dashboard"> <img src="docs/screenshots/admin-cash.png" width="420" alt="Cash ledger in the control panel">

## Features

### For any country
- Every country with its currency, miles or kilometres, clock, time zone, phone numbers and map
- App and emails in English, Spanish and Nepali; the customer's page too
- Orders from shops and other systems through an API, with signed webhooks

### Assistant (optional, needs an API key)
- **Ask Chalak** about deliveries, drivers and results; it prepares plans, deliveries and messages, and nothing happens until you tap
- Chat messages translated, and customers' messages turned into deliveries
- **Plan for me** shares waiting deliveries out by the shortest routes, without any AI service

### Map and places
- Every vehicle in 3D as what it is: bicycle, scooter, motorbike, car, auto rickshaw, van, pickup or truck, turned the way it drives
- "You are here" on every map, and the name of the place on the home screen
- Search for streets, shops and towns in the company's country; for Nepal also all municipalities in English and Nepali
- 3D view with hills and buildings, and clear night colours

### Office (web, iOS, Android)
- Overview of today, and what needs attention now
- News when a driver starts duty, sets off, and really starts to move
- Deliveries: create, edit, import from CSV, mark urgent, plan for a day, assign, cancel, on a board or in a list
- Drivers chosen by photo and name, with who is on duty and in which vehicle
- Cash: count, confirm, correct, and see what each driver still has to give
- Trips with their route, and reports with spreadsheet export

### Driver (iOS, Android)
- A map with the next stop, arrival time and one thing to do: slide to start, slide when you arrive
- Duty with live GPS, today's stops, best order, directions
- Cash really received at the door, with a reason when it differs
- Photo proof and the name of who took the parcel
- Works without internet and sends everything later, in order

### Customer (any browser)
- Live tracking link with arrival time, amount to pay, call button and star rating

### Messages and calls
- Everyone in a company can write to and call everyone else, one to one or all together
- Photos, videos and files, up to 20 at once, also by drag and drop or paste on a computer; ticks for sent, delivered and read; typing; who is online
- Reactions to messages, photos and profile photos
- Voice and HD video calls, straight between people; group calls of up to eight
- Pop-ups with photo and quick reply, also during a call, which can shrink to a small window
- Messages on a computer in three columns: conversations, the chat, and the person with shared photos and files
- Notifications by day and by kind, with the photo of the person; everyone chooses what may ring
- Own ringtone, message sound and notification sound for each device: six tunes each, or silent, with or without vibration
- On a computer, notifications with photo, vehicle and buttons, also with Chalak closed in the browser
- On Android, notifications like those of a messenger: photo, conversation, Reply, and calls that keep ringing with Answer and Decline

### Accounts and trust
- Every account has an email address proven with a code; the office signs in with it, drivers also with their phone number
- Drivers join by invitation and choose their own password
- Deliveries that do not fit together are marked for the office: far from the address, a made-up location, or "I did not receive this" from the customer
- Optional 4-digit code from the customer to finish a delivery
- One device at a time for each driver
- Forgotten password: a code by email, from the office or an authenticator app, or SMS if you set it up
- Unlock the phone app with fingerprint, face or PIN; accounts rest after ten wrong passwords
- Profiles with a photo that changes everywhere at once
- Drivers see nothing of the company until the office has confirmed their identity
- Identity check: face, licence, and both pages of the citizenship, national ID or passport, approved by a person in the office
- Each company sees only its own data

### Look and language
- Greeting by name and the local weather
- Day and night colours

### Behind the scenes
- Control panel at `/admin/` with dashboard, filters, search and export
- Celery for emails, notifications, text messages, webhooks and nightly work, so screens answer at once and failed tries are repeated
- Machine learning for arrival times and failure warnings, and AI that reads customer messages (optional)

## Built with

| Part | Technology |
|---|---|
| App | React Native, Expo, TypeScript, Expo Router, TanStack Query, Zustand, SQLite |
| Backend | Python, Django, Django REST Framework, Django Channels, JWT, Unfold |
| Background work | Celery, inside the backend or as a worker with Redis |
| Data | PostgreSQL and Redis (SQLite for local development) |
| Calls | WebRTC, directly between people |
| Maps | MapLibre GL, OpenFreeMap and OpenStreetMap, no API key needed |
| AI | Linear models trained in plain Python; Claude API (optional) |
| Email | Gmail or any mail server, or Brevo over HTTPS |
| Deployment | Docker, Render and Neon, or your own server; Android app built by GitHub or EAS |
| Checks | GitHub Actions: backend on PostgreSQL and Redis, app, Windows setup, cloud image |

## Installation

You need [Python](https://www.python.org/downloads/) 3.12 or newer, [Node.js](https://nodejs.org/) 22 or newer, and a phone with Expo Go (or just a browser). Get the project with `git clone` or **Code > Download ZIP**.

### Windows, the quick way

1. Double-click **`setup.bat`** once. It installs everything and makes demo data.
2. Double-click **`start.bat`** whenever you want to run it.

**`setup-postgres.bat`** moves it from SQLite to PostgreSQL. In VS Code, open the project folder and press `Ctrl+Shift+B` instead of step 2.

### By hand: backend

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
python manage.py runserver 0.0.0.0:8000 --nostatic
```

In Windows Command Prompt, use `python -m venv venv`, `venv\Scripts\activate` and `set DEBUG=1` for lines 2, 3 and 5.

Check it at <http://localhost:8000/healthz>. This uses SQLite and needs nothing else. `seed` adds an example company with three months of invented data.

### By hand: app

In a second terminal:

```bash
cd mobile
npm install
npx expo start
```

Press `w` for the browser, or scan the code with a phone on the same Wi-Fi. The app finds the backend on the same computer by itself.

### Sign in

The password for every demo account is `demo-chalak-1`.

| Role | Phone number |
|---|---|
| Dispatcher | `9800000000` |
| Drivers | `9800000001` Ramesh, `9800000002` Sita, `9800000003` Prakash |

To watch a vehicle move, run `python manage.py simulate` in a third terminal (in `backend`, with the environment active and `DEBUG=1`).

| Address | What |
|---|---|
| <http://localhost:8081> | The app in a browser |
| <http://localhost:8000/api/docs/> | API documentation you can try out |
| <http://localhost:8000/admin/> | Control panel, after `python manage.py createsuperuser` |

Docker, PostgreSQL, settings and common problems are in [Developer setup](docs/DEVELOPER_SETUP.md).

## Put it online, free

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/bipuld/chalak-delivery-tracker)

One server holds the web app, the API and the control panel. The data lives in a PostgreSQL database at [Neon](https://neon.com).

1. Create a free database at Neon, in Singapore, and copy its connection string.
2. Press the button above and fill in `DATABASE_URL`, `ADMIN_PHONE` and a strong `ADMIN_PASSWORD`.
3. When it is live, open its address and choose **Set up a new company**.

The free server sleeps after 15 quiet minutes and takes about a minute to wake up, so it is for demos and small trials. All steps, the limits, and how to use your own server are in [Deploy](docs/DEPLOY.md).

## Put it on phones

### Test app, without an Expo account

1. On GitHub, open **Actions > Android test app > Run workflow**. If your server is online, type its address there. The build takes about 15 to 20 minutes.
2. Download the APK from the finished run and install it on an Android phone.
3. If you gave no address, type it on the app's sign-in screen and tap **Use this server**: your online address, or that of your computer, such as `192.168.1.5`. With your computer, both must share the same Wi-Fi.

### Your own build

Expo Go cannot share the position with the screen off, or receive push notifications on Android. Your own build can:

```bash
cd mobile
npx eas-cli@latest init                          # creates the project id that push needs
npx eas-cli@latest build --profile development   # for testing with `npx expo start`
npx eas-cli@latest build --profile preview       # an APK you can send to people
```

- Change `com.bipul.chalak` in `app.json` before the first store build. It cannot change later.
- iPhone builds need a paid Apple Developer account.
- Android push needs Firebase (FCM) credentials: run `npx eas-cli@latest credentials`. Set `PUSH_ENABLED=1` on the server.
- For preview and production builds, set `EXPO_PUBLIC_API_URL=https://your-server`. Release builds refuse plain `http`.
- Both stores ask why you use location. Answer: "to show a driver's position to their dispatcher, only while on duty".

## How it works

```mermaid
flowchart LR
    D["Driver's phone<br>saves every action first"] -->|"/api/sync/"| B["Backend<br>rules in services.py and cash.py"]
    B --> DB[("PostgreSQL")]
    B -->|WebSocket| O["Office<br>map, board, cash"]
    B -->|WebSocket| D
    B -->|push| P["Notifications"]
    B -->|tracking link| C["Customer's browser"]
    D <-.->|"calls go directly"| O
```

- **Offline first.** Every driver action is saved on the phone with its own id and time, then sent in order. Sending it twice changes nothing.
- **Cash is a ledger.** Lines are only ever added. Money leaves a driver's balance only when the office confirms it.
- **Privacy.** Positions are recorded only between Start duty and End duty. A customer sees the driver only while their own parcel is on the way.

[Architecture](docs/ARCHITECTURE.md) explains each part, and where to find it in the code.

## Tests

```bash
cd backend && DEBUG=1 python manage.py test
cd mobile && npm test && npm run typecheck
```

GitHub runs them on every push, together with the Windows setup and the cloud image.

## Limits

- **Closed app:** without your own build and Firebase, messages and calls do not reach a phone whose app is fully closed.
- **Calls on mobile networks** often need a TURN server, see [Deploy](docs/DEPLOY.md). Group calls connect everyone with everyone, so they are for up to eight people.
- **Arrival times** follow roads only with a routing server (`ROUTES_URL`); otherwise they are estimated from the distance. Live traffic is not included.
- **The assistant** was tested with a stand-in, not with real questions to the AI service. Try it with your own key first.
- **Maps** come from [OpenFreeMap](https://openfreemap.org), free also for business but without a guarantee. Search for streets uses the public [Photon](https://photon.komoot.io) server, meant for modest use. Both can be replaced in the settings.
- **Battery saving** on some Android phones stops background apps. Drivers may need to turn it off for Chalak.
- **Nepali and Spanish text** should be read by a native speaker before real use.
- **Marks on deliveries** are hints, not proof, and people who work together can get around them. See [Accounts and trust](docs/TRUST.md#what-it-cannot-do).
- **Rules of each country**, such as tax, labour and privacy law, are not part of the app.

Before real customers use it, follow the checklist in [Deploy](docs/DEPLOY.md#before-real-customers).

## Author

**Bipul Dawadi**, backend software developer, Nepal

## Data and credits

| What | From |
|---|---|
| Map data | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL) |
| Map tiles | [OpenFreeMap](https://openfreemap.org) and [OpenMapTiles](https://openmaptiles.org) |
| Heights | [Tilezen](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| Municipalities | [nepal-geojson](https://github.com/Acesmndr/nepal-geojson) (MIT) |
| Towns | [GeoNames](https://www.geonames.org) (CC BY 4.0) |
| Weather | [MET Norway](https://www.met.no/en) (CC BY 4.0) |
| Countries | [world-countries](https://github.com/mledoze/countries) (ODbL), [Unicode CLDR](https://cldr.unicode.org), [Natural Earth](https://www.naturalearthdata.com) |
| 3D vehicles and sounds | Made for this project |
| Vehicle signs | [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache 2.0) |
