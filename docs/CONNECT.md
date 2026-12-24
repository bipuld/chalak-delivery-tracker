# Connect other systems

A shop, a website or any other program can send orders to Chalak and hear what happens to them.

**Have a restaurant?** A finished ordering website is in [`examples/restaurant`](../examples/restaurant/README.md). It needs only a key, no developer.

## 1. Make a key

In Chalak, open **Settings > Connect other systems**, name the key after the system that will use it, and copy it. It is shown once. Keep it on your server, never in a web page or an app.

A key sees and creates orders of its own company, and nothing else. Remove it in the same place, and it stops working at once.

<img src="screenshots/connect.png" width="240" alt="Connect other systems in the settings">

## 2. Send an order

```bash
curl -X POST https://your-address/api/v1/orders/ \
  -H "X-Api-Key: chalak_..." -H "Content-Type: application/json" \
  -d '{"reference": "WEB-7001", "customer_name": "Dana Whitfield", "customer_phone": "(512) 555-0199",
       "address": "2100 Manor Rd, Austin", "cod_amount": "24.50"}'
```

| Field | |
|---|---|
| `customer_name`, `customer_phone`, `address` | Required |
| `reference` | Your order number. Sending the same one again returns the order that is there, so a retry never makes two |
| `lat`, `lng` | The place on the map. Without it the office sets it; plans and arrival times need it |
| `cod_amount` | Cash to collect, in the company's currency |
| `notes`, `urgent`, `scheduled_for` | Note for the driver, `true` or `false`, and a day such as `2026-12-31` |

Each new order rings in the office, so someone can choose a driver.

The answer holds the `id`, the `status` and the `tracking_url` for your customer.

| Request | |
|---|---|
| `GET /api/v1/orders/?reference=WEB-7001` | Find orders, also by `status` |
| `GET /api/v1/orders/{id}/` | One order |
| `POST /api/v1/orders/{id}/cancel/` | Cancel it. `409` if it was delivered already |

Up to 300 requests a minute for each key (`ORDERS_RATE`).

## 3. Hear about changes

Add an address that starts with `https://` in the same screen. Chalak calls it with every change:

```json
{"event": "delivery.on_the_way", "at": "2026-12-24T07:12:09Z",
 "delivery": {"id": 2282, "reference": "WEB-7001", "status": "on_the_way", "driver": "Tyler Nguyen",
              "tracking_path": "/track/.../", "recipient_name": "", "cash_collected": null}}
```

The events are `delivery.pending`, `assigned`, `on_the_way`, `delivered`, `failed` and `cancelled`.

**Check that it is really Chalak.** The secret is shown beside the address:

```python
import hashlib, hmac, time

def genuine(secret, headers, body: bytes):
    stamp = headers["X-Chalak-Time"]
    expected = hmac.new(secret.encode(), f"{stamp}.".encode() + body, hashlib.sha256).hexdigest()
    return abs(time.time() - int(stamp)) < 300 and hmac.compare_digest(expected, headers["X-Chalak-Signature"])
```

- Answer with any `2xx` status within eight seconds. Otherwise Chalak tries again after 10 seconds, a minute and ten minutes.
- News can arrive twice or out of order. Compare `at`, or ask for the order.
- Waiting repeats are lost when the server restarts, so check open orders now and then.
- After 100 failures one after another the address is switched off. Switch it on again in the settings.
- Chalak calls only public addresses, never one inside your own network, and does not follow redirects.
