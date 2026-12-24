"""A restaurant's own ordering website that hands every order to Chalak. Needs Python 3.10 or newer, nothing else.

    python server.py

The first start asks for the API key from Chalak: Settings > Connect other systems. The key stays on this
computer, in the file .env. The page that customers see never contains it.
"""
import hashlib
import hmac
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENV = HERE / ".env"
WEBSITE, THIS_PC = "https://chalak.onrender.com", "http://localhost:8000"


def settings():
    kept = {}
    if ENV.is_file():
        for line in ENV.read_text(encoding="utf-8").splitlines():
            name, sign, value = line.partition("=")
            if sign and not line.startswith("#"):
                kept[name.strip()] = value.strip()
    return {**kept, **{k: os.environ[k] for k in ("CHALAK_KEY", "CHALAK_URL") if os.environ.get(k)}}


class Refused(Exception):
    def __init__(self, status, body):
        self.status, self.body = status, body


def chalak(path, body=None, url=None, key=None):
    """A free server that sleeps needs up to a minute for the first answer."""
    ask = urllib.request.Request(
        (url or URL) + path, json.dumps(body).encode() if body is not None else None,
        {"X-Api-Key": key or KEY, "Content-Type": "application/json", "User-Agent": "Restaurant/1"},
    )
    try:
        with urllib.request.urlopen(ask, timeout=75) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as e:
        try:
            raise Refused(e.code, json.load(e)) from e
        except ValueError:
            raise Refused(e.code, {}) from e


def first_start():
    print("\n  Where did you make the key?\n    1  On the website (chalak.onrender.com)\n    2  On this computer (localhost)\n    or type another address that starts with https://\n")
    said = input("  1 or 2: ").strip()
    url = {"": WEBSITE, "1": WEBSITE, "2": THIS_PC}.get(said, said.rstrip("/"))
    key = input("  Paste the key (chalak_...) and press Enter: ").strip()
    print("\n  Asking Chalak. This can take a minute...")
    try:
        chalak("/api/v1/orders/?reference=-", url=url, key=key)
    except Refused as e:
        sys.exit(f"\n  Chalak does not know this key at {url}. Make a new one and start again." if e.status == 401 else f"\n  Chalak answered {e.status}. Try again later.")
    except (OSError, ValueError):
        sys.exit(f"\n  {url} cannot be reached. Is Chalak running?")
    ENV.write_text(f"CHALAK_URL={url}\nCHALAK_KEY={key}\n", encoding="utf-8")
    print("  Connected.\n")
    return {"CHALAK_URL": url, "CHALAK_KEY": key}


SHOP = json.loads((HERE / "menu.json").read_text(encoding="utf-8"))
FOOD = {i["id"]: i for part in SHOP["menu"] for i in part["items"]}
PREFIX = re.sub(r"[^A-Z]", "", SHOP["name"].upper())[:3] or "ORD"
KEY = URL = ""


# --- Orders -----------------------------------------------------------------


class Wrong(Exception):
    """Something the customer can put right: the field, and what to say."""


def text(body, name, most, least=1):
    value = " ".join(str(body.get(name) or "").split())
    if not least <= len(value) <= most:
        raise Wrong(name, {"name": "Write your name.", "phone": "Write your phone number.", "address": "Write where to bring it: street, area and a landmark."}.get(name, "This is too long."))
    return value


recent, lock = {}, threading.Lock()


def slow_down(phone):
    """Nobody orders six times in ten minutes, except to be a nuisance."""
    with lock:
        now = time.time()
        for k in [k for k, times in recent.items() if times[-1] < now - 600]:
            del recent[k]
        times = [t for t in recent.get(phone, []) if t > now - 600]
        if len(times) >= 5 or len(recent) > 500:
            raise Wrong("phone", "Too many orders in a short time. Please call us.")
        recent[phone] = [*times, now]


def take(body):
    """Checks an order, works out the price here (never in the browser), and hands it to Chalak."""
    uid = str(body.get("uid") or "")
    if not re.fullmatch(r"[0-9a-f-]{20,40}", uid):
        raise Wrong("items", "Reload the page and try again.")
    wish = body.get("items") if isinstance(body.get("items"), dict) else {}
    lines, total = [], 0
    for food, n in wish.items():
        if food not in FOOD or type(n) is not int or not 1 <= n <= 20:
            raise Wrong("items", "The menu has changed. Reload the page.")
        lines.append(f"{n} x {FOOD[food]['name']}")
        total += n * FOOD[food]["price"]
    if total < SHOP["smallest_order"]:
        raise Wrong("items", f"The smallest order is {SHOP['currency']} {SHOP['smallest_order']}.")
    name, phone, address, note = text(body, "name", 100), text(body, "phone", 24, 7), text(body, "address", 250, 5), text(body, "note", 200, 0)
    if not re.fullmatch(r"[+\d() .-]+", phone):
        raise Wrong("phone", "Write the phone number with digits.")
    total += SHOP["delivery_fee"]
    order = {
        # The same basket sent twice, after a bad connection, stays one order.
        "reference": f"{PREFIX}-{hashlib.sha256(uid.encode()).hexdigest()[:8].upper()}",
        "customer_name": name, "customer_phone": phone, "address": address, "cod_amount": str(total),
        "notes": ("FOOD: " + ", ".join(lines) + (f". NOTE: {note}" if note else ""))[:1000],
    }
    lat, lng = body.get("lat"), body.get("lng")
    if all(isinstance(x, (int, float)) for x in (lat, lng)) and abs(lat) <= 90 and abs(lng) <= 180:
        order |= {"lat": round(lat, 6), "lng": round(lng, 6)}
    slow_down(phone)
    try:
        made = chalak("/api/v1/orders/", order)
    except Refused as e:
        if e.status == 400 and "customer_phone" in e.body:
            raise Wrong("phone", "This phone number does not look right.") from e
        raise
    return seal(made["id"])


def seal(number):
    """The address of the status page. Without the seal, others could count up and read strangers' orders."""
    return f"{number}-{hmac.new(KEY.encode(), f'order:{number}'.encode(), hashlib.sha256).hexdigest()[:20]}"


seen = {}


def look(link):
    number = link.partition("-")[0]
    if not number.isdecimal() or not hmac.compare_digest(link.encode(), seal(number).encode()):
        return None
    at, known = seen.get(number, (0, None))
    if time.time() - at > 8:
        o = chalak(f"/api/v1/orders/{number}/")
        known = {
            "reference": o["reference"], "status": o["status"], "driver": o["driver_name"], "address": o["address"], "total": f"{float(o['cod_amount']):g}",
            "food": o["notes"].removeprefix("FOOD: ").partition(". NOTE: ")[0].split(", "), "map": o["tracking_url"],
        }
        if len(seen) > 1000:
            seen.clear()
        seen[number] = (time.time(), known)
    return known


# --- Website ----------------------------------------------------------------


class Site(BaseHTTPRequestHandler):
    server_version, sys_version = "Restaurant", ""

    def answer(self, status, body, kind="application/json"):
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        for name, value in {
            "Content-Type": f"{kind}; charset=utf-8", "Content-Length": str(len(body)), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
        }.items():
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def do_GET(self):
        path = self.path.partition("?")[0]
        if path == "/" or path.startswith("/order/"):
            return self.answer(200, (HERE / "index.html").read_bytes(), "text/html")
        if path == "/menu":
            return self.answer(200, SHOP)
        if path == "/healthz":
            return self.answer(200, {"ok": True})
        if path.startswith("/status/"):
            try:
                found = look(path.removeprefix("/status/")[:60])
            except (Refused, OSError, ValueError):
                return self.answer(503, {"error": "wait"})
            return self.answer(200 if found else 404, found or {"error": "unknown"})
        self.answer(404, {"error": "unknown"})

    do_HEAD = do_GET

    def do_POST(self):
        size = self.headers.get("Content-Length", "0")
        if self.path != "/order" or not self.headers.get("Content-Type", "").startswith("application/json") or not size.isdecimal() or int(size) > 10000:
            self.close_connection = True
            return self.answer(404, {"error": "unknown"})
        try:
            body = json.loads(self.rfile.read(int(size)))
            self.answer(201, {"link": f"/order/{take(body if isinstance(body, dict) else {})}"})
        except Wrong as e:
            self.answer(400, {"field": e.args[0], "error": e.args[1]})
        except (Refused, OSError, ValueError) as e:
            print("  Chalak did not take the order:", getattr(e, "status", type(e).__name__))
            self.answer(503, {"field": "", "error": "We could not take the order just now. Press the button again, or call us."})

    def log_message(self, *_):
        pass  # names and addresses of customers stay out of the window


def main():
    global KEY, URL
    kept = settings()
    if not kept.get("CHALAK_KEY"):
        if not sys.stdin.isatty():
            sys.exit("Set CHALAK_KEY and CHALAK_URL.")
        kept = first_start()
    KEY, URL = kept["CHALAK_KEY"], kept.get("CHALAK_URL", WEBSITE).rstrip("/")
    port = int(os.environ.get("PORT", "8090"))
    site = ThreadingHTTPServer(("0.0.0.0" if "PORT" in os.environ else "127.0.0.1", port), Site)
    print(f"  {SHOP['name']} is open:  http://localhost:{port}\n  Orders go to {URL}\n  Close this window to stop.\n", flush=True)
    if "--open" in sys.argv:
        import webbrowser

        webbrowser.open(f"http://localhost:{port}")
    try:
        site.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
