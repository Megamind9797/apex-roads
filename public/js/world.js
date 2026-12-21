// Builds one route: road, terrain, sea, plants, buildings and roadside furniture.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeSky, installHaze } from './sky.js';
import { TOD } from './tracks.js';
import { makeAir } from './air.js';
import { bakeLight, noLight, moveClouds } from './light.js';
import { loadLand, scrubMaps, grassMap } from './land.js';
import { surf, pic, skin, leaves, skyMap, SKY, model, GL, photograph, impostor as imp8 } from './scan.js';
import { roomMaterial, mirrorStreet } from './cityfx.js';
import { buildCar, TRAFFIC } from './cars.js';
import { fetchCar } from './real.js';
import { bake, twin, noMirror, instShadow } from './fast.js';
import { clamp, mix, sstep, rng, noise, fbm, ridge, canvas, ctex, SURF, leafTex, facade, shops } from './tex.js';

const V3 = THREE.Vector3, UP = new V3(0, 1, 0);

/* ---------- the road as a sampled curve ---------- */
export class Track {
  constructor(T) {
    const pts = [];
    if (T.city) { // straight avenues joined by rounded corners
      const g = T.grid.map(([i, j]) => [i * 110, j * 80]), R = 17, n = g.length;
      for (let k = 0; k < n; k++) {
        const a = g[(k + n - 1) % n], b = g[k], c = g[(k + 1) % n], u = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])], v = [Math.sign(c[0] - b[0]), Math.sign(c[1] - b[1])];
        for (let i = 0; i <= 12; i++) { const t = i / 12 * Math.PI / 2, s = R * (1 - Math.sin(t)), w = R * (1 - Math.cos(t)); pts.push([b[0] - u[0] * s + v[0] * w, b[1] - u[1] * s + v[1] * w]); }
      }
    } else if (T.straight) { // stadium shape laid diagonally so it fits a square of land; it starts 100 m into the first straight
      const S = T.straight, A = Math.PI * T.R, P = 2 * (S + A), m = Math.round(P / 6), q = Math.SQRT1_2;
      for (let i = 0; i < m; i++) { let u = (i / m * P + 100) % P, a, b; const half = u >= S + A; if (half) u -= S + A; if (u < S) { a = u - S / 2; b = -T.R; } else { const w = (u - S) / T.R; a = S / 2 + Math.sin(w) * T.R; b = -Math.cos(w) * T.R; } if (half) { a = -a; b = -b; } pts.push([(a - b) * q, (a + b) * q]); }
    } else if (T.path) { // a smooth line around points placed on real ground
      const P = T.path, M = P.length; for (let i = 0; i < 3000; i++) { const u = i / 3000 * M, k = Math.floor(u), t = u - k, w = [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6]; let x = 0, z = 0; for (let q = 0; q < 4; q++) { const c = P[(k + q - 1 + M) % M]; x += c[0] * w[q]; z += c[1] * w[q]; } pts.push([x, z]); }
    } else for (let i = 0; i < 2400; i++) { const a = i / 2400 * Math.PI * 2; let r = 1; for (const [k, m, p] of T.h) r += m * Math.sin(k * a + p); pts.push([Math.cos(a) * r * T.R, Math.sin(a) * r * T.R]); if (i === 2399 && T.dir) pts.reverse(); }
    // resample to even spacing
    const N0 = pts.length, cum = [0]; for (let i = 0; i < N0; i++) { const a = pts[i], b = pts[(i + 1) % N0]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    this.length = cum[N0]; const n = this.n = Math.round(this.length / 2), ds = this.ds = this.length / n;
    this.px = new Float32Array(n); this.py = new Float32Array(n); this.pz = new Float32Array(n); this.tx = new Float32Array(n); this.tz = new Float32Array(n); this.k = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++) { const s = i * ds; while (cum[j + 1] < s) j++; const t = (s - cum[j]) / (cum[j + 1] - cum[j]), a = pts[j], b = pts[(j + 1) % N0]; this.px[i] = mix(a[0], b[0], t); this.pz[i] = mix(a[1], b[1], t); let y = T.y[0]; if (T.prof) { const P = T.prof, M = P.length, u = i / n * M, k = Math.floor(u), t = u - k; y = P[(k + M - 1) % M] * (1 - t) ** 3 / 6 + P[k % M] * (3 * t ** 3 - 6 * t * t + 4) / 6 + P[(k + 1) % M] * (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6 + P[(k + 2) % M] * t ** 3 / 6; } else for (const [k, m, p] of T.y[1]) y += m * Math.sin(k * i / n * Math.PI * 2 + p); this.py[i] = y; }
    for (let i = 0; i < n; i++) { const a = (i + n - 1) % n, b = (i + 1) % n, x = this.px[b] - this.px[a], z = this.pz[b] - this.pz[a], l = Math.hypot(x, z); this.tx[i] = x / l; this.tz[i] = z / l; }
    for (let i = 0; i < n; i++) { let s = 0; for (let q = -3; q <= 3; q++) { const a = (i + q + n - 2) % n, b = (i + q + 2 + n) % n; s += Math.asin(clamp(this.tz[a] * this.tx[b] - this.tx[a] * this.tz[b], -1, 1)) / (4 * ds); } this.k[i] = s / 7; }   // + = left
    this.halfW = T.halfW; this.limL = T.lim[0]; this.limR = T.lim[1]; this.out = {};
  }
  at(s, o = {}) {
    const n = this.n; s = ((s % this.length) + this.length) % this.length; const f = s / this.ds, i = Math.floor(f) % n, j = (i + 1) % n, t = f - Math.floor(f);
    o.x = mix(this.px[i], this.px[j], t); o.y = mix(this.py[i], this.py[j], t); o.z = mix(this.pz[i], this.pz[j], t);
    const x = mix(this.tx[i], this.tx[j], t), z = mix(this.tz[i], this.tz[j], t), l = Math.hypot(x, z); o.tx = x / l; o.tz = z / l; o.yaw = Math.atan2(o.tx, o.tz);
    o.slope = mix(this.py[(i + n - 1) % n] - this.py[j], this.py[i] - this.py[(j + 1) % n], t) / (-2 * this.ds); o.k = mix(this.k[i], this.k[j], t); o.i = i; o.s = s; return o;
  }
  point(s, lat, o = {}) { this.at(s, o); o.x += o.tz * lat; o.z -= o.tx * lat; return o; }   // lat + = left of travel
  locate(x, z, hint = -1, o = {}) {
    const n = this.n; let b = 0, bd = 1e18;
    const scan = (a, c, st) => { for (let q = a; q <= c; q += st) { const i = ((q % n) + n) % n, d = (this.px[i] - x) ** 2 + (this.pz[i] - z) ** 2; if (d < bd) { bd = d; b = i; } } };
    if (hint >= 0) scan(hint - 25, hint + 25, 1); if (hint < 0 || bd > 900) { bd = 1e18; scan(0, n - 1, 4); scan(b - 4, b + 4, 1); }
    const along = (x - this.px[b]) * this.tx[b] + (z - this.pz[b]) * this.tz[b]; o.i = b; this.at(b * this.ds + along, o); o.lat = (x - o.x) * o.tz - (z - o.z) * o.tx; return o;
  }
}

/* ---------- shader helpers ---------- */
const patch = (m, key, fn) => { m.onBeforeCompile = s => fn(s); m.customProgramCacheKey = () => key; return m; };
const rep = (s, st, a, b) => { s[st] = s[st].replace(a, b); };
const WPOS = s => { rep(s, 'vertexShader', '#include <common>', '#include <common>\nvarying vec3 vW;varying vec3 vWN;'); rep(s, 'vertexShader', '#include <fog_vertex>', '#include <fog_vertex>\nvW=(modelMatrix*vec4(transformed,1.)).xyz;vWN=normalize(mat3(modelMatrix)*objectNormal);'); rep(s, 'fragmentShader', '#include <common>', '#include <common>\nvarying vec3 vW;varying vec3 vWN;'); };

export async function buildWorld(T, todId, Q, renderer, progress) {
  const scene = new THREE.Scene(), tod = { ...TOD[todId][1] }, R = rng(T.seed), LK = T.like || T.id, night = !!tod.night;
  const SK = night ? 'night' : todId, sk = SKY[SK]; if (!night) tod.el = sk.el; if (SK === 'overcast') Object.assign(tod, { sunI: 1.5, sunColor: '#e9edf2', haze: '#a9b4bd', horizon: '#b4bec6', sunHaze: '#1c1c1c', dens: .0008 });
  if (T.city) { tod.dens *= 1.7; if (night) { tod.horizon = '#3a2c2c'; tod.haze = '#2a2224'; } }
  const tick = async (p, t) => { progress(p, t); await new Promise(r => setTimeout(r, 0)); };
  await tick(.05, 'Laying the road');
  const el = tod.el * Math.PI / 180, az = T.az * Math.PI / 180, sunDir = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  const photo = { map: await skyMap(SK), u: sk.u, gain: sk.gain };
  const sky = makeSky({ ...tod, photo, sun: sunDir, ground: night ? '#080a0d' : T.salt ? '#b9b2a3' : '#57513f' }), sun = sky.sun;
  installHaze(sun, tod.sunHaze, .0035); noLight();
  scene.fog = new THREE.FogExp2(tod.haze, tod.dens); sky.dome.userData.keep = 1; scene.add(sky.dome);
  const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene(); es.add(sky.env); scene.environment = pm.fromScene(es, 0, 1, 6000).texture;
  scene.environmentIntensity = night ? (T.city ? 2.2 : 2.5) : tod.env ?? .85;
  const light = new THREE.DirectionalLight(tod.sunColor, tod.sunI); light.castShadow = Q.shadow > 0 && !(night && (T.city || Q.shadow < 4096)); light.shadow.mapSize.set(Q.shadow || 512, Q.shadow || 512);
  const SR = Q.shadowR; Object.assign(light.shadow.camera, { left: -SR, right: SR, top: SR, bottom: -SR, near: 1, far: 700 }); light.shadow.bias = -.0004; light.shadow.normalBias = .06; light.shadow.radius = 2.2; scene.add(light, light.target); if (night) scene.add(new THREE.HemisphereLight(T.city ? '#6d7296' : '#5b6f9c', T.city ? '#ffb069' : '#1a1c20', T.city ? 1.5 : .28));

  const track = new Track(T), { n, ds, length } = track, updates = [], lodItems = [];
  const aniso = renderer.capabilities.getMaxAnisotropy(), land = T.path ? await loadLand(T.id, aniso).catch(e => (console.warn('land', e.message), null)) : null;
  const asphalt = await surf('road_fine', aniso);
  const std = o => new THREE.MeshStandardMaterial(o);
  const mesh = (g, m, cast, recv = true) => { const o = new THREE.Mesh(g, m); o.castShadow = !!cast; o.receiveShadow = recv; scene.add(o); return o; };

  /* ---------- terrain height field ---------- */
  const lim = (i, side) => side > 0 ? track.limL : track.limR, CELL = T.city ? 40 : T.straight ? 8 : Q.cell, HALF = T.city ? 900 : T.path ? Math.ceil((track.px.reduce((a, x, i) => Math.max(a, Math.abs(x), Math.abs(track.pz[i])), 0) + 330) / CELL / 2) * CELL * 2 : Math.ceil((T.straight ? T.straight * .3536 + T.R + 130 : T.R * 1.45 + 130) / CELL) * CELL, GN = HALF * 2 / CELL + 1;
  const hgt = new Float32Array(GN * GN), dist = new Float32Array(GN * GN).fill(1e6), near = new Int32Array(GN * GN).fill(-1);
  let turn = 0; for (let i = 0; i < n; i++) turn += track.k[i]; const outside = turn > 0 ? -1 : 1;   // which lateral sign faces out of the loop
  const ang = (x, z) => x / (Math.hypot(x, z) + 1);
  const coast = (x, z) => land ? sstep(2, -3, land.far(x, z)) : LK === 'california' ? sstep(-.25, .2, -ang(x, z) + .12 * (fbm(x * .004, z * .004, 3) - .5)) : 0;
  const hills = { california: (x, z) => 30 + 150 * ridge(x * .0016 + 3, z * .0016, 5) * sstep(0, 500, Math.hypot(x, z) * .4 + 160), uk: (x, z) => 18 + 190 * fbm(x * .0019 + 9, z * .0019, 5) ** 1.5 * 1.35 + 26 * ridge(x * .006, z * .006, 4),
    arizona: (x, z) => { const f = fbm(x * .0026 + 40, z * .0026 + 8, 4), w = noise(x * .02, z * .02) * .018; return 9 + fbm(x * .006, z * .006, 4) * 8 + sstep(.575, .60, f + w) * 46 + sstep(.625, .645, f + w) * 52 + sstep(.585, .70, f) * 10; },
    kutch: (x, z) => .25 + 1.1 * (fbm(x * .006, z * .006, 4) - .42) + sstep(T.straight ? 2900 : 1500, T.straight ? 4200 : 2600, Math.hypot(x, z)) * 130 * sstep(.45, .8, ridge(x * .0007 + 5, z * .0007, 4)), saputara: (x, z) => 20 + 190 * ridge(x * .0021 + 2, z * .0021 + 7, 5),
    dolomiti: (x, z) => { const m = sstep(.40, .62, fbm(x * .0017 + 21, z * .0017 + 4, 3)), r = ridge(x * .0032 + 5, z * .0032 + 2, 6), q = ridge(x * .011, z * .011, 3); return 50 + 130 * fbm(x * .003 + 2, z * .003, 4) + m * (sstep(.30, .52, r) * 130 + sstep(.50, .66, r) * 110 + r * r * 130 + q * 34); } }[LK] || (() => -.04);
  const base = (x, z, out) => {
    if (land) return land.h(x, z); let h = hills(x, z);
    if (LK === 'california' && out) h = mix(h, -26, coast(x, z) * sstep(-40, 60, Math.hypot(x, z) - T.R * .5));
    if (T.loch && !out) h = mix(h, -14, sstep(430, 200, Math.hypot(x, z)));
    return h;
  };
  const shape = (e, side, i, x, z) => { // terrain just beyond the verge, relative to the road
    const s = i * ds, out = side === outside, N = fbm(x * .03, z * .03, 4) - .5;
    if (LK === 'california') { const c = coast(x, z); if (out) return mix(e * .10 + N * 9 * sstep(0, 30, e), -e * 1.15 - sstep(0, 20, e) * 5 + N * 16 * sstep(0, 14, e), c); const cut = sstep(.40, .60, noise(s * .0065, 3)) * .9 + .1; return cut * (sstep(0, 11, e) * (11 + 15 * noise(s * .017, 8)) + e * .35) + N * 12 * sstep(1, 12, e); }
    if (LK === 'uk') return (out ? .17 : -.10) * e + N * 11 * sstep(0, 25, e);
    if (LK === 'saputara') return out ? -e * .75 + N * 10 * sstep(0, 12, e) : sstep(0, 8, e) * (5 + 7 * noise(s * .02, 5)) + e * .62 + N * 10 * sstep(1, 12, e);
    if (LK === 'dolomiti') { const cut = sstep(.34, .56, noise(s * .008, 11)); return out ? -e * .62 - sstep(0, 6, e) * 3 + N * 12 * sstep(0, 14, e) : sstep(0, 7, e) * cut * (4 + 11 * noise(s * .021, 4)) + e * .30 + N * 13 * sstep(1, 12, e); }
    if (LK === 'kutch') return -sstep(0, 6, e) * 2.2; return N * 4 * sstep(0, 20, e);
  };
  if (!T.city) {
    const rad = Math.ceil(230 / CELL), step = Math.max(1, Math.round(CELL / ds));
    for (let i = 0; i < n; i += step) { const gx = Math.round((track.px[i] + HALF) / CELL), gz = Math.round((track.pz[i] + HALF) / CELL);
      for (let b = Math.max(0, gz - rad); b <= Math.min(GN - 1, gz + rad); b++) for (let a = Math.max(0, gx - rad); a <= Math.min(GN - 1, gx + rad); a++) { const d = (a * CELL - HALF - track.px[i]) ** 2 + (b * CELL - HALF - track.pz[i]) ** 2, k = b * GN + a; if (d < dist[k]) { dist[k] = d; near[k] = i; } } }
    await tick(.15, 'Raising the land');
    const o = {};
    if (T.path) layLand(); else    for (let b = 0; b < GN; b++) for (let a = 0; a < GN; a++) {
      const k = b * GN + a, x = a * CELL - HALF, z = b * CELL - HALF, i0 = near[k];
      if (i0 < 0) { hgt[k] = base(x, z, Math.hypot(x, z) > T.R * .8); dist[k] = 300; continue; }
      track.locate(x, z, i0, o); const side = o.lat > 0 ? 1 : -1, d = Math.hypot(x - o.x, z - o.z), e = d - lim(o.i, side) - 1.6 - (T.flat ? 0 : CELL * .55); dist[k] = d;
      hgt[k] = e <= 0 ? o.y - .16 : mix(o.y - .16 + shape(e, side, o.i, x, z), base(x, z, side === outside), sstep(T.flat ? 8 : 35, T.flat ? 50 : 215, e));
    }
    const AMP = (land ? { california: 3.2, uk: 3, arizona: 2.6, saputara: 5, dolomiti: 3.2 } : { california: 9, uk: 8, arizona: 5, saputara: 12, dolomiti: 7 })[LK] || 0, cut = (x, z) => { const wx = x + (fbm(x * .011, z * .011, 2) - .5) * 60, wz = z + (fbm(x * .011 + 7, z * .011 + 3, 2) - .5) * 60; return ridge(wx * .0135 + 4, wz * .0135, 3) * .72 + ridge(wx * .041, wz * .041 + 9, 2) * .28 - .46; };
    if (AMP) { const h0 = hgt.slice(); for (let b = 1; b < GN - 1; b++) for (let a = 1; a < GN - 1; a++) { const k = b * GN + a, x = a * CELL - HALF, z = b * CELL - HALF, e = dist[k] - track.limL - 3, f = sstep(4, 46, e); if (f <= 0 || h0[k] < (T.sea ?? -99) + 1) continue;
      const sl = Math.hypot(h0[k + 1] - h0[k - 1], h0[k + GN] - h0[k - GN]) / CELL / 2; let h = h0[k] + cut(x, z) * AMP * 2 * f * (.35 + Math.min(1.1, sl * 1.5));   // gullies bite where it is steep
      if (LK === 'arizona') { const st = 8.5, q = (h + fbm(x * .02, z * .02, 2) * 5) / st, i = Math.floor(q), u = q - i, ht = (i + sstep(.50, .86, u) * .82 + u * .18) * st - fbm(x * .02, z * .02, 2) * 5; h = mix(h, ht, f * sstep(.10, .30, sl) * .92); }   // sandstone in steps
      hgt[k] = Math.max(h, Math.min(h0[k], (T.sea ?? -99) + 1)); } }
    if (land) for (let b = 0; b < GN; b++) for (let a = 0; a < GN; a++) { const x = a * CELL - HALF, z = b * CELL - HALF, k = sstep(HALF - 80, HALF - CELL * 1.5, Math.max(Math.abs(x), Math.abs(z))); if (k > 0) hgt[b * GN + a] += (land.tri(land.m, x, z) - hgt[b * GN + a]) * k; }   // meets the next ring exactly
  } else { hgt.fill(-.05); dist.fill(99); }
  function layLand() { // real ground, bent to the road where they meet: cuttings above it, embankments below, as a road builder leaves them
    const [cut, fill] = { california: [1.15, .72], uk: [.80, .60], arizona: [.55, .45], saputara: [1.2, .75], dolomiti: [.95, .70] }[LK], raw = (x, z) => base(x, z, 1), m = Math.round(length / 22), D = new Float32Array(m), D2 = new Float32Array(m), P = [], C = 32, cn = Math.ceil(HALF * 2 / C) + 2, cf = new Float32Array(cn * cn);
    for (let i = 0; i < m; i++) { const p = track.at(i * length / m); P.push([p.x, p.z]); D[i] = p.y - .16 - raw(p.x, p.z); } for (let i = 0; i < m; i++) D2[i] = (D[(i + m - 1) % m] + D[i] * 2 + D[(i + 1) % m]) / 4;
    for (let b = 0; b < cn; b++) for (let a = 0; a < cn; a++) { const x = a * C - HALF, z = b * C - HALF; let s = 0, w = 0, q = 1e12; for (let i = 0; i < m; i++) { const d = (P[i][0] - x) ** 2 + (P[i][1] - z) ** 2, k = 1 / (d + 500) ** 1.6; s += D2[i] * k; w += k; if (d < q) q = d; } cf[b * cn + a] = s / w * sstep(520, 40, Math.sqrt(q)); }
    const corr = (x, z) => { const a = clamp((x + HALF) / C, 0, cn - 1.001), b = clamp((z + HALF) / C, 0, cn - 1.001), i = a | 0, j = b | 0, u = a - i, v = b - j, k = j * cn + i; return mix(mix(cf[k], cf[k + 1], u), mix(cf[k + cn], cf[k + cn + 1], u), v); };
    const hi = new Float32Array(GN * GN).fill(1e9), lo = new Float32Array(GN * GN).fill(-1e9), rad = Math.ceil(84 / CELL), st = Math.max(1, Math.round(CELL * .7 / ds));
    for (let i = 0; i < n; i += st) { const X = track.px[i], Z = track.pz[i], y = track.py[i] - .16, gx = Math.round((X + HALF) / CELL), gz = Math.round((Z + HALF) / CELL);
      for (let b = Math.max(0, gz - rad); b <= Math.min(GN - 1, gz + rad); b++) for (let a = Math.max(0, gx - rad); a <= Math.min(GN - 1, gx + rad); a++) { const dx = a * CELL - HALF - X, dz = b * CELL - HALF - Z, d = Math.hypot(dx, dz), k = b * GN + a, e = Math.max(0, d - lim(i, dx * track.tz[i] - dz * track.tx[i] > 0 ? 1 : -1) - 1.6 - CELL * .55); hi[k] = Math.min(hi[k], y + .25 + Math.max(0, e - 1) * cut + Math.max(0, e - 14) * .5); lo[k] = Math.max(lo[k], y - e * fill - Math.max(0, e - 16) * .6); } }
    const o = {}, soft = (a, b, k) => { const h = clamp(.5 + .5 * (b - a) / k, 0, 1); return mix(b, a, h) - k * h * (1 - h); };   // a smooth minimum
    for (let b = 0; b < GN; b++) for (let a = 0; a < GN; a++) { const k = b * GN + a, x = a * CELL - HALF, z = b * CELL - HALF, i0 = near[k]; let e = 300;
      if (i0 >= 0) { track.locate(x, z, i0, o); const d = Math.hypot(x - o.x, z - o.z); dist[k] = d; e = d - lim(o.i, o.lat > 0 ? 1 : -1) - 1.6 - CELL * .55; if (e <= 0) { hgt[k] = o.y - .16; continue; } } else dist[k] = 300;
      let h = raw(x, z) + corr(x, z); if (e < 80) { const f = sstep(80, 50, e); h = mix(h, soft(-soft(-h, -lo[k], 1.2), hi[k], 1.2), f); } hgt[k] = h; }
  }
  const gIdx = (x, z) => { const a = clamp((x + HALF) / CELL, 0, GN - 1.001), b = clamp((z + HALF) / CELL, 0, GN - 1.001), i = a | 0, j = b | 0; return [i, j, a - i, b - j]; };
  const sample = (A, x, z) => { const [i, j, u, v] = gIdx(x, z), k = j * GN + i; return u + v < 1 ? A[k] + (A[k + 1] - A[k]) * u + (A[k + GN] - A[k]) * v : A[k + GN + 1] + (A[k + GN] - A[k + GN + 1]) * (1 - u) + (A[k + 1] - A[k + GN + 1]) * (1 - v); };
  const ground = (x, z) => sample(hgt, x, z), roadDist = (x, z) => sample(dist, x, z);

  /* ---------- terrain surface ---------- */
  await tick(.3, 'Painting the ground');
  const concrete = SURF.concrete();
  const walls = T.city ? null : await surf('drywall', aniso);
  const LG = land && { california: { gain: 1, dry: [1.92, 1.52, .72], dk: .70 }, uk: { gain: 1.35, dry: [1.62, 1.66, .72], dk: .38 }, arizona: { gain: 1, dry: [1.3, 1.05, .62], dk: 0 }, saputara: { gain: 1.15, dry: [.80, 1.45, .40], dk: .78 }, dolomiti: { gain: 1.15, dry: [1.32, 1.62, .66], dk: .38 } }[LK], v3s = a => `vec3(${a.map(q => q.toFixed(3))})`;
  let gA, gB, gR; const patches = [], G3 = c => { const k = new THREE.Color(c); return `vec3(${k.r.toFixed(4)},${k.g.toFixed(4)},${k.b.toFixed(4)})`; }, mid2 = a => '#' + new THREE.Color(a[0]).lerp(new THREE.Color(a[1]), .5).getHexString(); let SF = null;
  if (!T.city) {
    SF = { california: ['straw', 'sand', 'rock', .34, .90, .80], uk: ['grass', 'gravel', 'rock', .34, .75, .75], arizona: ['laterite', 'sand', 'strata', .30, .8, .15], kutch: ['cracked', 'sand', 'rock', .22, .9, .4], saputara: ['grass', 'laterite', 'rock', .34, .7, .8], dolomiti: ['grass', 'gravel', 'marble', .34, .72, .70] }[LK];
    [gA, gB, gR] = await Promise.all(SF.slice(0, 3).map(n => surf(n, aniso)));
    const SB = land && scrubMaps(), SC = { california: { tile: 40, c0: .42, c1: .55, c2: .9, tg: .105, bare: .65, sh: 1.1, col: '.66,.72,.66' }, uk: { tile: 30, c0: .24, c1: .7, c2: .7, tg: .10, bare: .4, sh: .6, col: '.80,.62,.50' }, arizona: { tile: 24, c0: .30, c1: .30, c2: .1, tg: .23, bare: 0, sh: .7, col: '.46,.62,.62' }, saputara: { tile: 46, c0: .45, c1: .5, c2: .9, tg: .085, bare: .5, sh: 1.2, col: '.62,.78,.55' }, dolomiti: { tile: 36, c0: .10, c1: .55, c2: 1.0, tg: .105, bare: .5, sh: 1.0, col: '.50,.60,.55' } }[LK];
    const tm = patch(std({ roughness: T.salt ? .7 : .95, metalness: 0 }), 'terrain' + T.id + !!Q.lite, s => { if (Q.lite) s.defines = { ...s.defines, LITE: 1 };
      Object.assign(s.uniforms, { tA: { value: gA.map }, nA: { value: gA.normal }, tB: { value: gB.map }, nB: { value: gB.normal }, tR: { value: gR.map }, nR: { value: gR.normal }, ...(land ? { pA: { value: land.pa }, pB: { value: land.pb }, sH: { value: SB.map }, sN: { value: SB.normal } } : {}) }); WPOS(s);
      rep(s, 'vertexShader', '#include <common>', '#include <common>\nattribute float aR,aS;varying float vR,vS;'); rep(s, 'vertexShader', '#include <begin_vertex>', '#include <begin_vertex>\nvR=aR;vS=aS;');
      rep(s, 'fragmentShader', '#include <common>', `#include <common>
        varying float vR,vS;uniform sampler2D tA,nA,tB,nB,tR,nR${land ? ',pA,pB,sH,sN' : ''};vec3 gN;float gRock;${GL}
        // scanned rock wrapped on three planes; returns colour and a world-space normal offset
        vec3 rk(vec3 p,vec3 X,vec3 Y,float k,vec3 w,out vec3 nn){vec3 c=vec3(0.),n;nn=vec3(0.);p*=k;X*=k;Y*=k;if(w.x>.06){c+=ntg(tR,nR,p.zy,X.zy,Y.zy,n)*w.x;nn+=vec3(0.,n.y,n.x)*w.x;}if(w.y>.06){c+=ntg(tR,nR,p.xz,X.xz,Y.xz,n)*w.y;nn+=vec3(n.x,0.,n.y)*w.y;}if(w.z>.06){c+=ntg(tR,nR,p.xy,X.xy,Y.xy,n)*w.z;nn+=vec3(n.x,n.y,0.)*w.z;}return c;}`);
      rep(s, 'fragmentShader', '#include <map_fragment>', `
        vec2 p=vW.xz;vec3 wn=normalize(vWN);${land ? 'lfX=1.-max(0.,-vS);vec2 pu=abs(p)/2048.;vec3 ph=mix(texture2D(pA,p/4096.+.5).rgb,texture2D(pB,p/16384.+.5).rgb,smoothstep(.90,.99,max(pu.x,pu.y)))*' + LG.gain.toFixed(2) + ';' : ''}vec3 w=pow(abs(wn),vec3(5.));w/=w.x+w.y+w.z;float L=length(vViewPosition);
        float mac=.5+sf2(p*.011),mid=.5+sf2(p*.085+5.),far=smoothstep(25.,170.,L),vfar=smoothstep(350.,1600.,L);
        vec2 rl1=texture2D(nR,p*.0125+.3).xy*2.-1.,rl2=texture2D(nR,p.yx*.037).xy*2.-1.,rel=(rl1*.9+rl2*.6)*${T.salt ? '.12' : land ? { uk: '1.5', saputara: '1.25', california: '1.2' }[LK] || '1.' : '1.'};${land ? `rel+=((texture2D(nR,p*.0043+.7).xy*2.-1.)*1.3+(texture2D(nR,p.yx*.0017+.2).xy*2.-1.)*.8)*${{ uk: '1.1', saputara: '.9', california: '.7', dolomiti: '.6', arizona: '.5' }[LK]}*smoothstep(90.,700.,L);` : ''}float cav=clamp(1.+(rl1.y+rl2.x)*.34,.62,1.3);
        vec3 X=dFdx(vW),Y=dFdy(vW),mA=avg(tA),mB=avg(tB),mR=avg(tR),n1=vec3(0.,0.,1.),n2=n1,n3=n1,n4=n1,r1=vec3(0.),r2=r1,r3=r1,A=vec3(0.),B=A,C=A;
        float edge=1.-wn.y+(mid-1.)*.20;bool hasR=edge>${(T.rockAt[0] - .09).toFixed(2)},hasG=edge<${(T.rockAt[1] + .09).toFixed(2)};
        float kB=clamp(smoothstep(.98,1.14,mac*.45+mid*.55)${T.salt ? '*.35' : LK === 'california' ? '*.35' : '*.65'}+smoothstep(4.5,.0,vR+(mid-1.)*7.),0.,1.);
        ${T.sea === 0 ? 'kB=max(kB,smoothstep(4.5,1.5,vW.y));' : T.salt ? 'kB=max(kB,smoothstep(1.2,.5,vW.y)*.6);' : ''}
        ${land ? `float pl=dot(ph,vec3(.25,.6,.15)),vg=(ph.g-max(ph.r,ph.b)*.97)/(pl+.01),bare=smoothstep(.13,-.05,vg);kB=mix(kB*.45,1.,bare*${{ california: '.75', uk: '.45', arizona: '.55', saputara: '.5', dolomiti: '.92' }[LK]});hasR=hasR||edge>${Math.max(.05, T.rockAt[0] - .24).toFixed(2)};` : ''}
        if(hasG){
        if(far<.99)A=ntg(tA,nA,p*${SF[3].toFixed(3)},X.xz*${SF[3].toFixed(3)},Y.xz*${SF[3].toFixed(3)},n1);A=mix(A,ntg(tA,nA,p.yx*.061,X.zx*.061,Y.zx*.061,n2),.22+.78*far);
        A=rc(A,mA,${land ? `mix(ph*(.86+.28*clamp(mid-.5,0.,1.)),` : '('}mix(${G3(T.grass[0])},${G3(T.grass[1])},clamp(mac*1.3-.75+(mid-1.)*.5,0.,1.))${land ? ',.16*(1.-far))' : ')'},${land ? '.97' : SF[4].toFixed(2)})*mix(.80,1.20,clamp(mid-.5,0.,1.));
        if(kB>.01){B=mix(ntg(tB,nB,p*.36,X.xz*.36,Y.xz*.36,n3),ntg(tB,nB,p.yx*.07,X.zx*.07,Y.zx*.07,n4),.2+.5*far);B=rc(B,mB,${land ? `mix(${G3(T.dirt)},ph*1.12,.45+.5*far)` : G3(T.dirt)},${land ? '.8' : '.6'})*mix(.85,1.15,clamp(mid-.5,0.,1.));}}
        if(hasR){w=max(w-.05,0.);w/=w.x+w.y+w.z;
        C=rk(vW,X,Y,.0062,w,r3);
        #ifdef LITE
        C=mix(C,rk(vW,X,Y,.06,w,r2),.6-.4*vfar);
        #else
        C=mix(rk(vW,X,Y,.031,w,r2),C,.30+.5*vfar);if(far<.99)C=mix(C,rk(vW,X,Y,.17,w,r1),.62*(1.-far));
        #endif
        C=rc(C,mR,${land ? `mix(${G3(mid2(T.rock))},ph*1.15,${{ dolomiti: '.45', arizona: '.45', california: '.35', uk: '.35', saputara: '.30' }[LK]}+.25*vfar)` : G3(mid2(T.rock))},${land ? '.88' : SF[5].toFixed(2)})*mix(.78,1.2,clamp(mac-.5,0.,1.));}
        // rock shows first where its own surface is high, so the edge breaks up naturally
        float rl=dot(C,vec3(.33))/max(dot(${G3(mid2(T.rock))},vec3(.33)),.01);
        gRock=hasR?(hasG?smoothstep(${T.rockAt[0].toFixed(2)},${T.rockAt[1].toFixed(2)},edge+clamp((rl-1.)*.10,-.09,.09)):1.):0.;${land ? `if(hasR)gRock=max(gRock,bare*${{ california: '.8', uk: '.9', arizona: '.6', saputara: '.3', dolomiti: '1.' }[LK]}*smoothstep(${Math.max(.07, T.rockAt[0] - .20).toFixed(2)},${Math.max(.15, T.rockAt[0] - .04).toFixed(2)},edge+clamp((rl-1.)*.12,-.08,.08)));` : ''}
        vec3 g=mix(A,B,kB);${T.snow ? `float sn=smoothstep(${T.snow}.,${T.snow + 130}.,vW.y+(mid-1.)*90.)*smoothstep(.50,.78,wn.y+(rl-1.)*.25);` : ''}
        ${land ? `// low bushes as seen from above, each with a lit crown and a shadow on the ground beside it
        vec3 bn=vec3(0.);{const float TL=${SC.tile.toFixed(1)};float cov=clamp(${SC.c0.toFixed(2)}+${SC.c1.toFixed(2)}*(mac-1.)+${SC.c2.toFixed(2)}*(1.-pl/${SC.tg.toFixed(3)}),0.,.95)*smoothstep(2.,9.,vR)*(1.-.8*gRock)*(1.-bare*${SC.bare.toFixed(2)});
        vec2 su=mat2(.866,-.5,.5,.866)*p/TL;vec4 sb=texture2D(sH,su);float nearB=smoothstep(14.,46.,L),fl=smoothstep(150.,520.,L),on=smoothstep(cov+.05,cov-.05,sb.g)*smoothstep(.02,.16,sb.r),al=mix(on,cov*.62,fl)*nearB;
        float sd=0.;if(fl<.98){vec4 s2=texture2D(sH,su+mat2(.866,-.5,.5,.866)*vec2(${(sun.x / Math.hypot(sun.x, sun.z) * SC.sh).toFixed(3)},${(sun.z / Math.hypot(sun.x, sun.z) * SC.sh).toFixed(3)})/TL);sd=smoothstep(cov+.05,cov-.05,s2.g)*smoothstep(.10,.55,s2.r)*(1.-on)*(1.-fl)*nearB;bn=(texture2D(sN,su).xyz*2.-1.)*on*(1.-fl)*nearB;bn.xz=mat2(.866,.5,-.5,.866)*bn.xy;bn.y=0.;}
        vec3 bc=ph*vec3(${SC.col})*mix(.62+.75*sb.r*(.55+.9*sb.b),1.,fl);g=mix(g*mix(vec3(1.),pl*${v3s(LG.dry)}/max(ph,vec3(.012)),clamp(${LG.dk.toFixed(2)}+(mac-1.)*.5,0.,1.)*${LG.dk ? '1.' : '0.'}*${LK === 'saputara' ? '1.' : 'smoothstep(-.02,.14,vg)'}*(1.-.6*kB))*(1.+.30*cov*nearB)*(1.-.55*sd),bc,al);C*=1.-.3*sd;}` : ''}
        vec3 gn=mix(mix(n1,n2,.3*far),mix(n3,n4,.3*far),kB),rn=r1*(1.-far*.7)+r2*(1.1-vfar*.6)+r3*(.9+vfar*.5);
        gN=normalize(wn+vec3(rel.x,0.,rel.y)*.42*smoothstep(8.,70.,L)*smoothstep(0.,9.,vR)+mix(vec3(gn.x,0.,gn.y)*1.1*(1.-far*.7)${land ? '+bn*1.5' : ''},rn*1.15,gRock));
        diffuseColor.rgb*=${T.snow ? 'mix(mix(g,C,gRock),vec3(.78,.82,.88),sn)' : 'mix(g,C,gRock)'}*(1.-.18*max(vS,0.))*mix(1.,cav,smoothstep(2.,14.,vR)${T.salt ? '*.2' : ''});`);
      rep(s, 'fragmentShader', '#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);');
      if (T.salt) rep(s, 'fragmentShader', '#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.28,roughness,smoothstep(.55,1.3,vW.y));');
    });
    const CH = 48, back = tm.clone(); back.onBeforeCompile = tm.onBeforeCompile; back.customProgramCacheKey = tm.customProgramCacheKey; Object.assign(back, { polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 6 });
    const grid = (N, cell, half, hf, rf, skip, shade) => { for (let cz = 0; cz < N - 1; cz += CH) for (let cx = 0; cx < N - 1; cx += CH) {
      const w = Math.min(CH, N - 1 - cx), h = Math.min(CH, N - 1 - cz), pos = [], nor = [], ar = [], as = [], ix = []; let st = 1;
      if (!skip && land) { let d = 1e9; for (let j = 0; j <= h; j += 4) for (let i = 0; i <= w; i += 4) d = Math.min(d, dist[(cz + j) * N + cx + i]); st = d < 150 ? 1 : d < 290 ? 2 : 4; }
      const put3 = (a, b, dy) => { pos.push(a * cell - half, hf(a, b) - dy, b * cell - half); const nx = hf(Math.max(0, a - 1), b) - hf(Math.min(N - 1, a + 1), b), nz = hf(a, Math.max(0, b - 1)) - hf(a, Math.min(N - 1, b + 1)), l = Math.hypot(nx, 2 * cell, nz); nor.push(nx / l, 2 * cell / l, nz / l); ar.push(rf(a, b)); as.push(shade ? -shade(a, b) : 0); };
      const W = w / st, H = h / st; for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) put3(cx + i * st, cz + j * st, 0);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = j * (W + 1) + i; if (skip && skip(cx + i, cz + j)) continue; ix.push(k, k + W + 1, k + 1, k + 1, k + W + 1, k + W + 2); }
      if (!ix.length) continue; const at = []; for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) at.push((cz + j * st) * N + cx + i * st);
      if (!skip && land) { const dn = cell * st * .6, side = l => { const k0 = pos.length / 3; l.forEach(([i, j]) => { put3(cx + i * st, cz + j * st, dn); at.push((cz + j * st) * N + cx + i * st); }); for (let q = 0; q < l.length - 1; q++) { const A = l[q][1] * (W + 1) + l[q][0], B = l[q + 1][1] * (W + 1) + l[q + 1][0]; ix.push(A, k0 + q, B, B, k0 + q, k0 + q + 1); } }, R1 = n => Array.from({ length: n + 1 }, (_, i) => i);
        side(R1(W).map(i => [W - i, 0])); side(R1(W).map(i => [i, H])); side(R1(H).map(j => [0, j])); side(R1(H).map(j => [W, H - j])); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(ar, 1)); g.setAttribute('aS', new THREE.Float32BufferAttribute(as, 1)); if (!skip) patches.push([g, at]); g.setIndex(ix); const m = mesh(g, skip && land ? back : tm, !skip && st < 3 && Q.shadow > 1024); m.matrixAutoUpdate = false; m.userData.keep = 1;
    } };
    grid(GN, CELL, HALF, (a, b) => hgt[b * GN + a], (a, b) => Math.max(0, dist[b * GN + a] - track.limL - .5));
    if (land) { // the mountains beyond: 24 m steps, then 64 m steps out to 8 km, each with the sun's shadows worked out
      const S = land.shade(sun, 34), I = (x, z, r) => Math.max(Math.abs(x), Math.abs(z)) < r;
      for (const [g, r, sh] of [[land.m, HALF, (a, b) => 1 - S.near.a[b * land.m.n + a]], [land.f, land.m.half, (a, b) => { const x = a * land.f.s - land.f.half, z = b * land.f.s - land.f.half; return I(x, z, land.m.half - 70) ? 0 : 1 - S.see(x, z, land.f.a[b * land.f.n + a]); }]])
        grid(g.n, g.s, g.half, (a, b) => g.a[b * g.n + a], () => 99, (a, b) => { const x = a * g.s - g.half, z = b * g.s - g.half; return I(x, z, r - 1) && I(x + g.s, z + g.s, r - 1) && I(x, z + g.s, r - 1) && I(x + g.s, z, r - 1); }, sh);
    } else {
    // coarse land out to the horizon, kept under the detailed area
    const fc = 64, FH = 5120, FN = FH * 2 / fc + 1, fh = new Float32Array(FN * FN), inside = (x, z) => Math.abs(x) < HALF - 66 && Math.abs(z) < HALF - 66;
    for (let b = 0; b < FN; b++) for (let a = 0; a < FN; a++) { const x = a * fc - FH, z = b * fc - FH; fh[b * FN + a] = base(x, z, 1) * mix(1, LK === 'kutch' ? 1 : 1.9, sstep(1400, 3600, Math.hypot(x, z))) - (inside(x, z) ? 60 : Math.max(Math.abs(x), Math.abs(z)) < HALF ? 1 : 0); }
    grid(FN, fc, FH, (a, b) => fh[b * FN + a], () => 99, (a, b) => inside(a * fc - FH, b * fc - FH) && inside((a + 1) * fc - FH, (b + 1) * fc - FH)); }
  }

  /* ---------- water ---------- */
  if (T.sea !== undefined) {
    const wn = SURF.water().normal, deep = { california: '#0b3a4c', uk: '#15262c', kutch: '#8fa3a6' }[LK], ht = new THREE.DataTexture(hgt.slice(), GN, GN, THREE.RedFormat, THREE.FloatType); ht.needsUpdate = true; ht.magFilter = ht.minFilter = THREE.NearestFilter; const tU = { value: 0 };
    const wm = patch(std({ color: deep, roughness: .10, metalness: 0, transparent: LK !== 'california', opacity: LK === 'kutch' ? .62 : .93 }), 'water' + T.id, s => {
      Object.assign(s.uniforms, { wn: { value: wn }, ht: { value: ht }, tm: tU }); WPOS(s);
      rep(s, 'fragmentShader', '#include <common>', '#include <common>\nuniform sampler2D wn,ht;uniform float tm;float foam;');
      rep(s, 'fragmentShader', '#include <map_fragment>', `vec2 hu=(vW.xz+${HALF.toFixed(1)})/${(HALF * 2).toFixed(1)};float hh=-30.;if(hu.x>0.&&hu.x<1.&&hu.y>0.&&hu.y<1.){vec2 q=hu*${(GN - 1).toFixed(1)},f=fract(q);ivec2 i=ivec2(q);hh=mix(mix(texelFetch(ht,i,0).r,texelFetch(ht,i+ivec2(1,0),0).r,f.x),mix(texelFetch(ht,i+ivec2(0,1),0).r,texelFetch(ht,i+ivec2(1,1),0).r,f.x),f.y);}
        float dep=${T.sea.toFixed(2)}-hh;float nz=texture2D(wn,vW.xz*.05+tm*.02).r;
        foam=${LK === 'california' ? 'smoothstep(5.5,0.,dep+(nz-.5)*9.+sin(tm*.7+dep*.8)*1.2)*smoothstep(.40,.62,texture2D(wn,vW.xz*.13-tm*.015).g+.25*smoothstep(3.,0.,dep))+smoothstep(.69,.78,texture2D(wn,vW.xz*.011+tm*.006).r)*smoothstep(.5,.65,nz)*.35' : '0.'};
        diffuseColor.rgb=mix(mix(diffuseColor.rgb*vec3(2.2,3.,2.6),diffuseColor.rgb,smoothstep(0.,12.,dep)),vec3(.88,.93,.95),clamp(foam,0.,1.));`);
      rep(s, 'fragmentShader', '#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.9,clamp(foam,0.,1.));');
      rep(s, 'fragmentShader', '#include <normal_fragment_maps>', `float wd=length(vViewPosition);vec2 a1=texture2D(wn,vW.xz*.045+tm*vec2(.02,.013)).xy-.5,a2=texture2D(wn,vW.xz*.0123-tm*vec2(.006,.009)).xy-.5,a3=texture2D(wn,vW.zx*.21+tm*.04).xy-.5;
        vec2 wv=(a1*${LK === 'california' ? '1.' : '.22'}+a2*${LK === 'california' ? '1.3' : '.15'}+a3*.4*smoothstep(90.,0.,wd))*mix(1.,.35,smoothstep(100.,1500.,wd));normal=normalize((viewMatrix*vec4(normalize(vec3(wv.x,1.,wv.y)),0.)).xyz);`);
    });
    const w = mesh(new THREE.PlaneGeometry(land ? 17000 : 10200, land ? 17000 : 10200).rotateX(-Math.PI / 2), wm); w.userData.keep = 1; w.position.y = T.sea; w.renderOrder = 1; updates.push(t => tU.value = t);
  }

  /* ---------- extrusions along the road ---------- */
  const strip = (prof, s0, s1, st = 4) => { // prof: [lateral, height, v]
    const cnt = Math.max(1, Math.round((s1 - s0) / st)), m = prof.length, pos = [], uv = [], ix = [], o = {};
    for (let i = 0; i <= cnt; i++) { const s = s0 + (s1 - s0) * i / cnt; track.at(s, o); for (const [l, h, v] of prof) { pos.push(o.x + o.tz * l, o.y + h, o.z - o.tx * l); uv.push(v ?? l, s); } }
    for (let i = 0; i < cnt; i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + m; ix.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
  };
  await tick(.42, 'Surfacing the road');
  const W = T.halfW, Y = 'vec3(.66,.41,.055)', Wh = 'vec3(.66,.66,.63)';
  const LN = { us: [[-.16, .11, 0, 0, Y], [.16, .11, 0, 0, Y], [-(W - .75), .12, 0, 0, Wh], [W - .75, .12, 0, 0, Wh]], uk: [[0, .11, 4, 5, Wh], [-(W - .28), .10, 0, 0, Wh], [W - .28, .10, 0, 0, Wh]], eu: [[0, .12, 4.5, 4.5, Wh], [-(W - .25), .12, 0, 0, Wh], [W - .25, .12, 0, 0, Wh]], in: [[0, .12, 3, 6, Wh], [-(W - .3), .14, 0, 0, Wh], [W - .3, .14, 0, 0, Wh]], city: [[-4, .13, 3, 7, Wh], [0, .13, 0, 0, Wh], [4, .13, 3, 7, Wh], [-7.6, .1, 0, 0, Wh], [7.6, .1, 0, 0, Wh]] }[T.lines];
  if (T.city) { LN[1] = [-.18, .12, 0, 0, Y]; LN.push([.18, .12, 0, 0, Y]); }
  const lane = T.city ? [2, 6] : [W / 2 - .2], wet = T.city ? (night ? .75 : .25) : LK === 'saputara' ? .42 : 0;
  const hideM = [], mirror = T.city && Q.mirror ? mirrorStreet(renderer, scene, hideM, Q.mirror) : null;
  // the road: a photographed old surface (9 m of it at a time), close-up grain, cracks, sealed joints, repairs, oil, tyre marks and worn paint
  const patina = await surf('road_macro', aniso), crack = await pic('road_crack', aniso), roadMat = std({ roughness: .9, metalness: 0 }), AGE = { california: [.150, .146, .140], arizona: [.190, .176, .162], uk: [.112, .112, .111], kutch: [.165, .158, .147], saputara: [.112, .107, .101], dolomiti: [.140, .138, .134] }[LK] || [.098, .098, .101];
  patch(roadMat, 'road' + T.id + night + !!Q.lite, s => { if (Q.lite) s.defines = { ...s.defines, LITE: 1 };
    Object.assign(s.uniforms, { tS: { value: asphalt.map }, nS: { value: asphalt.normal }, tD: { value: (gB || concrete).map }, tM: { value: patina.map }, nM: { value: patina.normal }, tC: { value: crack } }, mirror?.U); WPOS(s);
    if (mirror) rep(s, 'fragmentShader', '#include <opaque_fragment>', mirror.glsl('min(1.,rW*1.25+.16)', '(wn.xz*.06+(bl-1.)*.004)') + '\n#include <opaque_fragment>');
    rep(s, 'vertexShader', '#include <common>', '#include <common>\nvarying vec2 vRd;'); rep(s, 'vertexShader', '#include <begin_vertex>', '#include <begin_vertex>\nvRd=uv;');
    rep(s, 'fragmentShader', '#include <common>', `#include <common>
      varying vec2 vRd;uniform sampler2D tS,nS,tD,tM,nM,tC;vec3 rdN;${GL}${mirror ? 'uniform sampler2D tMir;uniform mat4 mMir;' : ''}float rW,rL,rS;
      float ln(float u,float o,float w,float v,float d,float g,float f){float a=smoothstep(w*.5+f,w*.5-f,abs(u-o))*min(1.,w/f*.6);return d>0.?a*step(fract(v/(d+g)),d/(d+g)):a;}
      float gs(float x,float w){x/=w;return exp(-x*x);}`);
    rep(s, 'fragmentShader', '#include <map_fragment>', `
      float u=vRd.x,v=vRd.y,f=fwidth(u)*.75+.004,fv=fwidth(v),dst=length(vViewPosition),near1=1.-smoothstep(6.,48.,dst);vec3 n1,n2;
      vec3 aw=nt(tS,nS,vRd*.47,n1)/avg(tS),am=nt(tM,nM,vRd*.108,n2)/avg(tM);
      float bl=.45+1.1*sf2(vRd*vec2(.30,.07)),fine=aw.g,lum=am.g,lf=abs(u)-${lane[0].toFixed(2)};
      ${lane[1] ? `if(abs(u)>${((lane[0] + lane[1]) / 2).toFixed(2)})lf=abs(u)-${lane[1].toFixed(2)};` : ''}
      vec3 c=vec3(${AGE})*mix(vec3(1.),aw,mix(.35,.95,near1))*mix(vec3(1.),am,.92)*mix(.82,1.18,clamp(bl-.4,0.,1.));
      float oil=gs(lf,.42)*(.55+.9*sn2(vec2(v*.045,7.))),tr=gs(abs(lf)-.78,.27);c*=1.-.15*oil;c*=1.+.07*tr*(1.-oil);
      // repaired patches with sealed edges
      vec2 cq=vec2(u/3.4+10.5,v/19.),ci=floor(cq),cf=cq-ci;float pr=sh2(ci),pw=.20+.5*sh2(ci+9.);float px=min(cf.x-.07,.93-cf.x)*3.4,pv=min(cf.y-.1,.1+pw-cf.y)*19.,pe=min(px,pv),pt=step(.90,pr)*smoothstep(-.01-f,.01+f,pe);
      c=mix(c,c*.70+.002,pt);float tar=step(.90,pr)*smoothstep(.05+f,.02,abs(pe))*step(-.05,px)*step(-.05,pv)*(1.-${T.city ? '.5' : '.15'});
      // cracks sealed with tar: across the road, and wandering along it
      for(int i=0;i<2;i++){float L=i==0?23.:41.,k=floor(v/L),h=sh2(vec2(k,float(i)*3.+1.)),q=v-k*L-L*(.2+.6*h)-(sn2(vec2(u*.55,k+float(i)*7.))-.5)*1.5-(sn2(vec2(u*2.7,k))-.5)*.28;tar=max(tar,step(.38,h)*smoothstep(.055+fv,.018,abs(q))*smoothstep(0.,.3,sn2(vec2(u*.35+k*3.,h*9.))-.18));}
      {float k=v*.013,w0=(sn2(vec2(v*.11,2.))-.5)*.55+(sn2(vec2(v*.7,5.))-.5)*.14;tar=max(tar,smoothstep(.050+f,.016,abs(u-${(W * .46).toFixed(2)}-w0))*smoothstep(.42,.58,sn2(vec2(k,1.))));tar=max(tar,smoothstep(.050+f,.016,abs(u+${(W * .52).toFixed(2)}-w0*.8))*smoothstep(.46,.6,sn2(vec2(k,11.))));}
      // open cracks from a photograph, in worn places only
      #ifndef LITE
      {float wk=smoothstep(.56,.74,sn2(vRd*vec2(.21,.042)+4.))*(1.-pt);if(wk>.01){float ck=dot(texture2D(tC,vRd*vec2(.5,.5)).rgb,vec3(.333))/dot(avg(tC),vec3(.333));c*=mix(1.,clamp(ck*1.15,.18,1.1),wk*mix(.45,1.,near1));}}
      #endif
      // tyre marks
      {float sk=0.,ws=(sn2(vec2(v*.021,3.))-.5)*.7;for(int i=0;i<2;i++){float z=float(i),g=smoothstep(.60,.78,sn2(vec2(v*.016+z*31.,z*5.+sign(u)*2.)));sk+=g*(gs(lf+ws*(1.-z*1.7)-.74,.10)+gs(lf+ws*(1.-z*1.7)+.74,.10));}c*=1.-.50*min(sk,1.)*(.5+.5*fine)*(1.-pt*.5);}
      c=mix(c,vec3(.021,.021,.022),tar*.86);
      // paint, rubbed off by tyres, cracks and weather
      float worn=smoothstep(.30,.86,lum*.42+fine*.34+(sn2(vRd*vec2(2.6,.55))-.5)*.75+.08)*(1.-tar*.55);
      ${LN.map(([o, w, d, g, col]) => `c=mix(c,${col}*mix(.82,1.06,clamp(lum-.3,0.,1.)),ln(u,${o.toFixed(2)},${w.toFixed(2)},v,${d.toFixed(1)},${g.toFixed(1)},f)*mix(.30,.95,worn));`).join('\n')}
      ${T.city ? 'vec2 gp=abs(mod(vW.xz+vec2(55.,40.),vec2(110.,80.))-vec2(55.,40.));bool ax=abs(dFdx(v)*dFdy(vW.x)-dFdy(v)*dFdx(vW.x))<abs(dFdx(v)*dFdy(vW.z)-dFdy(v)*dFdx(vW.z));float q=ax?gp.x:gp.y;float cw=step(12.2,q)*step(q,15.6)*step(.5,fract(u/1.1))*step(abs(u),7.4);c=mix(c,' + Wh + ',cw*mix(.35,.9,worn));' : ''}
      float edge=${T.city ? '0.' : `smoothstep(-.10,.26,abs(u)-${W.toFixed(2)}+(bl-1.)*.62+(fine-1.)*.30+(sn2(vRd*vec2(.9,1.9))-.5)*.45)`};
      ${T.city ? '' : `vec3 dt=rc(texture2D(tD,vW.xz*.36).rgb,avg(tD),${G3(T.dirt)},.6);c=mix(c,dt*.8,.42*smoothstep(1.5,.0,${W.toFixed(2)}-abs(u)+(bl-1.)*1.2)*smoothstep(.30,.75,sn2(vRd*vec2(1.1,.16)+2.)+fine*.12));c=mix(c,dt,edge);`}
      rW=${wet.toFixed(2)}*smoothstep(.80,1.12,bl*.75+.28*(1.-tr*.2))*(1.-edge);c*=1.-.45*rW;
      rS=mix(mix(.90-.13*tr-.035*oil,.70,tar*.7),.95,edge);rdN=(n1*mix(.45,1.,near1)+n2*.55)*(1.-tar*.8);
      diffuseColor.rgb*=c;`);
    rep(s, 'fragmentShader', '#include <roughnessmap_fragment>', 'float roughnessFactor=mix(rS,.07,rW);');
    rep(s, 'fragmentShader', '#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular*=mix(.42,1.,rW);');   // dry asphalt is duller than the maths says when the sun is low
    rep(s, 'fragmentShader', '#include <normal_fragment_maps>', `vec3 rn=rdN;vec3 wn=normalize(vWN+vec3(rn.x,0.,rn.y)*.42*(1.-rW)*smoothstep(70.,5.,dst));normal=normalize((viewMatrix*vec4(wn,0.)).xyz);`);
  });
  const sw = W + 1.5, prof = T.city ? [-W - 2.4, -W / 2, 0, W / 2, W + 2.4].map(l => [l, 0]) : [[-sw - 1, -.45], [-sw, -.03], [-W, 0], [-W / 2, .04], [0, .06], [W / 2, .04], [W, 0], [sw, -.03], [sw + 1, -.45]], CHUNK = length / Math.round(length / 160);
  for (let s = 0; s < length - 1; s += CHUNK) { const g = strip(prof, s, s + CHUNK, T.city ? 2 : 3), m = mesh(g, roadMat); m.matrixAutoUpdate = false; m.userData.keep = 1; hideM.push(m); }
  track.crown = T.city ? () => 0 : l => .06 - .06 * Math.min(1, Math.abs(l) / W) ** 1.6;

  /* ---------- instancing with distance switching ---------- */
  const items = {}, put = (type, x, y, z, ry = 0, sc = 1, tint = 1, sy = sc, tilt) => (items[type] ||= []).push([x, y, z, ry, sc, tint, sy, tilt]);
  const cells = (list, size) => { const m = new Map(); for (const i of list) { const k = Math.floor(i[0] / size) + '|' + Math.floor(i[2] / size); let b = m.get(k); if (!b) m.set(k, b = []); b.push(i); }
    return [...m.values()].map(l => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const i of l) { x0 = Math.min(x0, i[0]); x1 = Math.max(x1, i[0]); z0 = Math.min(z0, i[2]); z1 = Math.max(z1, i[2]); } return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2, items: l }; }); };
  const dyn = [], camU = { value: new V3(0, -999, 0) };   // plants near the camera are swapped one by one between real mesh and photograph
  const flush = kinds => { const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    for (const [t, all] of Object.entries(items)) { const K = kinds[t];
      if (K.dyn) dyn.push({ D: K.dyn, bins: cells(all, 60), warm: K.warm, m: K.near.map(([g, mt]) => { const im = new THREE.InstancedMesh(g, mt = twin(mt), K.cap || 160); im.setColorAt(0, c.set('#fff')); im.count = 0; im.frustumCulled = false; im.castShadow = K.cast !== false; im.receiveShadow = true; scene.add(instShadow(im)); return im; }) });
      if (K.dyn && !K.far) continue;
      for (const b of cells(all, K.d1 >= 1500 ? 420 : K.d1 >= 800 ? 260 : K.d1 >= 250 ? 180 : 110)) { const cx = b.x, cz = b.z;
      const make = (parts, cast) => parts.map(([g, mt]) => { const im = new THREE.InstancedMesh(g, mt = twin(mt), b.items.length); if (K.cast === false && K.near.length < 3 && !K.far) noMirror(im); b.items.forEach(([x, y, z, ry, sc, t, sy, tilt], i) => { e.set(tilt?.[0] || 0, ry, tilt?.[1] || 0, 'YXZ'); m4.compose(new V3(x, y, z), q.setFromEuler(e), new V3(sc, sy, sc)); im.setMatrixAt(i, m4); im.setColorAt(i, c.setRGB(t, t, t * (K.warm ? 1 - (t - 1) * .5 : 1))); }); im.castShadow = cast; if (mt.userData.depth) im.customDepthMaterial = mt.userData.depth; instShadow(im); im.receiveShadow = K.recv !== false; im.visible = false; im.computeBoundingSphere(); scene.add(im); return im; });
      lodItems.push({ cx, cz, r: b.r, near: K.dyn ? [] : make(K.near, K.cast !== false), far: K.far ? make(K.far, !!K.farCast) : null, d0: K.d0 || 1e9, d1: K.d1 }); } }
  };

  /* ---------- plants ---------- */
  await tick(.5, 'Growing the trees');
  const sunV = `vec3(${sun.x.toFixed(3)},${sun.y.toFixed(3)},${sun.z.toFixed(3)})`, sc3 = new THREE.Color(tod.sunColor).multiplyScalar(tod.sunI * .08), wU = { value: 0 }; updates.push(t => wU.value = t);
  const leafMat = (map, { still, ...o } = {}) => patch(std({ map, alphaTest: .42, side: THREE.DoubleSide, roughness: .78, vertexColors: true, ...o }), 'leaf' + (still ? 1 : 0) + night, s => {
    s.uniforms.wT = wU; if (!still) { rep(s, 'vertexShader', '#include <common>', '#include <common>\nuniform float wT;'); rep(s, 'vertexShader', '#include <begin_vertex>', '#include <begin_vertex>\n#ifdef USE_INSTANCING\nfloat wp=instanceMatrix[3].x*.3+instanceMatrix[3].z*.2;transformed.xz+=vec2(sin(wT*1.7+wp+position.y*.6),cos(wT*1.3+wp+position.x))*.022*min(position.y,9.);\n#endif'); }
    rep(s, 'fragmentShader', '#include <map_fragment>', '#include <map_fragment>\n{vec2 ts=vec2(textureSize(map,0));diffuseColor.a*=1.+.25*max(0.,log2(max(length(dFdx(vMapUv)*ts),length(dFdy(vMapUv)*ts))));}');   // keep thin leaves from fading out with distance
    rep(s, 'fragmentShader', '#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;');   // keep the rounded-crown normals on both faces
    rep(s, 'fragmentShader', '#include <lights_fragment_end>', '#include <lights_fragment_end>\n{float bk=smoothstep(.05,-.35,dot(normal,normalize(-vViewPosition)));reflectedLight.directDiffuse*=1.-.5*bk;reflectedLight.directSpecular*=.16-.13*bk;reflectedLight.indirectSpecular*=.6;}');   // a leaf card is not one mirror: keep the low sun from turning whole sprays white, and the far side of a crown only lets light through
    rep(s, 'fragmentShader', '#include <opaque_fragment>', `outgoingLight+=diffuseColor.rgb*vec3(${sc3.r.toFixed(3)},${sc3.g.toFixed(3)},${sc3.b.toFixed(3)})*(.25+1.25*pow(max(dot(normalize(-vViewPosition),(viewMatrix*vec4(${sunV},0.)).xyz),0.),5.));\n#include <opaque_fragment>`);
  });
  class Cards { constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
    quad(a, b, c, d, nf, sh) { const k = this.p.length / 3; for (const [q, uv] of [[a, [0, 1]], [b, [1, 1]], [c, [1, 0]], [d, [0, 0]]]) { this.p.push(q.x, q.y, q.z); const m = nf(q).normalize(); this.n.push(m.x, m.y, m.z); this.u.push(uv[0], uv[1]); const s = typeof sh === 'function' ? sh(q) : sh; this.c.push(s, s, s); } this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setIndex(this.i); return g; } }
  const limb = (a, b, r0, r1, seg = 7) => { const d = new V3().subVectors(b, a), g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1, true); g.translate(0, d.length() / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())); g.translate(a.x, a.y, a.z); return g; };
  const v = (x, y, z) => new V3(x, y, z);
  const treeGeo = { // [trunk geometry, leaf geometry, height, width]
    pine() { const C = new Cards(), r = rng(3), H = 15; for (let l = 0; l < 15; l++) { const t = l / 14, y = 2.2 + t * (H - 3.2), rad = mix(3.3, .55, t ** .85); for (let k = 0; k < 5; k++) { const a = (k + r() * .7) / 5 * 6.28 + l * 1.3, L = rad * (.78 + r() * .4), dr = -.30 + t * .55 + (r() - .5) * .16, dir = v(Math.cos(a) * Math.cos(dr), Math.sin(dr), Math.sin(a) * Math.cos(dr)), sd = v(-Math.sin(a), 0, Math.cos(a)), o = v(0, y, 0); for (const roll of [.35, -.6]) { const w = sd.clone().multiplyScalar(Math.cos(roll)).add(v(0, Math.sin(roll), 0)).multiplyScalar(L * .46), e = dir.clone().multiplyScalar(L).add(o); C.quad(o.clone().add(w), e.clone().add(w), e.clone().sub(w), o.clone().sub(w), q => v(q.x, .55 * rad + (q.y - y) * .6, q.z), q => .42 + .62 * clamp(Math.hypot(q.x, q.z) / rad, 0, 1)); } } } const w = .7; for (const s of [0, 1]) { const d = s ? v(0, 0, w) : v(w, 0, 0); C.quad(v(0, H - 1.6, 0).add(d), v(0, H + .5, 0).add(d), v(0, H + .5, 0).sub(d), v(0, H - 1.6, 0).sub(d), q => v(q.x, 1, q.z), 1); } return [limb(v(0, -.6, 0), v(0, H - .5, 0), .26, .04), C.geo(), 15.6, 7]; },
    crown(H, rx, ry, cards, size, seed, trunk, flat) { const C = new Cards(), r = rng(seed), cy = H - ry, T0 = [limb(v(0, -.6, 0), v(.1, cy - ry * .35, 0), trunk, trunk * .6, 8)]; const lobes = Array.from({ length: flat ? 7 : 6 }, (_, i) => { const a = i * 2.4, q = flat ? .62 : .45; return v(Math.cos(a) * rx * q * (.6 + r() * .5), (r() - .4) * ry * (flat ? .5 : .75), Math.sin(a) * rx * q * (.6 + r() * .5)); });
      lobes.forEach(l => T0.push(limb(v(.1, cy - ry * .45, 0), v(l.x * .8, cy + l.y * .7, l.z * .8), trunk * .5, trunk * .16, 5)));
      for (let i = 0; i < cards; i++) { const l = lobes[i % lobes.length], d = v(r() - .5, (r() - .42), r() - .5).normalize(), R0 = v(rx * .55, ry * (flat ? .7 : .58), rx * .55), o = v(l.x + d.x * R0.x, cy + l.y + d.y * R0.y, l.z + d.z * R0.z), a = v(r() - .5, r() - .5, r() - .5).normalize().multiplyScalar(size * (.8 + r() * .5) / 2), b = a.clone().cross(d.clone().add(v(r() - .5, r() - .5, r() - .5).multiplyScalar(.9))).normalize().multiplyScalar(a.length());
        C.quad(o.clone().sub(a).add(b), o.clone().add(a).add(b), o.clone().add(a).sub(b), o.clone().sub(a).sub(b), q => v(q.x, (q.y - cy) * 1.25 + ry * .35, q.z), q => .40 + .68 * clamp((q.y - cy + ry) / (2 * ry) * .7 + Math.hypot(q.x, q.z) / rx * .35, 0, 1)); } return [mergeGeometries(T0), C.geo(), H + 1, rx * 2.5]; },
    oak() { return this.crown(10.5, 5, 3.9, 150, 2.5, 5, .34); }, teak() { return this.crown(13, 3.6, 4.6, 130, 2.5, 8, .22); }, acacia() { return this.crown(5.2, 4, 1.25, 100, 1.8, 11, .17, 1); }, street() { return this.crown(8, 2.6, 2.8, 90, 1.7, 14, .13); },
    bush() { const [, l] = this.crown(1.5, 1.15, .75, 26, 1.05, 21, .04); return [null, l, 1.7, 3]; },
    palm() { const C = new Cards(), r = rng(9), T0 = [], P = t => v(Math.sin(t * 1.2) * 1.5, t * 9.5, 0); for (let i = 0; i < 6; i++) T0.push(limb(P(i / 6).add(v(0, i ? 0 : -.5, 0)), P((i + 1) / 6), .21 - i * .012, .20 - i * .012, 8)); const top = P(1); for (let k = 0; k < 22; k++) { const a = k * 2.4, up = 1.0 - k / 22 * 1.35, L = 3.4 + r() * .7; let p0 = top.clone(), an = up; const sd = v(-Math.sin(a), 0, Math.cos(a)); for (let s = 0; s < 4; s++) { const d = v(Math.cos(a) * Math.cos(an), Math.sin(an), Math.sin(a) * Math.cos(an)).multiplyScalar(L / 4), p1 = p0.clone().add(d), w = sd.clone().multiplyScalar(.75), q = C.u.length; C.quad(p0.clone().add(w), p1.clone().add(w), p1.clone().sub(w), p0.clone().sub(w), m => v((m.x - top.x) * .5, 2.2, (m.z) * .5), .55 + s * .14); for (const i of [0, 6]) C.u[q + i] = s / 4; for (const i of [2, 4]) C.u[q + i] = (s + 1) / 4; p0 = p1; an -= .42; } } return [mergeGeometries(T0), C.geo(), 12, 8]; },
  };
  const LEAF = { pine: ['pine', ['#3c5a2c', '#4b6b34', '#2f4a26', '#5d7a3e']], oak: ['leaf', LK === 'california' ? ['#55662f', '#6a7a3a', '#465a28'] : ['#4c7026', '#628a30', '#3c5c20', '#7c9a3e']], teak: ['leaf', ['#3f7a22', '#5a962c', '#2f5f1c', '#7aa83a']], acacia: ['fine', ['#6f7f3a', '#86934a', '#56682e']], street: ['leaf', ['#5b8030', '#76983e', '#466826']], palm: ['palm', ['#5c8a2c', '#78a03a', '#446c22']], bush: ['fine', { california: ['#6b7438', '#8a8a4a', '#50602c'], uk: ['#4e6c2a', '#708a3a', '#8a8444'], arizona: ['#8a8c56', '#a09c62', '#6c7346'], kutch: ['#7b8246', '#949458'], saputara: ['#4a8426', '#68a034', '#356420'] }[LK] || ['#5b8030']] };
  const kinds = {}, barkT = SURF.bark(LK === 'saputara' ? '#8a7a66' : '#75604a'), barkM = std({ map: barkT.map, normalMap: barkT.normal, roughness: .95 }); barkT.map.repeat.set(2, 5); barkT.normal.repeat.set(2, 5);
  const impostor = (parts, h, w) => { // photograph the tree once, then draw distant copies as crossed cards
    const rt = new THREE.WebGLRenderTarget(256, 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 }), s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-w / 2, w / 2, h, -.2, .1, 100); cam.position.set(0, 0, 50);
    for (const [g, m] of parts) s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: m.map, alphaTest: m.alphaTest ? .3 : 0, side: 2, vertexColors: !!g.attributes.color, color: m.color, toneMapped: false })));
    const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(); renderer.setRenderTarget(rt); renderer.setClearColor(new THREE.Color(LEAF_NOW), 0); renderer.clear(); renderer.render(s, cam); renderer.setRenderTarget(null); renderer.setClearColor(cc, ca);
    const C = new Cards(); for (const a of [0, 1.05, 2.1]) { const d = v(Math.cos(a), 0, Math.sin(a)).multiplyScalar(w / 2), b = v(0, -.2, 0), t = v(0, h, 0); C.quad(t.clone().sub(d), t.clone().add(d), b.clone().add(d), b.clone().sub(d), q => v(q.x * .9, 1.6 + q.y * .12, q.z * .9), q => q.y > 1 ? 1.06 : .62); }
    return [[C.geo(), leafMat(rt.texture, { still: 1, alphaTest: .35 })]];
  };
  let LEAF_NOW = '#456';
  const plant = (name, d0, d1) => { const [tr, lf, h, w] = treeGeo[name](), [k, cols] = LEAF[name]; LEAF_NOW = cols[0]; const lm = leafMat(leafTex(k, cols)), parts = [...(tr ? [[tr, barkM]] : []), [lf, lm]]; kinds[name] = { near: parts, far: name === 'bush' ? null : impostor(parts, h, w), d0: name === 'bush' ? 1e9 : d0, d1, warm: 1 }; };
  const want = new Set([...(T.trees || []).map(t => t[0]), ...(T.city ? ['street'] : [])]), VAR = { rocks: 0 }, opt = {};
  const glow = `outgoingLight+=diffuseColor.rgb*vec3(${sc3.r.toFixed(3)},${sc3.g.toFixed(3)},${sc3.b.toFixed(3)})*(.25+1.25*pow(max(dot(normalize(-vViewPosition),(viewMatrix*vec4(${sunV},0.)).xyz),0.),5.));`;
  const LEAFY = /^(pin|cyp|sml|jac|sh)[A-D]$/, isLeaf = m => LEAFY.test(m) || ['grass', 'dry', 'fern', 'nettle'].includes(m), cut = m => LEAFY.test(m) || m === 'grass' || m === 'dry', lmat = {};
  // the average leaf colour in each plant's picture, so every plant can be brought to the colour it has in this place
  const MEAN = { cypA: [.0831, .0897, .0279], smlA: [.0762, .11, .0415], jacA: [.0631, .0712, .0271], pinA: [.0374, .0466, .021], pinB: [.0382, .0477, .0215], shA: [.1185, .1055, .0568], shB: [.1314, .1364, .0637], shC: [.1352, .1442, .0626], shD: [.0194, .0167, .0101] };
  const toned = (m, tint, tone) => { if (!MEAN[m]) return new THREE.Color(tint).multiplyScalar(BOOST[m] || 1); const t = new THREE.Color(tone || tint), a = MEAN[m], f = q => mix(1, q, .9) * 1.5, w = tod.warm ? [.8, 1, 1.06] : [1, 1, 1]; return new THREE.Color(f(t.r / a[0]) * w[0], f(t.g / a[1]), f(t.b / a[2]) * w[2]); };   // low warm sun turns olive leaves orange, so they start out greener
  const scanMat = async (m, tint, tone) => lmat[m + tint + tone] ||= leaves(m).then(t => isLeaf(m) ? leafMat(t.map, { alphaTest: LEAFY.test(m) ? .34 : cut(m) ? .22 : 0, color: toned(m, tint, tone), alphaToCoverage: Q.msaa > 0 && cut(m), still: !cut(m) }) : std({ map: t.map, roughness: .95, vertexColors: true }));
  const species = async (name, files, sc0, { sy: sy0 = sc0, tint = '#fff', tone, far = true, near = Q.treeNear, d1 = 3000, bg = '#3c4a22', only, cap = 200 } = {}) => {
    VAR[name] = files.length; for (const [i, e] of files.entries()) {   // a file name, or [file, size, height, shift x, shift z, colour]
      const A = Array.isArray(e), [f, sc = sc0, sy = A ? sc : sy0, ox = 0, oz = 0, tn = tone] = A ? e : [e];
      const fit = g => g.translate(ox, 0, oz).scale(sc, sy, sc), P = await model(f), parts = []; for (const [m, g] of P) parts.push([fit(g), await scanMat(m, tint, tn)]);
      let im = null; if (far) { const X = []; let h = 0, w = 0;
        for (const [m, g] of P) { X.push([g, (await leaves(m)).map, cut(m), isLeaf(m) ? toned(m, tint, tn) : '#fff']); const p = g.attributes.position; for (let k = 0; k < p.count; k++) { h = Math.max(h, p.getY(k)); w = Math.max(w, Math.abs(p.getX(k)), Math.abs(p.getZ(k))); } }
        im = [imp8(photograph(renderer, X, h * 1.01, w * 2.04, bg), glow, camU, only ? 0 : near)]; }
      kinds[name + i] = only ? { near: im, d1, cast: false, warm: 1 } : { near: parts, far: im, farCast: Q.shadow > 1024, d0: 0, d1, dyn: far ? near : d1, cap: far ? cap : 700, warm: 1 };
    } };
  const BOOST = { grass: 1.5, dry: 1.1, fern: 1.7, nettle: 1.3 };
  const OAK = (s, h, c) => ['cypA', s, h, -.08, -.9, c], ASH = (s, h, c) => ['smlA', s, h, -.16, -.77, c], BIG = (s, h, c) => ['jacA', s, h, .7, .36, c];
  if (want.has('pine')) await species('pine', [['pinA', 1.9], ['pinB', 2.0]], 1.9, { tone: { california: '#46542e', uk: '#3f5230' }[LK] || '#42552f', bg: '#2c3820' });
  if (want.has('oak')) await species('oak', LK === 'california' ? [OAK(2.9, 2.7, '#56602f'), OAK(2.3, 2.5, '#4c5a30'), ASH(2.0, 1.9, '#66703c')] : [OAK(3.1, 3.2, '#557030'), ASH(2.5, 2.4, '#607a3a'), BIG(.62, .66, '#4b6830')], 3);
  if (want.has('teak')) await species('teak', [BIG(.72, .80, '#50782c'), ASH(2.9, 2.7, '#5f8634'), BIG(.5, .66, '#446c2a')], 1);
  if (want.has('acacia')) await species('acacia', [OAK(2.0, 1.5, '#8a8a4c')], 2); if (want.has('street')) await species('street', [ASH(1.9, 1.9, '#6f8e3a'), BIG(.36, .42, '#64843a')], 2);
  const SHRUB = { california: [['shB', 1.1, 1, 0, 0, '#6c7040'], ['shC', 1.3, 1.2, 0, 0, '#7c7c4a'], ['shD', 2.6, 2.3, 0, 0, '#7a7a52']], uk: [['shB', 1, .9, 0, 0, '#5c7632'], ['shD', 2.2, 1.6, 0, 0, '#6a5240'], ['shC', 1.2, 1.1, 0, 0, '#6b7c34']], arizona: [['shD', 1.9, 1.6, 0, 0, '#8d8f66'], ['shC', .9, .7, 0, 0, '#93905c'], ['shD', 1.3, 1.3, 0, 0, '#a09668']], kutch: [['shC', 1.1, .9, 0, 0, '#8c8c52'], ['shD', 2, 1.6, 0, 0, '#8a8658']], saputara: [['shB', 1.2, 1.1, 0, 0, '#557e30'], ['shC', 1.5, 1.4, 0, 0, '#608c36'], ['shA', 1.2, 1.1, 0, 0, '#6a9240']], dolomiti: [['shC', 1.1, .9, 0, 0, '#5a7434'], ['shD', 2.2, 1.6, 0, 0, '#4a5e30'], ['shB', .9, .7, 0, 0, '#64793a']] }[LK];
  if (want.has('bush')) await species('bush', SHRUB, 1, { near: Math.min(45, Q.treeNear), d1: Q.bush * 1.5, bg: '#4a5030' });
  if (want.has('palm')) plant('palm', Q.treeNear + 30, 3000);
  if (!T.city) { if (!land) { await species('tuft', ['dry'], 1.15, { sy: 1.1, tint: '#e8d6a0', only: 1, d1: Q.grassD, bg: '#9a8a5a' }); await species('patch', ['dry'], 1, { tint: '#e8d6a0', far: false, d1: Math.min(34, Q.grassD * .4) }); } if (['uk', 'saputara', 'dolomiti'].includes(LK)) { await species('fern', ['fern0', 'fern1', 'fern2', 'fern3'], 1.25, { far: false, d1: 40, tint: '#d8f0a0' }); await species('nettle', ['nettle0', 'nettle1', 'nettle2', 'nettle3'], 1.2, { far: false, d1: 34 }); } }
  const vname = n => n === 'rocks' ? 'rk' + (R() * 2 | 0) : VAR[n] ? n + (R() * VAR[n] | 0) : n;
  const ok = (x, z, gap) => { const d = roadDist(x, z); if (d < track.limL + gap && d < 200) return false; const y = ground(x, z); return y > (T.sea ?? -99) + (T.flat ? .35 : 1.6); };
  const slopeAt = (x, z) => Math.hypot(ground(x + 3, z) - ground(x - 3, z), ground(x, z + 3) - ground(x, z - 3)) / 6, pt = {};
  for (const [name, cnt] of T.trees || []) {
    const N = cnt * (name === 'bush' ? Q.grass * .8 + .2 : T.speed || name === 'rocks' ? 1 : Q.lite ? 1.1 : { uk: 2.2, california: 1.7, saputara: 1.7, dolomiti: 1.5 }[LK] || 1) | 0, big = !['bush', 'rocks', 'cactus'].includes(name);
    for (let i = 0, k = 0; k < N && i < N * (land ? 14 : 6); i++) {
      let x, z; const close = R() < (big ? .5 : .8);
      if (close) { const s = R() * length, side = R() < .5 ? 1 : -1, l = (side > 0 ? track.limL : track.limR) + (big ? 3.5 : 1.4) + R() ** 2 * (big ? 130 : 70); track.point(s, side * l, pt); x = pt.x; z = pt.z; } else { x = (R() * 2 - 1) * (HALF - 20); z = (R() * 2 - 1) * (HALF - 20); }
      if (!ok(x, z, big ? 3.2 : 1.1) || slopeAt(x, z) > (big ? ['dolomiti', 'saputara'].includes(LK) ? 1.25 : .95 : 1.4)) continue;
      const dn = fbm(x * .008 + cnt, z * .008, 3); if (land && big && name !== 'joshua') { const w = land.wood(x, z); if (R() > w * 1.25 && R() > (close ? .035 : .004) * (dn > .5 ? 2 : .5)) continue; } else if (dn < (big ? (LK === 'uk' ? .52 : ['dolomiti', 'saputara'].includes(LK) ? .30 : .40) : .34) + R() * .12) continue; k++;
      const sc = big ? .65 + R() * .7 : name === 'rocks' ? .3 + R() ** 3 * 2.6 : .5 + R() * .9; if (big) opt[k + name] = [x, z, sc]; put(vname(name), x, ground(x, z) - (name === 'rocks' ? sc * .25 : .1), z, R() * 6.28, sc, .78 + R() * .42, sc * (.88 + R() * .28), big ? [(R() - .5) * .07, (R() - .5) * .07] : null);
    }
  }
  if (!T.city && !T.salt) { // scrub: thousands of low bushes spread over the hills, thick in the hollows and thin on the ridges
    const M = { california: 12000, uk: 8000, arizona: 13000, saputara: 17000, dolomiti: 8000 }[LK] * (Q.lite ? .35 : Math.min(1, Q.grass)) | 0; await species('scrub', SHRUB, 1, { near: Math.min(32, Q.treeNear), d1: Q.lite ? 420 : 950 * Q.dist, bg: '#4a5030' });
    for (let i = 0, k = 0; k < M && i < M * 5; i++) { let x, z; if (R() < .6) { const s = R() * length, side = R() < .5 ? 1 : -1; track.point(s, side * (track.limL + 9 + R() ** 1.5 * 190), pt); x = pt.x; z = pt.z; } else { x = (R() * 2 - 1) * (HALF - 20); z = (R() * 2 - 1) * (HALF - 20); }
      if (!ok(x, z, 6) || slopeAt(x, z) > 1.7) continue; const low = (ground(x + 14, z) + ground(x - 14, z) + ground(x, z + 14) + ground(x, z - 14)) / 4 - ground(x, z); if (fbm(x * .014 + 3, z * .014, 3) + low * .07 < .34 + R() * .16) continue; k++;
      const sc = (.8 + R() ** 2 * 2.2) * { uk: .8, arizona: .62, dolomiti: .8 }[LK] || .8 + R() ** 2 * 2.2; put(vname('scrub'), x, ground(x, z) - .12, z, R() * 6.28, sc, .62 + R() * .5, sc * (.75 + R() * .5)); } }
  // a field of grass that travels with the camera: tens of thousands of clumps placed by the graphics card,
  // standing on the real ground, in its photographed colour, thick in the meadows and gone on rock, road and sand
  async function meadow() {
    const gt = grassMap(['california', 'arizona'].includes(LK)), hd = new Float32Array(GN * GN * 2); for (let i = 0; i < GN * GN; i++) { hd[i * 2] = hgt[i]; hd[i * 2 + 1] = dist[i]; }
    const tH = new THREE.DataTexture(hd, GN, GN, THREE.RGFormat, THREE.FloatType); tH.needsUpdate = true;
    const O = { california: { d: .95, bare: .6, tall: .46, w: .62 }, uk: { d: 1, bare: .6, tall: .40, w: .62 }, arizona: { d: .10, bare: .10, tall: .40, w: .5, dk: .9 }, saputara: { d: 1, bare: .7, tall: .54, w: .66 }, dolomiti: { d: 1, bare: .2, tall: .34, w: .58 } }[LK];
    const edge0 = { uk: 1.1, dolomiti: .2, saputara: .7, california: -1.6, arizona: -2.5 }[LK], Lm = `${track.limL.toFixed(2)}`;
    for (const [S, N, big, near0] of [[58, 21000, 1, 0], [168, 25000, 1.7, 20]]) { const c = Math.round(N * Math.min(1.4, Q.grass)), g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1).translate(0, .5, 0), a = new Float32Array(c * 4); for (let i = 0; i < c; i++) a.set([R() * S, R() * S, R(), R()], i * 4);
      g.setIndex(q.index); g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv); g.setAttribute('normal', q.attributes.normal); g.setAttribute('aG', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = c;
      const m = patch(std({ roughness: .86, side: THREE.DoubleSide, alphaTest: .34 }), 'meadow' + T.id + S, s => { Object.assign(s.uniforms, { gH: { value: tH }, gP: { value: land.pa }, gT: { value: gt }, wT: wU });
        rep(s, 'vertexShader', '#include <common>', `#include <common>
          attribute vec4 aG;uniform sampler2D gH,gP;uniform float wT;varying vec3 vGC;varying vec3 vGU;vec3 gNor;
          float gh(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float gn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),f.x),f.y);}`);
        rep(s, 'vertexShader', '#include <beginnormal_vertex>', `
          const float GS=${S.toFixed(1)};vec2 fw=-vec2(viewMatrix[0][2],viewMatrix[2][2]);fw/=max(length(fw),.001);vec2 gc=cameraPosition.xz+fw*GS*.37,gp=aG.xy+GS*floor((gc-aG.xy)/GS+.5);
          vec2 gq=(gp+${HALF.toFixed(1)})/${CELL.toFixed(1)},gf=fract(gq);ivec2 gi=ivec2(gq);bool gin=gq.x>1.&&gq.y>1.&&gq.x<${(GN - 2).toFixed(1)}&&gq.y<${(GN - 2).toFixed(1)};float gsz=0.;vec3 gb=vec3(0.,-999.,0.);gNor=vec3(0.,1.,0.);vGC=vec3(0.);
          if(gin){vec2 a=texelFetch(gH,gi,0).rg,b=texelFetch(gH,gi+ivec2(1,0),0).rg,c=texelFetch(gH,gi+ivec2(0,1),0).rg,d=texelFetch(gH,gi+ivec2(1,1),0).rg,y=gf.x+gf.y<1.?a+(b-a)*gf.x+(c-a)*gf.y:d+(c-d)*(1.-gf.x)+(b-d)*(1.-gf.y);
            gNor=normalize(vec3((a.x-b.x+c.x-d.x)*.5,${CELL.toFixed(1)},(a.x-c.x+b.x-d.x)*.5));vec3 pc=textureLod(gP,gp/4096.+.5,.6).rgb*${LG.gain.toFixed(2)};float pl=dot(pc,vec3(.25,.6,.15)),vg=smoothstep(-.04,.12,(pc.g-max(pc.r,pc.b)*.97)/(pl+.01)),n1=gn(gp*.21),n2=gn(gp*.047+9.),e=y.y-${Lm}-(${edge0.toFixed(2)})-(n1-.5)*${LK === 'uk' || LK === 'saputara' ? '.3' : '2.2'};
            float den=mix(${O.bare.toFixed(2)},${O.d.toFixed(2)},vg)*smoothstep(.0,1.4,e)*smoothstep(${LK === 'california' ? '1.35,.95' : '1.05,.70'},length(gNor.xz)/gNor.y)*smoothstep(.22,.42,n1*.6+n2*.6)*step(${((T.sea ?? -99) + .5).toFixed(1)},y.x);float far1=distance(gp,cameraPosition.xz),rim=max(abs(gp.x-gc.x),abs(gp.y-gc.y))/(GS*.5);
            if(aG.z<den){gsz=mix(.62,1.25,aG.w)*(.72+.62*n2)*smoothstep(1.,.80,rim)${near0 ? `*smoothstep(${near0.toFixed(1)},${(near0 + 9).toFixed(1)},far1)` : '*smoothstep(1.2,2.4,far1)'};gb=vec3(gp.x,y.x,gp.y);vGC=mix(pc,pl*${v3s(LG.dry)},clamp(${(O.dk ?? LG.dk).toFixed(2)}+(gh(aG.zw)-.5)*.5+(n1-.5)*.5,0.,1.)*${LK === 'saputara' ? '1.' : 'vg'})*(.74+.52*gh(aG.wz+3.))*(.82+.36*n2);}}
          vec3 objectNormal=gNor;`);
        rep(s, 'vertexShader', '#include <begin_vertex>', `float gk=floor(aG.w*7.99);vGU=vec3((vec2(fract(aG.z*97.)>.5?uv.x:1.-uv.x,uv.y)*vec2(.96,.985)+vec2(.02,.0)+vec2(mod(gk,4.),floor(gk/4.)))/vec2(4.,2.),uv.y);vec3 gr=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0]));float gw=sin(wT*1.9+gb.x*.35+gb.z*.22)*.05+sin(wT*3.7+gb.x*1.3)*.02;
          vec3 transformed=gb+(gr*position.x*${(O.w * big * 1.35).toFixed(3)}+vec3(gNor.x*.35+gw*${big.toFixed(1)},1.,gNor.z*.35)*position.y*${(O.tall * (big > 1 ? 1.22 : 1)).toFixed(3)})*gsz;transformed.y-=.03*step(.001,gsz);`);
        rep(s, 'fragmentShader', '#include <common>', '#include <common>\nvarying vec3 vGC,vGU;uniform sampler2D gT;');
        rep(s, 'fragmentShader', '#include <map_fragment>', `vec2 gx=dFdx(vGU.xy),gy=dFdy(vGU.xy);vec4 gt=textureGrad(gT,vGU.xy,gx,gy);{vec2 ts=vec2(textureSize(gT,0));gt.a*=1.+.30*max(0.,log2(max(length(gx*ts),length(gy*ts))));}diffuseColor.a=gt.a;diffuseColor.rgb=vGC*gt.rgb*2.0;`);
        rep(s, 'fragmentShader', '#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;');
        rep(s, 'fragmentShader', '#include <opaque_fragment>', glow + '\n#include <opaque_fragment>'); });
      const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.receiveShadow = true; o.castShadow = false; o.matrixAutoUpdate = false; o.userData.keep = 1; o.renderOrder = 2; noMirror(o); scene.add(o); }
  }
  if (!T.city) { // verge grass
    if (0) { const g = new Cards(); for (const a of [0, 1.05, 2.1]) { const d = v(Math.cos(a), 0, Math.sin(a)).multiplyScalar(.48); g.quad(v(0, .62, 0).sub(d), v(0, .62, 0).add(d), d.clone().setY(-.05), d.clone().negate().setY(-.05), () => v(0, 1, 0), q => q.y > .2 ? 1.1 : .55); }
    kinds.tuft = { near: [[g.geo(), leafMat(leafTex('grass', T.tuft), { alphaTest: .35 })]], d1: Q.grassD, cast: false, warm: 1 }; }
    if (land) await meadow();
    const N = land ? 0 : length * { california: 14, uk: 20, arizona: 2.6, kutch: 1, saputara: 18, dolomiti: 15 }[LK] * Q.grass | 0;
    for (let i = 0; i < N; i++) { const s = R() * length, side = R() < .5 ? 1 : -1, l = (side > 0 ? track.limL : track.limR) + (T.barrier === 'wall' || T.barrier === 'parapet' ? .8 : -1.0) + R() ** 1.7 * 22; track.point(s, side * l, pt); if (fbm(pt.x * .09, pt.z * .09, 2) < .38 && l > 9) continue; const y = ground(pt.x, pt.z); if (y < (T.sea ?? -99) + .5 || slopeAt(pt.x, pt.z) > (LK === 'dolomiti' ? .75 : .85)) continue; const k = .55 + R() ** 2 * .9, dr = fbm(pt.x * .05 + 9, pt.z * .05, 2); put('tuft0', pt.x, y - .03, pt.z, R() * 6.28, k * (1 + dr * .4), .62 + R() * .5, k * (.6 + dr * .7)); }
    // real blades right at the roadside, with ferns and weeds where it is damp
    for (let i = 0, M = length * (LK === 'arizona' || T.salt ? 1.2 : land ? 6 : 9) * Q.grass; i < M && (VAR.fern || VAR.patch); i++) { const s = R() * length, side = R() < .5 ? 1 : -1, l = (side > 0 ? track.limL : track.limR) + (T.barrier === 'wall' && (LK === 'uk' || side === outside) ? .8 : T.barrier === 'parapet' ? .9 : -.4) + R() ** 1.4 * 5; track.point(s, side * l, pt); const y = ground(pt.x, pt.z); if (y < (T.sea ?? -99) + .5 || slopeAt(pt.x, pt.z) > 1) continue; const q = R(); if (!VAR.patch && q > .34) continue; put(VAR.fern && q < .22 ? vname('fern') : VAR.fern && q < .34 ? vname('nettle') : 'patch0', pt.x, y - .03, pt.z, R() * 6.28, .8 + R() * .6, .75 + R() * .4); }
  }
  if (!T.city) for (let i = 0; i < length * (LK === 'uk' ? .5 : T.flat ? .7 : 1.6) * Q.grass; i++) { const s = R() * length, side = R() < .5 ? 1 : -1; track.point(s, side * ((side > 0 ? track.limL : track.limR) + .4 + R() ** 2 * 16), pt); const sc = .05 + R() ** 5 * .42; put('stone0', pt.x, ground(pt.x, pt.z) + sc * .1, pt.z, R() * 6.28, sc * 1.1, .75 + R() * .5, sc * .9, [R() - .5, R() - .5]); }
  // boulders, cactus
  const tintTo = (m, c, k) => patch(m, 'tint' + c + k, s => { rep(s, 'fragmentShader', '#include <common>', '#include <common>' + GL); rep(s, 'fragmentShader', '#include <map_fragment>', `vec3 tc=mix(avg(map),texture2D(map,vMapUv).rgb,.72);diffuseColor.rgb*=rc(tc,avg(map),${G3(c)},${k.toFixed(2)});`); });
  if (!T.city) { const tone = LK === 'arizona' ? '#9c6e52' : mid2(T.rock), K = async (f, sc, d1) => { const [[m, g]] = await model(f), t = await skin(m); return { near: [[g.scale(sc, sc, sc), tintTo(std({ map: t.map, normalMap: t.normal, roughness: .93, vertexColors: true }), tone, .8)]], d1 }; };
    kinds.rk0 = await K('boulder', 1.1, 420); kinds.rk1 = await K('slab', 1, 420); kinds.stone0 = await K('stone', 1.2, 110); kinds.stone0.cast = false; kinds.crag = await K('crag', 1, 900); kinds.face1 = await K('face1', 1.3, 700); kinds.face2 = await K('face2', 1.6, 700);
    // scanned outcrops set into every steep bank, turned to face downhill
    for (let i = 0; i < length / 2.8; i++) { const s = R() * length, side = R() < .5 ? 1 : -1, sc = .7 + R() ** 2 * 1.2, l = (side > 0 ? track.limL : track.limR) + 2.2 + sc * 1.2 + R() ** 1.6 * 34; track.point(s, side * l, pt); const x = pt.x, z = pt.z; if (roadDist(x, z) < track.limL + 2 + sc) continue; const gx = ground(x + 2.5, z) - ground(x - 2.5, z), gz = ground(x, z + 2.5) - ground(x, z - 2.5), sl = Math.hypot(gx, gz) / 5; if (sl < .62 || ground(x, z) < track.at(s).y + 1 || ground(x, z) < (T.sea ?? -99) + .5) continue; const q = R(); put(q < .45 ? 'crag' : q < .75 ? 'face1' : 'face2', x + gx / 5 / sl * sc * .5, ground(x, z) - sc * (1.0 + R() * .8), z + gz / 5 / sl * sc * .5, Math.atan2(-gx, -gz) + (R() - .5) * .5, sc, .82 + R() * .34, sc * (.9 + R() * .5)); }
    // tree shade on the ground, so woods sit into the land beyond the shadow map
    const sh = new Float32Array(GN * GN); for (const [x, z, sc] of Object.values(opt)) { const r = 5 * sc + 1, [i, j] = gIdx(x, z), e = Math.ceil(r / CELL); for (let b = Math.max(0, j - e); b <= Math.min(GN - 1, j + e + 1); b++) for (let a = Math.max(0, i - e); a <= Math.min(GN - 1, i + e + 1); a++) { const d = Math.hypot(a * CELL - HALF - x, b * CELL - HALF - z); sh[b * GN + a] = Math.min(1, sh[b * GN + a] + Math.max(0, 1 - d / (r * 1.5)) * .75); } }
    for (const [g, at] of patches) { const A = g.attributes.aS; for (let i = 0; i < at.length; i++) A.array[i] = sh[at[i]]; A.needsUpdate = true; } }
  if (!T.city) { // the light map: sunlit and shaded land, tree shadows, open sky
    const alb = new THREE.Color(T.grass[0]).lerp(new THREE.Color(T.dirt), .4), b = new THREE.Color(tod.sunColor).multiply(alb).multiplyScalar(tod.sunI * Math.sin(el) * (night ? .5 : .75)); { const top = Math.max(b.r, b.g, b.b), cap = 1.1; if (top > cap) b.multiplyScalar(cap / top); }
    bakeLight({ half: HALF, ground, far: land && land.shade(sun, 560).near, trees: Object.values(opt), sun, near: light.castShadow ? Q.shadowR : 1, bounceColor: new V3(b.r, b.g, b.b), cloud: night ? 0 : todId === 'day' ? .62 : .38, size: Q.lite ? 768 : 1024 }); }
  const rockM = gR && std({ map: gR.map, normalMap: gR.normal, roughness: .95 });
  if (rockM) { const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = v(p.getX(i), p.getY(i), p.getZ(i)), k = .62 + .75 * fbm(a.x * 1.4 + 5 + a.y, a.z * 1.4 + 9 - a.y * .7, 4); p.setXYZ(i, a.x * k * 1.2, a.y * k * .85, a.z * k); } g.computeVertexNormals();  const lo = new THREE.IcosahedronGeometry(1, 1), lp = lo.attributes.position; for (let i = 0; i < lp.count; i++) { const a = v(lp.getX(i), lp.getY(i), lp.getZ(i)), k = .7 + .6 * noise(a.x * 1.7 + 4, a.z * 1.7 + a.y + 6); lp.setXYZ(i, a.x * k, a.y * k * .8, a.z * k * 1.2); } lo.computeVertexNormals();  }
  if (want.has('cactus')) { const cc2 = canvas(256), cx2 = cc2.getContext('2d'); for (let i = 0; i < 16; i++) { const gr = cx2.createLinearGradient(i * 16, 0, i * 16 + 16, 0); gr.addColorStop(0, '#1c2414'); gr.addColorStop(.5, '#6d7a4c'); gr.addColorStop(1, '#1c2414'); cx2.fillStyle = gr; cx2.fillRect(i * 16, 0, 16, 256); cx2.fillStyle = '#cdbf92'; for (let j = 0; j < 22; j++) cx2.fillRect(i * 16 + 6, j * 12 + (i % 2) * 5, 4, 3); } const m = std({ map: ctex(cc2), roughness: .9 }), c = (x0, y0, x1, y1, r) => limb(v(x0, y0, 0), v(x1, y1, 0), r, r * .92, 12), cap = (x, y, r) => new THREE.SphereGeometry(r * .92, 12, 8).translate(x, y, 0), arm = (s, y, h) => [c(0, y, s * .75, y + .12, .15), cap(s * .75, y + .12, .17), c(s * .75, y + .1, s * .78, y + h, .16), cap(s * .78, y + h, .16)]; kinds.cactus = { near: [[mergeGeometries([c(0, -.3, 0, 4.6, .25), cap(0, 4.6, .25), ...arm(1, 1.9, 1.6), ...arm(-1, 2.5, 1.1)].map(g => g.toNonIndexed())), m]], d1: 600 }; }

  /* ---------- barriers ---------- */
  await tick(.66, 'Dressing the roadside');
  const galv = std({ color: '#a9adb0', roughness: .42, metalness: .85 }), wood = std({ color: '#6f5d4a', roughness: .95 }), conc = std({ map: concrete.map, normalMap: concrete.normal, roughness: .9 });
  const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const along = (step, fn, o = {}) => { const c = Math.round(length / step); for (let i = 0; i < c; i++) { const s = i * length / c; fn(s, track.at(s, o), i); } };
  const ribbon = (side, prof, mat, test = () => true, st = 3) => { for (let s = 0; s < length - 1; s += CHUNK) { let a = -1; for (let q = 0; q <= 10; q++) { const on = q < 10 && test(s + q * CHUNK / 10); if (on && a < 0) a = q; if (!on && a >= 0) { const m = mesh(strip(prof.map(([l, h, u]) => [side * l, h, u]), s + a * CHUNK / 10, s + q * CHUNK / 10, st), mat, true); m.matrixAutoUpdate = false; a = -1; } } } };
  kinds.post = { near: [[box(.09, 1.0, .14, 0, .25), galv]], d1: 160 }; kinds.wpost = { near: [[new THREE.CylinderGeometry(.06, .07, 1.5, 7).translate(0, .5, 0), wood]], d1: 190 };
  const ds2 = m => { m = m.clone(); m.side = THREE.DoubleSide; return m; };
  const wbeam = l => [[l, .42], [l - .07, .48], [l - .07, .54], [l, .60], [l - .07, .66], [l - .07, .72], [l, .78]], o1 = {};
  const coastAt = (s, side) => { track.point(s, side * 14, o1); return coast(o1.x, o1.z) > .35; };
  // where the land falls away beside the road, and where it rises in a bank
  const EN = Math.round(length / 6), edge = {}; if (land) for (const q of [1, -1]) { const L = q > 0 ? track.limL : track.limR, f = [], b = []; for (let i = 0; i < EN; i++) { const s = i * length / EN, y = track.at(s, o1).y, g = l => { track.point(s, q * (L + l), o1); return ground(o1.x, o1.z); }; f.push(y - g(10) > 2.2 || y - g(24) > 6.5); b.push(g(6) - y > 1.8); }
    const tidy = A => { const D = A.map((_, i) => { for (let k = -3; k <= 3; k++) if (A[(i + k + EN) % EN]) return true; return false; }); return D.map((_, i) => { for (let k = -2; k <= 2; k++) if (!D[(i + k + EN) % EN]) return false; return true; }); }; edge[q] = { drop: tidy(f), bank: tidy(b) }; }
  const falls = (s, side) => land ? edge[side].drop[Math.floor((s % length + length) % length / length * EN) % EN] : side === outside, rises = (s, side) => land ? edge[side].bank[Math.floor((s % length + length) % length / length * EN) % EN] : side !== outside;
  if (LK === 'california') {
    const drop = s => side => land ? falls(s, side) : side === outside && coastAt(s, side);
    for (const side of [1, -1]) { const L = side > 0 ? track.limL : track.limR; ribbon(side, wbeam(L + .1), ds2(galv), s => drop(s)(side)); along(3.8, (s, p) => { track.point(s, side * (L + .2), p); if (drop(s)(side)) put('post', p.x, p.y - .1, p.z, p.yaw); });
      for (const h of [.35, .65, .95]) ribbon(side, [[L + .6, h], [L + .6, h + .012]], ds2(galv), s => !drop(s)(side)); along(5, (s, p) => { if (!drop(s)(side)) { track.point(s, side * (L + .62), p); put('wpost', p.x, p.y - .15, p.z, 0, 1, .7 + R() * .5); } }); }
  } else if (T.barrier === 'fence') for (const side of [1, -1]) { for (const h of [.35, .65, .95]) ribbon(side, [[12.1, h], [12.1, h + .012]], ds2(galv)); along(5, (s, p) => { track.point(s, side * 12.1, p); put('wpost', p.x, p.y - .15, p.z, 0, 1, .7 + R() * .5); }); }
  else if (T.barrier === 'wall') { const st = walls, m = ds2(std({ map: st.map.clone(), normalMap: st.normal.clone(), roughness: .95, color: new THREE.Color(2.5, 2.7, 3.0) })); for (const t of [m.map, m.normalMap]) { t.repeat.set(.42, .42); t.rotation = Math.PI / 2; } m.color.set('#fff'); tintTo(m, LK === 'uk' ? '#7d7b72' : '#8c8375', .8); for (const side of [1, -1]) ribbon(side, [[5.75, -.3, 0], [5.82, 1.0, 1.4], [5.95, 1.12, 1.6], [6.15, 1.12, 1.8], [6.28, 1.0, 2], [6.35, -.4, 3.4]], m, s => LK !== 'dolomiti' || falls(s, side)); }
  else if (T.barrier === 'bollard') { const m = std({ color: '#ece9e0', roughness: .8 }), k = std({ color: '#1a1a1a', roughness: .8 }); kinds.bol = { near: [[box(.26, .75, .26, 0, .2), m], [box(.265, .16, .265, 0, .42), k]], d1: 260 }; for (const side of [1, -1]) along(6, (s, p) => { track.point(s, side * 7.6, p); put('bol', p.x, p.y - .05, p.z, p.yaw); }); }
  else if (T.barrier === 'parapet') { const c = canvas(256, 128), x = c.getContext('2d'); x.fillStyle = '#d7d1bd'; x.fillRect(0, 0, 256, 128); for (let i = 0; i < 4; i++) { x.fillStyle = i % 2 ? '#17171a' : '#e0a800'; x.fillRect(i * 64, 0, 64, 128); } for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(60,45,30,${Math.random() * .16})`; x.fillRect(Math.random() * 256, Math.random() * 128, 3 + Math.random() * 14, 2 + Math.random() * 22); } const m = std({ map: ctex(c), roughness: .85 }); kinds.par = { near: [[box(.36, .95, 2.9, 0, .28), m]], d1: 420 }; const st = walls, sm = ds2(std({ map: st.map, normalMap: st.normal, color: new THREE.Color(2.2, 2.1, 2.0), roughness: .95 })); for (const t of [sm.map = st.map.clone(), sm.normalMap = st.normal.clone()]) { t.repeat.set(.42, .42); t.rotation = Math.PI / 2; } sm.color.set('#fff'); tintTo(sm, '#7a6d60', .75); for (const side of [1, -1]) { along(3.9, (s, p) => { if (!falls(s, side)) return; track.point(s, side * 6.45, p); put('par', p.x, p.y - .1, p.z, p.yaw, 1, 1, 1, [-Math.atan(p.slope), 0]); }); ribbon(side, [[6.3, -.3, 0], [6.45, .9, 1.3], [6.9, .9, 1.8], [7.0, .2, 2.6]], sm, s => rises(s, side) && !falls(s, side)); } }

  if (night) {
    const eye = (c, i) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) }), o2 = {};
    kinds.stud = { near: [[box(.11, .03, .07, 0, .075), eye('#fff2cf', 2.6)]], d1: 95, cast: false }; kinds.ref = { near: [[box(.07, .13, .02, 0, .86), eye('#ffd9a0', 2.2)], [box(.09, 1.0, .05, 0, .42, .04), std({ color: '#e9e9e4', roughness: .7 })]], d1: 170, cast: false };
    along(T.city ? 12 : 9, s => { track.point(s, 0, o2); put('stud', o2.x, o2.y, o2.z, o2.yaw); for (const q of [1, -1]) { track.point(s, q * (W - (T.city ? 4 : .12)), o2); put('stud', o2.x, o2.y - .03, o2.z, o2.yaw); } });
    if (!T.city) along(27, s => { for (const q of [1, -1]) { track.point(s, q * ((q > 0 ? track.limL : track.limR) - .25), o2); put('ref', o2.x, o2.y - .1, o2.z, o2.yaw + Math.PI); } });
    if (['kutch', 'saputara', 'uk', 'dolomiti'].includes(LK)) { // village street lamps
      const lg = mergeGeometries([new THREE.CylinderGeometry(.05, .08, 6.6, 7).translate(0, 3.3, 0), box(1.5, .07, .07, .7, 6.6)].map(g => g.toNonIndexed())); kinds.vlamp = { near: [[lg, galv], [box(.5, .08, .2, 1.35, 6.53), eye('#ffcf8a', 14)]], d1: 900 };
      const pc = canvas(128), px = pc.getContext('2d'), gr = px.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,190,110,.5)'); gr.addColorStop(.5, 'rgba(255,165,80,.15)'); gr.addColorStop(1, 'rgba(255,160,80,0)'); px.fillStyle = gr; px.fillRect(0, 0, 128, 128); kinds.vpool = { near: [[new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: ctex(pc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 })]], d1: 500, cast: false };
      for (const f of [.07, .28, .46, .70, .86]) for (let i = 0; i < 6; i++) { const s = f * length + i * 24, q = i % 2 ? 1 : -1, l = (q > 0 ? track.limL : track.limR) + .7; track.point(s, q * l, o2); put('vlamp', o2.x, o2.y - .2, o2.z, o2.yaw + (q > 0 ? Math.PI : 0)); track.point(s, q * (l - 2.5), o2); put('vpool', o2.x, o2.y + .10, o2.z, o2.yaw, 1, 1, 1, [-Math.atan(o2.slope), 0]); } }
  }

  /* ---------- utility poles and wires ---------- */
  if (T.poles) {
    kinds.pole = { near: [[mergeGeometries([new THREE.CylinderGeometry(.12, .17, 10.5, 8).translate(0, 4.6, 0), box(2.5, .13, .11, 0, 9.2), box(1.7, .11, .1, 0, 8.4)].map(g => g.toNonIndexed())), wood]], d1: 900 };
    const side = LK === 'california' || LK === 'saputara' ? -outside : 1, pos = []; let prev = null;
    along(46, (s, p) => { const l = (side > 0 ? track.limL : track.limR) + 3.2; track.point(s, side * l, p); const y = ground(p.x, p.z) - .3; put('pole', p.x, y, p.z, p.yaw, 1, .8 + R() * .3);
      const cur = [[-1.15, 9.35], [0, 9.35], [1.15, 9.35], [-.75, 8.5], [.75, 8.5]].map(([a, h]) => v(p.x + Math.cos(p.yaw) * a, y + h, p.z - Math.sin(p.yaw) * a));
      if (prev) cur.forEach((b, i) => { const a = prev[i], q = t => v(mix(a.x, b.x, t), mix(a.y, b.y, t) - 1.1 * 4 * t * (1 - t), mix(a.z, b.z, t)); for (let t = 0; t < 8; t++) { const u = q(t / 8), w = q((t + 1) / 8); pos.push(u.x, u.y, u.z, w.x, w.y, w.z); } }); prev = cur; });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#15161a', transparent: true, opacity: .75 })));
  }

  /* ---------- signs ---------- */
  const panel = (w, h, px, fn, emis) => { const c = canvas(px, Math.round(px * h / w)), x = c.getContext('2d'); fn(x, c.width, c.height); const t = ctex(c, true, false); t.anisotropy = aniso; return std({ map: t, roughness: .55, emissive: '#fff', emissiveMap: t, emissiveIntensity: emis ?? (night ? .5 : .03) }); };
  const board = (s, lat, w, h, y, mat, legs = 2, face = -1) => { const g = new THREE.Group(), p = track.point(s, lat); const gy = T.city ? 0 : Math.max(ground(p.x, p.z), p.y - 4); const b = new THREE.Mesh(box(w, h, .08), [galv, galv, galv, galv, mat, galv]); b.position.y = y + h / 2; if (face < 0) b.rotation.y = Math.PI; g.add(b); for (let i = 0; i < legs; i++) { const l = new THREE.Mesh(box(.14, y + h + 4, .14, 0, (y + h - 4) / 2), legs > 2 ? wood : galv); l.position.set(legs === 1 ? 0 : mix(-w * .38, w * .38, i / (legs - 1)), 0, face < 0 ? .12 : -.12); g.add(l); } g.traverse(o => o.castShadow = o.isMesh); g.position.set(p.x, p.y + Math.min(0, 0), p.z); g.rotation.y = p.yaw; scene.add(g); return g; };
  const near1 = T.side === 'right' ? -1 : 1, text = (x, t, cx, y, f, max) => { x.font = f; x.fillText(t, cx, y, max); }, F = '"Nirmala UI","Arial Narrow",Arial';
  (T.signs || []).forEach((sg, i, A) => { for (const rep2 of [0, 1]) { const s = (i + .5 + rep2 * A.length) / (A.length * 2) * length + 30, L = near1 > 0 ? track.limL : track.limR, [k, a, b] = sg;
    if (k === 'green' || k === 'in') board(s, near1 * (L + 2.6), 4.4, 2.1, 2.3, panel(4.4, 2.1, 1024, (x, w, h) => { x.fillStyle = k === 'in' ? '#0d5f3c' : '#0b5d3a'; x.fillRect(0, 0, w, h); x.strokeStyle = '#f2f4f0'; x.lineWidth = 12; x.beginPath(); x.roundRect(16, 16, w - 32, h - 32, 34); x.stroke(); x.fillStyle = '#f2f4f0'; x.textAlign = 'left'; text(x, a, 70, h * .42, `700 ${h * .24}px ${F}`, w - 140); text(x, b, 70, h * .78, `700 ${h * .24}px ${F}`, w - 140); }));
    if (k === 'uk' || k === 'it') board(s, near1 * (L + 2.3), 3.2, 1.5, 1.5, panel(3.2, 1.5, 1024, (x, w, h) => { x.fillStyle = k === 'it' ? '#123f8c' : '#0a5c36'; x.fillRect(0, 0, w, h); x.strokeStyle = '#fff'; x.lineWidth = 12; x.strokeRect(16, 16, w - 32, h - 32); x.fillStyle = '#fff'; x.textAlign = 'left'; text(x, a, 64, h * (b ? .42 : .6), `600 ${h * .24}px Arial`, w - 120); x.fillStyle = k === 'it' ? '#fff' : '#ffd400'; text(x, b, 64, h * .80, `600 ${h * .22}px Arial`, w - 120); }));
    if (k === 'route') board(s, near1 * (L + 1.6), .85, .95, 1.8, panel(.85, .95, 256, (x, w, h) => { x.fillStyle = '#f5f5f0'; x.fillRect(0, 0, w, h); x.strokeStyle = '#111'; x.lineWidth = 12; x.strokeRect(8, 8, w - 16, h - 16); x.fillStyle = '#111'; x.textAlign = 'center'; text(x, 'ROUTE', w / 2, h * .30, '700 46px Arial', w); text(x, a, w / 2, h * .80, '800 140px "Arial Narrow",Arial', w); }), 1);
    if (k === 'ad') { const P = [['#f4e7c5', '#b3391f', '#1d3b4a'], ['#12343b', '#e1b382', '#fff'], ['#c8452c', '#fff3d6', '#ffd27a']][i % 3]; board(s, near1 * (L + 9), 10, 4.4, 4.2, panel(10, 4.4, 1024, (x, w, h) => { x.fillStyle = P[0]; x.fillRect(0, 0, w, h); x.fillStyle = P[2]; x.globalAlpha = .9; x.beginPath(); x.arc(w * .86, h * .5, h * .33, 0, 7); x.fill(); x.globalAlpha = 1; x.fillStyle = P[1]; x.textAlign = 'left'; text(x, a, 50, h * .52, `800 ${h * .30}px "Arial Narrow",Arial`, w * .72); x.fillStyle = P[2]; text(x, b, 54, h * .78, `600 ${h * .13}px ${F}`, w * .66); }), 4); } } });
  if (T.straight) { // how far you have come, and where to lift
    const tab = (t, u, bg, fg) => panel(2.6, 1.9, 512, (x, w, h) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.strokeStyle = fg; x.lineWidth = 12; x.strokeRect(14, 14, w - 28, h - 28); x.fillStyle = fg; x.textAlign = 'center'; text(x, t, w / 2, h * .60, `800 ${h * .50}px ${F}`, w - 70); text(x, u, w / 2, h * .86, `700 ${h * .20}px ${F}`, w - 70); });
    const km = [1, 2, 3, 4].map(k => tab(k, 'KM', '#0b4f8a', '#fff')), stop = [600, 400, 200].map(d => tab(d, 'BRAKE', '#f2b705', '#111'));
    for (const o of [0, T.straight + Math.PI * T.R - 100]) { const end = (o ? T.straight : T.straight - 100); for (const q of [1, -1]) { km.forEach((m, i) => board(o + (i + 1) * 1000, q * (track.limL + 2.4), 2.6, 1.9, 1.7, m)); [600, 400, 200].forEach((d, i) => board(o + end - d, q * (track.limL + 2.4), 2.6, 1.9, 1.7, stop[i])); } }
  }
  // chevrons on tight bends
  if (!T.city) { const cm = panel(.9, .9, 256, (x, w, h) => { const [a, b] = T.side === 'right' ? ['#f2b705', '#111'] : ['#111', '#f5f5f2']; x.fillStyle = a; x.fillRect(0, 0, w, h); x.strokeStyle = b; x.lineWidth = 46; x.beginPath(); x.moveTo(80, 30); x.lineTo(176, h / 2); x.lineTo(80, h - 30); x.stroke(); }), cg = [box(.9, .9, .05, 0, 1.45), cm]; kinds.chev = { near: [cg, [box(.07, 1.6, .07, 0, .5, .07), galv]], d1: 320 }; let last = -99; along(2, (s, p) => { if (Math.abs(p.k) > 1 / 95 && s - last > 13) { last = s; const side = -Math.sign(p.k), l = side > 0 ? track.limL : track.limR; track.point(s, side * (l + .9), p); put('chev', p.x, p.y, p.z, p.yaw + Math.PI + side * .25, 1, 1, 1, p.k > 0 ? null : [0, Math.PI * 0]); } }); }

  /* ---------- start line: festival arch, flags and crowd-control ---------- */
  { const g = new THREE.Group(), p = track.at(0), c1 = '#e8318a', c2 = '#ff8a1e', hw = (T.city ? 9.6 : Math.max(track.limL, track.limR) + .9);
    const bm = panel(hw * 2, 1.7, 2048, (x, w, h) => { const gr = x.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, c1); gr.addColorStop(1, c2); x.fillStyle = gr; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.textAlign = 'center'; text(x, 'APEX FESTIVAL', w / 2, h * .74, `800 italic ${h * .68}px "Arial Narrow",Arial`, w * .8); for (let i = 0; i < 6; i++) { x.beginPath(); x.moveTo(40 + i * 46, h * .8); x.lineTo(70 + i * 46, h * .2); x.lineTo(92 + i * 46, h * .2); x.lineTo(62 + i * 46, h * .8); x.fill(); x.beginPath(); x.moveTo(w - 310 + i * 46, h * .8); x.lineTo(w - 280 + i * 46, h * .2); x.lineTo(w - 258 + i * 46, h * .2); x.lineTo(w - 288 + i * 46, h * .8); x.fill(); } }, night ? .9 : .12), tr = std({ color: '#202328', roughness: .5, metalness: .6 });
    const b = new THREE.Mesh(box(hw * 2, 1.7, .5, 0, 6.3), [tr, tr, tr, tr, bm, bm]); g.add(b); for (const s of [1, -1]) for (const q of [.22, -.22]) g.add(new THREE.Mesh(box(.12, 8.5, .12, s * (hw - .25) + q, 2.9, q), tr)); for (const s of [1, -1]) for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(box(.5, .05, .5, s * (hw - .25), i * .9 - .5), tr); g.add(m); }
    g.position.set(p.x, p.y, p.z); g.rotation.y = p.yaw; g.traverse(o => o.castShadow = true); scene.add(g);
    const chk = canvas(512, 64), x = chk.getContext('2d'); for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#0c0c0c' : '#e9e9e6'; x.fillRect(i * 16, j * 16, 16, 16); } const line = new THREE.Mesh(strip([[-W, .012, 1], [0, .072, .5], [W, .012, 0]], 0, 1.6, .8), std({ map: ctex(chk), roughness: .8, polygonOffset: true, polygonOffsetFactor: -2 })); line.geometry.attributes.uv.array.forEach((_, i, a) => { if (i % 2) a[i] = i / 2 / 3 | 0 ? (i / 2 | 0) / 3 / 2 : 0; }); line.receiveShadow = true; scene.add(line);
    const fg = new THREE.PlaneGeometry(.8, 2.8, 6, 1).translate(.42, 3.4, 0), fU = wU; [c1, c2, '#22b8cf', '#ffd43b'].forEach((col, i) => { const m = patch(std({ color: col, side: 2, roughness: .7 }), 'flag', s => { s.uniforms.wT = fU; rep(s, 'vertexShader', '#include <common>', '#include <common>\nuniform float wT;'); rep(s, 'vertexShader', '#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z+=sin(position.x*5.+wT*6.+instanceMatrix[3].x)*.12*position.x;'); }); kinds['flag' + i] = { near: [[fg, m], [new THREE.CylinderGeometry(.025, .03, 5, 6).translate(0, 2.4, 0), galv]], d1: 420 }; });
    if (!T.city) for (let i = 0; i < 26; i++) for (const s of [1, -1]) { track.point(-52 + i * 5, s * ((s > 0 ? track.limL : track.limR) + 1.5), p); put('flag' + i % 4, p.x, Math.max(ground(p.x, p.z), p.y - 1) - .05, p.z, p.yaw + .4 * s); } }

  if (T.city) await city(); else landmarks();
  await tick(.88, 'Switching on the lights');
  flush(kinds); bake(scene);

  /* ---------- landmarks ---------- */
  function lathe(pts, seg = 24) { return new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), seg); }
  function house(x, z, ry, w, d, h, wall, roof, pitch = .8) { const g = new THREE.Group(), y = ground(x, z) - .4, b = new THREE.Mesh(box(w, h + .6, d, 0, h / 2), wall); const s = new THREE.Shape(); s.moveTo(-d / 2 - .35, 0); s.lineTo(0, d / 2 * pitch); s.lineTo(d / 2 + .35, 0); const r = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: w + .5, bevelEnabled: false }).translate(0, 0, -w / 2 - .25).rotateY(Math.PI / 2), roof); r.position.y = h + .25; g.add(b, r);
    const win = std({ color: '#10161b', roughness: .06, emissive: '#ffcf86', emissiveIntensity: night ? 1.6 : .04 }), fr = std({ color: '#ece8dd', roughness: .7 }); for (const q of [1, -1]) for (let i = 0; i < Math.floor(w / 2.6); i++) { const X = -w / 2 + 1.5 + i * 2.6; g.add(new THREE.Mesh(box(1.12, 1.22, .06, X, h * .58, q * (d / 2 + .01)), fr), new THREE.Mesh(box(.94, 1.04, .08, X, h * .58, q * (d / 2 + .02)), win)); } const ch = new THREE.Mesh(box(.8, 1.7, .6, w / 2 - .7, h + d * .4), wall); if (pitch > .6) g.add(ch); g.position.set(x, y, z); g.rotation.y = ry; g.traverse(o => { o.castShadow = o.receiveShadow = true; }); scene.add(g); return g; }
  function landmarks() {
    const level = (x, z) => { let a = 1e9, b = -1e9; for (const [i, j] of [[-8, -6], [8, -6], [-8, 6], [8, 6], [0, 0]]) { const y = ground(x + i, z + j); a = Math.min(a, y); b = Math.max(b, y); } return b - a; };
    const spot = (s, lat, gap = 6) => { for (let k = 0; k < 90; k++) { const p = track.point(s + k * 17, lat * (1 + (k % 5) * .35)); if (roadDist(p.x, p.z) > track.limL + gap && (land ? level(p.x, p.z) < 2.2 : slopeAt(p.x, p.z) < .45) && ground(p.x, p.z) > (T.sea ?? -99) + 2.2) { p.g = ground(p.x, p.z); return p; } } return null; };
    const plaster = c => std({ map: concrete.map, normalMap: concrete.normal, color: c, roughness: .9 }), tiles = c => { const k = canvas(128), x = k.getContext('2d'); for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const q = .75 + Math.random() * .4; x.fillStyle = `rgb(${150 * q},${150 * q},${150 * q})`; x.fillRect(i * 16 + (j % 2) * 8 - 8, j * 16, 15, 15); } const t = ctex(k); t.repeat.set(.5, .5); return std({ map: t, color: c, roughness: .9 }); };
    if (LK === 'dolomiti') { const wh = plaster('#efe9dc'), wd = std({ map: barkT.map, color: '#8a5a36', roughness: .9 }), rf = tiles('#6a5348');
      for (let i = 0; i < 13; i++) { const p = spot(i / 13 * length + 40, (i % 3 ? -outside : outside) * (20 + R() * 22)); if (!p) continue; const w = 10 + R() * 4, g = house(p.x, p.z, p.yaw + Math.PI / 2 + (R() - .5) * .5, w, 8.4, 5.4, wh, rf, .52); const up = new THREE.Mesh(box(w + .12, 2.3, 8.52, 0, 4.55), wd), bal = new THREE.Mesh(box(w + .4, .85, .1, 0, 3.6, 5.2), wd), fl = new THREE.Mesh(box(w + .4, .12, 1.1, 0, 3.2, 4.7), wd); for (const m of [up, bal, fl]) { m.castShadow = m.receiveShadow = true; g.add(m); } }
      const c = spot(length * .42, -outside * 30); if (c) { const g = new THREE.Group(); g.add(new THREE.Mesh(box(3.6, 17, 3.6, 0, 7.5), wh), new THREE.Mesh(new THREE.ConeGeometry(2.9, 9, 4).rotateY(Math.PI / 4).translate(0, 20.4, 0), rf)); g.position.set(c.x, c.g, c.z); g.rotation.y = c.yaw; g.traverse(o => o.castShadow = o.receiveShadow = true); scene.add(g); house(c.x + Math.sin(c.yaw) * 8, c.z + Math.cos(c.yaw) * 8, c.yaw + Math.PI / 2, 12, 7, 5.5, wh, rf, 1.1); } }
    if (LK === 'uk') { const st = walls, w = tintTo(std({ map: st.map, normalMap: st.normal }), '#8f8c82', .8), wh = plaster('#f4f1e8'), rf = tiles('#7d858c'); for (let i = 0; i < 11; i++) { const p = spot(i / 11 * length, (i % 2 ? 1 : -1) * (19 + R() * 16)); if (p) house(p.x, p.z, p.yaw + Math.PI / 2 + (R() - .5) * .3, 8 + R() * 5, 5.6, 3.4, i % 3 ? wh : w, rf, 1); }
      const sm = std({ color: '#e7e2d4', roughness: 1 }), bk = std({ color: '#1c1b1a', roughness: 1 }); kinds.sheep = { near: [[mergeGeometries([new THREE.SphereGeometry(.42, 10, 8).scale(1, .85, 1.5).translate(0, .75, 0)]), sm], [mergeGeometries([new THREE.SphereGeometry(.16, 8, 6).scale(.8, 1, 1.4).translate(0, .95, .72), ...[[.2, .35], [-.2, .35], [.2, -.35], [-.2, -.35]].map(([a, b]) => new THREE.CylinderGeometry(.04, .04, .5, 5).translate(a, .25, b))].map(g => g.toNonIndexed())), bk]], d1: 400 };
      for (let i = 0; i < 130; i++) { const p = track.point(Math.floor(R() * 12) / 12 * length + R() * 60, (R() < .5 ? 1 : -1) * (30 + R() * 70)); if (ok(p.x, p.z, 22) && slopeAt(p.x, p.z) < .45) put('sheep', p.x, ground(p.x, p.z), p.z, R() * 6.28, .85 + R() * .3); } }
    if (LK === 'california') { const wd = plaster('#d8cdb8'), wd2 = plaster('#9db0b3'), rf = tiles('#5d5148'); for (let i = 0; i < 9; i++) { const p = spot(i / 9 * length + 60, -outside * (22 + R() * 14)); if (p) house(p.x, p.z, p.yaw + Math.PI / 2, 11 + R() * 5, 7, 4.4, i % 2 ? wd : wd2, rf, .5); }
      let best = null; for (let i = 0; i < 90; i++) { const s = i / 90 * length; if (coastAt(s, outside)) { const p = track.point(s, outside * 24); if (!best || p.g > best.g) best = { ...p, g: ground(p.x, p.z) }; } } if (best) { const g = new THREE.Group(), w = plaster('#f5f3ec'), r = std({ color: '#a8261d', roughness: .5 }); g.add(new THREE.Mesh(lathe([[0, 0], [3, 0], [3, 8], [2.1, 24], [2.9, 24.2], [2.9, 24.8], [0, 24.8]]), w), new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 3, 16).translate(0, 26.2, 0), std({ color: '#222', emissive: '#ffe7ad', emissiveIntensity: night ? 8 : 1 })), new THREE.Mesh(new THREE.ConeGeometry(2.1, 2, 16).translate(0, 28.7, 0), r)); g.position.set(best.x, best.g - 6, best.z); g.traverse(o => o.castShadow = true); scene.add(g); } }
    if (LK === 'arizona') { const p = spot(140, near1 * 34, 14) || track.point(140, near1 * 34), g = new THREE.Group(), w = plaster('#e8dcc4'), r = std({ color: '#b8261c', roughness: .4 }), y = ground(p.x, p.z); g.add(new THREE.Mesh(box(16, 4.4, 9, 0, 2.2, 0), w), new THREE.Mesh(box(17, .7, 10, 0, 4.6, 0), r), new THREE.Mesh(box(11, .45, 8, 0, 5, -11), r)); for (const a of [-4, 4]) g.add(new THREE.Mesh(box(.25, 5, .25, a, 2.5, -13), galv), new THREE.Mesh(box(.8, 1.7, .5, a * .5, .85, -11), r)); g.add(new THREE.Mesh(box(13, 2.2, .1, 0, 1.9, -4.55), std({ color: '#12171b', roughness: .05, emissive: '#ffce86', emissiveIntensity: night ? 1.4 : .06 }))); g.position.set(p.x, y, p.z); g.rotation.y = p.yaw + (near1 > 0 ? Math.PI / 2 : -Math.PI / 2) + Math.PI; g.traverse(o => o.castShadow = o.receiveShadow = true); scene.add(g); }
    if (LK === 'kutch' || LK === 'saputara') {
      const sand = plaster('#e2b98a'), wh = plaster('#f3ece0'), th = std({ color: '#9a7a48', roughness: 1 }), gold = std({ color: '#d9a62e', metalness: .9, roughness: .3 }), safr = std({ color: '#f07a12', side: 2, roughness: .8 });
      const temple = (p, k) => { const g = new THREE.Group(), m = LK === 'kutch' ? sand : wh, sh = (h, r) => { const a = []; for (let i = 0; i <= 26; i++) { const t = i / 26; a.push([r * (1 - t ** 2.2 * .86) * (i % 2 ? 1 : .94), t * h]); } a.push([0, h]); return lathe(a, 8); }; g.add(new THREE.Mesh(box(22, 1.6, 15, 0, .5), m), new THREE.Mesh(box(20, .7, 13, 0, 1.6), m), new THREE.Mesh(box(6.4, 5, 6.4, -5, 4.3), m), new THREE.Mesh(sh(13, 4.4).translate(-5, 6.6, 0), m), new THREE.Mesh(lathe([[0, 0], [1.1, 0], [1.4, .5], [.6, .9], [.8, 1.4], [0, 2.2]], 14).translate(-5, 19.3, 0), gold), new THREE.Mesh(sh(5, 3.2).translate(3, 6, 0), m), new THREE.Mesh(box(8.4, .7, 8, 3, 5.8), m)); for (const a of [-.6, 2.2, 4.4, 6.8]) for (const b of [-3.5, 3.5]) g.add(new THREE.Mesh(lathe([[.45, 0], [.45, .4], [.28, .6], [.34, 2], [.28, 3.2], [.5, 3.7], [.5, 4]], 12).translate(a, 1.9, b), m)); const f = new THREE.Mesh(new THREE.ConeGeometry(.9, 2.4, 3).rotateZ(-Math.PI / 2).scale(1, 1, .04).translate(-3.8, 23.2, 0), safr); g.add(f, new THREE.Mesh(box(.07, 4, .07, -5, 22.4), galv)); g.position.set(p.x, p.g, p.z); g.rotation.y = p.yaw; g.scale.setScalar(k); g.traverse(o => o.castShadow = o.receiveShadow = true); scene.add(g); };
      for (const [f, l] of [[.12, 1], [.6, -1]]) { const p = LK === 'kutch' ? { ...track.point(f * length, l * 38), g: .9 } : spot(f * length, -outside * 30); if (p) { if (p.g === .9) p.g = Math.max(1, ground(p.x, p.z)); temple(p, 1); } }
      const hut = [[lathe([[2.6, -.5], [2.6, 2.5], [0, 2.5]], 20), sand], [lathe([[3.5, 2.2], [1.6, 3.9], [.25, 5.2], [0, 5.3]], 20), th], [box(1, 1.9, .2, 0, .95, 2.55), std({ color: '#2f5d7c' })], [new THREE.TorusGeometry(2.62, .1, 5, 24).rotateX(Math.PI / 2).translate(0, 1.5, 0), std({ color: '#fff4e0' })]]; kinds.hut = { near: hut, d1: 900 };
      for (let i = 0; i < (LK === 'kutch' ? 46 : 30); i++) { const s = [.07, .28, .46, .7, .86][i % 5] * length + R() * 70, p = track.point(s, (i % 2 ? 1 : -1) * (19 + R() * 26)); if (roadDist(p.x, p.z) > 14 && slopeAt(p.x, p.z) < .5) put('hut', p.x, Math.max(ground(p.x, p.z), (T.sea ?? -9) + .2), p.z, R() * 6.28, .8 + R() * .4, .85 + R() * .3); }
      if (LK === 'kutch') { const tw = std({ color: '#eef0f0', roughness: .4 }); const bl = []; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28, f = T.straight && track.point(i / 12 * length, outside * (420 + R() * 160)), x = f ? f.x : Math.cos(a) * 1500 + R() * 200, z = f ? f.z : Math.sin(a) * 1500; const t = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2, 80, 12).translate(0, 40, 0), tw); t.position.set(x, 0, z); scene.add(t); const b = new THREE.Group(); for (let k = 0; k < 3; k++) { const q = new THREE.Mesh(box(1.5, 38, .3, 0, 19), tw); q.rotation.z = k * 2.094; b.add(q); } b.position.set(x, 80, z); b.rotation.y = .6; b.userData.keep = 1; scene.add(b); bl.push(b); } updates.push(t => bl.forEach((b, i) => b.rotation.z = t * .9 + i)); }
    }
  }

  /* ---------- Manhattan ---------- */
  async function city() {
    await tick(.72, 'Building Manhattan');
    const KIND = ['brick', 'lime', 'glass', 'office', 'brown', 'white'], mat = {}, sectors = {}, shop = shops(night);
    for (const [i, k] of KIND.entries()) { const f = facade(k, 40 + i, false); mat[k] = roomMaterial(std({ map: f.map, roughnessMap: f.orm, metalnessMap: f.orm, roughness: 1, metalness: 1, emissive: '#fff', emissiveMap: f.glow, emissiveIntensity: night ? 1.5 : .5, envMapIntensity: k === 'glass' ? 1.6 : 1 }), k === 'glass' ? 'glass' : 'wall', night); }
    mat.shop = roomMaterial(std({ map: shop.map, emissive: '#fff', emissiveMap: shop.glow, emissiveIntensity: 1, roughness: .3 }), 'shop', night); mat.roof = std({ color: '#4a4845', roughness: .95 }); mat.trim = std({ map: concrete.map, color: '#b9ac96', roughness: .85 }); mat.walk = std({ map: concrete.map, normalMap: concrete.normal, color: '#a5a39e', roughness: .85 }); mat.dark = std({ color: '#3c2f26', roughness: .9 });
    const cube = (m, x, y, z, w, h, d, tu = 28.8, tv = 28, faces = 0b111111) => { const key = m + '|' + Math.floor(x / 520) + '|' + Math.floor(z / 520), S = sectors[key] ||= { m, p: [], n: [], u: [], i: [] }; const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h, r = k => Math.round(k / tu * 8) / 8 || .125;
      [[[x0, z1], [x1, z1], [0, 0, 1], r(w)], [[x1, z1], [x1, z0], [1, 0, 0], r(d)], [[x1, z0], [x0, z0], [0, 0, -1], r(w)], [[x0, z0], [x0, z1], [-1, 0, 0], r(d)]].forEach(([a, b, nn, u], q) => { const k = S.p.length / 3, o = ((x * 7 + z * 3) | 0) % 8 / 8; S.p.push(a[0], y, a[1], b[0], y, b[1], b[0], y1, b[1], a[0], y1, a[1]); for (let c = 0; c < 4; c++) S.n.push(...nn); const V = m === 'shop' ? [0, 1] : [y / tv, y1 / tv]; S.u.push(o, V[0], o + u, V[0], o + u, V[1], o, V[1]); S.i.push(k, k + 1, k + 2, k, k + 2, k + 3); });
      const R2 = ['walk', 'trim', 'roof', 'dark'].includes(m) ? S : sectors['roof|' + key.split('|').slice(1).join('|')] ||= { m: 'roof', p: [], n: [], u: [], i: [] }, k = R2.p.length / 3; R2.p.push(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0); R2.n.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0); R2.u.push(x0 / 4, z1 / 4, x1 / 4, z1 / 4, x1 / 4, z0 / 4, x0 / 4, z0 / 4); R2.i.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    const block = (bx, bz) => { const cx = bx * 110 + 55, cz = bz * 80 + 40; cube('walk', cx, -.1, cz, 89, .28, 59, 4, 4); const far = Math.hypot(bx, bz), mid = Math.max(0, 1 - far / 8);
      if (R() < .13) { const t = 120 + R() * 170 * (mid + .3), k = R() < .65 ? 'glass' : 'office'; cube('trim', cx, 0, cz, 78, 5.5, 48, 8, 8); cube(k, cx, 5.5, cz, 70, 20, 42); cube(k, cx, 25.5, cz, 44, t, 32); cube('roof', cx, 25.5 + t, cz, 20, 7, 16); return; }
      for (const row of [-1, 1]) { let x = cx - 39.5; while (x < cx + 39) { let w = 12 + R() * 15; if (cx + 39.5 - x - w < 10) w = cx + 39.5 - x; const d = 21 + R() * 2.5, z = cz + row * (24.5 - d / 2), k = KIND[R() * 6 | 0], fl = Math.round(4 + R() * 9 + (R() < .3 ? R() * 26 * (mid + .4) : 0)), h = fl * 3.5, X = x + w / 2;
        cube('shop', X, .15, z, w, 4.6, d, 38, 1); cube('trim', X, 4.7, z, w + .3, .5, d + .3, 4, 4); const steps = fl > 14 ? [[1, .55], [.78, .3], [.55, .15]] : [[1, 1]]; let y = 5.2; for (const [f, q] of steps) { const hh = Math.max(3.5, Math.round(fl * q) * 3.5); cube(k, X, y, z, w * f - .1, hh, d * f); y += hh; if (k !== 'glass') cube('trim', X, y, z, w * f + .5, .7, d * f + .5, 4, 4); y += .7; }
        if (k !== 'glass' && R() < .4) { const tx = X + (R() - .5) * w * .4; cube('dark', tx, y + 2, z, 2.7, 3.2, 2.7); for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) cube('dark', tx + a, y, z + b, .2, 2, .2); } else cube('roof', X, y, z, w * .35, 2.4, d * .3); x += w; } } };
    const E = 8; for (let a = -E; a < E; a++) for (let b = -E - 2; b < E + 2; b++) if (Math.hypot(a * 110, b * 80) < 900) block(a, b);
    // landmark spire on the skyline
    { const x = 55, z = -120; for (const [w, d, y, h] of [[60, 44, 0, 60], [46, 34, 60, 70], [36, 27, 130, 130], [26, 20, 260, 28], [14, 12, 288, 18]]) cube('lime', x, y, z, w, h, d); const sp = mesh(lathe([[5, 0], [4, 10], [2, 22], [.8, 26], [.3, 60], [0, 62]], 12), std({ color: '#b9bcc0', metalness: .8, roughness: .3, emissive: '#9ec5ff', emissiveIntensity: night ? .9 : 0 })); sp.position.set(x, 306, z); }
    for (const k in sectors) { const S = sectors[k], g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(S.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(S.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(S.u, 2)); g.setIndex(S.i); const m = mesh(g, mat[S.m], S.m !== 'walk'); m.matrixAutoUpdate = false; m.userData.keep = 1; if (['walk', 'trim', 'dark', 'roof'].includes(S.m)) noMirror(m); }
    const am = std({ map: asphalt.map, normalMap: asphalt.normal, roughness: .85 - wet * .5 }); am.map = asphalt.map.clone(); am.normalMap = asphalt.normal.clone(); am.map.repeat.set(800, 800); am.normalMap.repeat.set(800, 800); am.map.needsUpdate = am.normalMap.needsUpdate = true; if (mirror) patch(am, 'street', s => { Object.assign(s.uniforms, mirror.U); WPOS(s); rep(s, 'fragmentShader', '#include <common>', '#include <common>\nuniform sampler2D tMir;uniform mat4 mMir;'); rep(s, 'fragmentShader', '#include <opaque_fragment>', mirror.glsl((.30 + wet * .5).toFixed(2), 'vec2(0.)') + '\n#include <opaque_fragment>'); }); const gp = mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), am); gp.position.y = -.035; gp.userData.keep = 1; hideM.push(gp);
    // street furniture follows the kerb; open junctions are closed with race barriers
    const slab = (x, z) => { const a = Math.abs(((x % 110) + 110) % 110 - 55), b = Math.abs(((z % 80) + 80) % 80 - 40); return a < 44.4 && b < 29.4; };
    kinds.jersey = { near: [[new THREE.ExtrudeGeometry((() => { const s = new THREE.Shape(); s.moveTo(-.3, 0); s.lineTo(-.3, .1); s.lineTo(-.1, .4); s.lineTo(-.08, .95); s.lineTo(.08, .95); s.lineTo(.1, .4); s.lineTo(.3, .1); s.lineTo(.3, 0); return s; })(), { depth: 1.96, bevelEnabled: false }).translate(0, 0, -.98), conc]], d1: 500 };
    const lampG = mergeGeometries([new THREE.CylinderGeometry(.08, .13, 8.4, 8).translate(0, 4.2, 0), box(2.6, .1, .1, 1.25, 8.4)].map(g => g.toNonIndexed())), headM = std({ color: '#222', emissive: '#ffd9a0', emissiveIntensity: night ? 9 : .15 }); kinds.lamp = { near: [[lampG, std({ color: '#2b3331', roughness: .6, metalness: .4 })], [box(.75, .09, .26, 2.45, 8.32), headM]], d1: 900 };
    const pool = canvas(128), px = pool.getContext('2d'), gr = px.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,196,120,.55)'); gr.addColorStop(.5, 'rgba(255,170,90,.17)'); gr.addColorStop(1, 'rgba(255,160,80,0)'); px.fillStyle = gr; px.fillRect(0, 0, 128, 128); kinds.pool = { near: [[new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: ctex(pool), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 })]], d1: 400, cast: false };
    for (const side of [1, -1]) { along(2, (s, p) => { track.point(s, side * 8.55, p); const q = track.point(s, side * 11.4); if (!slab(q.x, q.z)) put('jersey', p.x, 0, p.z, p.yaw, 1, .8 + R() * .3); });
      along(27, (s, p) => { track.point(s, side * 11.1, p); if (slab(p.x, p.z)) { put('lamp', p.x, .1, p.z, p.yaw + (side > 0 ? Math.PI : 0)); if (night) { const c = track.point(s, side * 8); put('pool', c.x, .03, c.z); } } });
      along(13.5, (s, p) => { track.point(s + 6, side * 12.3, p); if (slab(p.x, p.z)) put('street0', p.x, .1, p.z, R() * 6.28, .7 + R() * .35, .85 + R() * .3); }); }
    const tl = panel(.4, 1.1, 64, (x, w, h) => { x.fillStyle = '#111'; x.fillRect(0, 0, w, h); ['#400', '#430', '#2dff8a'].forEach((c, i) => { x.fillStyle = c; x.beginPath(); x.arc(w / 2, h * (.2 + i * .3), w * .28, 0, 7); x.fill(); }); }, 1.6), dk = std({ color: '#2a2d2c', roughness: .6 });
    kinds.tl = { near: [[mergeGeometries([new THREE.CylinderGeometry(.09, .11, 6.4, 8).translate(0, 3.2, 0), box(5.4, .12, .12, 2.6, 6.1)].map(g => g.toNonIndexed())), dk], [box(.4, 1.1, .3, 5, 5.7, 0), tl]], d1: 400 };
    let was = false; along(2, (s, p) => { track.point(s, -11.2, p); const on = slab(p.x, p.z); if (was && !on && Math.abs(p.k) < .002) { track.point(s - 2.5, -11, p); put('tl', p.x, .1, p.z, p.yaw + Math.PI + Math.PI); } was = on; });
    // parked cars
    const ids = ['sedan', 'suv', 'hatch', 'comp', 'wagon', 'cab', 'mini', 'sedan']; await Promise.all(ids.map(i => fetchCar(TRAFFIC[i].model, 1))); let k = 0; along(21, (s, p) => { const side = R() < .5 ? 1 : -1, q = track.point(s, side * 11.6), q2 = track.point(s + 6, side * 11.6), q3 = track.point(s - 6, side * 11.6); if (k > 46 || R() < .5 || !slab(q.x, q.z) || !slab(q2.x, q2.z) || !slab(q3.x, q3.z)) return; k++; const t = TRAFFIC[ids[R() * ids.length | 0]], c = buildCar(t, t.colors[R() * t.colors.length | 0], 1); track.point(s, side * 9.35, p); c.position.set(p.x, 0, p.z); c.rotation.y = p.yaw + (side > 0 ? Math.PI : 0); c.userData.tail.emissiveIntensity = c.userData.head.emissiveIntensity = .05; scene.add(c); lodItems.push({ cx: p.x, cz: p.z, near: [c], d1: 130, d0: 1e9 }); });
  }

  /* ---------- per-frame ---------- */
  const air = makeAir(scene, LK, { night, lite: !!Q.lite });
  let lodT = 0; const off = new V3(), tgt = new V3();
  return { mirror, scene, track, sky, sun: light, tod, night, ground, T, env: { grip: wet ? 1 - wet * .16 : 1 },
    update(t, dt, cam, focus, fwd) { this.aim(cam, focus, fwd); this.detail(t, dt, [cam]); },
    aim(cam, focus, fwd) {
      sky.dome.position.copy(cam.position);
      // keep the shadow box ahead of the car, snapped to texels so edges do not crawl
      tgt.copy(focus).addScaledVector(fwd, SR * .55); const tx = SR * 2 / light.shadow.mapSize.x; off.copy(sky.sun); const r = new V3().crossVectors(UP, off).normalize(), u = new V3().crossVectors(off, r), a = Math.round(tgt.dot(r) / tx) * tx - tgt.dot(r), b = Math.round(tgt.dot(u) / tx) * tx - tgt.dot(u); tgt.addScaledVector(r, a).addScaledVector(u, b);
      light.target.position.copy(tgt); light.position.copy(tgt).addScaledVector(sky.sun, 330);
      if (cam.seen) camU.value.copy(cam.seen);
    },
    detail(t, dt, cams) { moveClouds(t); air.update(t); // cams: everyone looking at the world, so several players share one set of nearby plants
      updates.forEach(f => f(t)); sky.time(t); lodT -= dt; if (lodT > 0) return; lodT = .1; camU.value.copy(cams[0].position); const E = cams.map(c => { const d = c.getWorldDirection(new V3()); if (cams.length > 1) (c.seen ||= new V3()).copy(c.position); return { x: c.position.x, z: c.position.z, dx: d.x, dz: d.z }; }), rear = this.rear;
      const sees = (i, D) => { for (const e of E) { const dx = i[0] - e.x, dz = i[2] - e.z, q = dx * dx + dz * dz; if (q < D * D && !(dx * e.dx + dz * e.dz < -12 && (!rear || q > rear * rear))) return true; } return false; }, far = (x, z) => { let m = 1e9; for (const e of E) m = Math.min(m, Math.hypot(x - e.x, z - e.z)); return m; };
      for (const K of dyn) { let n = 0; const cap = K.m[0].instanceMatrix.count; for (const b of K.bins) { if (far(b.x, b.z) > K.D + b.r) continue; for (const i of b.items) { if (n >= cap || !sees(i, K.D)) continue;
          i.m ||= new THREE.Matrix4().compose(new V3(i[0], i[1], i[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(i[7]?.[0] || 0, i[3], i[7]?.[1] || 0, 'YXZ')), new V3(i[4], i[6], i[4])); for (const m of K.m) { m.setMatrixAt(n, i.m); m.instanceColor.setXYZ(n, i[5], i[5], i[5] * (K.warm ? 1 - (i[5] - 1) * .5 : 1)); } n++; } }
        for (const m of K.m) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; } }
      for (const L of lodItems) { const d = far(L.cx, L.cz) - (L.r ?? 4), n = d < L.d1 * Q.dist && d < L.d0, f = !n && L.far && d < L.d1; if (L.n !== n) { L.n = n; L.near.forEach(o => o.visible = n); } if (L.far && L.f !== f) { L.f = f; L.far.forEach(o => o.visible = !!f); } }
    } };
}
