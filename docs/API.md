# API

The app, the web version and the customer's page all use this API. A running server shows it with every field, and lets you try it, at **`/api/docs/`**. This page is the overview.

- [Sign in](#sign-in) · [Accounts](#accounts) · [People](#people) · [Team](#team) · [Deliveries](#deliveries) · [Driver's phone](#drivers-phone) · [Map](#map-places-and-weather) · [Cash](#cash) · [Messages](#messages) · [Calls](#calls) · [Identity](#identity-check) · [Reports](#overview-reports-and-notifications) · [Customer](#customers-page) · [Live events](#live-events) · [Limits](#limits) · [Errors](#errors)

## Basics

- Send and receive JSON. Times are ISO 8601 with a time zone. Money is text with two decimals, such as `"1250.00"`.
- Deliveries, trips and notifications come 50 a page: `{"count", "next", "previous", "results"}`. Short lists, such as drivers and vehicles, come whole.
- Every answer holds only data of your own company. Something of another company answers `404`, as if it did not exist.

**Who may use it:** *office* is a dispatcher, *driver* is a driver, *staff* is both, *anyone* needs no sign-in.

## Sign in

```bash
curl -X POST http://localhost:8000/api/auth/login/ \
  -H "Content-Type: application/json" \
  -d '{"phone": "9800000000", "password": "demo-chalak-1"}'
```

`phone` may also hold an email address. Send the `access` value with every other request:

```bash
curl "http://localhost:8000/api/deliveries/?status=open" \
  -H "Authorization: Bearer ACCESS_TOKEN"
```

In Windows Command Prompt, write each command on one line and use `\"` inside the JSON.

An access token lasts 30 minutes. A refresh token lasts 30 days and works once; each refresh returns a new pair. A new password signs out every device, and a driver's sign-in ends the one before.

## Accounts

| Endpoint | Who | Purpose |
|---|---|---|
| `POST /api/auth/register/code/` | anyone | Sends a code to an email address, when email is set up |
| `POST /api/auth/register/` | anyone | Create a company and its first dispatcher. With email set up it needs `email` and `email_code` |
| `POST /api/auth/code-sent/` | anyone with the ticket | Did the email with the code fail? The ticket is in the answer to asking for a code |
| `POST /api/auth/invitation/` | anyone with the link | What an invitation says |
| `POST /api/auth/join/` | anyone with the link | Make the account. Company, role and email come from the invitation |
| `GET, POST /api/invitations/` | office | People invited and not here yet. `POST {id}/` sends again, `DELETE {id}/` withdraws |
| `POST, PUT /api/me/email/` | staff | A code to a new address (needs the password), and the code back |
| `POST /api/auth/login/` | anyone | Sign in with phone or email. The office only with email, once the address is confirmed: 400 otherwise |
| `POST /api/auth/refresh/`, `logout/` | anyone with a refresh token | New tokens, or end the session |
| `GET /api/app/` | anyone | Newest Android app: its build number and address |
| `GET /api/auth/options/` | anyone | Whether reset codes come by SMS or email |
| `POST /api/auth/forgot/` | anyone | Ask for a reset code. Never says whether the number has an account |
| `POST /api/auth/reset/` | anyone | New password, with a code |
| `POST /api/auth/change-password/` | staff | New password, with the old one |
| `GET, POST, PUT, DELETE /api/auth/authenticator/` | staff | Authenticator app |
| `GET, PATCH /api/me/` | staff | Own name, email, language, words about yourself, and `muted`: groups of notifications that come without a sound (`deliveries`, `road`, `cash`, `people`) |
| `PUT, DELETE /api/me/photo/` | staff | Own profile photo, JPEG as base64 |
| `GET, PATCH /api/company/` | office | Name, phone for customers, country, time zone, and whether drivers must be verified |
| `POST, DELETE /api/push-device/` | staff | Register a phone for push notifications. Optional `channels` (Android channel names for `call`, `message`, `news`) and `sounds` (file names, or `null` for silence) so a closed app rings the phone's own tune |
| `GET, POST, DELETE /api/web-push/` | staff | The server's public key, and register or forget a browser for notifications |

## People

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/people/` | staff | Everyone in the company: photo, words, online, reactions. Phone numbers and emails only for the office |
| `PUT /api/people/{id}/react/` | staff | Your sign for a profile photo. An empty `sign` takes it back |
| `GET /api/photo/{token}/` | anyone with the address | The photo. The address changes with every new photo |

The signs are ❤️ 😂 😮 😢 👍 🙏.

## Team

| Endpoint | Who | Purpose |
|---|---|---|
| `GET, POST /api/drivers/`, `PATCH /api/drivers/{id}/` | office | List, add and change drivers |
| `POST /api/drivers/{id}/reset-code/` | office | A code for a driver who forgot the password |
| `GET /api/vehicles/` | staff | Vehicles |
| `POST /api/vehicles/`, `PATCH /api/vehicles/{id}/` | office | Add and change vehicles |

Kinds of vehicle: `cycle`, `scooter`, `bike`, `car`, `auto`, `van`, `pickup`, `truck`.

## Deliveries

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/deliveries/` | staff (drivers see their own) | `status` (`open`, `closed` or one status), `driver`, `search`, `page` |
| `POST /api/deliveries/` | office | Create |
| `GET /api/deliveries/{id}/` | staff | One delivery with its history, arrival time and warning |
| `PATCH /api/deliveries/{id}/` | office | Change an open delivery |
| `POST /api/deliveries/{id}/assign/` | office | `{"driver": 5}`, or `null` to take the driver off |
| `POST /api/deliveries/{id}/cancel/` | office | Cancel |
| `GET /api/deliveries/{id}/photo/` | staff | Photo from the door |
| `POST /api/deliveries/import/` | office | Up to 500 rows of CSV. All rows or none. `check_only` saves nothing |
| `GET /api/customers/?search=` | office | Earlier customers, to fill in the form |
| `GET /api/ai/` | office | Which AI features are on, and how well the models did |
| `POST /api/ai/read-message/` | office | Turn a customer's message into form values |

Statuses: `pending`, `assigned`, `on_the_way`, `delivered`, `failed`, `cancelled`.

`cod_amount` is what the customer should pay. `cash_collected` is what they paid, and `cash_note` is the reason if it differs.

## Driver's phone

Everything a driver does goes through one endpoint, in batches of up to 500, so it can wait for a signal.

`POST /api/sync/` (driver)

```json
{
  "ops": [
    {
      "id": "0b8f3c1e-6c0e-4d7e-9a51-3f3f6f1f2a10",
      "type": "status",
      "at": "2026-12-23T16:05:00+05:45",
      "data": {"delivery": 1116, "status": "delivered", "cash": "20000.00", "cash_note": "500 discount agreed by phone"}
    }
  ]
}
```

| `type` | `data` |
|---|---|
| `trip_start` | `trip` (id made on the phone), `vehicle` |
| `point` | `trip`, `lat`, `lng`, `accuracy`, `speed`, `recorded_at` |
| `trip_end` | `trip` |
| `status` | `delivery`, `status`, `note`, `recipient`, `cash`, `cash_note`, `lat`, `lng` |
| `proof` | `delivery`, `photo` (JPEG as base64) |

Each operation gets its own answer: `ok`, or `rejected` with a code. Both mean the phone can forget it. Sending the same `id` again is always safe.

| Code | Meaning |
|---|---|
| `not_yours` | The delivery or trip belongs to someone else |
| `already_closed` | It was delivered, failed or cancelled before |
| `reason_required` | A failed delivery needs a reason |
| `vehicle_unavailable` | The vehicle is no longer in use |
| `not_verified` | The office requires an identity check first |
| `no_email` | The email address is not confirmed yet |
| `licence_expired` | The licence's last day has passed |
| `invalid` | Something in the operation is wrong |

## Map, places and weather

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/live/` | office | Where every driver on duty is now |
| `GET /api/trips/`, `/api/trips/{id}/points/` | staff (drivers see their own) | Trips and routes |
| `GET /api/places/?q=` | staff | Search for a place in Nepal |
| `GET /api/places/at/?lat=&lng=` | staff | The name of a place |
| `GET /api/weather/` | staff | Temperature and sky where the work is |

## Cash

The rules are explained in [Cash](CASH.md).

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/cash/` | driver | Own `held`, `collected`, `given`, `waiting`, `free`, and history |
| `GET /api/cash/` | office | Totals, every driver, what waits, objections, and who received how much today |
| `POST /api/cash/` | driver | Declare: `{"amount", "note", "op_id"}`. Waits for the office |
| `POST /api/cash/` | office | Receive directly: also `"driver"` |
| `POST /api/cash/{id}/confirm/` | office | Optional `amount`, if another amount was counted, and `reason` |
| `POST /api/cash/{id}/reject/` | office | Not received. `reason` required |
| `POST /api/cash/{id}/void/` | office | Take back a confirmed one. `reason` required |
| `POST /api/cash/{id}/settle/` | office | Answer an objection. `reason` required |
| `POST /api/cash/{id}/withdraw/` | driver | Before the office has answered |
| `POST /api/cash/{id}/object/` | driver | Against a confirmed one. `reason` required |
| `GET /api/cash/ledger/` | staff | The last 100 lines. The office adds `?driver=` |

`op_id` is a UUID made by the app, so the same tap sent twice is one handover. An answer that comes too late gets `409 {"code": "over"}`.

## Messages

A conversation has a key: `office-{driver}` (a driver and every dispatcher), `direct-{person}` (two people with the same role) or `team` (everyone).

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/chats/` | staff | Own conversations, unread counts, who is online |
| `GET, POST /api/chats/{key}/` | members | 50 messages, older ones with `?before={id}`; send with `client_id` and `text` |
| `POST /api/chats/{key}/media/` | members | Photo (JPEG), video (MP4, WebM), or any file with `as_file=1`. The body is the file, the details are in the address |
| `GET /api/chats/{key}/files/` | members | Shared photos and videos, and files, newest first |
| `POST /api/chats/{key}/read/` | members | Mark as read |
| `GET /api/messages/{id}/media/` | members | An address for the photo, video or file that works for two hours |
| `PUT /api/messages/{id}/react/` | members | Your sign. An empty `sign` takes it back |

## Calls

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/calls/` | staff | Recent calls, and what is ringing now |
| `POST /api/calls/` | staff | `{"chat": "team", "video": true}`. For `team`, starts a group call or joins the running one |
| `POST /api/calls/{id}/answer/`, `decline/`, `end/` | members | Answer or join, decline, leave |
| `POST /api/calls/{id}/setup/` | people in the call | Ticket and network details for the call page |

A call rings for 45 seconds. `409` has the code `busy`, `full` (eight people) or `over`.

## Identity check

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/identity/` | driver | Own state, and which photos are needed |
| `PATCH /api/identity/` | driver | Kind of ID: `citizenship`, `national_id` or `passport` |
| `PUT /api/identity/` | driver | One photo: `selfie`, `licence`, `id_card` (front), `id_back`, `vehicle` |
| `POST /api/identity/` | driver | Send for checking, with the licence's last day |
| `GET, POST, DELETE /api/identity/{driver}/` | office | See, accept or send back, delete the photos |
| `GET /api/identity/{driver}/{kind}/` | office, that driver | One photo |

## Overview, reports and notifications

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/overview/` | office | Today at a glance |
| `GET /api/reports/?from=&to=` | office | Totals, each day, each driver. Up to one year |
| `GET /api/reports/csv/?from=&to=` | office | Spreadsheet with status, cash due, cash received and reason |
| `GET /api/notifications/`, `unread/`, `POST read/` | staff | Own notifications, one group with `?group=` |
| `DELETE /api/notifications/{id}/`, `POST clear/` | staff | Delete one, or all |

## Trust

See [Accounts and trust](TRUST.md).

`/get/` (no `/api`) is one link for every device: it downloads the app on Android and opens the web version elsewhere.

| Call | Who | What |
|---|---|---|
| `POST /api/deliveries/{id}/code/` | its driver | Is this the customer's code? Five wrong ones at most |
| `POST /api/deliveries/{id}/checked/` | office | Someone has looked into a marked delivery |
| `GET /api/deliveries/?status=check` | office | Marked and not looked at yet |
| `POST /api/track/{token}/not-received/` | anyone with the link | The parcel never came |

`status` operations take `code` and `mocked`, `point` operations take `mocked`. A driver signed out by another device gets 401 with the code `other_device`.

## Customer's page

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /api/track/{token}/` | anyone with the link | Status, arrival time, amount to pay or paid; the driver only while on the way |
| `POST /api/track/{token}/rate/` | anyone with the link | One to five stars and a comment, once |

## Live events

1. `POST /api/live/ticket/` returns a ticket that works for 60 seconds.
2. Open a WebSocket at `/ws/live/?ticket=TICKET`.

**From the server**

| `type` | Goes to | When |
|---|---|---|
| `location` | office | A driver moved |
| `trip` | office | Duty started or ended |
| `delivery` | office | A delivery changed |
| `cash` | office, that driver | A driver's cash changed |
| `message`, `ticks`, `typing`, `reactions` | members of the conversation | Messages |
| `seen` | own other devices | Read somewhere else |
| `presence` | staff | Someone came online or left |
| `person` | staff | A profile changed |
| `call` | members of the conversation | Ringing, answered, someone joined or left, ended |
| `notice` | one person | A notification |

**From the app:** `{"type": "hello"}` every 30 seconds, and `typing`, `got` or `read` with `chat` (and `id`).

Call pages use a second WebSocket, `/ws/call/{id}/`, only to find each other. Sound and picture never pass through it.

## Plans, roads and the assistant

| Endpoint | Who | Purpose |
|---|---|---|
| `GET, POST /api/deliveries/plan/` | office | Who should take each waiting delivery, and doing so |
| `GET /api/way/` | staff | The way between two places, with minutes |
| `POST /api/ai/ask/` | office | A question to the assistant. The answer may hold cards to tap |
| `POST /api/messages/{id}/translate/` | staff | A chat message in another language |

## Other systems

| Endpoint | Who | Purpose |
|---|---|---|
| `GET, POST /api/keys/`, `DELETE /api/keys/{id}/` | office | API keys |
| `GET, POST /api/webhooks/`, `PATCH, DELETE /api/webhooks/{id}/`, `POST .../test/` | office | Webhooks |
| `/api/v1/orders/` | an API key | Orders. See [Connect](CONNECT.md) |

## Limits

| What | Limit |
|---|---|
| Sign in, per address | 10 a minute (`LOGIN_RATE`) |
| Wrong passwords, per account | 10, then 15 minutes of rest |
| New companies | 10 an hour (`REGISTER_RATE`) |
| Asking for a code, per address | 30 an hour (`CODE_RATE`), and five for each account |
| Codes to one email address | 5 an hour |
| Invitations | 50 a day for each company, 5 emails each, good for 72 hours |
| Reset codes | 5 tries each, for 10 minutes |
| Customer's page | 60 a minute |
| Place search | 60 a minute |
| Photos, videos and files | 600 an hour. Photos up to 3 MB, others up to `MAX_VIDEO_MB` (50, or 10 with `render.yaml`) |
| Reading a customer's message with AI | 20 a minute |

## Errors

| Status | Meaning |
|---|---|
| `400` | A field is wrong: `{"field": ["What is wrong"]}` |
| `401` | Sign in again |
| `403` | Your role may not do this |
| `404` | It does not exist, or belongs to another company |
| `409` | Someone was faster. `code` says what happened |
| `413`, `415` | The file is too large, or not supported |
| `429` | Too many requests. Wait |
