# Ordering website for a restaurant

Customers choose food, write where to bring it, and pay cash at the door. Each order goes into Chalak at once: the office hears a ring, chooses a driver, and the customer follows the order on the same page. It is set up for **Bunick Restaurant**; name, dishes and prices are examples to change.

<img src="../../docs/screenshots/restaurant.png" width="640" alt="Menu and order on a computer"> <img src="../../docs/screenshots/restaurant-phone.png" width="180" alt="The customer follows the order">

## Start on Windows

1. In Chalak: **Settings > Connect other systems**. Write `Bunick website` and press **Make a key**. Copy the key.
2. Double-click `start-restaurant.bat` in this folder.
3. Say where you made the key (`1` for the website, `2` for this computer) and paste it. This is asked once.
4. The website opens at `http://localhost:8090`. Order something, and look at **Deliveries** in Chalak.

On a Mac or Linux: `python3 server.py`.

## Change it

Open `menu.json` with any editor, change it, save, and start again.

| Line | What it is |
|---|---|
| `name`, `line`, `phone` | Name, words under it, and the number for questions |
| `delivery_fee`, `smallest_order` | In the currency of `currency` |
| `menu` | The dishes. Every `id` must be different, prices are whole numbers |

## Put it on the internet

At first only your own computer can open it. To give customers an address, for example on [Render](https://render.com):

1. **New > Web Service**, and choose this repository.
2. Root directory `examples/restaurant`, build command `true`, start command `python server.py`.
3. Under **Environment**, add `CHALAK_KEY` (the key) and `CHALAK_URL` (such as `https://chalak.onrender.com`).

On a free plan it sleeps when nobody visits, and the first page then takes up to a minute.

## Good to know

- The key is in `.env` on your computer or in Render's settings, never in the page. If someone else saw it, remove it in Chalak and make a new one.
- Prices are worked out on the server, so nobody can change them in the browser.
- An order sent twice after a bad connection stays one order.
- There is no payment online, and there are no opening hours: while it runs, it takes orders.
