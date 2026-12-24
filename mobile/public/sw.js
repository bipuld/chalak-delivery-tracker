/* Notifications of the web app on a computer or phone, also while no tab of Chalak is open.
   Windows, macOS and Android draw the window; the picture, the sign, the big image and the buttons come from here. */
const HOME = new URL(self.location.href).searchParams.get("api") || self.location.origin;
const SIGNS = {
  ordered: "package", delivered: "delivered", failed: "failed", assigned: "package", unassigned: "off", cancelled: "off",
  duty_on: "road", driving: "road", set_off: "go", identity_new: "shield", identity_ok: "shield", identity_no: "shield",
  reset_ask: "device", new_device: "device", missed_call: "missed", call: "phone", message: "message", check: "check", fake_gps: "check",
};
const WORDS = {
  en: { driver: "Choose driver", open: "Open", chat: "Reply", check: "Look at it", cash: "Count cash", map: "Show on map", team: "Open team", answer: "Answer", later: "Not now" },
  es: { driver: "Elegir conductor", open: "Abrir", chat: "Responder", check: "Revisar", cash: "Contar efectivo", map: "Ver en el mapa", team: "Abrir equipo", answer: "Contestar", later: "Ahora no" },
  ne: { driver: "चालक छान्नुहोस्", open: "खोल्नुहोस्", chat: "जवाफ", check: "हेर्नुहोस्", cash: "नगद गन्नुहोस्", map: "नक्सामा", team: "टिम खोल्नुहोस्", answer: "उठाउनुहोस्", later: "अहिले होइन" },
};
const kindOf = n => n.call ? "call" : n.chat ? "message" : n.kind || "";
const signOf = kind => kind.startsWith("cash") ? "cash" : SIGNS[kind] || "bell";
const file = name => `${HOME}/static/core/notice/${name}.png`;

async function picture(url) {
  if (!url) return null;
  try {
    const r = await fetch(new URL(url, HOME), { mode: "cors" });
    return r.ok ? await createImageBitmap(await r.blob()) : null;
  } catch { return null; }
}
async function address(canvas, type = "image/png") {
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality: .9 })).arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:${type};base64,${btoa(text)}`;
}

/** The person's round photo with the sign of the news in its corner, or the sign alone. */
async function face(n, sign) {
  const [photo, mark] = await Promise.all([picture(n.photo), n.photo ? picture(file(`mark-${sign}`)) : null]);
  if (!photo) return file(sign);
  const c = new OffscreenCanvas(192, 192), g = c.getContext("2d"), side = Math.min(photo.width, photo.height);
  g.save(); g.beginPath(); g.arc(90, 90, 90, 0, 7); g.clip();
  g.drawImage(photo, (photo.width - side) / 2, (photo.height - side) / 2, side, side, 0, 0, 180, 180);
  g.restore();
  if (mark) g.drawImage(mark, 116, 116, 76, 76);
  return address(c);
}

/** Someone on the road: their vehicle, large. */
async function scene(n) {
  const car = /^[a-z]+$/.test(n.vehicle || "") && await picture(`/static/core/vehicles/${n.vehicle}.webp`);
  if (!car) return undefined;
  const c = new OffscreenCanvas(728, 360), g = c.getContext("2d");
  g.fillStyle = "#14171A"; g.fillRect(0, 0, 728, 360);
  g.fillStyle = "#FF6A1F"; g.beginPath(); g.arc(560, 210, 210, 0, 7); g.fill();
  const w = 430, h = w * car.height / car.width;
  g.drawImage(car, 270, 190 - h / 2, w, h);
  g.fillStyle = "#FFFFFF"; g.font = "800 54px Onest, 'Segoe UI', system-ui, sans-serif"; g.fillText("Chalak", 40, 88);
  g.fillStyle = "#FF6A1F"; g.fillRect(40, 300, 150, 8);
  g.fillStyle = "#FFFFFF44"; g.fillRect(200, 300, 60, 8);
  return address(c, "image/jpeg");
}

/** What the person set to silent, kept for the time when no page is open. */
async function hushed() {
  try { return await (await (await caches.open("tunes2")).match("/off")).json(); } catch { return { off: [], still: [] }; }
}

async function show(n) {
  const kind = kindOf(n), sign = signOf(kind), t = WORDS[n.lang] || WORDS.en;
  const main = kind === "call" ? t.answer : kind === "message" ? t.chat : kind === "check" ? t.check : kind === "ordered" ? t.driver : ["cash_given", "cash_wrong"].includes(kind) ? t.cash
    : ["duty_on", "driving", "fake_gps"].includes(kind) ? t.map : ["identity_new", "reset_ask", "new_device"].includes(kind) ? t.team : t.open;
  const tag = n.call ? `call-${n.call}` : n.chat ? `chat-${n.chat}` : undefined;
  const [icon, image, pages] = await Promise.all([face(n, sign), n.image ? new URL(n.image, HOME).href : scene(n), self.clients.matchAll({ type: "window" })]);
  const set = await hushed(), group = kind === "call" || kind === "message" ? kind : "news";
  const quiet = pages.length > 0 || set.off.includes(group); // an open Chalak plays its own sound
  await self.registration.showNotification(n.title, {
    body: n.body, icon, image, badge: file("badge"), tag, renotify: !!tag, timestamp: Date.now(), lang: n.lang,
    requireInteraction: kind === "call" || kind === "check", silent: quiet,
    ...(!quiet && { vibrate: set.still.includes(group) ? [] : group === "call" ? [700, 900, 700, 900, 700] : group === "message" ? [120, 90, 160] : [260] }), // Chrome refuses silent and vibrate together
    actions: [{ action: "open", title: main }, { action: "later", title: t.later }],
    data: { url: n.url || "/notices" },
  });
  if (kind === "call") {
    await new Promise(r => setTimeout(r, 40000));
    for (const x of await self.registration.getNotifications({ tag })) x.close();
  }
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let n;
  try { n = e.data.json(); } catch { return; }
  // Someone who is looking at Chalak sees the card inside it.
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(all => all.some(c => c.visibilityState === "visible") ? undefined : show(n)));
});
self.addEventListener("message", e => {
  if (e.data?.type === "show") e.waitUntil(show(e.data.news));
  if (e.data?.type === "hush") e.waitUntil(caches.open("tunes2").then(c => c.put("/off", new Response(JSON.stringify({ off: e.data.off, still: e.data.still })))));
  if (e.data?.type === "hide") e.waitUntil(self.registration.getNotifications({ tag: e.data.tag }).then(all => all.forEach(x => x.close())));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  if (e.action === "later") return;
  const url = new URL(e.notification.data?.url || "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(async all => {
    const page = all[0];
    if (!page) return self.clients.openWindow(url.href);
    await page.focus().catch(() => {});
    page.postMessage({ type: "go", path: url.pathname + url.search });
  }));
});
