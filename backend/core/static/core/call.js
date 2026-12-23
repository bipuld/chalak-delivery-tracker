// One call page for browsers and for the phone apps, which show it inside the app.
// Sound and picture go straight between the two people, encrypted by WebRTC.
const callId = JSON.parse(document.getElementById("call").textContent);
const $ = id => document.getElementById(id);
const app = window.ReactNativeWebView;
const host = app ? null : window.parent !== window ? window.parent : null;
const report = kind => { const m = JSON.stringify({ call: kind }); app ? app.postMessage(m) : host && host.postMessage(m, "*"); };
let text = {}, pc, ws, stream, facing = "user", polite, making = false, started, timer, closed = false, waiting = [];

const state = s => { $("state").textContent = s || ""; };
const send = m => ws && ws.readyState === 1 && ws.send(JSON.stringify(m));

async function media(video) {
  if (!navigator.mediaDevices) throw Object.assign(new Error(), { name: "Insecure" });
  const audio = { echoCancellation: true, noiseSuppression: true };
  if (video) {
    try { return await navigator.mediaDevices.getUserMedia({ audio, video: { facingMode: facing, width: { ideal: 960 }, frameRate: { max: 24 } } }); }
    catch (e) { if (e.name === "NotAllowedError") throw e; } // no camera: go on with voice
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
  pc = new RTCPeerConnection({ iceServers: setup.ice });
  stream.getTracks().forEach(t => pc.addTrack(t, stream));
  if (!stream.getVideoTracks().length) pc.addTransceiver("video", { direction: "recvonly" });
  buttons();
  pc.ontrack = e => { if (!$("them").srcObject) $("them").srcObject = new MediaStream(); $("them").srcObject.addTrack(e.track); e.track.onmute = e.track.onunmute = faces; faces(); };
  pc.onicecandidate = e => e.candidate && send({ kind: "ice", candidate: e.candidate });
  pc.onnegotiationneeded = offer;
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") { started ??= Date.now(); clearInterval(timer); timer = setInterval(tick, 1000); tick(); report("connected"); }
    if (pc.connectionState === "disconnected") { clearInterval(timer); state(text.again); }
    if (pc.connectionState === "failed") { clearInterval(timer); state(text.failed); if (!polite) pc.restartIce(); }
  };
  ws = new WebSocket(location.origin.replace(/^http/, "ws") + `/ws/call/${callId}/?ticket=${encodeURIComponent(setup.ticket)}`);
  // Whoever joins second starts things off: the caller with an offer, the other side with a hello.
  ws.onopen = () => offer();
  ws.onmessage = e => { waiting.push(JSON.parse(e.data)); drain(); };
}
const tick = () => { const s = Math.floor((Date.now() - started) / 1000); state(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`); };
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
  try { await pc.setLocalDescription(); send({ kind: "offer", sdp: pc.localDescription }); } finally { making = false; }
}
async function handle(m) {
  if (m.kind === "bye") return state(text.again);
  if (m.kind === "hello") return polite ? undefined : offer();
  if (m.kind === "offer") { await pc.setRemoteDescription(m.sdp); await pc.setLocalDescription(); send({ kind: "answer", sdp: pc.localDescription }); }
  if (m.kind === "answer" && pc.signalingState === "have-local-offer") await pc.setRemoteDescription(m.sdp);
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
  const v = (await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 960 } } })).getVideoTracks()[0];
  stream.getVideoTracks().forEach(t => { t.stop(); stream.removeTrack(t); });
  stream.addTrack(v);
  const slot = pc.getTransceivers().find(t => t.receiver.track.kind === "video");
  if (slot) { await slot.sender.replaceTrack(v); slot.direction = "sendrecv"; } else pc.addTrack(v, stream);
  buttons();
}
$("cam").onclick = async () => {
  if (!stream) return;
  const [v] = stream.getVideoTracks();
  if (v) { v.enabled = !v.enabled; buttons(); } else await newCamera().catch(() => {});
};
$("flip").onclick = async () => { facing = facing === "user" ? "environment" : "user"; await newCamera().catch(() => { facing = "user"; }); };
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
});
window.chalakStart = start;
report("ready");
