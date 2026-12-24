// One call page for browsers and for the phone apps, which show it inside the app.
// Sound and picture go straight between the people, encrypted by WebRTC: in a group,
// everyone is connected to everyone else, and the server only introduces them.
const callId = JSON.parse(document.getElementById("call").textContent);
const $ = id => document.getElementById(id);
const app = window.ReactNativeWebView;
const host = app ? null : window.parent !== window ? window.parent : null;
const report = kind => { const m = JSON.stringify({ call: kind }); app ? app.postMessage(m) : host && host.postMessage(m, "*"); };
const peers = new Map();
const page = Math.random().toString(36).slice(2); // tells an app that was opened again from the one before
let setup, text = {}, ws, stream, facing = "user", started, timer, closed = false;

const state = s => { $("state").textContent = s || ""; };
// In the phone app the app itself holds the connection to the server, so this page needs no network of its own.
const send = m => app ? app.postMessage(JSON.stringify({ call: "signal", data: { ...m, page } })) : ws && ws.readyState === 1 && ws.send(JSON.stringify({ ...m, page }));
// Goes to the server's own log during development, so a failed call can be understood. Never sound, picture or words.
const note = what => send({ kind: "log", what });

// HD where the camera and network allow it. WebRTC lowers it by itself on a weak network.
const CAMERA = () => ({ facingMode: facing, width: { ideal: setup.group ? 960 : 1280 }, height: { ideal: setup.group ? 540 : 720 }, frameRate: { ideal: 30, max: 30 } });

async function media(video) {
  if (!navigator.mediaDevices) throw Object.assign(new Error(), { name: "Insecure" });
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  if (video) {
    try { return await navigator.mediaDevices.getUserMedia({ audio, video: CAMERA() }); }
    catch { /* no camera, or not allowed: go on with voice */ }
  }
  return navigator.mediaDevices.getUserMedia({ audio });
}

const photo = who => who && who.photo ? (setup.base || location.origin) + who.photo : "";
function face(box, who) {
  const b = document.createElement("b");
  b.textContent = [...(who.name || "")][0] || "";
  if (photo(who)) { const i = new Image(); i.alt = ""; i.onload = () => b.replaceChildren(i); i.src = photo(who); }
  box.replaceChildren(b);
}

async function start(s) {
  if (setup || closed) return;
  setup = s; text = s.text;
  if (s.bottom) $("tools").style.bottom = `${s.bottom + 20}px`;
  if (s.top) { $("info").style.paddingTop = `${s.top + 12}px`; $("me").style.top = `${s.top + 14}px`; }
  $("name").textContent = s.name;
  if (!s.group) face($("alone"), { name: s.name, photo: s.photo });
  for (const [id, label] of [["mic", text.mic], ["cam", text.cam], ["flip", text.flip], ["end", text.end]]) { $(id).ariaLabel = label; $(id).title = label; }
  state(text.connecting);
  try { stream = await media(s.video); }
  catch (e) { state(e.name === "Insecure" ? text.insecure : text.denied); report("blocked"); return; }
  if (closed) return stream.getTracks().forEach(t => t.stop());
  stream.getTracks().forEach(t => { t.contentHint = t.kind === "video" ? "motion" : "speech"; });
  buttons();
  join(s.ticket);
}

// Joins the exchange of connection details, and again after a lost connection, with a fresh ticket.
// The server then says hello to the others in our name, and they answer.
function join(ticket) {
  if (closed) return;
  if (app) return app.postMessage(JSON.stringify({ call: "join", ticket }));
  ws = new WebSocket(location.origin.replace(/^http/, "ws") + `/ws/call/${callId}/?ticket=${encodeURIComponent(ticket)}`);
  const mine = ws;
  ws.onclose = () => { if (ws === mine) lost(); };
  ws.onopen = joined;
  ws.onmessage = e => signal(JSON.parse(e.data));
}
function joined() {
  note(`joined with ${stream.getTracks().map(t => t.kind).join(" and ")}`);
  if (setup.group && !peers.size) state(text.waiting);
}
const lost = () => { if (!closed) setTimeout(() => closed || report("ticket"), 1500); };

// --- One connection for each other person ---

function meet(who) {
  let p = peers.get(who.id);
  if (p) return p;
  // Of each two people the one with the higher number waits for the other's offer, so they never talk over each other.
  p = { who, waits: setup.me.id > who.id, queue: Promise.resolve(), making: false, lost: 0, all: 0, con: Math.random().toString(36).slice(2) };
  const pc = p.pc = new RTCPeerConnection({ iceServers: setup.ice, iceCandidatePoolSize: 1, bundlePolicy: "max-bundle" });
  stream.getTracks().forEach(t => pc.addTrack(t, stream));
  if (!stream.getVideoTracks().length) pc.addTransceiver("video", { direction: "recvonly" });
  p.tile = document.createElement("div"); p.tile.className = "tile";
  p.video = document.createElement("video"); p.video.autoplay = p.video.playsInline = true; p.video.srcObject = new MediaStream();
  p.face = document.createElement("div"); p.face.className = "face"; face(p.face, who);
  const name = document.createElement("span"); name.textContent = who.name;
  p.tile.append(p.video, p.face, name);
  $("grid").append(p.tile);
  pc.ontrack = e => { p.video.srcObject.addTrack(e.track); e.track.onmute = e.track.onunmute = () => faces(p); faces(p); };
  pc.onicecandidate = e => e.candidate && send({ kind: "ice", to: who.id, candidate: e.candidate });
  pc.onnegotiationneeded = () => offer(p);
  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    note(`${s}${setup.group ? ` with ${who.name}` : ""}`);
    if (s === "connected") { quality(); started ??= Date.now(); clearInterval(timer); timer = setInterval(tick, 1000); tick(); camera(who.id); report("connected"); }
    p.tile.classList.toggle("away", s === "disconnected" || s === "failed");
    if (s === "failed" && p.gone) return part(p);
    if (!setup.group && s === "disconnected") { clearInterval(timer); state(text.again); }
    if (s === "failed") { if (!setup.group) { clearInterval(timer); state(text.failed); } if (!p.waits) offer(p); }
  };
  peers.set(who.id, p);
  arrange();
  return p;
}
function part(p) {
  p.pc.close(); p.tile.remove(); peers.delete(p.who.id);
  arrange(); quality();
  if (!peers.size) { clearInterval(timer); state(setup.group ? text.waiting : text.again); }
}
function arrange() {
  // In a group this person's own picture is one of the squares.
  if (setup.group) $("grid").append($("me"));
  $("grid").dataset.n = Math.min(peers.size + (setup.group && !$("me").hidden ? 1 : 0), 9);
  $("alone").hidden = setup.group || peers.size > 0;
  document.body.classList.toggle("group", !!setup.group);
}
async function offer(p) {
  if (p.waits) return send({ kind: "hello", to: p.who.id });
  if (p.making) return;
  p.making = true;
  if (["disconnected", "failed"].includes(p.pc.connectionState)) p.pc.restartIce();
  try { await p.pc.setLocalDescription(); send({ kind: "offer", to: p.who.id, con: p.con, sdp: p.pc.localDescription }); } finally { p.making = false; }
}
// Chrome otherwise starts with a very small picture and takes long to improve it.
const sharper = d => ({ type: d.type, sdp: d.sdp.replace(/a=rtpmap:(\d+) VP8\/90000\r\n/g, (line, id) => `${line}a=fmtp:${id} x-google-start-bitrate=${setup.group ? 400 : 800}\r\n`) });

function signal(m) {
  if (closed || !stream) return;
  if (m.kind === "moved") { stop(); return report("moved"); }
  if (!m.from) return;
  let p = peers.get(m.from.id);
  if (m.kind === "leave") return p && part(p);
  if (m.kind === "bye") {
    if (!p) return;
    p.gone = true;
    if (p.pc.connectionState !== "connected") setTimeout(() => p.gone && peers.get(m.from.id) === p && setup.group && part(p), 8000);
    return;
  }
  // The other side began again: a new page, or a new connection on it. Then so do we.
  if (p && ((m.page && p.page && p.page !== m.page) || (m.kind === "offer" && p.heard && p.heard !== m.con))) { part(p); p = null; }
  p ??= meet(m.from);
  if (m.page) p.page = m.page;
  if (m.kind === "offer") p.heard = m.con;
  p.gone = false;
  if (m.kind === "cam") { p.dark = !m.on; return faces(p); }
  p.queue = p.queue.then(() => handle(p, m)).catch(e => console.warn("signal", e.name));
}
async function handle(p, m) {
  const { pc } = p, to = p.who.id;
  if (m.kind === "hello") {
    // A page that was opened again knows nothing of the old connection, so both start afresh.
    if (["failed", "closed"].includes(pc.connectionState)) pc.restartIce();
    return p.waits ? (m.to ? undefined : send({ kind: "hello", to })) : offer(p);
  }
  if (m.kind === "offer") { await pc.setRemoteDescription(sharper(m.sdp)); await pc.setLocalDescription(); send({ kind: "answer", to, sdp: pc.localDescription }); }
  if (m.kind === "answer" && pc.signalingState === "have-local-offer") await pc.setRemoteDescription(sharper(m.sdp));
  if (m.kind === "ice" && m.candidate) await pc.addIceCandidate(m.candidate).catch(() => {});
}

// Voice first: it gets through even when the picture has to wait. The more people, the smaller each picture.
function quality() {
  const n = peers.size, rate = n < 2 ? 2500000 : n < 3 ? 900000 : n < 5 ? 450000 : 250000, scale = n < 2 ? 1 : n < 3 ? 1.25 : n < 5 ? 2 : 3;
  for (const { pc } of peers.values()) for (const s of pc.getSenders()) {
    if (!s.track) continue;
    const p = s.getParameters(), video = s.track.kind === "video";
    if (!p.encodings || !p.encodings.length) continue;
    Object.assign(p.encodings[0], video ? { maxBitrate: rate, maxFramerate: n < 5 ? 30 : 20, scaleResolutionDownBy: scale } : { maxBitrate: 64000, priority: "high", networkPriority: "high" });
    if (video) p.degradationPreference = "balanced";
    s.setParameters(p).catch(() => {});
  }
}
// Who is speaking, and many lost packets: say so, so people know why the picture suffers.
let weak = false, round = 0;
async function watch() {
  const check = ++round % 5 === 0;
  let bad = false;
  for (const p of peers.values()) {
    if (p.pc.connectionState !== "connected" || (!setup.group && !check)) continue;
    let lostNow = 0, all = 0, level = 0;
    (await p.pc.getStats()).forEach(r => {
      if (r.type !== "inbound-rtp") return;
      if (r.kind === "audio") level = r.audioLevel || 0;
      lostNow += r.packetsLost || 0; all += (r.packetsReceived || 0) + (r.packetsLost || 0);
    });
    p.tile.classList.toggle("talks", !!setup.group && level > 0.03);
    if (check) { if (all - p.all > 30 && (lostNow - p.lost) / (all - p.all) > 0.08) bad = true; p.lost = lostNow; p.all = all; }
  }
  if (check) weak = bad;
}
setInterval(watch, 800);

const tick = () => { const s = Math.floor((Date.now() - started) / 1000); state(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}${setup.group ? `  ${text.people.replace("{n}", peers.size + 1)}` : ""}${weak ? `  ${text.weak}` : ""}`); };
// A photo instead of a black square: camera off, nothing arriving, or a picture that stands still.
function faces(p) { p.face.hidden = !p.dark && !p.still && p.video.srcObject.getVideoTracks().some(t => !t.muted); }
const camera = to => { const v = stream && stream.getVideoTracks()[0]; send({ kind: "cam", on: !!(v && v.enabled), ...(to && { to }) }); };
// Phones sometimes lose the picture when the window changes its size or the app was away. Shown afresh, it is back.
function revive(p) { const s = p.video.srcObject; p.video.srcObject = null; p.video.srcObject = s; p.video.play().catch(() => {}); }
let sizing;
window.addEventListener("resize", () => { clearTimeout(sizing); sizing = setTimeout(() => peers.forEach(revive), 250); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) peers.forEach(revive); });
setInterval(() => {
  if (document.hidden) return;
  for (const p of peers.values()) {
    if (p.pc.connectionState !== "connected") continue;
    const seen = p.video.getVideoPlaybackQuality ? p.video.getVideoPlaybackQuality().totalVideoFrames : p.video.currentTime;
    p.count = seen === p.seen ? (p.count || 0) + 1 : 0; p.seen = seen;
    if (p.count === 2 || (p.count > 2 && p.count % 5 === 0)) revive(p);
    const still = p.count >= 3;
    if (still !== !!p.still) { p.still = still; faces(p); }
  }
}, 1000);

function buttons() {
  const [a] = stream.getAudioTracks(), [v] = stream.getVideoTracks();
  $("mic").className = a && a.enabled ? "" : "off"; $("mic").ariaPressed = !(a && a.enabled);
  $("cam").className = v && v.enabled ? "" : "off"; $("cam").ariaPressed = !(v && v.enabled);
  $("flip").hidden = !(v && v.enabled);
  $("me").hidden = !(v && v.enabled); $("me").srcObject = stream;
  $("me").style.transform = facing === "user" ? "" : "none";
  arrange();
}
$("mic").onclick = () => { const [a] = stream ? stream.getAudioTracks() : []; if (a) { a.enabled = !a.enabled; buttons(); } };
async function newCamera() {
  // Phones open one camera at a time, so the old one is let go first.
  stream.getVideoTracks().forEach(t => { t.stop(); stream.removeTrack(t); });
  const v = (await navigator.mediaDevices.getUserMedia({ video: CAMERA() })).getVideoTracks()[0];
  v.contentHint = "motion";
  stream.addTrack(v);
  for (const { pc } of peers.values()) {
    const slot = pc.getTransceivers().find(t => t.receiver.track.kind === "video");
    if (slot) { await slot.sender.replaceTrack(v); slot.direction = "sendrecv"; } else pc.addTrack(v, stream);
  }
  quality();
  buttons();
}
$("cam").onclick = async () => {
  if (!stream) return;
  const [v] = stream.getVideoTracks();
  if (v) { v.enabled = !v.enabled; buttons(); } else await newCamera().catch(() => {});
  camera();
};
$("flip").onclick = async () => { facing = facing === "user" ? "environment" : "user"; try { await newCamera(); } catch { facing = facing === "user" ? "environment" : "user"; await newCamera().catch(buttons); } };
function stop() {
  if (closed) return;
  send({ kind: "leave" });
  closed = true; clearInterval(timer);
  stream && stream.getTracks().forEach(t => t.stop());
  peers.forEach(p => p.pc.close()); ws && ws.close();
}
$("end").onclick = () => { stop(); report("end"); };
window.addEventListener("pagehide", stop);
// The app hands over the ticket after the page has loaded, so it never appears in an address.
window.addEventListener("message", e => {
  if (!app && e.source !== window.parent) return;
  const d = typeof e.data === "string" ? (() => { try { return JSON.parse(e.data); } catch { return null; } })() : e.data;
  if (d && d.chalakCall) start(d.chalakCall);
  if (d && d.chalakTicket) join(d.chalakTicket);
});
// Another network, such as from Wi-Fi to mobile data: find a new path at once.
window.addEventListener("online", () => peers.forEach(offer));
Object.assign(window, { chalakStart: start, chalakOpen: () => stream && joined(), chalakSignal: signal, chalakLost: lost, chalakTicket: join });
report("ready");
