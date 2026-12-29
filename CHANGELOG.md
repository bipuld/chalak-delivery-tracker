# Changelog

Newest first. The project began on 23 December 2026.

## Unreleased

**Notifications and messages, new design**
- Notifications as cards by day, with the photo of the person and a coloured sign, filters, delete, and a choice of what may ring
- The bell opens them beside the page on a computer
- Notifications of Windows, macOS and Linux with photo, vehicle and buttons, also while Chalak is closed in the browser
- Android notifications in the same look, with Open and Message buttons
- Several photos, videos and files in one go: choose up to 20, look at them, leave some out, send. On a computer also by dragging them into the chat or pasting a screenshot
- An order from a website rings in the office, with a button to choose a driver
- A ready ordering website for restaurants in `examples/restaurant`
- **Resend code** after a minute wherever a code is typed: new company, forgotten password, own email. After five codes in an hour the screen says how long to wait
- Phones vibrate for calls, messages and notifications, each in its own way, with a switch for each
- A call and a message ring and vibrate with the phone's own tune, also while Chalak is closed: each phone tells the server its channels and sounds
- Six ringtones and six notification sounds to choose from, or silent, for calls, messages and notifications on each device
- Messages in three columns with search, unread, calls, emoji, and shared photos and files

**Cash**
- A cash book for every driver, with lines that are only ever added
- Drivers declare what they give; the office counts, confirms, corrects or refuses it
- Drivers can object, and the office has to answer
- The amount really paid at the door, with a reason when it differs, also on the customer's page and in the spreadsheet

**Map and places**
- "You are here" on every map, and the name of the place on the home screen
- Vector map of all Nepal with place search, 3D view, and vehicles shown as what they are
- Clearer map at night

**People, messages and calls**
- Reactions to messages, photos and profile photos
- Group voice and video calls for up to eight people
- Pop-ups with photo and quick reply, also during a call; a call can shrink to a small window
- Profiles with photos that everyone sees at once
- Typing bubble, ticks, who is online, photos, videos and files
- Everyone in a company can write to and call everyone else

**Accounts**
- Sign in with phone number or email
- Identity check with both pages of the citizenship, national ID or passport
- Password reset without SMS, with a code from the office or an authenticator app

**Look**
- New design with day and night colours, greeting, weather, colour tiles and skeletons
- Drivers chosen by photo and name

**Work**
- Overview, photo proof, ratings, CSV import, control panel
- Arrival times, failure warnings, best order of stops, and reading customer messages

**Setup**
- Free cloud setup with Render and Neon, and an Android app built for your own server address
- One-click setup for Windows, VS Code tasks, PostgreSQL setup
- Docker image, Render blueprint, HTTPS and TURN for your own server
- Android test app built by GitHub, and automatic tests

**Who gets in**
- With email set up, drivers join only by invitation and choose their own password; the office cannot set it or change a confirmed address
- Where the company asks for it, now the usual for new companies, a driver sees only the identity check and the office until the office has confirmed who they are

**Background work**
- Celery sends emails, notifications, text messages and webhooks, and repeats failed tries
- Runs inside the backend without Redis, or as a worker of its own in Docker
- The screen says when an email could not be sent; invitations show whether they left
- Used codes and dead tokens are deleted every night; old data only if `KEEP_..._DAYS` is set

**Welcome email**
- Once the office has verified a driver, an email says so, with one link that downloads the app on Android and opens the web version elsewhere
- When papers are not accepted, an email says why

**Trust**
- Every account has a proven email address; the office signs in with it
- Deliveries that do not fit together are marked for the office: far from the address, a made-up location, no location, sent late
- An optional code from the customer, and "I did not receive this" on the customer's page
- A driver is signed in on one device at a time, cannot change a checked name, and cannot start duty with an expired licence
- The driver's app no longer receives the customer's tracking link

**App updates**
- The Android app says when a new version is ready and opens the download, also with a notification while it waits in the background

**Fixed**
- Call buttons can be seen on a bright picture
- Signing in at `/admin/login/` leads to the control panel
- Calls and files on Android phones
- The bottom bar no longer covers buttons

## First version

- Deliveries, drivers, vehicles, live map, offline work, tracking link, reports, notifications, English and Nepali
