# Put Chalak on the cloud

One Docker image holds everything: the web app, the API, live updates and the control panel. After it is online, one address does it all:

| Address | What |
|---|---|
| `https://your-address/` | The app in a browser |
| `https://your-address/admin/` | The control panel |
| `https://your-address/track/...` | Pages for customers |
| `https://your-address/api/docs/` | API documentation |

Pick **one** of these two ways.

## A. Render and Neon (free)

Render runs the server and the web app. Neon keeps the data. Checked in December 2026; plans change, so look at [Render's](https://render.com/docs/free) and [Neon's](https://neon.com/docs/introduction/plans) pages.

1. **Database.** Sign in at [neon.com](https://neon.com) and create a project in the region **AWS Asia Pacific (Singapore)**. Press **Connect**, switch **Connection pooling** off, and copy the connection string. It starts with `postgresql://`. Treat it like a password.
2. **Server.** Sign in at [render.com](https://render.com) with GitHub, then open [this link](https://render.com/deploy?repo=https://github.com/bipuld/chalak-delivery-tracker), or choose **New > Blueprint** and this repository.
3. Fill in the three values Render asks for:

| Name | Value |
|---|---|
| `DATABASE_URL` | The connection string from Neon |
| `ADMIN_PHONE` | Your phone number for the control panel |
| `ADMIN_PASSWORD` | A new, strong password |

4. Approve and wait for the first build. Then open the address Render shows, and choose **Set up a new company**.

**Limits of the free plans**

- The server sleeps after 15 minutes without visitors. The next visit takes about a minute. While it sleeps, no calls or messages arrive.
- Render gives 750 hours a month, which is one server.
- Neon gives 1 GB, including all photos and videos from messages, and 100 compute hours a month. `render.yaml` therefore limits videos to 10 MB.
- Render does not offer a shell on the free plan. On Windows, double-click **`cloud.bat`**, paste the Neon connection string, and choose: check the database, make a control panel account, change a password, update the predictions, or open a terminal where `python manage.py` works on the online data. Run the `purge` commands from your own computer, with `DATABASE_URL` and any `SECRET_KEY` set for that one terminal.

They are fine for a demo and a small trial. Use a paid server before a business depends on it.

One server process needs no Redis, and no Celery worker: it does the background work itself, see [Background work](JOBS.md#on-render). If you run more than one, add a Redis-compatible service and set `REDIS_URL`.

## B. Your own server (VPS)

You need a Linux server with [Docker](https://docs.docker.com/engine/install/), and a domain name whose DNS `A` record points to it. Open ports 80 and 443.

```bash
git clone https://github.com/bipuld/chalak-delivery-tracker.git
cd chalak-delivery-tracker
cp .env.example .env
nano .env
```

In `.env` set:

| Name | Value |
|---|---|
| `POSTGRES_PASSWORD` | Long and random: `openssl rand -hex 24` |
| `SECRET_KEY` | Long and random: `openssl rand -hex 32` |
| `DEBUG` | `0` |
| `DOMAIN` | Your domain, such as `chalak.example.com` |
| `ADMIN_PHONE`, `ADMIN_PASSWORD` | Your control panel account |

Start it. The HTTPS certificate is made automatically.

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

### Calls on mobile networks

Calls go straight from one phone to the other. On many mobile networks that is blocked, and a TURN server has to pass the call on. To run one on the same server, open port 3478 (TCP and UDP) and ports 49160 to 49260 (UDP), add this to `.env` and start again:

| Name | Value |
|---|---|
| `COMPOSE_PROFILES` | `calls` |
| `TURN_URL` | `turn:` + your domain + `:3478` |
| `TURN_SECRET` | Long and random: `openssl rand -hex 32` |

If the server only knows its private address (as on AWS or Google Cloud), add `--external-ip=PUBLIC_IP` to the `turn` command. On Render, use a TURN service that supports a shared secret, or a small separate server. Relayed video uses the server's traffic, about 1 GB an hour for each call between two people. In a group call every pair counts, so it can be many times more.

**Update** later with `git pull` and the same command.

**Back up** every day, and copy the file to another place:

```bash
docker compose exec -T db pg_dump -U chalak -Fc chalak > chalak-$(date +%F).dump
```

**Old data and predictions** look after themselves: the Celery worker cleans up every night and learns every Saturday. It deletes old positions, papers and media only when you set `KEEP_LOCATIONS_DAYS`, `KEEP_DOCUMENTS_DAYS` or `KEEP_MEDIA_DAYS` in `.env`, see [Background work](JOBS.md). By hand:

```bash
docker compose exec -T api python manage.py purge_locations --days 90
docker compose exec -T api python manage.py purge_documents --days 90
docker compose exec -T api python manage.py purge_media --days 180
docker compose exec -T api python manage.py train_models
```

## Email

Invitations, address checks and forgotten passwords use email. Set it on the server, never in Git or in a chat. On Render: your service > **Environment** > **Add environment variable**.

**Render's free plan blocks mail servers**, so Gmail works there only on a paid plan. Use Brevo on the free plan.

| Way | Where it works | Set |
|---|---|---|
| Gmail | Your own server, or a paid Render plan | `EMAIL_HOST_USER`: your Gmail address. `EMAIL_HOST_PASSWORD`: an [app password](https://myaccount.google.com/apppasswords), not your normal one; Google shows it once and needs 2-Step Verification |
| [Brevo](https://www.brevo.com) | Everywhere, also on Render's free plan | `BREVO_API_KEY`: from Brevo, under SMTP & API. `EMAIL_FROM`: the sender address you confirmed there, which may be your Gmail |

On Render add them under **Environment > Environment Variables**. A Secret File with the setting's name as its filename works too.

Then try it in the server's shell: `python manage.py testmail you@example.com`. With both set, Brevo is used.

As soon as email is set up, a new company has to confirm its address, **Invite by email** appears under Team, and people can confirm their address in their profile. Accounts from before go on working. An address that nobody has confirmed cannot reset a password.

For many emails, use your own domain with SPF and DKIM; Gmail limits what one account may send in a day.

## The phone app

**Without an Expo account:** on GitHub, open **Actions > Android test app > Run workflow** and type the address of your server. The finished APK knows it. If you leave it empty, the app asks for the address on the sign-in screen.

The finished app is also published under **Releases**. Everyone can download the newest one without signing in, and apps that are installed say **New version ready** when opened, or with a notification within about 40 minutes while they wait in the background:

`https://github.com/bipuld/chalak-delivery-tracker/releases/latest/download/chalak.apk`

`APP_RELEASES` on the server names the repository; empty turns this off. It works only while the repository is public. These builds are signed with a test key that everyone knows, so use a store or your own key for real customers.

**With an Expo account**, for push notifications and the stores. The app needs the address when it is built:

```bash
cd mobile
npx eas-cli@latest init
npx eas-cli@latest env:create --name EXPO_PUBLIC_API_URL --value https://your-address --environment preview --visibility plaintext
npx eas-cli@latest build --platform android --profile preview
```

The result is an APK to install on Android phones. Do the same with `--environment production` and `--profile production` for the stores. iPhone builds need a paid Apple Developer account.

### Calls and messages in the background

On Android the app stays reachable while it waits in the background: calls ring and messages arrive as long as the phone has a network. Android shows a small lasting notification for this; Settings in the app turns it off. Some makers stop background apps anyway, so set the battery use of Chalak to unrestricted.

### Notifications on a computer

Nothing to set up on the server, but the address must begin with `https://`. Each person clicks the bell and **Turn on**, once in each browser. If nothing appears on Windows, look at **Settings > System > Notifications**: the browser must be on, and **Do not disturb** off. **Brave** also needs **Use Google services for push messaging** in `brave://settings/privacy`; without it, notifications come only while a tab of Chalak is open.

### Notifications when the app is closed

This needs your own build, not Expo Go:

1. Make a free [Firebase](https://firebase.google.com/) project with an Android app called `com.bipul.chalak`, or your own name for it.
2. Run `npx eas-cli@latest credentials` in `mobile` and give it the Firebase (FCM V1) key.
3. Set `PUSH_ENABLED=1` on the server and restart it.
4. Build again, install, sign in and allow notifications.

Keep the Firebase key out of Git.

## Before real customers

- [ ] `DEBUG` is `0`. The demo accounts do not exist on a server, because `seed` refuses to run there.
- [ ] The control panel password is strong, and only people you trust have one. It shows **every** company.
- [ ] Backups run, and you have restored one to check.
- [ ] An invitation and a forgotten password by email arrive, and not in spam.
- [ ] `SPARROW_SMS_TOKEN` and `SPARROW_SMS_FROM` are set, if codes should also come by SMS. This is optional.
- [ ] For guaranteed maps, a paid map provider is set (`MAP_STYLE`, `MAP_STYLE_DARK`, `EXPO_PUBLIC_MAP_STYLE`, `EXPO_PUBLIC_MAP_STYLE_DARK`), and for heavy use an own Photon server (`PLACES_URL`)
- [ ] The database has room. Photos and videos from messages are kept in it; `purge_media` deletes old ones, and `MAX_VIDEO_MB` limits their size.
- [ ] You have a privacy policy and terms, checked by a lawyer. The app stores names, phone numbers, positions, messages and photos of identity documents.
- [ ] A call between two phones on different mobile networks works (this needs TURN, above).
- [ ] A driver has tested a whole day on a real phone, with the screen off.
- [ ] Drivers and dispatchers have practised a cash handover, also one that does not match. See [Cash](CASH.md).
- [ ] Notifications arrive on a phone whose app is closed.
