// Procedural textures and noise.
import * as THREE from 'three';
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const H = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export function noise(x, y, per = 0) {
  const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * f * (f * (f * 6 - 15) + 10); g = g * g * g * (g * (g * 6 - 15) + 10);
  const w = per ? a => ((a % per) + per) % per : a => a, a = w(i), b = w(i + 1), c = w(j), d = w(j + 1), p = H(a, c), q = H(b, c), r = H(a, d), s = H(b, d);
  return p + (q - p) * f + (r - p) * g + (p - q - r + s) * f * g;
}
export function fbm(x, y, o = 5, per = 0) { let a = .5, s = 0, n = 0; for (let i = 0; i < o; i++) { s += a * noise(x, y, per); n += a; a *= .5; x = x * 2 + (per ? 0 : 5.3); y = y * 2 + (per ? 0 : 1.7); per *= 2; } return s / n; }
export function ridge(x, y, o = 5) { let a = .5, s = 0, n = 0; for (let i = 0; i < o; i++) { const v = 1 - Math.abs(noise(x, y) * 2 - 1); s += a * v * v; n += a; a *= .5; x = x * 2.03 + 7.1; y = y * 2.03 + 3.3; } return s / n; }
function worley(x, y, per) { // distance to nearest, to the edge, and a cell id
  const i = Math.floor(x), j = Math.floor(y); let a = 9, b = 9, id = 0;
  for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) { const p = ((i + u) % per + per) % per, q = ((j + v) % per + per) % per, d = Math.hypot(i + u + H(p, q) - x, j + v + H(q + 91, p) - y); if (d < a) { b = a; a = d; id = H(p + 7, q + 13); } else if (d < b) b = d; }
  return [a, b - a, id];
}
export const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function ctex(c, srgb = true, wrap = true) { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; }
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
// fn(u,v) -> [r,g,b,height]. Gives a tiling colour map (height in alpha-free normal map).
export function surface(size, fn, bump) {
  const c = canvas(size), x = c.getContext('2d'), d = x.createImageData(size, size), h = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) { const k = j * size + i, p = fn(i / size, j / size); d.data[k * 4] = p[0]; d.data[k * 4 + 1] = p[1]; d.data[k * 4 + 2] = p[2]; d.data[k * 4 + 3] = 255; h[k] = p[3]; }
  x.putImageData(d, 0, 0);
  const n = canvas(size), y = n.getContext('2d'), e = y.createImageData(size, size), S = size - 1;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = j * size + i, dx = (h[j * size + (i + S) % size] - h[j * size + (i + 1) % size]) * bump, dy = (h[((j + S) % size) * size + i] - h[((j + 1) % size) * size + i]) * bump, l = 1 / Math.hypot(dx, dy, 1);
    e.data[k * 4] = (dx * l * .5 + .5) * 255; e.data[k * 4 + 1] = (-dy * l * .5 + .5) * 255; e.data[k * 4 + 2] = (l * .5 + .5) * 255; e.data[k * 4 + 3] = 255;
  }
  y.putImageData(e, 0, 0); return { map: ctex(c), normal: ctex(n, false) };
}
const tint = (c, k, j = 0) => [clamp(c[0] * k + j, 0, 255), clamp(c[1] * k + j, 0, 255), clamp(c[2] * k, 0, 255)];
const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const SURF = {
  asphalt: () => surface(512, (u, v) => { const s = H(u * 512 | 0, v * 512 | 0), f = fbm(u * 8, v * 8, 4, 8), w = worley(u * 90, v * 90, 90), g = 88 + f * 30 + (w[2] - .5) * 38 + (s - .5) * 22 - w[0] * 14; return [g * 1.01, g, g * .985, (1 - w[0]) * .8 + s * .2]; }, 1.6),
  grass: (a, b) => { const A = hex(a), B = hex(b); return surface(512, (u, v) => { const f = fbm(u * 6, v * 6, 4, 6), n = noise(u * 160, v * 60, 0 || 60) * .5 + noise(u * 60, v * 160, 60) * .5, s = H(u * 512 | 0, v * 512 | 0), c = mixc(A, B, clamp(f * 1.5 - .25 + (s - .5) * .35, 0, 1)); const k = .62 + n * .55 + (s - .5) * .25; return [...tint(c, k), n + s * .4]; }, 2.2); },
  dirt: a => { const A = hex(a); return surface(512, (u, v) => { const f = fbm(u * 6, v * 6, 5, 6), w = worley(u * 34, v * 34, 34), peb = w[2] > .80 ? clamp(1 - w[0] * 2.6, 0, 1) : 0, s = H(u * 512 | 0, v * 512 | 0); return [...tint(A, .66 + f * .55 + peb * (w[2] - .55) * .55 + (s - .5) * .16), f + peb * 1.2 + s * .1]; }, 2.4); },
  rock: (a, b) => { const A = hex(a), B = hex(b), D = [A, B].map(c => { const m = (c[0] + c[1] + c[2]) / 3; return c.map(v => v * .72 + m * .28); }); return surface(1024, (u, v) => { const wx = fbm(u * 4, v * 4, 4, 4) - .5, wy = fbm(u * 4 + 9, v * 4 + 5, 4, 4) - .5, bed = noise((u + wx * .10) * 3, (v + wy * .12) * 30, 30), bed2 = noise(u * 6, (v + wx * .07) * 74, 74), q = fbm(u * 6 + wx * 2, v * 6, 5, 6), f = fbm(u * 40, v * 40, 4, 40), j1 = Math.abs(noise((u + wy * .16) * 9, v * 5, 45) - .5) * 2, j2 = Math.abs(noise((u + wx * .2) * 17 + 3, (v + wy * .1) * 11, 187) - .5) * 2, ck = Math.min(clamp(j1 * 9, 0, 1), clamp(j2 * 7 + .35, 0, 1)), s = H(u * 1024 | 0, v * 1024 | 0), h = bed * .9 + bed2 * .35 + q * 1.1 + f * .55 + ck * .55 + s * .06; return [...tint(mixc(D[0], D[1], clamp(q * 1.5 - .35 + (bed - .5) * .5, 0, 1)), (.42 + f * .42 + bed * .20 + q * .22) * (.55 + .45 * ck)), h]; }, 7); },
  salt: () => surface(512, (u, v) => { const w = worley(u * 9, v * 9, 9), w2 = worley(u * 40, v * 40, 40), e = clamp(w[1] * 7, 0, 1), f = fbm(u * 8, v * 8, 4, 8), k = 196 + e * 30 + f * 26 - w2[0] * 12; return [k * 1.0, k * .975, k * .93, (1 - e) * .7 + f * .6 + w2[2] * .12]; }, 2.5),
  stones: () => surface(512, (u, v) => { const w = worley(u * 7, v * 10, 70), e = clamp(w[1] * 5, 0, 1), f = fbm(u * 24, v * 24, 4, 24), k = (.28 + e * (.55 + w[2] * .4)) * (.72 + f * .5); return [138 * k, 134 * k, 124 * k, e * 1.5 + f * .5]; }, 4),
  concrete: () => surface(256, (u, v) => { const f = fbm(u * 5, v * 5, 5, 5), s = H(u * 256 | 0, v * 256 | 0), g = 150 + f * 50 + (s - .5) * 14; return [g, g * .985, g * .95, f + s * .12]; }, 1.2),
  bark: a => { const A = hex(a); return surface(256, (u, v) => { const f = fbm(u * 24, v * 4, 4, 0 || 4), n = noise(u * 30, v * 5); return [...tint(A, .45 + f * .5 + n * .4), n + f]; }, 3); },
  water: () => surface(256, (u, v) => { const a = fbm(u * 5, v * 5, 5, 5), b = fbm(v * 9, u * 9, 4, 9); return [0, 0, 0, a * 1.4 + b * .6]; }, 7),
};
/* ---------- leaves ---------- */
export function leafTex(kind, cols) {
  const S = 512, c = canvas(S), x = c.getContext('2d'), R = rng(7), pick = () => cols[R() * cols.length | 0], shade = (h, k) => { const q = hex(h); return `rgb(${q.map(v => clamp(v * k, 0, 255) | 0)})`; };
  x.lineCap = 'round';
  if (kind === 'pine') { // branch runs left to right
    const tw = (x0, y0, x1, y1, w, len, n) => { x.strokeStyle = '#3d2f20'; x.lineWidth = w; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke(); const a = Math.atan2(y1 - y0, x1 - x0); for (let i = 0; i < n; i++) { const t = R(), l = len * (.6 + R() * .6) * (1 - t * .35), s = R() < .5 ? 1 : -1, b = a + s * (.35 + R() * .75); x.strokeStyle = shade(pick(), .65 + R() * .7); x.lineWidth = 1.6 + R() * 1.6; const px = mix(x0, x1, t), py = mix(y0, y1, t); x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(b) * l, py + Math.sin(b) * l); x.stroke(); } };
    for (let i = 0; i < 15; i++) { const t = .06 + i / 15 * .9, l = 220 * (1 - t * .78) * (.75 + R() * .4); for (const s of [1, -1]) tw(t * S, S / 2, t * S + l * .72, S / 2 + s * l, 3, 34, 150); } tw(0, S / 2, S * .97, S / 2, 8, 36, 260);
  } else if (kind === 'palm') {
    x.strokeStyle = shade(cols[0], .8); x.lineWidth = 9; x.beginPath(); x.moveTo(0, S / 2); x.lineTo(S, S / 2); x.stroke();
    for (let i = 0; i < 92; i++) { const t = i / 92, l = 235 * Math.sin(Math.PI * (.12 + t * .83)) ** .7; for (const s of [1, -1]) { x.fillStyle = shade(pick(), .6 + R() * .65); const px = t * S, a = .85 - t * .35 + R() * .1, ex = px + Math.cos(a) * l * .9, ey = S / 2 + s * Math.sin(a) * l; x.beginPath(); x.moveTo(px - 4, S / 2); x.quadraticCurveTo(px + l * .25, S / 2 + s * l * .45, ex, ey); x.quadraticCurveTo(px + l * .4, S / 2 + s * l * .4, px + 5, S / 2); x.fill(); } }
  } else if (kind === 'grass') {
    for (let i = 0; i < 300; i++) { const t = R(), px = 60 + R() * (S - 120), h = S * (.22 + R() ** 1.5 * .78) * (1 - Math.abs(px / S - .5) * .7), lean = (R() - .5) * 230; x.fillStyle = shade(pick(), .55 + t * .75); const w = 1.6 + R() * 2.6; x.beginPath(); x.moveTo(px - w, S); x.quadraticCurveTo(px + lean * .2, S - h * .6, px + lean, S - h); x.quadraticCurveTo(px + lean * .3 + w, S - h * .5, px + w, S); x.fill(); }
  } else { // clusters of leaves
    const n = kind === 'fine' ? 1500 : 560, r0 = kind === 'fine' ? 8 : 17;
    for (let i = 0; i < 26; i++) { const a = R() * 6.28, l = S * .42 * Math.sqrt(R()); x.strokeStyle = '#463726'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(S / 2, S / 2); x.lineTo(S / 2 + Math.cos(a) * l, S / 2 + Math.sin(a) * l); x.stroke(); }
    for (let i = 0; i < n; i++) { const a = R() * 6.28, q = Math.sqrt(R()) * (.80 + .2 * Math.sin(a * 5 + 1)), px = S / 2 + Math.cos(a) * q * S * .46, py = S / 2 + Math.sin(a) * q * S * .46, r = r0 * (.6 + R() * .8); x.save(); x.translate(px, py); x.rotate(R() * 6.28); x.fillStyle = shade(pick(), .5 + .75 * (i / n) * (.6 + R() * .6)); x.beginPath(); x.ellipse(0, 0, r, r * .48, 0, 0, 7); x.fill(); x.restore(); }
  }
  // spread leaf colour into transparent texels so mipmaps do not pick up dark fringes
  const d = x.getImageData(0, 0, S, S), q = hex(cols[0]); for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] < 8) { d.data[i] = q[0] * .8; d.data[i + 1] = q[1] * .8; d.data[i + 2] = q[2] * .8; d.data[i + 3] = 0; }
  const t = new THREE.DataTexture(new Uint8Array(d.data.buffer), S, S); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;   // v=0 is the top of the drawing
}
/* ---------- city facades: one tile = 8 bays by 8 floors ---------- */
export function facade(kind, seed, night) {
  const S = 1024, c = canvas(S), x = c.getContext('2d'), m = canvas(S), y = m.getContext('2d'), e = canvas(S), z = e.getContext('2d'), R = rng(seed), n = 8, w = S / n;
  const P = { brick: ['#7a4334', '#5f3327', .85], lime: ['#b9ab92', '#97896f', .8], glass: ['#2c3a46', '#3a4a57', .12], office: ['#8b8f92', '#6b6f73', .6], brown: ['#6b4a3a', '#513628', .85], white: ['#cfccc4', '#aba79c', .7] }[kind];
  x.fillStyle = P[0]; x.fillRect(0, 0, S, S); y.fillStyle = `rgb(0,${P[2] * 255},0)`; y.fillRect(0, 0, S, S); z.fillStyle = '#000'; z.fillRect(0, 0, S, S);
  if (kind === 'brick' || kind === 'brown') for (let j = 0; j < S; j += 8) for (let i = (j / 8 % 2) * 10; i < S; i += 20) { x.fillStyle = `rgba(${R() < .5 ? '0,0,0' : '255,220,200'},${R() * .16})`; x.fillRect(i, j, 19, 7); }
  else for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(0,0,0,${R() * .05})`; x.fillRect(R() * S, R() * S, 4 + R() * 30, 20 + R() * 160); }
  const G = kind === 'glass', o = kind === 'office', ww = G ? w - 6 : o ? w - 22 : w * .52, wh = G ? w - 14 : o ? w * .58 : w * .62;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const X = i * w + (w - ww) / 2, Y = j * w + (w - wh) / 2; if (!G) { x.fillStyle = P[1]; x.fillRect(X - 7, Y - 7, ww + 14, wh + 16); x.fillStyle = 'rgba(255,255,255,.22)'; x.fillRect(X - 10, Y + wh + 6, ww + 20, 6); x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(X - 10, Y + wh + 12, ww + 20, 5); }
    const g = x.createLinearGradient(0, Y, 0, Y + wh), t = 18 + R() * 26; g.addColorStop(0, `rgb(${t * .6},${t * .75},${t * .9})`); g.addColorStop(1, `rgb(${t * 1.3},${t * 1.5},${t * 1.7})`); x.fillStyle = g; x.fillRect(X, Y, ww, wh);
    y.fillStyle = `rgb(0,${(.05 + R() * .05) * 255},${G ? 150 : 90})`; y.fillRect(X, Y, ww, wh);
    if (!G && R() < .55) { x.fillStyle = `rgba(214,205,186,${.3 + R() * .4})`; x.fillRect(X, Y, ww, wh * (.12 + R() * .45)); }
    x.fillStyle = G ? '#1a2026' : '#d8d3c6'; if (G) { x.fillRect(X, Y + wh * .72, ww, 4); x.fillRect(X + ww / 2 - 2, Y, 4, wh); } else if (!o) x.fillRect(X, Y + wh / 2 - 3, ww, 6); else { x.fillRect(X + ww / 3, Y, 4, wh); x.fillRect(X + ww * 2 / 3, Y, 4, wh); }
    if (R() < (night ? .42 : .10)) { const warm = R() < .75, b = .35 + R() * .65; z.fillStyle = warm ? `rgb(${255 * b},${196 * b},${116 * b})` : `rgb(${196 * b},${222 * b},${255 * b})`; z.fillRect(X, Y, ww, wh); z.fillStyle = 'rgba(0,0,0,.55)'; for (let k = 0; k < 4; k++) z.fillRect(X + R() * ww * .8, Y + wh * (.4 + R() * .4), ww * .2, wh * .6); z.fillRect(X, Y + wh / 2 - 3, G ? 0 : ww, 6); }
  }
  return { map: ctex(c), orm: ctex(m, false), glow: ctex(e) };
}
export function shops(night) { // street-level frontages, 8 per tile
  const S = 2048, h = 256, c = canvas(S, h), x = c.getContext('2d'), e = canvas(S, h), z = e.getContext('2d'), R = rng(5), n = 8, w = S / n;
  const N = ['DELI & GRILL', 'PHARMACY', 'JOE\'S PIZZA', 'HOTEL EDEN', 'BOOKS', 'CAFE LUNA', 'ELECTRONICS', 'FLOWERS'], C = ['#9c1f1a', '#14532d', '#1d3f72', '#222', '#6b3a12', '#7c2d52', '#0f4c5c', '#3f3f12'];
  x.fillStyle = '#1b1b1c'; x.fillRect(0, 0, S, h); z.fillStyle = '#000'; z.fillRect(0, 0, S, h);
  for (let i = 0; i < n; i++) { const X = i * w; x.fillStyle = '#2a2623'; x.fillRect(X, 0, w, h); x.fillStyle = C[i]; x.fillRect(X + 8, 14, w - 16, 54); x.font = z.font = '700 32px "Arial Narrow",Arial'; x.textAlign = z.textAlign = 'center'; x.fillStyle = '#fff4dc'; x.fillText(N[i], X + w / 2, 52); z.fillStyle = night ? '#ffe6b8' : '#5a4a30'; z.fillText(N[i], X + w / 2, 52);
    for (const [a, b] of [[14, .36], [w * .42, .16], [w * .62, .34]]) { const W = w * b; x.fillStyle = '#12161a'; x.fillRect(X + a, 78, W, 166); const g = z.createLinearGradient(0, 78, 0, 244), k = night ? 1 : .32; g.addColorStop(0, `rgb(${250 * k},${205 * k},${140 * k})`); g.addColorStop(1, `rgb(${110 * k},${80 * k},${46 * k})`); z.fillStyle = g; z.fillRect(X + a + 3, 81, W - 6, 160); z.fillStyle = 'rgba(0,0,0,.6)'; for (let q = 0; q < 6; q++) z.fillRect(X + a + R() * W * .8, 150 + R() * 40, W * .16, 80); } }
  return { map: ctex(c), glow: ctex(e) };
}
