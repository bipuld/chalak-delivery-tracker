# Architecture

How the parts of Chalak fit together, why they are built this way, and where to find them.

- [The parts](#the-parts) · [Where things are](#where-things-are) · [Data](#data) · [One delivery](#what-happens-in-one-delivery) · [Offline](#working-offline) · [Live updates](#live-updates) · [Positions](#positions-and-distance) · [Map](#map-and-places) · [Messages](#messages) · [Calls](#calls) · [Notifications](#notifications) · [Security](#security) · [Privacy](#privacy)

## The parts

```mermaid
flowchart TB
    subgraph Apps
        A["App<br>iOS, Android, web<br>one code base"]
        T["Customer's page"]
        P["Control panel"]
    end
    subgraph Server
        W["Django and Channels<br>API, WebSockets, pages"]
        R[("PostgreSQL")]
        Q[("Redis<br>live updates, cache and queue")]
        K["Celery<br>emails, push, webhooks"]
    end
    subgraph Outside
        M["OpenFreeMap<br>map tiles"]
        O["Photon<br>place search"]
        N["MET Norway<br>weather"]
        X["Expo push"]
        E["Email and SMS services"]
        C["Claude API<br>optional"]
    end
    A <-->|"HTTPS and WebSocket"| W
    T --> W
    P --> W
    W --> R
    W --> Q
    A --> M
    T --> M
    W --> O
    W --> N
    W --> K
    Q --- K
    K --> R
    K --> X
    K --> E
    W -.-> C
```

- **One server** answers the API, keeps the WebSockets open, and serves the web app, the customer's page and the control panel.
- **SQLite** is enough on your own computer. **PostgreSQL** is for real use.
- **Redis** is needed only when more than one server process runs. It carries live updates between them.
- **Celery** does slow work in the background: inside the server on a small setup, or as a worker with Redis. See [Background work](JOBS.md).
- **Photos, videos and files** are kept in the database, so any host works without file storage. The cleaning commands keep it small.

## Where things are

**Backend, `backend/core/`**

| File | What |
|---|---|
| `models.py` | All data |
| `services.py` | The rules for deliveries and trips: who may do what, and when |
| `cash.py` | The cash ledger and handovers |
| `jobs.py`, `tasks.py`, `config/celery.py` | Background work with Celery |
| `trust.py` | What does not fit about a delivery, and the customer's code |
| `views.py`, `serializers.py`, `urls.py` | API |
| `live.py` | WebSockets: live updates and call signals |
| `rooms.py` | Conversations: members, ticks, who is online |
| `talk.py` | Messages, reactions, calls, identity checks |
| `people.py` | Profiles and photos |
| `places.py`, `data/nepal_places.json` | Place search and place names |
| `weather.py` | Weather |
| `notify.py` | Notification texts, groups, and push to phones |
| `webpush.py` | Push to browsers, encrypted as RFC 8291 asks |
| `accounts.py` | Sign-in, reset codes, authenticator app |
| `geo.py` | Distance from noisy GPS |
| `ml.py`, `linear.py`, `ai.py` | Predictions, and reading messages |
| `importer.py` | CSV import |
| `admin.py` | Control panel |

**App, `mobile/src/`**

| Place | What |
|---|---|
| `app/` | Screens. The file name is the route; `(dispatcher)` and `(driver)` hold the tabs |
| `components/` | Shared parts: map, chat, calls, cash, pop-ups |
| `lib/outbox.ts`, `sync.ts` | Offline queue |
| `lib/tracking.ts` | Duty and background location |
| `lib/here.ts` | "You are here" |
| `lib/live.ts` | The live connection |
| `lib/calls.ts`, `chat.ts` | Calls and messages |
| `lib/queries.ts`, `api.ts` | Data from the server |
| `lib/i18n.ts` | All English and Nepali text |
| `lib/theme.ts` | Colours for day and night |

Files that end in `.web.ts` or `.web.tsx` replace the one beside them in the browser.

## Data

```mermaid
erDiagram
    COMPANY ||--o{ USER : "employs"
    COMPANY ||--o{ VEHICLE : "owns"
    COMPANY ||--o{ DELIVERY : "has"
    USER ||--o{ DELIVERY : "drives"
    DELIVERY ||--o{ DELIVERY_EVENT : "history"
    DELIVERY ||--o| PROOF : "photo"
    USER ||--o{ TRIP : "duty"
    VEHICLE ||--o{ TRIP : "used in"
    TRIP ||--o{ LOCATION_POINT : "route"
    USER ||--o{ CASH_ENTRY : "cash book"
    USER ||--o{ CASH_HANDOVER : "gives"
    CASH_HANDOVER ||--o{ CASH_ENTRY : "confirmed as"
    DELIVERY ||--o| CASH_ENTRY : "collected"
    COMPANY ||--o{ ROOM : "conversations"
    ROOM ||--o{ MESSAGE : "holds"
    MESSAGE ||--o| ATTACHMENT : "file"
    MESSAGE ||--o{ REACTION : "signs"
    ROOM ||--o{ CALL : "rings"
    CALL ||--o{ CALL_MEMBER : "joined by"
    USER ||--o{ IDENTITY_DOCUMENT : "sends"
    USER ||--o{ NOTIFICATION : "gets"
```

Some rules live in the database itself, so no mistake in the code can break them:

- one open trip for each driver
- one collection of cash for each delivery
- one number plate for each company
- one reaction from each person to each message or photo
- a driver with cash lines cannot be deleted

## What happens in one delivery

```mermaid
sequenceDiagram
    participant O as Office
    participant S as Server
    participant D as Driver
    participant C as Customer
    O->>S: create, with a driver
    S-->>D: notification
    O->>C: tracking link
    D->>S: set off
    S-->>O: board changes
    loop while driving
        D->>S: positions
        S-->>O: vehicle moves on the map
        C->>S: where is it?
    end
    D->>S: delivered, cash received, photo
    S->>S: status, history and cash line in one step
    S-->>O: notification, cash changes
    C->>S: stars
```

## Working offline

1. Every action of a driver is first saved in SQLite on the phone, with its own id and the time it happened.
2. `sync.ts` sends them in order whenever there is a connection.
3. The server answers each one: `ok`, or `rejected` with the reason. Only then is it removed from the phone.
4. Sending the same action again changes nothing, because the server knows its id.

If the office cancelled a delivery meanwhile, the server refuses the driver's update, and the app tells the driver why. The office has the last word on who does what. The driver has the last word on what happened at the door.

What was seen last is also kept, so screens open at once and are then brought up to date.

## Live updates

- The app asks for a **ticket**, which works for 60 seconds, and opens a WebSocket with it. The sign-in token never appears in an address, so it does not end up in logs.
- A person joins three groups: their own, the whole staff, and for dispatchers the office. Drivers never receive each other's positions.
- Updates are sent after the database has saved the change, never before.
- After a lost connection the app reconnects and loads what it missed.

## Positions and distance

- While on duty the phone records a position about every 15 metres. Readings vaguer than 50 m are not used.
- Distance joins the points in time order. Steps under 10 m are skipped, because a parked phone drifts, and so are jumps faster than 200 km/h.
- With no permission for location, duty does not start.

"You are here" is something else: it is read only while the app is open, to show you your own place. The server only turns it into a place name. It is not saved, and the dispatcher does not receive it.

## Map and places

One map engine, `mobile/scripts/map-engine.js`, draws the map in the app, in the browser and on the customer's page. After a change, run `npm run map`, which puts it into both places.

- MapLibre draws vector maps from OpenFreeMap. If they cannot be reached, plain OpenStreetMap pictures appear instead.
- Vehicles glide from one position to the next and face the way they drive.
- Every municipality of Nepal is built in, so search works without any outside service. Streets and shops come from Photon.
- For the name of a place, the server rounds the position to about 100 m before asking Photon, and remembers the answer for a day. For the weather it rounds to about a kilometre.

## Messages

| Conversation | Members |
|---|---|
| Office | One driver and every dispatcher |
| Direct | Two people with the same role |
| Team | All staff |

- Each message has an id made by the app, so a retry is not a second message.
- For ticks, the server keeps one mark for each person: how far they have received and read.
- The server looks at the first bytes of a photo or video to see what it is. Other files are only ever downloaded, never opened as a page.

## Calls

```mermaid
sequenceDiagram
    participant A as Caller
    participant S as Server
    participant B as Colleague
    A->>S: start a call
    S-->>B: ringing
    B->>S: answer
    A->>S: ticket and network details
    B->>S: ticket and network details
    A-->>B: find each other, through the server
    A->>B: sound and picture, directly and encrypted
```

- The call page is served by the backend and shown inside the app, so calls also work in Expo Go.
- **Group calls** connect everyone with everyone, up to eight people. Each person joins and leaves on their own, and the last one ends the call.
- An app that vanishes leaves the call after 20 seconds.
- **STUN** helps two phones find a direct path. **TURN** passes the call on when there is none.
- Only the times of a call are kept, never sound or picture.

## Notifications

| Where the app is | What happens |
|---|---|
| Open | A card at the top with sound, photo and quick reply |
| In the background, on Android | A conversation with photo and Reply, or a ringing call with Answer and Decline (`mobile/src/lib/rich.android.ts`). A small service keeps the live link open (`stay.ts`) |
| Closed | A push through Expo. Needs your own build, Firebase and `PUSH_ENABLED=1` |
| Browser, Chalak out of sight or every tab closed | A notification of Windows, macOS or Linux with photo, sign, picture of the vehicle and buttons (`mobile/public/sw.js`). The browser itself has to be running; Chrome and Edge can stay in the background |

Browser push needs no account anywhere. The server signs with a key made from `SECRET_KEY`, so a new `SECRET_KEY` means that people switch notifications on again.

The tunes are in `mobile/assets/sounds` and `lib/sounds.ts`, and in `app.json` so that Android has them. Android fixes the sound of a notification channel for ever, so each tune gets channels of its own (`rich.android.ts`). Browsers allow no own sound for a notification while no page is open: then the computer's sound plays, or none after **Silent**.

Every notification is also in the list behind the bell. Whoever switches a group off gets it there only. **Look closely** (a delivery that does not fit, a fake location) cannot be switched off.

## Security

- **Companies are separate.** Every query starts from the signed-in person's company.
- **Passwords:** at least 8 characters and not a common one. After ten wrong ones an account rests for 15 minutes. A new password signs out every device.
- **Tokens:** 30 minutes for access. Refresh tokens work once.
- **Reset codes** are stored as hashes, work once for 10 minutes, and allow five tries.
- **One device for a driver:** each sign-in puts a new mark in the tokens, and older tokens stop working.
- **Email** counts only after a code from it, and every account needs one. An unconfirmed address cannot reset a password, and gives way to whoever proves it.
- **Drivers** join only by invitation once email is set up, and choose the password themselves. With *Drivers must be verified*, a driver whose identity is not confirmed gets nothing of the company from the server: only the own account, the identity check and the conversation with the office. Someone on duty is not cut off on the road.
- **Invitations** hold a secret after the `#` of the link, which no server logs. Only its fingerprint is stored; it works once, for 72 hours, and a new email ends the old link. Company, role and address come from the invitation, not from the form.
- **API keys** are stored as fingerprints and open only the orders of their company. **Webhooks** are signed and reach public addresses only.
- **Links** for media work for two hours. Tracking links and photo addresses are long random values.
- **Spreadsheets:** text that looks like a formula is made harmless.
- **Rate limits** protect sign-in, search, uploads and public pages.
- **Secrets** come only from environment variables. Without `SECRET_KEY` a server refuses to start.

## Privacy

| Data | Who sees it | Kept |
|---|---|---|
| A driver's position | The office, on duty only. The customer, while their parcel is on the way | Until `purge_locations` runs |
| Identity photos | The driver and their office | Until deleted, or `purge_documents` runs. The result stays |
| Messages between two people | Only those two, not even the control panel | Always. `purge_media` deletes photos, videos and files |
| Calls | Times only | Always |
| Profile photo | The company. The customer, while the driver brings their parcel | Until changed or removed |
| Customer's message, with AI switched on | Sent to Anthropic to be read | Not stored by Chalak |

The three `purge` commands take `--days`. Run them regularly on a server, see [Deploy](DEPLOY.md).
