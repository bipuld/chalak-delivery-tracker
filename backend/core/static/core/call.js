// One call page for browsers and for the phone apps, which show it inside the app.
// Sound and picture go straight between the two people, encrypted by WebRTC.
const callId = JSON.parse(document.getElementById("call").textContent);
const $ = id => document.getElementById(id);
const app = window.ReactNativeWebView;
const host = app ? null : window.parent !== window ? window.parent : null;
const report = kind => { const m = JSON.stringify({ call: kind }); app ? app.postMessage(m) : host && host.postMessage(m, "*"); };
let text = {}, pc, ws, stream, facing = "user", polite, making = false, started, timer, closed = false, waiting = [];

const state = s => { $("state").textContent = s || ""; };
// In the phone app the app itself holds the connection to the server, so this page needs no network of its own.
const send = m => app ? app.postMessage(JSON.stringify({ call: "signal", data: m })) : ws && ws.readyState === 1 && ws.send(JSON.stringify(m));

// HD where the camera and network allow it. WebRTC lowers it by itself on a weak network.
const CAMERA = () => ({ facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } });

async function media(video) {
  if (!navigator.mediaDevices) throw Object.assign(new Error(), { name: "Insecure" });
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  if (video) {
    try { return await navigator.mediaDevices.getUserMedia({ audio, video: CAMERA() }); }
    catch { /* no camera, or not allowed: go on with voice */ }
  }
  return navigator.mediaDevices.getUserMedia({ audio });
}

async function start(setup) {
  if (pc || closed) return;
  text = setup.text; polite = !setup.first;
  $("name").textContent = setup.name;
  $("face").firstElementChild.textContent = [...setup.name][0] || "";
  for (const [id, label] of [["mic", text.mic], ["cam", text.cam], ["flip", text.flip], ["end", text.end]]) { $(id).ariaLabel = label; $(id).title = label; }
  state(text.connecting);
  try { stream = await media(setup.video); }
  catch (e) { state(e.name === "Insecure" ? text.insecure : text.denied); report("blocked"); return; }
  if (closed) return stream.getTracks().forEach(t => t.stop());
  pc = new RTCPeerConnection({ iceServers: setup.ice, iceCandidatePoolSize: 2, bundlePolicy: "max-bundle" });
  stream.getTracks().forEach(t => { t.contentHint = t.kind === "video" ? "motion" : "speech"; pc.addTrack(t, stream); });
  if (!stream.getVideoTracks().length) pc.addTransceiver("video", { direction: "recvonly" });
  buttons();
  pc.ontrack = e => { if (!$("them").srcObject) $("them").srcObject = new MediaStream(); $("them").srcObject.addTrack(e.track); e.track.onmute = e.track.onunmute = faces; faces(); };
  pc.onicecandidate = e => e.candidate && send({ kind: "ice", candidate: e.candidate });
  pc.onnegotiationneeded = offer;
  pc.onconnectionstatechange = () => {
    note(pc.connectionState);
    if (pc.connectionState === "connected") { quality(); started ??= Date.now(); clearInterval(timer); timer = setInterval(tick, 1000); tick(); report("connected"); }
    if (pc.connectionState === "disconnected") { clearInterval(timer); state(text.again); }
    if (pc.connectionState === "failed") { clearInterval(timer); state(text.failed); if (!polite) pc.restartIce(); }
  };
  join(setup.ticket);
}
// Joins the exchange of connection details, and again after a lost connection, with a fresh ticket.
function join(ticket) {
  if (closed) return;
  if (app) return app.postMessage(JSON.stringify({ call: "join", ticket }));
  ws = new WebSocket(location.origin.replace(/^http/, "ws") + `/ws/call/${callId}/?ticket=${encodeURIComponent(ticket)}`);
  const mine = ws;
  ws.onclose = () => { if (ws === mine) lost(); };
  // Whoever joins second starts things off: the caller with an offer, the other side with a hello.
  ws.onopen = () => { note(`joined with ${stream.getTracks().map(t => t.kind).join(" and ")}`); offer(); };
  ws.onmessage = e => signal(JSON.parse(e.data));
}
const signal = m => { waiting.push(m); drain(); };
const lost = () => { if (!closed) setTimeout(() => closed || report("ticket"), 1500); };

// Goes to the server's own log during development, so a failed call can be understood. Never sound, picture or words.
const note = what => send({ kind: "log", what });

// Voice first: it gets through even when the picture has to wait.
function quality() {
  for (const s of pc.getSenders()) {
    if (!s.track) continue;
    const p = s.getParameters(), video = s.track.kind === "video";
    if (!p.encodings || !p.encodings.length) continue;
    Object.assign(p.encodings[0], video ? { maxBitrate: 2500000, maxFramerate: 30 } : { maxBitrate: 64000, priority: "high", networkPriority: "high" });
    if (video) p.degradationPreference = "balanced";
    s.setParameters(p).catch(() => {});
  }
}
// Many lost packets: say so, so people know why the picture suffers.
let weak = false, before = { lost: 0, all: 0 };
async function watch() {
  if (!pc || pc.connectionState !== "connected") return;
  let lostNow = 0, all = 0;
  (await pc.getStats()).forEach(r => { if (r.type === "inbound-rtp") { lostNow += r.packetsLost || 0; all += (r.packetsReceived || 0) + (r.packetsLost || 0); } });
  const more = all - before.all;
  weak = more > 30 && (lostNow - before.lost) / more > 0.08;
  before = { lost: lostNow, all };
}
setInterval(watch, 4000);

const tick = () => { const s = Math.floor((Date.now() - started) / 1000); state(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}${weak ? `  ${text.weak}` : ""}`); };
let draining = false;
async function drain() {
  if (draining) return;
  draining = true;
  while (waiting.length) { try { await handle(waiting.shift()); } catch (e) { console.warn("signal", e.name); } }
  draining = false;
}
// The caller makes the offers, so the two sides never talk over each other.
async function offer() {
  if (polite) return send({ kind: "hello" });
  if (making) return;
  making = true;
  if (["disconnected", "failed"].includes(pc.connectionState)) pc.restartIce();
  try { await pc.setLocalDescription(); send({ kind: "offer", sdp: pc.localDescription }); } finally { making = false; }
}
// Chrome otherwise starts with a very small picture and takes long to improve it.
const sharper = d => ({ type: d.type, sdp: d.sdp.replace(/a=rtpmap:(\d+) VP8\/90000\r\n/g, (line, id) => `${line}a=fmtp:${id} x-google-start-bitrate=800\r\n`) });
async function handle(m) {
  if (m.kind === "bye") return state(text.again);
  if (m.kind === "hello") return polite ? undefined : offer();
  if (m.kind === "offer") { await pc.setRemoteDescription(sharper(m.sdp)); await pc.setLocalDescription(); send({ kind: "answer", sdp: pc.localDescription }); }
  if (m.kind === "answer" && pc.signalingState === "have-local-offer") await pc.setRemoteDescription(sharper(m.sdp));
  if (m.kind === "ice" && m.candidate) await pc.addIceCandidate(m.candidate).catch(() => {});
}
function faces() {
  const v = $("them").srcObject && $("them").srcObject.getVideoTracks().some(t => !t.muted);
  $("face").hidden = !!v;
}
function buttons() {
  const [a] = stream.getAudioTracks(), [v] = stream.getVideoTracks();
  $("mic").className = a && a.enabled ? "" : "off"; $("mic").ariaPressed = !(a && a.enabled);
  $("cam").className = v && v.enabled ? "" : "off"; $("cam").ariaPressed = !(v && v.enabled);
  $("flip").hidden = !(v && v.enabled);
  $("me").hidden = !(v && v.enabled); $("me").srcObject = stream;
  $("me").style.transform = facing === "user" ? "" : "none";
}
$("mic").onclick = () => { const [a] = stream ? stream.getAudioTracks() : []; if (a) { a.enabled = !a.enabled; buttons(); } };
async function newCamera() {
  // Phones open one camera at a time, so the old one is let go first.
  stream.getVideoTracks().forEach(t => { t.stop(); stream.removeTrack(t); });
  const v = (await navigator.mediaDevices.getUserMedia({ video: CAMERA() })).getVideoTracks()[0];
  stream.addTrack(v);
  const slot = pc.getTransceivers().find(t => t.receiver.track.kind === "video");
  v.contentHint = "motion";
  if (slot) { await slot.sender.replaceTrack(v); slot.direction = "sendrecv"; } else pc.addTrack(v, stream);
  quality();
  buttons();
}
$("cam").onclick = async () => {
  if (!stream) return;
  const [v] = stream.getVideoTracks();
  if (v) { v.enabled = !v.enabled; buttons(); } else await newCamera().catch(() => {});
};
$("flip").onclick = async () => { facing = facing === "user" ? "environment" : "user"; try { await newCamera(); } catch { facing = facing === "user" ? "environment" : "user"; await newCamera().catch(buttons); } };
function stop() {
  closed = true; clearInterval(timer);
  stream && stream.getTracks().forEach(t => t.stop());
  pc && pc.close(); ws && ws.close();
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
window.addEventListener("online", () => pc && offer());
Object.assign(window, { chalakStart: start, chalakOpen: () => { if (pc) { note(`joined with ${stream.getTracks().map(t => t.kind).join(" and ")}`); offer(); } }, chalakSignal: signal, chalakLost: lost, chalakTicket: join });
report("ready");
