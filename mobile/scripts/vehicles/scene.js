import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
const M = (c, r = 0.35, m = 0, extra = {}) => new THREE.MeshPhysicalMaterial({ color: c, roughness: r, metalness: m, clearcoat: r < 0.4 ? 0.7 : 0, clearcoatRoughness: 0.2, ...extra });
const paint = M('#f24a00', 0.3), white = M('#f7f5f1', 0.38), glass = M('#1a2530', 0.08, 0.2), rubber = M('#17191c', 0.85), metal = M('#c9ced4', 0.3, 0.7), dark = M('#24292e', 0.55),
  lampF = M('#fff3cf', 0.2, 0, { emissive: '#ffe9a8', emissiveIntensity: 0.5 }), lampR = M('#e0322c', 0.3, 0, { emissive: '#a01210', emissiveIntensity: 0.4 }), skin = M('#c98d66', 0.7), cloth = M('#27303a', 0.8), box = M('#ffb27a', 0.5);
const add = (g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = m.receiveShadow = true; g.add(m); return m; };
const rbox = (l, h, w, r = 0.06) => new RoundedBoxGeometry(l, h, w, 5, Math.min(r, l / 2.01, h / 2.01, w / 2.01));
// a side view, drawn as points and pulled to a width, with soft edges
function pulled(pts, w, bevel = 0.07) {
  const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); s.closePath();
  const g = new THREE.ExtrudeGeometry(round(pts), { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 5, curveSegments: 10, bevelOffset: -bevel });
  g.translate(0, 0, -(w - bevel * 2) / 2); return g;
}
function round(pts, r = 0.12) {
  const s = new THREE.Shape(), n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = new THREE.Vector2(...pts[i]), a = new THREE.Vector2(...pts[(i + n - 1) % n]), b = new THREE.Vector2(...pts[(i + 1) % n]);
    const ra = Math.min(r, p.distanceTo(a) / 2.2), rb = Math.min(r, p.distanceTo(b) / 2.2);
    const s1 = p.clone().add(a.sub(p).normalize().multiplyScalar(ra)), s2 = p.clone().add(b.sub(p).normalize().multiplyScalar(rb));
    i ? s.lineTo(s1.x, s1.y) : s.moveTo(s1.x, s1.y); s.quadraticCurveTo(p.x, p.y, s2.x, s2.y);
  }
  s.closePath(); return s;
}
function wheel(g, x, z, r = 0.33, w = 0.22) {
  add(g, new THREE.CylinderGeometry(r, r, w, 36), rubber, x, r, z, Math.PI / 2); const o = z > 0 ? 1 : -1;
  add(g, new THREE.CylinderGeometry(r * 0.62, r * 0.62, 0.03, 30), metal, x, r, z + o * (w / 2 + 0.004), Math.PI / 2);
  for (let i = 0; i < 5; i++) add(g, rbox(r * 0.22, r * 0.5, 0.02, 0.01), dark, x + Math.sin(i * 1.2566) * r * 0.34, r + Math.cos(i * 1.2566) * r * 0.34, z + o * (w / 2 + 0.018), 0, 0, -i * 1.2566);
  add(g, new THREE.CylinderGeometry(r * 0.15, r * 0.15, 0.05, 16), metal, x, r, z + o * (w / 2 + 0.012), Math.PI / 2);
}
const arch = (g, x, z, r = 0.4) => add(g, new THREE.CylinderGeometry(r, r, 0.05, 36), dark, x, 0.33, z, Math.PI / 2);
const four = (g, a, b, z, r) => [a, b].forEach((x) => [z, -z].forEach((q) => { arch(g, x, q * 0.985, r + 0.07); wheel(g, x, q, r); }));
const lamps = (g, xf, xr, y, z, yr = y) => [z, -z].forEach((q) => { add(g, rbox(0.06, 0.15, 0.34, 0.03), lampF, xf, y, q); add(g, rbox(0.06, 0.2, 0.2, 0.03), lampR, xr, yr, q); });
const mirrors = (g, x, y, z) => [z, -z].forEach((q) => add(g, rbox(0.1, 0.14, 0.14, 0.04), dark, x, y, q));
const parcel = (g, x, y, z, s, m = white) => { add(g, rbox(s, s * 0.8, s, 0.04), m, x, y, z); add(g, rbox(s * 1.01, s * 0.81, s * 0.16, 0.01), paint === m ? white : paint, x, y, z); };
const make = {
  car(g) {
    add(g, pulled([[-2.05, 0.3], [2.1, 0.3], [2.14, 0.62], [1.95, 0.84], [1.0, 0.98], [-1.75, 1.0], [-2.08, 0.88]], 1.72, 0.12), paint);
    add(g, pulled([[-1.5, 0.92], [1.12, 0.92], [0.35, 1.48], [-0.95, 1.5]], 1.46, 0.1), glass);
    add(g, pulled([[-0.98, 1.38], [0.38, 1.38], [0.22, 1.53], [-0.85, 1.55]], 1.36, 0.06), paint);
    [-0.32].forEach((x) => [0.725, -0.725].forEach((z) => add(g, rbox(0.09, 0.5, 0.05, 0.02), paint, x, 1.2, z, 0, 0, 0)));
    four(g, 1.28, -1.28, 0.79, 0.34); lamps(g, 2.09, -2.05, 0.7, 0.58, 0.78); mirrors(g, 0.78, 1.06, 0.92); add(g, rbox(0.05, 0.13, 0.9, 0.02), dark, 2.12, 0.46, 0);
    add(g, rbox(0.05, 0.12, 0.42, 0.02), white, -2.09, 0.6, 0);
  },
  van(g) {
    add(g, pulled([[-2.3, 0.32], [2.3, 0.32], [2.34, 0.85], [2.05, 1.1], [1.42, 1.98], [1.1, 2.12], [-2.2, 2.14], [-2.34, 1.9]], 1.86, 0.12), white);
    add(g, pulled([[1.33, 1.2], [2.0, 1.12], [1.46, 1.88], [1.33, 1.92]], 1.64, 0.04), glass); add(g, pulled([[0.62, 1.2], [1.86, 1.2], [1.4, 1.84], [0.62, 1.84]], 1.885, 0.03), glass);
    add(g, rbox(3.0, 0.34, 1.875, 0.02), paint, -0.8, 0.78, 0); add(g, rbox(0.5, 0.5, 1.88, 0.03), paint, -1.1, 1.48, 0); add(g, rbox(0.03, 1.4, 0.03, 0.01), dark, -2.335, 1.25, 0);
    four(g, 1.42, -1.42, 0.86, 0.38); lamps(g, 2.29, -2.31, 0.88, 0.66, 0.95); mirrors(g, 1.55, 1.3, 1.02); add(g, rbox(0.06, 0.2, 1.2, 0.03), dark, 2.31, 0.55, 0);
  },
  truck(g) {
    add(g, rbox(5.0, 0.22, 1.5, 0.04), dark, -0.2, 0.62, 0);
    add(g, pulled([[1.15, 0.5], [2.7, 0.5], [2.74, 1.2], [2.5, 2.05], [2.3, 2.2], [1.15, 2.2]], 1.86, 0.12), paint);
    add(g, pulled([[2.3, 1.28], [2.71, 1.28], [2.5, 1.98], [2.3, 1.98]], 1.62, 0.03), glass); add(g, rbox(0.72, 0.6, 1.885, 0.05), glass, 1.95, 1.62, 0);
    add(g, rbox(3.75, 2.05, 2.02, 0.07), white, -0.88, 1.78, 0); add(g, rbox(3.77, 0.3, 2.04, 0.03), paint, -0.88, 1.2, 0); add(g, rbox(0.62, 0.62, 2.045, 0.03), paint, -0.9, 2.05, 0);
    add(g, rbox(0.03, 1.85, 0.03, 0.01), dark, -2.76, 1.78, 0);
    four(g, 1.9, -1.75, 0.86, 0.44); [0.86, -0.86].forEach((z) => wheel(g, -0.8, z, 0.44)); lamps(g, 2.72, -2.78, 0.82, 0.66, 0.78); mirrors(g, 2.35, 1.75, 1.06);
  },
  pickup(g) {
    add(g, pulled([[-2.4, 0.42], [2.35, 0.42], [2.4, 0.8], [2.2, 1.02], [1.25, 1.12], [-0.55, 1.12], [-0.6, 1.1], [-2.42, 1.1]], 1.84, 0.1), paint);
    add(g, pulled([[-0.62, 1.05], [1.35, 1.05], [0.72, 1.68], [-0.5, 1.7]], 1.56, 0.08), glass); add(g, pulled([[-0.54, 1.6], [0.74, 1.6], [0.62, 1.74], [-0.48, 1.76]], 1.5, 0.05), paint);
    [0.785, -0.785].forEach((z) => add(g, rbox(0.1, 0.55, 0.05, 0.02), paint, 0.12, 1.36, z)); add(g, rbox(1.62, 0.06, 1.52, 0.02), dark, -1.5, 1.085, 0);
    parcel(g, -1.0, 1.36, 0.35, 0.62, box); parcel(g, -1.7, 1.33, -0.3, 0.56); parcel(g, -1.05, 1.29, -0.42, 0.46);
    four(g, 1.45, -1.45, 0.86, 0.41); lamps(g, 2.35, -2.38, 0.86, 0.66, 0.9); mirrors(g, 0.98, 1.2, 1.0); add(g, rbox(0.06, 0.18, 1.1, 0.03), dark, 2.38, 0.6, 0);
  },
  auto(g) {
    add(g, pulled([[-1.35, 0.32], [1.25, 0.32], [1.42, 0.62], [1.28, 1.02], [0.75, 1.08], [-1.4, 1.08]], 1.24, 0.1), paint);
    add(g, pulled([[-1.38, 1.66], [0.85, 1.7], [0.6, 1.92], [-1.2, 1.96]], 1.3, 0.08), white); add(g, pulled([[0.72, 1.04], [1.2, 1.02], [0.86, 1.72], [0.72, 1.72]], 1.06, 0.03), glass);
    [[-1.28, 0.55], [-1.28, -0.55], [0.0, 0.58], [0.0, -0.58]].forEach(([x, z]) => add(g, rbox(0.07, 0.75, 0.06, 0.02), dark, x, 1.38, z)); add(g, rbox(0.12, 0.7, 1.0, 0.04), dark, -1.22, 1.35, 0); add(g, rbox(0.5, 0.2, 1.0, 0.06), dark, -0.85, 1.12, 0);
    wheel(g, 1.02, 0, 0.28, 0.16); [0.58, -0.58].forEach((z) => wheel(g, -0.85, z, 0.28, 0.16)); add(g, new THREE.SphereGeometry(0.12, 20, 16), lampF, 1.38, 0.8, 0); [0.5, -0.5].forEach((z) => add(g, rbox(0.05, 0.13, 0.13, 0.03), lampR, -1.38, 0.75, z));
  },
  scooter(g) {
    two(g, 0.72, -0.62, 0.25, 0.13);
    add(g, pulled([[-0.95, 0.42], [-0.25, 0.3], [-0.12, 0.7], [-0.3, 0.8], [-1.02, 0.74]], 0.36, 0.08), paint); add(g, rbox(0.78, 0.09, 0.34, 0.04), paint, 0.12, 0.32, 0);
    add(g, pulled([[0.38, 0.3], [0.56, 0.32], [0.46, 1.0], [0.34, 1.0]], 0.38, 0.05), paint); add(g, rbox(0.62, 0.12, 0.3, 0.06), dark, -0.55, 0.83, 0); add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.62, 12), metal, 0.56, 0.6, 0, 0, 0, 0.3);
    bars(g, 0.38, 1.08, 0.32); add(g, rbox(0.12, 0.16, 0.2, 0.05), lampF, 0.5, 1.0, 0); add(g, rbox(0.05, 0.1, 0.18, 0.02), lampR, -1.02, 0.66, 0);
    add(g, rbox(0.52, 0.52, 0.52, 0.06), white, -0.98, 1.16, 0); add(g, rbox(0.525, 0.12, 0.525, 0.02), paint, -0.98, 1.24, 0); rider(g, -0.42, 0.9, 0.34, 1.06, 0.14, 0.36);
  },
  bike(g) {
    two(g, 0.82, -0.74, 0.33, 0.13);
    add(g, pulled([[-0.12, 0.82], [0.42, 0.78], [0.46, 0.96], [0.2, 1.06], [-0.12, 0.96]], 0.32, 0.09), paint); add(g, rbox(0.42, 0.36, 0.26, 0.06), metal, 0.06, 0.54, 0); add(g, rbox(0.5, 0.2, 0.2, 0.06), dark, -0.3, 0.6, 0);
    add(g, pulled([[-0.98, 0.98], [-0.08, 0.86], [-0.08, 0.98], [-0.92, 1.08]], 0.26, 0.04), dark); [0.1, -0.1].forEach((z) => { add(g, new THREE.CylinderGeometry(0.032, 0.032, 0.78, 12), metal, 0.64, 0.68, z, 0, 0, 0.42); add(g, new THREE.CylinderGeometry(0.03, 0.03, 0.62, 12), metal, -0.55, 0.58, z * 1.3, 0, 0, -1.0); });
    add(g, new THREE.CylinderGeometry(0.055, 0.07, 0.75, 16), metal, -0.55, 0.36, -0.2, 0, 0, 1.5); bars(g, 0.44, 1.08, 0.34); add(g, new THREE.SphereGeometry(0.11, 20, 16), lampF, 0.6, 0.98, 0); add(g, rbox(0.05, 0.08, 0.16, 0.02), lampR, -1.0, 0.98, 0);
    add(g, rbox(0.5, 0.5, 0.54, 0.06), white, -0.9, 1.36, 0); add(g, rbox(0.505, 0.12, 0.545, 0.02), paint, -0.9, 1.43, 0); rider(g, -0.34, 1.0, 0.4, 1.08, 0.1, 0.42);
  },
  cycle(g) {
    two(g, 0.72, -0.68, 0.38, 0.055, true);
    const bar = (x1, y1, x2, y2, m = paint, r = 0.032) => add(g, new THREE.CylinderGeometry(r, r, Math.hypot(x2 - x1, y2 - y1), 12), m, (x1 + x2) / 2, (y1 + y2) / 2, 0, 0, 0, -Math.atan2(x2 - x1, y2 - y1));
    bar(-0.12, 0.38, -0.28, 0.98); bar(-0.24, 0.84, 0.46, 0.9); bar(-0.12, 0.38, 0.48, 0.84); bar(-0.68, 0.38, -0.12, 0.38); bar(-0.68, 0.38, -0.25, 0.84); bar(0.72, 0.38, 0.44, 1.06, metal); add(g, rbox(0.3, 0.07, 0.17, 0.03), dark, -0.3, 1.02, 0); bars(g, 0.42, 1.1, 0.28);
    add(g, new THREE.CylinderGeometry(0.11, 0.11, 0.03, 24), metal, -0.12, 0.38, 0.07, Math.PI / 2); add(g, rbox(0.46, 0.44, 0.48, 0.06), white, -0.76, 1.12, 0); add(g, rbox(0.465, 0.1, 0.485, 0.02), paint, -0.76, 1.18, 0); rider(g, -0.26, 1.08, 0.36, 1.12, 0.12, 0.34);
  },
};
function two(g, f, r, R, w, thin) { [f, r].forEach((x) => { add(g, new THREE.TorusGeometry(R - w / 2, w / 2, 14, 44), rubber, x, R, 0); if (thin) for (let i = 0; i < 8; i++) add(g, new THREE.CylinderGeometry(0.006, 0.006, (R - w) * 2, 6), metal, x, R, 0, 0, 0, (i * Math.PI) / 8); else add(g, new THREE.CylinderGeometry(R - w * 0.8, R - w * 0.8, w * 0.5, 30), metal, x, R, 0, Math.PI / 2); add(g, new THREE.CylinderGeometry(0.05, 0.05, w * 1.6, 14), dark, x, R, 0, Math.PI / 2); }); }
function bars(g, x, y, z) { add(g, new THREE.CylinderGeometry(0.025, 0.025, z * 2, 12), dark, x, y, 0, Math.PI / 2); [z, -z].forEach((q) => add(g, new THREE.CylinderGeometry(0.036, 0.036, 0.14, 12), rubber, x, y, q, Math.PI / 2)); }
function limb(g, a, b, r, m) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A); const c = add(g, new THREE.CapsuleGeometry(r, d.length(), 6, 14), m); c.position.copy(A.add(B).multiplyScalar(0.5)); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); }
function rider(g, sx, sy, hx, hy, fx, fy) {
  limb(g, [sx, sy + 0.1, 0], [sx + 0.16, sy + 0.55, 0], 0.17, paint);
  [0.16, -0.16].forEach((z) => { limb(g, [sx + 0.02, sy + 0.05, z * 0.7], [sx + 0.42, sy - 0.02, z], 0.082, cloth); limb(g, [sx + 0.42, sy - 0.02, z], [fx + 0.06, fy + 0.06, z], 0.07, cloth); add(g, rbox(0.24, 0.1, 0.11, 0.04), white, fx + 0.1, fy, z); limb(g, [sx + 0.18, sy + 0.55, z * 1.05], [(sx + hx) / 2 + 0.14, sy + 0.3, z * 1.45], 0.06, paint); limb(g, [(sx + hx) / 2 + 0.14, sy + 0.3, z * 1.45], [hx - 0.02, hy + 0.04, z * 1.6], 0.052, skin); });
  add(g, new THREE.SphereGeometry(0.19, 30, 24), white, sx + 0.24, sy + 0.92, 0); const v = add(g, new THREE.SphereGeometry(0.185, 30, 24, -1.15 + Math.PI, 2.3, 1.15, 0.72), glass, sx + 0.262, sy + 0.92, 0); v.scale.set(1.02, 1, 1.02);
}
let renderer, scene, env;
function setup() {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.02;
  env = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
}
window.shot = (kind, { size = 512, yaw = 0, pitch = 50, span = 6, h = size, look = 0.9, fov = 0, shadow = 0.3 }) => {
  if (!renderer) setup(); scene = new THREE.Scene(); scene.environment = env; scene.environmentIntensity = 0.75;
  const g = new THREE.Group(); make[kind](g); g.rotation.y = (-yaw * Math.PI) / 180; scene.add(g);
  const sun = new THREE.DirectionalLight('#fff4e2', 2.6); sun.position.set(-3.5, 8, 4.5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 9; sun.shadow.blurSamples = 20; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 }); scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: shadow })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const a = size / h, p = (pitch * Math.PI) / 180, cam = fov ? new THREE.PerspectiveCamera(fov, a, 0.1, 100) : new THREE.OrthographicCamera(-span / 2, span / 2, span / 2 / a, -span / 2 / a, 0.1, 100), d = fov ? span : 20;
  cam.position.set(0, look + Math.sin(p) * d, Math.cos(p) * d); cam.lookAt(0, look, 0); renderer.setSize(size, h, false); renderer.render(scene, cam); return renderer.domElement.toDataURL('image/png');
};
window.kinds = Object.keys(make); window.ready = true;
