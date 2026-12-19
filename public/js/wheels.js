// Wheels: tyre with moulded tread and sidewall lettering, dished multi-spoke rim, drilled disc and caliper.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
const V = (a, b) => new THREE.Vector2(a, b), mix = (a, b, t) => a + (b - a) * t;
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tx = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; return t; };
const SW = .30, TR = .40;   // share of the tyre texture used by each sidewall and by the tread

let tyreM, discM;
export function tyreMat() {
  if (tyreM) return tyreM;
  const W = 4096, H = 512, h = cv(W, H), x = h.getContext('2d'), s = SW * H, t = TR * H;
  x.fillStyle = '#808080'; x.fillRect(0, 0, W, H);
  // tread: ribs, curved channels and fine sipes
  x.fillStyle = '#b4b4b4'; x.fillRect(0, s, W, t);
  x.strokeStyle = '#101010'; for (const q of [.20, .40, .60, .80]) { x.lineWidth = 13; x.beginPath(); x.moveTo(0, s + q * t); x.lineTo(W, s + q * t); x.stroke(); }
  for (let i = 0; i < 72; i++) { const u = i / 72 * W; x.lineWidth = 8; for (const [a, b, d] of [[-.02, .17, 26], [.83, 1.02, -26]]) { x.beginPath(); x.moveTo(u, s + a * t); x.quadraticCurveTo(u + d * .3, s + (a + b) / 2 * t, u + d, s + b * t); x.stroke(); } x.lineWidth = 4; for (const [a, b, o] of [[.23, .36, 10], [.43, .57, 28], [.64, .77, 44]]) { x.beginPath(); x.moveTo(u + o, s + a * t); x.lineTo(u + o + 20, s + b * t); x.stroke(); } }
  // sidewalls: rim protector, ribs and raised lettering
  for (const side of [0, 1]) {
    const Y = v => side ? H - v * s : v * s; x.strokeStyle = '#c8c8c8'; x.lineWidth = 7; for (const q of [.10, .86]) { x.beginPath(); x.moveTo(0, Y(q)); x.lineTo(W, Y(q)); x.stroke(); }
    x.strokeStyle = '#989898'; x.lineWidth = 2; for (let i = 0; i < 512; i++) { x.beginPath(); x.moveTo(i * 8, Y(.88)); x.lineTo(i * 8, Y(.99)); x.stroke(); }
    for (let k = 0; k < 4; k++) { x.save(); x.translate((k + .5) * W / 4, Y(.50)); if (!side) x.scale(1, 1); else x.scale(-1, -1); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#f2f2f2'; x.font = k % 2 ? '700 46px "Arial Narrow",Arial' : 'italic 900 78px Arial'; x.fillText(k % 2 ? '305/30 ZR21  104Y  TL' : 'APEX SPORT', 0, 0); x.restore(); }
  }
  const src = x.getImageData(0, 0, W, H).data, n = cv(W, H), y = n.getContext('2d'), o = y.createImageData(W, H), c = cv(W, H), z = c.getContext('2d'), p = z.createImageData(W, H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 4, a = src[(j * W + (i + W - 1) % W) * 4], b = src[(j * W + (i + 1) % W) * 4], d = src[(Math.max(0, j - 1) * W + i) * 4], e = src[(Math.min(H - 1, j + 1) * W + i) * 4], dx = (a - b) / 70, dy = (e - d) / 70, l = 1 / Math.hypot(dx, dy, 1); o.data[k] = (dx * l * .5 + .5) * 255; o.data[k + 1] = (dy * l * .5 + .5) * 255; o.data[k + 2] = (l * .5 + .5) * 255; o.data[k + 3] = 255;
    const hgt = src[k] / 255, tread = j > s && j < s + t, g = tread ? 10 + hgt * 46 : 22 + hgt * 22, r = Math.random() * 5; p.data[k] = g + r; p.data[k + 1] = g + r; p.data[k + 2] = g + r + 1; p.data[k + 3] = 255; }
  y.putImageData(o, 0, 0); z.putImageData(p, 0, 0);
  return tyreM = new THREE.MeshStandardMaterial({ map: tx(c, true), normalMap: tx(n), normalScale: new THREE.Vector2(1, 1), roughness: .82, metalness: 0 });
}
export function discMat() {
  if (discM) return discM; const S = 512, c = cv(S, S), x = c.getContext('2d'); x.fillStyle = '#8b8f94'; x.fillRect(0, 0, S, S);
  for (let r = 60; r < 256; r += 1.5) { x.strokeStyle = `rgba(${Math.random() < .5 ? 0 : 255},${Math.random() < .5 ? 0 : 255},255,${Math.random() * .10})`; x.beginPath(); x.arc(256, 256, r, 0, 7); x.stroke(); }
  x.fillStyle = '#131416'; for (let i = 0; i < 36; i++) for (let k = 0; k < 4; k++) { const a = i / 36 * 6.283 + k * .06, r = 150 + k * 27; x.beginPath(); x.arc(256 + Math.cos(a) * r, 256 + Math.sin(a) * r, 6, 0, 7); x.fill(); }
  x.beginPath(); x.arc(256, 256, 118, 0, 7); x.fillStyle = '#2c2e31'; x.fill(); for (let i = 0; i < 10; i++) { const a = i * .628; x.fillStyle = '#a5a9ad'; x.beginPath(); x.arc(256 + Math.cos(a) * 98, 256 + Math.sin(a) * 98, 8, 0, 7); x.fill(); }
  return discM = new THREE.MeshStandardMaterial({ map: tx(c, true), roughness: .34, metalness: .85 });
}

const cache = {};
// Axle runs along x with the outer face at +x.
export function wheelGeo(R, w, style, detail = 1) {
  const key = [R, w, style, detail].join(); if (cache[key]) return cache[key];
  const r = R * (style === 'steel' ? .62 : .755), h = w / 2, rot = g => g.rotateZ(-Math.PI / 2), seg = detail ? 72 : 28;
  // tyre cross-section, with texture v matched to sidewall / tread / sidewall
  const side = [[r - .012, h - .030], [r + .004, h - .012], [r + .014, h + .004], [mix(r, R, .30), h + .011], [mix(r, R, .55), h + .010], [mix(r, R, .80), h - .002], [R - .016, h - .014], [R - .006, h - .026]];
  const pts = [], vs = []; side.forEach(([a, b], i) => { pts.push(V(a, -b)); vs.push(i / 7 * SW); }); const m = 10; for (let i = 1; i < m; i++) { const q = i / m, e = Math.abs(q * 2 - 1); pts.push(V(R - .006 * e ** 3, mix(-(h - .026), h - .026, q))); vs.push(SW + q * TR); } side.slice().reverse().forEach(([a, b], i) => { pts.push(V(a, b)); vs.push(1 - (7 - i) / 7 * SW); });
  const tyre = new THREE.LatheGeometry(pts, seg), uv = tyre.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - vs[i % pts.length]); rot(tyre);
  const bare = g => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; };
  const barrel = rot(new THREE.LatheGeometry([V(r - .006, -h + .015), V(r - .03, -h + .04), V(r - .045, 0), V(r - .035, h - .06), V(r - .026, h - .022)], seg));
  const lip = rot(new THREE.LatheGeometry([V(r - .026, h - .030), V(r - .020, h - .010), V(r - .006, h - .001), V(r + .007, h - .003), V(r + .009, h - .016), V(r - .004, h - .024)], seg));
  const parts = [bare(lip)], N = { y: 10, five: 5, turbine: 9, fuchs: 5, steel: 0, mesh: 12 }[style] ?? 5, face = h - .012, sh = new THREE.Shape(), e = r - .018;
  if (style === 'fuchs') sh.moveTo(.03, -.045).bezierCurveTo(r * .5, -.02, r * .6, -.085, e, -.075).lineTo(e, .075).bezierCurveTo(r * .6, .085, r * .5, .02, .03, .045);
  else if (style === 'y') sh.moveTo(.03, -.017).lineTo(r * .52, -.011).lineTo(e, -.052).lineTo(e, -.030).lineTo(r * .62, 0).lineTo(e, .030).lineTo(e, .052).lineTo(r * .52, .011).lineTo(.03, .017);
  else if (style === 'turbine') sh.moveTo(.03, -.024).quadraticCurveTo(r * .6, -.02, e, .030).lineTo(e, .082).quadraticCurveTo(r * .55, .030, .03, .020);
  else sh.moveTo(.03, -.055).lineTo(r * .5, -.032).lineTo(e, -.058).lineTo(e, -.022).lineTo(r * .44, 0).lineTo(e, .022).lineTo(e, .058).lineTo(r * .5, .032).lineTo(.03, .055);
  for (let i = 0; i < N; i++) {
    const g = new THREE.ExtrudeGeometry(sh, { depth: .026, bevelEnabled: true, bevelSize: .005, bevelThickness: .009, bevelSegments: detail ? 3 : 1, curveSegments: detail ? 10 : 4 }), p = g.attributes.position;
    for (let j = 0; j < p.count; j++) { const q = Math.min(1, Math.hypot(p.getX(j), p.getY(j)) / r); p.setZ(j, p.getZ(j) - .055 * (1 - q * q)); }   // dished towards the hub
    g.computeVertexNormals(); g.rotateZ(i / N * Math.PI * 2); g.rotateY(Math.PI / 2); g.translate(face - .038, 0, 0); parts.push(bare(g));
  }
  if (style === 'steel') parts.push(bare(rot(new THREE.LatheGeometry([V(0, h - .05), V(.09, h - .05), V(.11, h - .09), V(r * .7, h - .08), V(r * .8, h - .035), V(r - .02, h - .03)], seg))));
  const hub = new THREE.CylinderGeometry(.034, .050, .030, 24).rotateZ(-Math.PI / 2); hub.translate(face - .048, 0, 0); parts.push(bare(hub));
  if (detail) for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + .6, n = new THREE.CylinderGeometry(.008, .008, .02, 6).rotateZ(-Math.PI / 2); n.translate(face - .062, Math.cos(a) * .052, Math.sin(a) * .052); parts.push(bare(n)); }
  const disc = new THREE.CylinderGeometry(r * .86, r * .86, .030, 48).rotateZ(-Math.PI / 2); disc.translate(h * .18, 0, 0);
  // six-piston caliper: a block bent round the disc
  const cal = new THREE.BoxGeometry(.085, r * .30, r * .95, 2, 2, 12), cp = cal.attributes.position; for (let i = 0; i < cp.count; i++) { const a = cp.getZ(i) / (r * .73), q = r * .73 + cp.getY(i) * (1 - .18 * Math.abs(cp.getZ(i)) / (r * .48)); cp.setXYZ(i, cp.getX(i) + h * .20, Math.cos(a) * q, Math.sin(a) * q); } cal.computeVertexNormals();
  return cache[key] = { tyre, rim: mergeGeometries(parts), barrel, disc, cal, r, h };
}
