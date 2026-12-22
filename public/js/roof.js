// Roofs that open while you drive: a folding hard top and two soft tops, with their side windows, rear glass and covers.
import * as THREE from 'three';
import { noMirror } from './fast.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, ease = (a, b, t) => { t = clamp((t - a) / (b - a), 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };   // no jerk at either end

// Measured on each model, in metres: x to the left, y up, z forward.
// front, rear: from the middle outwards, the edge of the windscreen frame and the line behind the seats that the closed roof meets
// glass: the side window from front to back [z, bottom y, bottom x, top y, top x]; back: the rear window [half width, bottom, z]
// lid: hinge of the cover the roof goes under, and how far it opens; hold: the point the rear half turns about; fold: where the two halves meet
const TOPS = {
  c458: { hard: 1, time: 6.2, crown: [.020, .016], cut: -.017, hold: [.93, -.48], lid: [.99, -1.205, 1.08], back: [.44, .965, -.428],
    front: [[0, 1.234, .276], [.08, 1.233, .276], [.16, 1.230, .276], [.24, 1.226, .276], [.32, 1.221, .276], [.385, 1.212, .278], [.395, 1.211, .278], [.48, 1.197, .283], [.54, 1.181, .291], [.58, 1.166, .300], [.61, 1.150, .316], [.628, 1.135, .335]],
    rear: [[0, 1.172, -.425], [.08, 1.172, -.425], [.16, 1.172, -.425], [.24, 1.172, -.425], [.32, 1.172, -.425], [.385, 1.171, -.425], [.395, 1.171, -.272], [.48, 1.172, -.272], [.54, 1.165, -.272], [.58, 1.150, -.272], [.62, 1.113, -.272], [.645, 1.075, -.272]],
    glass: [[.82, .835, .750, .845, .750], [.75, .828, .748, .905, .742], [.65, .825, .746, .985, .716], [.55, .832, .745, 1.045, .702], [.45, .842, .745, 1.093, .672], [.35, .852, .745, 1.136, .634], [.25, .862, .745, 1.147, .634], [.10, .878, .745, 1.146, .638], [-.05, .897, .745, 1.130, .644], [-.16, .913, .745, 1.105, .648], [-.265, .932, .745, 1.075, .652]] },
  cspy: { time: 5.4, crown: [.046, .030], cut: .03, hold: [1.07, -.36], lid: [.985, -.785, 1.10], back: [.46, .955, -.376], stow: [-.10, -.575],
    front: [[0, 1.113, .425], [.08, 1.112, .423], [.16, 1.111, .422], [.24, 1.109, .418], [.32, 1.107, .413], [.40, 1.102, .407], [.48, 1.096, .398], [.54, 1.090, .392], [.58, 1.085, .388], [.62, 1.077, .380], [.645, 1.068, .374], [.662, 1.056, .370]],
    rear: [[0, 1.112, -.370], [.08, 1.112, -.370], [.16, 1.111, -.370], [.24, 1.109, -.370], [.32, 1.105, -.370], [.40, 1.098, -.370], [.48, 1.082, -.370], [.54, 1.052, -.365], [.58, 1.022, -.360], [.62, .988, -.355], [.645, .962, -.350], [.665, .938, -.348]],
    glass: [[.68, .748, .752, .985, .712], [.60, .752, .752, 1.010, .695], [.50, .760, .752, 1.038, .675], [.42, .766, .752, 1.055, .663], [.33, .775, .752, 1.066, .662], [.18, .788, .752, 1.066, .664], [.02, .806, .752, 1.048, .668], [-.14, .824, .752, 1.012, .672], [-.26, .850, .750, .970, .680], [-.34, .868, .742, .940, .690]] },
  ci8r: { time: 5.2, crown: [.018, .012], cut: -.255, hold: [1.22, -.575], back: [.46, 1.02, -.592], stow: [.105, -.62],
    front: [[0, 1.293, .078], [.08, 1.292, .078], [.16, 1.290, .078], [.24, 1.286, .073], [.32, 1.282, .069], [.40, 1.276, .063], [.48, 1.268, .053], [.54, 1.260, .048], [.58, 1.253, .045], [.62, 1.241, .038], [.645, 1.226, .033], [.662, 1.208, .030]],
    rear: [[0, 1.245, -.585], [.08, 1.245, -.585], [.16, 1.244, -.585], [.24, 1.243, -.585], [.32, 1.241, -.585], [.40, 1.237, -.585], [.48, 1.232, -.585], [.54, 1.224, -.585], [.58, 1.215, -.585], [.62, 1.203, -.585], [.645, 1.187, -.585], [.665, 1.165, -.585]],
    glass: [[.50, .895, .765, 1.070, .735], [.40, .898, .765, 1.108, .716], [.30, .902, .765, 1.143, .699], [.20, .908, .765, 1.176, .683], [.10, .914, .765, 1.203, .668], [.02, .918, .765, 1.214, .664], [-.10, .924, .765, 1.213, .664], [-.25, .930, .765, 1.205, .664], [-.40, .936, .763, 1.190, .665], [-.50, .944, .760, 1.176, .668], [-.55, .960, .755, 1.165, .668]] },
};
export const opens = model => model in TOPS;

// colour, [roughness, metalness, finish, lamp], how much sky it sees (kept as 2 + sky, which tells the shader this is the roof, not the cabin under it)
const LOOK = { paint: [[1, 1, 1], [.40, .5, 1, 0], 1], cloth: [[.075, .078, .085], [.93, 0, 0, 0], .95], lining: [[.40, .40, .41], [.96, 0, 0, 0], .42], edge: [[.05, .05, .055], [.7, 0, 0, 0], .5], pane: [[.02, .03, .04], [.03, 0, 0, 0], 1] };
class Net { // collects patches of corners; every patch keeps its own smooth shading
  constructor() { Object.assign(this, { p: [], n: [], t: [], m: [], s: [], w: [], i: [] }); }
  patch(rows, w, look, up) { // rows of [x, y, z]; w: how much each row belongs to the front half; up: which way it faces
    const R = rows.length, C = rows[0].length, P = rows.flat(2), I = [], g = new THREE.BufferGeometry(), b = this.p.length / 3, [t, m, s] = LOOK[look]; for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) { const a = r * C + c; I.push(a, a + 1, a + C, a + 1, a + C + 1, a + C); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); const N = g.attributes.normal.array; let d = 0; for (let i = 0; i < N.length; i++) d += N[i] * up[i % 3]; const f = d < 0;
    for (const v of P) this.p.push(v); for (const v of N) this.n.push(f ? -v : v); for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { this.t.push(...t); this.m.push(...m); this.s.push(2 + s); this.w.push(w[r]); } for (let i = 0; i < I.length; i += 3) this.i.push(b + I[i], b + I[i + (f ? 2 : 1)], b + I[i + (f ? 1 : 2)]);
  }
  shell(rows, w, thick, out) { // a panel with an outer skin, a lining and rubber all round
    const R = rows.length, C = rows[0].length, g = new THREE.BufferGeometry(), I = []; for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) { const a = r * C + c; I.push(a, a + 1, a + C, a + 1, a + C + 1, a + C); } g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(2), 3)); g.setIndex(I); g.computeVertexNormals(); const N = g.attributes.normal, q = N.getY((R >> 1) * C + (C >> 1)) < 0 ? -1 : 1;
    const inn = rows.map((row, r) => row.map((v, c) => { const k = r * C + c; return [v[0] - N.getX(k) * q * thick, v[1] - N.getY(k) * q * thick, v[2] - N.getZ(k) * q * thick * .3]; }));
    this.patch(rows, w, out, [0, 1, 0]); this.patch(inn, w, 'lining', [0, -1, 0]); this.patch([rows[0], inn[0]], [w[0], w[0]], 'edge', [0, 0, -1]); this.patch([rows[R - 1], inn[R - 1]], [w[R - 1], w[R - 1]], 'edge', [0, 0, 1]);
    for (const c of [0, C - 1]) this.patch(rows.map((row, r) => [row[c], inn[r][c]]), w, 'edge', [Math.sign(rows[0][c][0]), 0, 0]);
  }
  mesh(mat) { const g = new THREE.BufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k); g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('tint', f(this.t, 3)); g.setAttribute('mat', f(this.m, 4)); g.setAttribute('sky', f(this.s, 1)); g.setIndex(this.i); const o = new THREE.Mesh(g, mat); o.userData.cabin = 1; o.frustumCulled = false; return o; }
}

export class Roof {
  constructor(id, car, of, near) {
    const T = this.T = TOPS[id], root = this.root = new THREE.Group(), half = T.front.length, n = near ? (T.hard ? 7 : 11) : 4; this.k = this.to = 1; this.v = 0; this.car = car; car.add(root);
    // the closed shape, from the line behind the seats (u = 0) to the windscreen frame (u = 1)
    const edge = Math.max(...T.front.map(p => p[0])), at = (u, j) => { const a = T.rear[Math.abs(j)], b = T.front[Math.abs(j)], e = (Math.abs(j) / (half - 1)) ** 2, lift = mix(T.crown[0], T.crown[1], e) * 4 * u * (1 - u) * (1 + .5 * (u - .5)); return [mix(a[0], b[0], u) * Math.sign(j || 1), mix(a[1], b[1], u) + lift, mix(a[2], b[2], u)]; }, cols = []; for (let j = 1 - half; j < half; j++) cols.push(j);
    const grid = us => us.map(u => cols.map(j => at(u, j))), span = (a, b, m) => Array.from({ length: m + 1 }, (_, i) => mix(a, b, i / m)), net = new Net(), z0 = T.rear.at(-1)[2], z1 = T.front[0][2], cut = (T.cut - z0) / (z1 - z0);
    if (T.hard) { // two stiff panels that meet in a straight line across the car
      const split = (u0, u1, w) => { const rows = span(0, 1, n).map(t => cols.map(j => { const a = Math.abs(j), Z = (T.cut - T.rear[a][2]) / (T.front[a][2] - T.rear[a][2]), g = .003 / (z1 - z0), [p, q] = w ? [Z + g, 1 - .004] : [.004, Z - g]; return at(mix(p, q, t), j); })); net.shell(rows, rows.map(() => w), .026, 'paint'); }; split(0, cut, 0); split(cut, 1, 1);
    } else { const us = [...span(.004, cut - .16, n), ...span(cut - .12, cut + .12, near ? 8 : 4), ...span(cut + .16, .996, n)], rows = grid(us); us.forEach((u, i) => rows[i].forEach(v => { v[1] += .0035 * Math.exp(-(((u - cut) / .02) ** 2)) + .0025 * Math.exp(-(((u - cut / 2) / .016) ** 2)) + .0025 * Math.exp(-(((u - (1 + cut) / 2) / .016) ** 2)); })); rows.push(rows.at(-1).map(([x, y, z]) => [x, y - .002, z + .032])); net.shell(rows, [...us.map(u => ease(cut - .13, cut + .13, u)), 1], .019, 'cloth'); }   // cloth over bows
    const o = this.top = net.mesh(of('o')), P = o.geometry.attributes.position; o.castShadow = true; o.receiveShadow = true; root.add(o); this.rest = { p: P.array.slice(), n: o.geometry.attributes.normal.array.slice(), w: Float32Array.from(net.w) }; P.setUsage(THREE.DynamicDrawUsage); o.geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage);
    { const c = at(cut, 0); this.J = [c[1] - (T.hard ? .022 : .010), c[2]]; }
    // side windows and the rear window: panes that sink into the doors and the panel behind the seats
    const gl = new Net(), rows = 7; this.pane = []; for (const q of [1, -1]) { const G = T.glass, g = []; for (let r = 0; r <= rows; r++) { const t = r / rows; g.push(G.map(([z, y0, x0, y1, x1]) => [q * mix(x0, x1, t ** 1.25), mix(y0 - .012, y1 - .004, t), z])); for (const [z, y0, x0, y1, x1] of G) this.pane.push([y0 - .012, y1 - .004, x0, x1, t, q]); } gl.patch(g, g.map(() => 0), 'pane', [q, 0, 0]); }
    { const [w, y0, z] = T.back, R = T.rear.filter(p => p[0] <= w), xs = [...R.slice(1).reverse().map(p => [-p[0], p[1]]), ...R.map(p => [p[0], p[1]])]; gl.patch([0, .5, 1].map(t => xs.map(([x, y]) => [x, mix(y0, y - .012, t), z + .012 * t])), [0, 0, 0], 'pane', [0, 0, -1]); for (const t of [0, .5, 1]) for (const [, y] of xs) this.pane.push([y0, y - .012, 0, 0, t, 0]); }
    const g = this.panes = gl.mesh(of('g')); g.renderOrder = 3; g.castShadow = g.receiveShadow = false; g.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage); root.add(g); this.lid = car.userData.lid; this.pose();
    if (!near) { noMirror(o); noMirror(g); }
  }
  set(open, now) { this.to = open ? 1 : 0; if (now) { this.v = 0; if (this.k !== this.to) { this.k = this.to; this.pose(); } } }
  get busy() { return this.k !== this.to; }
  get air() { return ease(.10, .60, this.k); }   // how much of the outside you hear and feel
  get speed() { return Math.min(1, Math.abs(this.v) * this.T.time); }   // 0 to 1, for the sound of its motors
  step(dt) { // the motors spin up and slow down, also when it is told to turn back half way
    if (this.k === this.to) return false; this.v += (Math.sign(this.to - this.k) / this.T.time - this.v) * (1 - Math.exp(-dt * 6)); this.k += this.v * dt;
    if (this.to ? this.k >= 1 : this.k <= 0) { this.k = this.to; this.v = 0; } this.k = clamp(this.k, 0, 1); this.pose(); return true;
  }
  pose() { // k: 0 shut, 1 open
    const { T, k, rest, J } = this, [hy, hz] = T.hold, o = this.top, P = o.geometry.attributes.position.array, N = o.geometry.attributes.normal.array; let a, b, py = 0, pz = 0, tuck = 0;
    if (T.hard) { const f = ease(.13, .82, k); a = Math.PI * f; b = .22 * Math.sin(Math.PI * f) + .05 * f; } // the rear half swings over backwards, the front half stays level above it
    else { const f = ease(.10, .68, k), d = ease(.56, .88, k); tuck = .10 * f; a = 1.53 * f; b = -a; py = .055 * ease(.10, .30, k) + d * (T.stow[1] - .055); pz = T.stow[0] * f; }   // folds up like a tent, then goes down behind the seats
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), jy = J[0] - hy, jz = J[1] - hz, Jy = hy + py + jy * ca + jz * sa, Jz = hz + pz + jz * ca - jy * sa;
    for (let i = 0, n = rest.w.length; i < n; i++) { const x = i * 3, y = rest.p[x + 1], z = rest.p[x + 2], w = rest.w[i], nx = rest.n[x], ny = rest.n[x + 1], nz = rest.n[x + 2]; let Y = 0, Z = 0, U = 0, V = 0;
      if (w < 1) { const dy = y - hy, dz = z - hz; Y = (hy + py + dy * ca + dz * sa) * (1 - w); Z = (hz + pz + dz * ca - dy * sa) * (1 - w); U = (ny * ca + nz * sa) * (1 - w); V = (nz * ca - ny * sa) * (1 - w); }
      if (w > 0) { const dy = y - J[0], dz = z - J[1]; Y += (Jy + dy * cb + dz * sb) * w; Z += (Jz + dz * cb - dy * sb) * w; U += (ny * cb + nz * sb) * w; V += (nz * cb - ny * sb) * w; }
      if (tuck) P[x] = rest.p[x] * (1 - tuck); else P[x] = rest.p[x]; P[x + 1] = Y; P[x + 2] = Z; const l = Math.hypot(nx, U, V) || 1; N[x] = nx / l; N[x + 1] = U / l; N[x + 2] = V / l; }
    o.geometry.attributes.position.needsUpdate = o.geometry.attributes.normal.needsUpdate = true; o.visible = k < .998;
    const s = 1 - ease(0, .19, k), Q = this.panes.geometry.attributes.position.array; this.pane.forEach(([y0, y1, x0, x1, t, q], i) => { const h = Math.max(0, t - (1 - s)) ; Q[i * 3 + 1] = mix(y0, y1, h); if (q) Q[i * 3] = q * mix(x0, x1, h ** 1.25); }); this.panes.geometry.attributes.position.needsUpdate = true; this.panes.visible = s > .002;
    if (this.lid) this.lid.rotation.x = -T.lid[2] * (ease(0, .27, k) - ease(.77, 1, k)); this.car.userData.shut?.(1 - ease(.12, .62, k));
  }
}
export const hinge = model => TOPS[model]?.lid;
