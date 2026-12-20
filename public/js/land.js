// Real land: measured heights, the ground's photographed colour and where the woods stand, one small file per route.
import * as THREE from 'three';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const inflate = async z => new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());

export class Land {
  constructor(g) { Object.assign(this, g);   // n: 8 m steps around the road, m: 24 m steps to 3 km, f: 64 m steps to 8 km, w: woods
    const { m, f } = this; for (let j = 0; j < m.n; j++) for (let i = 0; i < m.n; i++) { const x = i * m.s - m.half, z = j * m.s - m.half, k = sstep(m.half - 220, m.half - 26, Math.max(Math.abs(x), Math.abs(z))); if (k > 0) m.a[j * m.n + i] += (this.tri(f, x, z) - m.a[j * m.n + i]) * k; } }   // the rings meet without a step
  tri(g, x, z) { const a = clamp((x + g.half) / g.s, 0, g.n - 1.001), b = clamp((z + g.half) / g.s, 0, g.n - 1.001), i = a | 0, j = b | 0, u = a - i, v = b - j, A = g.a, k = j * g.n + i, n = g.n; return u + v < 1 ? A[k] + (A[k + 1] - A[k]) * u + (A[k + n] - A[k]) * v : A[k + n + 1] + (A[k + n] - A[k + n + 1]) * (1 - u) + (A[k + 1] - A[k + n + 1]) * (1 - v); }
  cub(g, x, z) { const a = clamp((x + g.half) / g.s, 1, g.n - 2.001), b = clamp((z + g.half) / g.s, 1, g.n - 2.001), i = a | 0, j = b | 0, u = a - i, v = b - j, A = g.a, n = g.n;
    const u2 = u * u, u3 = u2 * u, a0 = (-u3 + 2 * u2 - u) / 2, a1 = (3 * u3 - 5 * u2 + 2) / 2, a2 = (-3 * u3 + 4 * u2 + u) / 2, a3 = (u3 - u2) / 2, v2 = v * v, v3 = v2 * v, r = q => { const k = q * n + i; return A[k - 1] * a0 + A[k] * a1 + A[k + 1] * a2 + A[k + 2] * a3; };
    return r(j - 1) * (-v3 + 2 * v2 - v) / 2 + r(j) * (3 * v3 - 5 * v2 + 2) / 2 + r(j + 1) * (-3 * v3 + 4 * v2 + v) / 2 + r(j + 2) * (v3 - v2) / 2; }
  h(x, z) { const e = Math.max(Math.abs(x), Math.abs(z)); if (e < 1440) return this.cub(this.n, x, z); if (e < 1510) { const k = sstep(1440, 1510, e); return this.cub(this.n, x, z) * (1 - k) + this.cub(this.m, x, z) * k; } return e < 3030 ? this.cub(this.m, x, z) : this.tri(this.f, x, z); }
  far(x, z) { return Math.max(Math.abs(x), Math.abs(z)) < 3050 ? this.tri(this.m, x, z) : this.tri(this.f, x, z); }   // quick
  wood(x, z) { const { a, n, s } = this.w, h = n * s / 2, u = clamp((x + h) / s - .5, 0, n - 1.001), v = clamp((z + h) / s - .5, 0, n - 1.001), i = u | 0, j = v | 0, p = u - i, q = v - j, k = j * n + i; return ((a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + n] * (1 - p) + a[k + n + 1] * p) * q) / 255; }
  // how much of the low sun gets past the mountains, looking from `from` metres outwards
  shade(sun, from) { const g = this.m, L = Math.hypot(sun.x, sun.z), sx = sun.x / L, sz = sun.z / L, rise = sun.y / L, t = []; for (let d = from; d < 7200; d *= 1.17) t.push(d);
    const see = (x, z, y) => { let v = 1; for (const d of t) { const q = (y + 1 + rise * d - this.far(x + sx * d, z + sz * d)) / (4 + d * .022) + .5; if (q < v) { v = q; if (v <= 0) return 0; } } return v * v * (3 - 2 * v); }, a = new Float32Array(g.n * g.n); for (let j = 0; j < g.n; j++) for (let i = 0; i < g.n; i++) a[j * g.n + i] = see(i * g.s - g.half, j * g.s - g.half, g.a[j * g.n + i]); return { near: { a, n: g.n, s: g.s, half: g.half }, see }; }
}

export async function loadLand(id, aniso = 8) {
  const get = async u => { const r = await fetch(u); if (!r.ok) throw Error(u + ' ' + r.status); return r; };
  const pic = async k => { const t = await new THREE.TextureLoader().loadAsync(`/land/${id}_${k}.webp`); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = aniso; return t; };
  const [b, pa, pb] = await Promise.all([get(`/land/${id}.bin`).then(r => r.arrayBuffer()), pic('a'), pic('b')]), n = new DataView(b).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), g = { pa, pb };
  await Promise.all(H.sec.map(async s => { const d = await inflate(new Uint8Array(b, 4 + n + s.at, s.len)), N = s.n, M = N * N; if (s.k === 'w') { g.w = { n: N, s: s.s, a: d }; return; }
    const a = new Float32Array(M), I = new Int32Array(M), D = new Int32Array(N), v = k => (d[k] | d[M + k] << 8) << 16 >> 16;
    for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k++) { if (!i) I[k] = (j ? I[k - N] : 0) + v(k); else { D[i] += v(k); I[k] = I[k - 1] + D[i]; } a[k] = I[k] / s.q; }
    g[s.k] = { n: N, s: s.s, half: (N - 1) / 2 * s.s, a }; }));
  return new Land(g);
}

// Bushes seen from above, drawn once: r height, g which bush, b leaves; and their slopes as a normal map.
let SM = null;
export function scrubMaps() { if (SM) return SM; const S = 512, H = new Float32Array(S * S), I = new Float32Array(S * S), B = new Float32Array(S * S); let q = 7; const r = () => (q = (q * 16807) % 2147483647) / 2147483647, W = v => (v + S * 4) % S | 0;
  const G = Array.from({ length: 64 * 64 }, r), gn = (x, y, p) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const a = (i, j) => G[(((j % p) + p) % p) * 64 + ((i % p) + p) % p]; return (a(i, j) * (1 - u) + a(i + 1, j) * u) * (1 - v) + (a(i, j + 1) * (1 - u) + a(i + 1, j + 1) * u) * v; };
  for (let n = 0; n < 620; n++) { const t = n / 620, R = 7 + (1 - t) ** 2 * 17 + r() * 4, cx = r() * S, cy = r() * S, id = (n * .6180339 + .1) % 1, k = .55 + r() * .45, L = Array.from({ length: 5 }, () => [(r() - .5) * R * 1.1, (r() - .5) * R * 1.1, R * (.5 + r() * .45)]); L.push([0, 0, R * .85]);
    for (let y = -R * 1.5 | 0; y <= R * 1.5; y++) for (let x = -R * 1.5 | 0; x <= R * 1.5; x++) { let h = 0; for (const [a, b, c] of L) { const d = ((x - a) ** 2 + (y - b) ** 2) / (c * c); if (d < 1) h = Math.max(h, Math.sqrt(1 - d) * c / R); } if (h <= 0) continue; const X = W(cx + x), Y = W(cy + y), o = Y * S + X, f = gn(X / 4, Y / 4, 64) * .5 + gn(X / 8, Y / 8, 64) * .5; h = Math.min(1, h * k * (.72 + .5 * f)); if (h > H[o]) { H[o] = h; I[o] = id; B[o] = f; } } }
  const a = new Uint8Array(S * S * 4), b = new Uint8Array(S * S * 4), h = (x, y) => H[W(y) * S + W(x)]; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const o = y * S + x, nx = (h(x - 1, y) - h(x + 1, y)) * 3.2, ny = (h(x, y - 1) - h(x, y + 1)) * 3.2, l = Math.hypot(nx, ny, 1); a.set([H[o] * 255, (H[o] ? I[o] : 1) * 255, B[o] * 255, 255], o * 4); b.set([nx / l * 127 + 128, ny / l * 127 + 128, 127 / l + 128, 255], o * 4); }
  const T = d => { const t = new THREE.DataTexture(d, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; };
  return SM = { map: T(a), normal: T(b) }; }

// Eight thick clumps of grass, drawn blade by blade: dark and tangled at the foot, light and bent at the tips.
const GM = {};
export function grassMap(dry) { if (GM[dry]) return GM[dry]; const CW = 256, CH = 256, W = CW * 4, H = CH * 2, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true }); let q = dry ? 11 : 5; const r = () => (q = (q * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 8; k++) { const ox = k % 4 * CW, oy = (k >> 2) * CH; x.save(); x.beginPath(); x.rect(ox + 1, oy + 1, CW - 2, CH - 1); x.clip(); const n = dry ? 120 : 135, tall = .72 + r() * .28;
    for (let i = 0; i < n; i++) { const f = i / n, u = (r() + r() + r()) / 3, px = ox + CW * (.06 + u * .88), mid = 1 - Math.abs(u - .5) * 1.1, h = CH * tall * mid * (.30 + .70 * r() ** .8) * (1 - f * .22), lean = (u - .5) * CW * .55 + (r() - .5) * CW * .34, w = (dry ? 1.5 : 2.1) + r() * (dry ? 1.7 : 2.4), b = oy + CH, L = (.50 + .50 * f) * (.72 + r() * .5), dead = r() < (dry ? .55 : .16), R0 = dead ? 1.20 : .86 + r() * .16, B0 = dead ? .78 : .74 + r() * .30, g = x.createLinearGradient(0, b, 0, b - h), col = k => `rgb(${Math.min(255, 205 * L * k * R0) | 0},${Math.min(255, 205 * L * k) | 0},${Math.min(255, 205 * L * k * B0) | 0})`;
      g.addColorStop(0, col(.30)); g.addColorStop(.35, col(.72)); g.addColorStop(1, col(1.22)); x.fillStyle = g; const tx = px + lean, ty = b - h, sag = h * (.05 + r() * .12); x.beginPath(); x.moveTo(px - w, b); x.quadraticCurveTo(px + lean * .18 - w, b - h * .72, tx, ty + sag); x.quadraticCurveTo(px + lean * .22 + w, b - h * .66, px + w, b); x.fill();
      if (dry && r() < .22) { x.fillStyle = col(1.18); for (let s = 0; s < 6; s++) { x.beginPath(); x.ellipse(tx - lean * .03 * s + (s % 2 ? 2 : -2), ty + sag + s * 4.2, 1.9, 4.2, lean * .004, 0, 7); x.fill(); } } } x.restore(); }
  const d = x.getImageData(0, 0, W, H).data, a = new Uint8Array(d.length); let m = [0, 0, 0, 0]; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; m[3]++; } for (let y = 0; y < H; y++) for (let X = 0; X < W; X++) { const i = (y * W + X) * 4, o = ((H - 1 - y) * W + X) * 4, e = d[i + 3] > 4; for (let j = 0; j < 3; j++) a[o + j] = e ? d[i + j] : m[j] / m[3]; a[o + 3] = d[i + 3]; }
  const t = new THREE.DataTexture(a, W, H); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return GM[dry] = t; }
