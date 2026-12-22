// The person at the wheel: race suit, helmet, gloved hands that grip the rim, and arms that bend to follow it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noMirror } from './fast.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, WR = .178;
const damp = (a, b, k, dt) => mix(b, a, Math.exp(-k * dt));
let cloth; function weave() { // fabric: fine threads with soft creases
  if (cloth) return cloth; const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const t = (i + j) % 4 < 2 ? 14 : -14, n = Math.sin(i * .049 + Math.sin(j * .0736) * 2.2) * Math.sin(j * .0982 + Math.sin(i * .049) * 1.6) * 34, k = (j * S + i) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = 128 + t + n + (Math.random() - .5) * 16; im.data[k + 3] = 255; }
  x.putImageData(im, 0, 0); cloth = new THREE.CanvasTexture(c); cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping; return cloth;
}
// A soft tube through points: each ring is [centre, half width along `side`, half width across it]
function sweep(rings, side, col, { n = 14, cap = true, pow = 1 } = {}) {
  const p = [], uv = [], ix = [], cl = [], m = rings.length, T = V(), S = V(), U = V(), c = new THREE.Color(); let len = 0;
  const ring = (o, a, b, i) => { T.subVectors(rings[Math.min(m - 1, i + 1)][0], rings[Math.max(0, i - 1)][0]).normalize(); S.copy(side).addScaledVector(T, -side.dot(T)).normalize(); U.crossVectors(T, S); for (let k = 0; k <= n; k++) { const t = k / n * Math.PI * 2, f = v => Math.sign(v) * Math.abs(v) ** pow, x = f(Math.cos(t)) * a, y = f(Math.sin(t)) * b; p.push(o.x + S.x * x + U.x * y, o.y + S.y * x + U.y * y, o.z + S.z * x + U.z * y); uv.push(k / n * 4, len * 22); c.set(typeof col === 'function' ? col(i / (m - 1), k / n) : col); cl.push(c.r, c.g, c.b); } };
  const R = []; rings.forEach(([o, a, b = a], i) => { if (i) len += o.distanceTo(rings[i - 1][0]); if (cap && i === 0) { const d = V().subVectors(rings[0][0], rings[1][0]).normalize(); for (const q of [1, .75, .4]) R.push([o.clone().addScaledVector(d, Math.min(a, b) * q), a * Math.sqrt(1 - q * q) + 1e-4, b * Math.sqrt(1 - q * q) + 1e-4, 0]); } R.push([o, a, b, i]); if (cap && i === m - 1) { const d = V().subVectors(o, rings[i - 1][0]).normalize(); for (const q of [.4, .75, 1]) R.push([o.clone().addScaledVector(d, Math.min(a, b) * q), a * Math.sqrt(1 - q * q) + 1e-4, b * Math.sqrt(1 - q * q) + 1e-4, i]); } });
  for (const r of R) ring(...r); for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < n; k++) { const a = i * (n + 1) + k; ix.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); g.setIndex(ix); g.computeVertexNormals(); weld(g, n); return g;
}
function weld(g, n) { const N = g.attributes.normal, A = N.array, w = (n + 1) * 3; for (let i = 0; i < A.length; i += w) { const e = i + n * 3, x = A[i] + A[e], y = A[i + 1] + A[e + 1], z = A[i + 2] + A[e + 2], l = Math.hypot(x, y, z) || 1; A[i] = A[e] = x / l; A[i + 1] = A[e + 1] = y / l; A[i + 2] = A[e + 2] = z / l; } }
const smooth = (pts, n) => { const c = new THREE.CatmullRomCurve3(pts.map(p => p[0])), k = pts.length - 1; return Array.from({ length: n + 1 }, (_, i) => { const t = i / n * k, a = Math.min(k - 1, Math.floor(t)), f = t - a, s = f * f * (3 - 2 * f); return [c.getPoint(i / n), mix(pts[a][1], pts[a + 1][1], s), mix(pts[a][2] ?? pts[a][1], pts[a + 1][2] ?? pts[a + 1][1], s)]; }); };

const WRIST = [.056, -.026, -.092];
function hand(q, accent) { // closed round the rim at 9 or 3 o'clock; the rim runs along y through the origin
  const L = [], at = (phi, r, y) => { const a = phi * Math.PI / 180; return V(q * Math.cos(a) * r, y, Math.sin(a) * r); }, G = '#2c3037', Y = V(0, 1, 0);
  for (let k = 0; k < 4; k++) { const y = .031 - k * .0208, end = [212, 222, 216, 196][k], fat = [.0098, .0102, .0098, .0086][k], R = []; for (let i = 0; i <= 16; i++) { const t = i / 16, phi = mix(-16, end, t), r = mix(.048, .0265, Math.min(1, t * 2.2) ** .7), kn = Math.exp(-(((t - .04) / .07) ** 2)) * .0028 + Math.exp(-(((t - .40) / .06) ** 2)) * .0012 + Math.exp(-(((t - .70) / .05) ** 2)) * .0008; R.push([at(phi, r, y - (k - 1.5) * .0012 * (1 - t)), fat * mix(1, .84, t) + kn]); } L.push(sweep(R, Y, (t) => t < .16 ? accent : t > .36 && t < .44 ? '#15171b' : G, { n: 10 })); }
  { const R = smooth([[at(-58, .050, -.020), .016, .014], [at(-74, .046, .006), .0145, .0135], [at(-102, .034, .030), .0118], [at(-122, .0285, .050), .0108], [at(-132, .0275, .066), .0090]], 12); L.push(sweep(R, Y, G, { n: 10 })); } // thumb along the rim
  { const R = smooth([[V(q * WRIST[0], WRIST[1], WRIST[2]), .031, .027], [V(q * .057, -.020, -.066), .034, .023], [V(q * .055, -.008, -.036), .0405, .019], [V(q * .050, .000, -.010), .0425, .0155]], 12); L.push(sweep(R, Y, (t, u) => t < .16 ? accent : t > .30 && t < .92 && (q > 0 ? u > .62 && u < .88 : u > .12 && u < .38) ? '#4a505a' : G, { n: 18, pow: .86 })); }
  return mergeGeometries(L);
}
function helmet(accent) {
  const g = new THREE.SphereGeometry(.128, 40, 30), p = g.attributes.position, cl = [], c = new THREE.Color(), w = V();
  for (let i = 0; i < p.count; i++) { w.fromBufferAttribute(p, i).divideScalar(.128); const f = Math.max(0, w.z), low = Math.max(0, -w.y), chin = f * low; // longer towards the back, a chin bar in front, cut off at the neck
    const x = w.x * .121 * (1 - .12 * low * low), y = Math.max(-.118, w.y * .134), z = w.z * (w.z > 0 ? .134 + chin * .030 : .142) + .004; p.setXYZ(i, x, y, z); const s = Math.abs(w.x); c.set(s < .10 ? accent : s < .145 ? '#101114' : s > .62 && w.y < .15 && w.z < .35 ? accent : w.y < -.62 ? '#16181b' : '#eceef0'); cl.push(c.r, c.g, c.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3)); g.computeVertexNormals();
  const lip = (y, z, a) => { const R = []; for (let i = 0; i <= 16; i++) { const t = (i / 16 * 2 - 1) * a; R.push([V(Math.sin(t) * .124, y, Math.cos(t) * z + .004), .0035, .005]); } return sweep(R, V(0, 1, 0), '#121316', { n: 6 }); };
  const r = new THREE.BufferGeometry(); r.copy(mergeGeometries([g, lip(.056, .131, 1.35), lip(-.028, .146, 1.30)])); return r;
}
const visor = () => { const v = [], ix = [], n = 24, m = 8; for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const t = (i / n * 2 - 1) * 1.42, y = mix(-.028, .056, j / m), k = Math.sqrt(1 - (y / .150) ** 2); v.push(Math.sin(t) * .1245 * k, y, Math.cos(t) * (.1425 - y * .12) * k + .005); if (i < n && j < m) { const a = j * (n + 1) + i; ix.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };

const AN = 16, AM = 30;   // rings round and along each sleeve
export class Driver {
  // ex, ey, ez: where the eyes are; wy, wz: centre of the steering wheel (car's own space, +z forward)
  // tilt: how far the wheel leans; wr: from its middle to the middle of the rim; own: the car's own wheel, to be turned instead of the drawn one
  constructor({ ex, ey, ez, wy, wz, accent = '#c8102e', tilt = .40, wr = WR, own = null }) {
    const R = this.root = new THREE.Group(); R.position.x = ex; this.ex = ex; this.o = { ey, ez, wy, wz }; this.wr = wr; this.own = own;
    const std = o => new THREE.MeshStandardMaterial({ envMapIntensity: .75, side: THREE.DoubleSide, vertexColors: true, ...o }), suit = std({ roughness: .86, bumpMap: weave(), bumpScale: 1.6 }), glove = std({ roughness: .62, bumpMap: weave(), bumpScale: .7 }), shell = std({ roughness: .16 }), glass = new THREE.MeshStandardMaterial({ color: '#07090c', roughness: .05, metalness: .55, envMapIntensity: 1.3, side: 2 }); this.mats = [suit, glove, shell, glass]; this.fill = { value: .06 }; this.dark = false; for (const m of [suit, glove]) { m.onBeforeCompile = s => { s.uniforms.fill = this.fill; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float fill;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*fill*(.6+.4*normalize(normal).y);'); }; m.customProgramCacheKey = () => 'driver'; } this.mats.forEach(m => m.userData.e = m.envMapIntensity);
    const add = (g, m, to = R) => { const o = new THREE.Mesh(g, m); o.userData.cabin = 1; o.castShadow = o.receiveShadow = false; noMirror(o); to.add(o); return o; };
    const base = '#2b3a55', dark = '#15181e', X = V(1, 0, 0);
    // chest, belts, collar and legs lean together
    const B = this.body = new THREE.Group(); B.position.set(0, ey - .70, ez - .16); R.add(B); const b = (x, y, z) => V(x, y, z), L = [];
    L.push(sweep(smooth([[b(0, -.10, .06), .165, .11], [b(0, .02, .02), .168, .118], [b(0, .18, .01), .158, .108], [b(0, .32, .015), .182, .120], [b(0, .42, .012), .196, .112], [b(0, .475, .010), .165, .085], [b(0, .515, .015), .085, .068], [b(0, .56, .025), .062, .062]], 26), X, (t, u) => t > .90 ? accent : (u > .20 && u < .30) ? '#0d0f13' : (u < .07 || u > .93 || (u > .43 && u < .57)) ? accent : base, { n: 30, pow: .88 }));
    for (const q of [1, -1]) { L.push(sweep(smooth([[b(q * .125, .10, .115), .026, .004], [b(q * .118, .27, .138), .026, .004], [b(q * .105, .40, .128), .026, .004], [b(q * .090, .485, .075), .026, .004], [b(q * .085, .50, -.02), .026, .004]], 16), X, '#0b0c0e', { n: 8 }));
      L.push(sweep(smooth([[b(q * .095, -.08, .05), .088, .082], [b(q * .125, -.01, .28), .080, .076], [b(q * .135, .03, .47), .064, .064], [b(q * .13, -.07, .60), .056, .058], [b(q * .12, -.24, .76), .044, .046]], 20), X, (t, u) => u < .06 || u > .94 ? accent : base, { n: 16 })); }
    L.push(sweep([[b(-.13, .10, .120), .022, .004], [b(0, .085, .134), .03, .008], [b(.13, .10, .120), .022, .004]], V(0, 1, 0), '#0b0c0e', { n: 8 })); this.chest = add(mergeGeometries(L), suit, B);
    const H = this.head = new THREE.Group(); H.position.set(0, .715, .13); B.add(H); add(helmet(accent), shell, H); add(visor(), glass, H);
    // wheel seen from outside; the cabin brings its own
    const W = this.wheel = new THREE.Group(); W.position.set(0, wy, wz); W.rotation.x = tilt; R.add(W); const S = this.spin = new THREE.Group(); W.add(S);
    const paint = (g, c) => { const k = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.index ? g : g; };
    this.rim = add(mergeGeometries([paint(new THREE.TorusGeometry(WR, .0165, 10, 48), '#101113'), paint(new THREE.BoxGeometry(.33, .045, .013), '#1b1d21'), paint(new THREE.BoxGeometry(.034, .17, .013).translate(0, -.085, 0), '#1b1d21'), paint(new THREE.CylinderGeometry(.052, .058, .03, 24).rotateX(Math.PI / 2), '#15171a'), paint(new THREE.TorusGeometry(WR, .0172, 10, 4, .07).rotateZ(Math.PI / 2 - .035), '#d9b400')]), glove, S);
    this.arms = [1, -1].map(q => { const h = add(hand(q, accent), glove), g = new THREE.BufferGeometry(), n = (AM + 1) * (AN + 1), c = [], uv = [], ix = [], k = new THREE.Color(); for (let i = 0; i <= AM; i++) for (let j = 0; j <= AN; j++) { const t = i / AM, u = j / AN; k.set(t > .955 ? dark : Math.abs(u - .5) < .10 ? accent : Math.abs(u - .5) < .135 ? '#e8eaed' : t > .05 && t < .075 ? '#e8eaed' : base); c.push(k.r, k.g, k.b); uv.push(u * 4, t * 13); if (i < AM && j < AN) { const a = i * (AN + 1) + j; ix.push(a, a + 1, a + AN + 1, a + 1, a + AN + 2, a + AN + 1); } }
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix);
      const sl = add(g, suit); sl.frustumCulled = false; return { q, h, g, go: 0 }; });
    this.rim.visible = !own; this.st = 0; this.lean = this.nod = this.turn = 0; this.side = 1; this.shift = 0; this.gear = null; this.lever = V(-ex * .86, wy - .215, wz - .10); this.update(null, 0, 0);
  }
  place(side) { this.side = side; this.root.position.x = this.ex * side; this.lever.x = -this.ex * side * .86; this.update(null, 0, 0); }
  view(inside) { this.near = inside; this.body.visible = !inside; this.rim.visible = !inside && !this.own; this.fill.value = this.dark ? (inside ? .05 : .03) : inside ? .09 : .12; }
  night(on) { this.dark = on; for (const m of this.mats) m.envMapIntensity = m.userData.e * (on ? .25 : 1); }
  // steer: -1 to 1; v: the car (its forces move the body); stick: changes gear by hand
  update(v, steer, dt, stick = false, hit = 0) {
    this.n = (this.n || 0) + 1; const { ey, ez, wy, wz } = this.o, t = performance.now() / 1000, ax = v ? clamp(v.accX, -14, 12) : 0, ay = v ? clamp(v.accY, -16, 16) : 0;
    this.st = dt ? damp(this.st, steer, 16, dt) : steer; this.lean = damp(this.lean, ay * .0065, 6, dt); this.nod = damp(this.nod, -ax * .0075 + hit * .35, hit > .1 ? 22 : 7, dt); this.turn = damp(this.turn, steer * .42, 5, dt);
    const buzz = v ? Math.min(1, Math.abs(v.vx) / 50) * .0012 : 0, B = this.body, ang = this.st * 2.1; B.rotation.set(-.06 + this.nod * .5, 0, this.lean * .6); B.position.y = ey - .70 + Math.sin(t * 1.5) * .0012 + Math.sin(t * 61) * buzz;
    this.head.rotation.set(this.nod * .9 + .02, -this.turn, this.lean * 1.1 + this.turn * .12, 'YXZ'); this.spin.rotation.z = ang; if (this.own) this.own.rotation.z = ang;
    if (v) { if (this.gear !== null && v.gear !== this.gear && stick) this.shift = .55; this.gear = v.gear; } this.shift = Math.max(0, this.shift - dt);
    this.root.updateMatrix(); B.updateMatrix(); this.wheel.updateMatrix(); this.spin.updateMatrix(); const turn = 1.05 * Math.tanh(ang / 1.05); M.multiplyMatrices(this.wheel.matrix, M2.makeRotationZ(turn));   // on big turns the rim slides through the hands
    for (const a of this.arms) { const q = a.q; pos.set(q * this.wr, 0, 0).applyMatrix4(M); quat.setFromRotationMatrix(M); E.set(0, 0, -turn * .22); quat.multiply(qa.setFromEuler(E));   // the wrist gives a little, so the hand never looks glued on
      const reach = q === -this.side ? 1 : 0; a.go = damp(a.go, reach && this.shift > 0 ? 1 : 0, 13, dt || .001); if (a.go > .002) { const k = a.go, mid = Math.sin(this.shift / .55 * Math.PI) * .03; p2.copy(this.lever); p2.z += mid; pos.lerp(p2, k); pos.y += Math.sin(k * Math.PI) * .03; quat.slerp(qa.setFromEuler(E.set(1.15, 0, q * .5)), k); }
      a.h.position.copy(pos); a.h.quaternion.copy(quat); wrist.set(q * WRIST[0], WRIST[1], WRIST[2]).applyQuaternion(quat).add(pos); fore.set(q * .057, -.020, -.060).applyQuaternion(quat).add(pos).sub(wrist).normalize();
      sh.set(q * .178, .425, .012).applyMatrix4(B.matrix); if (!v || this.near || (this.n + q) % 6 === 0) this.sleeve(a, sh, wrist, fore); }
  }
  sleeve(a, S, W, out) { // two bones and an elbow, drawn as one creased sleeve
    const U = .285, F = .265, d = dir.subVectors(W, S), D = Math.min(d.length(), U + F - .006); d.normalize(); const x = (U * U - F * F + D * D) / (2 * D), h = Math.sqrt(Math.max(0, U * U - x * x)); pole.set(a.q * .62, -1, -.15); pole.addScaledVector(d, -pole.dot(d)).normalize(); el.copy(S).addScaledVector(d, x).addScaledVector(pole, h);
    const P = a.g.attributes.position, bend = h / U, c0 = p0.copy(el).lerp(S, .30), c1 = p1.copy(el).lerp(W, .30); side.crossVectors(d, pole).normalize();
    for (let i = 0; i <= AM; i++) { const t = i / AM; let c; if (t < .36) c = cc.copy(S).lerp(c0, t / .36); else if (t < .62) { const k = (t - .36) / .26; c = cc.copy(c0).multiplyScalar((1 - k) ** 2).addScaledVector(el, 2 * k * (1 - k)).addScaledVector(c1, k * k); } else { const k = (t - .62) / .38; c = cc.copy(c1).lerp(W, k); c.addScaledVector(out, -Math.sin(k * Math.PI) * .006); } C[i].copy(c); }
    const f = this.side; for (let i = 0; i <= AM; i++) { const t = i / AM; T.subVectors(C[Math.min(AM, i + 1)], C[Math.max(0, i - 1)]).normalize(); s1.copy(side).addScaledVector(T, -side.dot(T)).normalize(); u1.crossVectors(T, s1); const r = RAD(t), e = Math.exp(-(((t - .49) / .11) ** 2));
      for (let j = 0; j <= AN; j++) { const g = j / AN * Math.PI * 2, cr = Math.sin(t * 95 + Math.sin(g * 2) * 1.4) * .0026 * e * (1 + bend) * (1.2 - Math.cos(g - 1.57)) + Math.sin(t * 44 + g * 2.0 + a.q) * .0014 + (t > .93 && t < .965 ? .003 : 0), q = r + cr, x = Math.cos(g) * q, y = Math.sin(g) * q * .94; P.setXYZ(i * (AN + 1) + j, C[i].x + s1.x * x + u1.x * y, C[i].y + s1.y * x + u1.y * y, C[i].z + s1.z * x + u1.z * y); } }
    P.needsUpdate = true; if (this.near && (this.n + a.q) % 4 && a.lit) return; a.lit = 1; a.g.computeVertexNormals(); weld(a.g, AN); a.g.attributes.normal.needsUpdate = true;   // the folds' shading follows a moment later
  }
}
const RK = [[0, .072], [.12, .066], [.34, .054], [.49, .050], [.62, .049], [.78, .042], [.93, .034], [1, .0335]], RAD = t => { for (let i = 1; i < RK.length; i++) if (t <= RK[i][0]) { const k = (t - RK[i - 1][0]) / (RK[i][0] - RK[i - 1][0]); return mix(RK[i - 1][1], RK[i][1], k * k * (3 - 2 * k)); } return RK.at(-1)[1]; };
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), quat = new THREE.Quaternion(), qa = new THREE.Quaternion(), E = new THREE.Euler(), C = Array.from({ length: AM + 1 }, () => V()), [pos, p2, p0, p1, wrist, fore, sh, dir, pole, el, side, cc, T, s1, u1] = Array.from({ length: 15 }, () => V());
