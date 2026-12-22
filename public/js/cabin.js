// The inside of the car, and mirrors that show what is really behind you.
import * as THREE from 'three';
import { mergeCar, noMirror, instShadow } from './fast.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const roundRect = (w, h, r) => { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return s; };
const unitUV = g => { g.computeBoundingBox(); const b = g.boundingBox, p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, (p.getX(i) - b.min.x) / (b.max.x - b.min.x), (p.getY(i) - b.min.y) / (b.max.y - b.min.y)); return g; };

// ---------- surfaces drawn once, shared by every car ----------
const pattern = (S, draw, srgb = false) => { const c = cv(S, S), x = c.getContext('2d'); draw(x, S); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
const KEEP = {}; let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;   // the same pattern every time
const grainT = () => KEEP.grain ||= pattern(256, (x, S) => { x.fillStyle = '#787878'; x.fillRect(0, 0, S, S); for (let i = 0; i < 2400; i++) { const a = rnd() * S, b = rnd() * S, r = 2 + rnd() * 3.4, v = 112 + rnd() * 70 | 0, g = x.createRadialGradient(a, b, 0, a, b, r); g.addColorStop(0, `rgba(${v},${v},${v},.85)`); g.addColorStop(1, 'rgba(96,96,96,0)'); x.fillStyle = g; for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { x.beginPath(); x.arc(a + ox, b + oy, r, 0, 7); x.fill(); } } });   // pebbled leather
const fuzzT = () => KEEP.fuzz ||= pattern(128, (x, S) => { const d = x.createImageData(S, S); for (let i = 0; i < S * S; i++) { const v = 104 + rnd() * 48 | 0; d.data.set([v, v, v, 255], i * 4); } x.putImageData(d, 0, 0); });   // suede and grained plastic
const carbonT = () => KEEP.carbon ||= pattern(128, (x, S) => { const n = 8, w = S / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const h = (i + j) % 4 < 2, g = h ? x.createLinearGradient(0, j * w, 0, j * w + w) : x.createLinearGradient(i * w, 0, i * w + w, 0); g.addColorStop(0, '#0c0d0f'); g.addColorStop(.5, h ? '#3d4046' : '#2a2d32'); g.addColorStop(1, '#0c0d0f'); x.fillStyle = g; x.fillRect(i * w, j * w, w, w); } }, true);   // 2x2 twill
const woodT = () => KEEP.wood ||= pattern(256, (x, S) => { x.fillStyle = '#4a2a14'; x.fillRect(0, 0, S, S); for (let i = 0; i < 110; i++) { const y0 = rnd() * S, a = 2 + rnd() * 7, f = .01 + rnd() * .03, ph = rnd() * 7; x.strokeStyle = rnd() < .55 ? `rgba(28,12,5,${.2 + rnd() * .4})` : `rgba(128,78,38,${.15 + rnd() * .3})`; x.lineWidth = .6 + rnd() * 1.8; x.beginPath(); for (let u = 0; u <= S; u += 4) { const y = y0 + Math.sin(u * f * 6.283 / 4 + ph) * a; u ? x.lineTo(u, y) : x.moveTo(u, y); } x.stroke(); } }, true);
const stitchT = () => KEEP.stitch ||= (() => { const c = cv(32, 8), x = c.getContext('2d'); x.fillStyle = '#fff'; x.beginPath(); x.roundRect(6, 2, 19, 4, 2); x.fill(); const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t; })();

// Light inside a car: the footwells and the underside of things see little sky, and at night the screens light what is near them.
const CAB = { glow: { value: new THREE.Color(0, 0, 0) }, env: { value: 1 } };
function inside(m, k) {
  m.userData.box = k; m.customProgramCacheKey = () => 'cab';
  m.onBeforeCompile = s => { s.uniforms.uGlow = CAB.glow; s.uniforms.uEnv = CAB.env;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cab;\nvarying vec2 vCab;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCab = cab;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vCab;\nuniform vec3 uGlow;\nuniform float uEnv;').replace('#include <aomap_fragment>', `#include <aomap_fragment>
{ float ca = vCab.x * uEnv, cs = mix(vCab.x, 1., .3) * uEnv; reflectedLight.indirectDiffuse *= ca; reflectedLight.indirectSpecular *= cs;
#ifdef USE_CLEARCOAT
clearcoatSpecularIndirect *= cs;
#endif
#ifdef USE_SHEEN
sheenSpecularIndirect *= ca;
#endif
reflectedLight.indirectDiffuse += diffuseColor.rgb * uGlow * vCab.y; }`); };
  return m;
}
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// coordinates from the nearest flat side, so every surface gets the same size of grain whatever its own layout
function boxUV(g, k) { const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); let u, v; if (ax >= ay && ax >= az) { u = p.getZ(i); v = p.getY(i); } else if (ay >= az) { u = p.getX(i); v = p.getZ(i); } else { u = p.getX(i); v = p.getY(i); } uv[i * 2] = u * k; uv[i * 2 + 1] = v * k; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }

// Cars from before screens took over get dials, a radio and a thin-rimmed wheel.
const CLASSIC = new Set(['959', '930', 'mustang67', 'ae86', 'supra', '911rs27', 'carreragt']);
// st: stitching; trim: the strip across the dashboard; two: second leather colour; suede: Alcantara on the wheel top; rim, knob: what they are made of
const TRIM = {
  '911gts': { st: '#b4232a', trim: 'alu', suede: 1 }, '911turbos': { st: '#a39783', trim: 'carbon', two: '#3a1c1e' }, '991c4s': { trim: 'alu', st: '#6f7378' },
  '718gt4rs': { st: '#c0161e', trim: 'carbon', suede: 1 }, carreragt: { trim: 'carbon', st: '#9d8a6c', two: '#33281f', knob: 'wood' }, '959': { trim: 'black', st: '#3a3b3d' },
  '930': { trim: 'black', two: '#2e2420', st: '#3b3330' }, amggtr: { st: '#e0b51c', trim: 'carbon', suede: 1 }, mustang67: { trim: 'wood', rim: 'wood', knob: 'wood', st: '#2a2a2a' },
  ae86: { trim: 'black', hide: '#3a3b3f', st: '#46474a' }, supra: { trim: 'black', st: '#2f3032' }, '911gt3rs': { st: '#3fae49', trim: 'carbon', suede: 1 },
  '911rs27': { trim: 'black', st: '#2d2e30' }, '918': { st: '#9fa3a8', trim: 'carbon', suede: 1 }, taycan: { st: '#8e9196', trim: 'alu', two: '#3e362f' },
  panamera: { trim: 'alu', two: '#4f3b2c', st: '#c8bfae' }, cayenne: { trim: 'carbon', st: '#9b2e2a' }, macan: { trim: 'alu', st: '#b02a2a', suede: 1 },
  gt350: { st: '#4a6ea8', trim: 'carbon', suede: 1 }, chiron: { two: '#28324c', trim: 'alu', st: '#aeb3bb' }, huracan: { st: '#d1a419', trim: 'carbon', suede: 1 },
};
const ring2 = (x, cx, cy, r, a0, a1, w, col) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.arc(cx, cy, r, a0, a1); x.stroke(); };
const gearOf = v => v.gear < 0 ? 'R' : v.gear === 0 ? 'N' : v.ev ? 'D' : v.gear;

function drawModern(x, W, H, v) { // digital instruments: rev dial in the middle, speed on the left, grip on the right
  const bg = x.createRadialGradient(W / 2, H * .55, 30, W / 2, H * .55, W * .6); bg.addColorStop(0, '#0e1218'); bg.addColorStop(1, '#020304'); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const cx = W / 2, cy = 214, r = 158, a0 = Math.PI * .72, a1 = Math.PI * 2.28, maxR = v.ev ? v.redline : Math.ceil(v.redline / 1000 + .4) * 1000, f = clamp(v.rpm / maxR, 0, 1), red = v.ev ? 2 : v.redline / maxR, at = t => mix(a0, a1, t), white = '#e9edf2', dim = '#5b6470', steps = v.ev ? 10 : maxR / 1000;
  ring2(x, cx, cy, r + 17, a0, a1, 2, '#252b33'); ring2(x, cx, cy, r + 4, a0, a1, 12, '#121820'); if (red < 1) ring2(x, cx, cy, r + 4, at(red), a1, 12, '#4d1410');
  x.save(); x.shadowColor = f > red ? '#ff3b2f' : '#8fc8ff'; x.shadowBlur = 16; ring2(x, cx, cy, r + 4, a0, at(Math.max(f, .002)), 12, f > red ? '#ff4b35' : '#f1f4f8'); x.restore();
  x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let i = 0; i <= steps * 4; i++) { const t = i / (steps * 4), q = at(t), big = i % 4 === 0, rr = r - 8, hot = t >= red - 1e-6; x.strokeStyle = hot ? '#ff4b35' : big ? white : dim; x.lineWidth = big ? 4 : 2; x.beginPath(); x.moveTo(cx + Math.cos(q) * rr, cy + Math.sin(q) * rr); x.lineTo(cx + Math.cos(q) * (rr - (big ? 18 : 9)), cy + Math.sin(q) * (rr - (big ? 18 : 9))); x.stroke();
    if (big && (!v.ev || (i / 4) % 2 === 0)) { x.fillStyle = hot ? '#ff5a45' : white; x.font = '600 30px BC'; x.fillText(v.ev ? i / 4 * 10 : i / 4, cx + Math.cos(q) * (rr - 42), cy + Math.sin(q) * (rr - 42)); } }
  const q = at(f); x.save(); x.shadowColor = '#ff5a1f'; x.shadowBlur = 10; x.strokeStyle = '#ff6a2a'; x.lineWidth = 6; x.lineCap = 'round'; x.beginPath(); x.moveTo(cx + Math.cos(q) * r * .47, cy + Math.sin(q) * r * .47); x.lineTo(cx + Math.cos(q) * (r - 10), cy + Math.sin(q) * (r - 10)); x.stroke(); x.restore();
  x.fillStyle = '#05070a'; x.beginPath(); x.arc(cx, cy, r * .44, 0, 7); x.fill(); ring2(x, cx, cy, r * .44, 0, 7, 2, '#29303a');
  x.fillStyle = white; x.font = '700 86px BC'; x.fillText(gearOf(v), cx, cy - 4); x.fillStyle = '#8b96a3'; x.font = '600 24px BC'; x.fillText(v.ev ? 'power %' : 'x1000 rpm', cx, cy + r * .82);
  x.fillStyle = white; x.font = '700 120px BC'; x.fillText(Math.round(v.kmh), 190, 192); x.fillStyle = '#8b96a3'; x.font = '600 30px BC'; x.fillText('km/h', 190, 266);
  const bar = (y, k, col) => { x.fillStyle = '#161c24'; x.fillRect(92, y, 196, 7); x.fillStyle = col; x.fillRect(92, y, 196 * clamp(k, 0, 1), 7); }; bar(304, v.load, '#3fd17a'); bar(324, v.brakeOn, '#ff4b35');
  const gx = 834, gy = 200, gr = 88; x.strokeStyle = '#252d37'; x.lineWidth = 2; for (const k of [1, .5]) { x.beginPath(); x.arc(gx, gy, gr * k, 0, 7); x.stroke(); } x.beginPath(); x.moveTo(gx - gr, gy); x.lineTo(gx + gr, gy); x.moveTo(gx, gy - gr); x.lineTo(gx, gy + gr); x.stroke();
  x.save(); x.shadowColor = '#ffb020'; x.shadowBlur = 12; x.fillStyle = '#ffb020'; x.beginPath(); x.arc(gx - clamp(v.accY / 9.81, -1.2, 1.2) * gr * .8, gy - clamp(v.accX / 9.81, -1.2, 1.2) * gr * .8, 9, 0, 7); x.fill(); x.restore();
  x.fillStyle = white; x.font = '600 30px BC'; x.fillText((Math.hypot(v.accX, v.accY) / 9.81).toFixed(1) + ' g', gx, gy + gr + 36);
}
function drawClassic(x, W, H, v, night, top) { // round dials behind glass: speed, revs, oil and fuel
  x.fillStyle = '#030303'; x.fillRect(0, 0, W, H); const ink = night ? '#ffb25e' : '#ecebe6', hand = night ? '#ff7a2a' : '#ff5f14';
  const dial = (cx, cy, r, f, n, label, redAt, text) => {
    const g = x.createLinearGradient(cx - r, cy - r, cx + r, cy + r); g.addColorStop(0, '#e2e5e9'); g.addColorStop(.45, '#5d6167'); g.addColorStop(.55, '#474b51'); g.addColorStop(1, '#d2d5da'); x.strokeStyle = g; x.lineWidth = 10; x.beginPath(); x.arc(cx, cy, r + 7, 0, 7); x.stroke();
    const fg = x.createRadialGradient(cx, cy - r * .35, r * .1, cx, cy, r); fg.addColorStop(0, '#191b1e'); fg.addColorStop(1, '#060607'); x.fillStyle = fg; x.beginPath(); x.arc(cx, cy, r + 2, 0, 7); x.fill();
    const a0 = Math.PI * .75, a1 = Math.PI * 2.25; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let i = 0; i <= n * 2; i++) { const t = i / (n * 2), q = mix(a0, a1, t), big = i % 2 === 0; x.strokeStyle = redAt != null && t >= redAt - 1e-6 ? '#e8392a' : ink; x.lineWidth = big ? 3.5 : 2; x.beginPath(); x.moveTo(cx + Math.cos(q) * (r - 4), cy + Math.sin(q) * (r - 4)); x.lineTo(cx + Math.cos(q) * (r - (big ? 18 : 10)), cy + Math.sin(q) * (r - (big ? 18 : 10))); x.stroke();
      if (big && label) { x.fillStyle = ink; x.font = `600 ${Math.round(r * .2)}px BC`; x.fillText(label(i / 2), cx + Math.cos(q) * r * .66, cy + Math.sin(q) * r * .66); } }
    if (text) { x.fillStyle = '#8c8f94'; x.font = `600 ${Math.round(r * .15)}px BC`; x.fillText(text, cx, cy + r * .46); }
    const q = mix(a0, a1, clamp(f, 0, 1.02)); x.strokeStyle = hand; x.lineWidth = Math.max(3, r * .035); x.lineCap = 'round'; x.beginPath(); x.moveTo(cx - Math.cos(q) * r * .16, cy - Math.sin(q) * r * .16); x.lineTo(cx + Math.cos(q) * (r - 12), cy + Math.sin(q) * (r - 12)); x.stroke(); x.lineCap = 'butt';
    const cg = x.createRadialGradient(cx - 3, cy - 3, 1, cx, cy, r * .1); cg.addColorStop(0, '#dadde1'); cg.addColorStop(1, '#2a2c30'); x.fillStyle = cg; x.beginPath(); x.arc(cx, cy, r * .09, 0, 7); x.fill(); };
  const maxR = Math.ceil(v.redline / 1000 + .4) * 1000, sTop = Math.ceil((top || 260) / 40) * 40;
  dial(512, 196, 160, v.rpm / maxR, maxR / 1000, i => i, v.redline / maxR, 'x1000 rpm'); dial(206, 212, 132, v.kmh / sTop, sTop / 40, i => i * 40, null, 'km/h');
  dial(826, 118, 72, .42 + .3 * clamp(v.rpm / maxR, 0, 1), 4, null, null, 'OIL'); dial(826, 290, 72, .7, 4, null, null, 'FUEL');
  x.fillStyle = '#090909'; x.fillRect(488, 274, 48, 40); x.strokeStyle = '#3c3c3c'; x.lineWidth = 2; x.strokeRect(488, 274, 48, 40); x.fillStyle = ink; x.font = '700 34px BC'; x.textAlign = 'center'; x.fillText(gearOf(v), 512, 295);
}
function drawMid(x, W, H, map, info) { // the centre screen: map, route and lap
  x.fillStyle = '#06080b'; x.fillRect(0, 0, W, H); const d = new Date(), box = (a, b, w, h, r) => { x.beginPath(); x.roundRect(a, b, w, h, r); };
  x.textBaseline = 'middle'; x.font = '600 24px BC'; x.fillStyle = '#c9d1da'; x.textAlign = 'left'; x.fillText(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`, 20, 22); x.textAlign = 'right'; x.fillStyle = '#8b96a3'; x.fillText('21°C', W - 20, 22);
  x.save(); box(14, 44, 380, 286, 16); x.clip(); x.fillStyle = '#0c1117'; x.fillRect(14, 44, 380, 286); if (map?.width) { const k = Math.min(380 / map.width, 286 / map.height) * 1.08; x.drawImage(map, 14 + (380 - map.width * k) / 2, 44 + (286 - map.height * k) / 2, map.width * k, map.height * k); } x.restore();
  const card = (y, h, title, val, sub) => { x.fillStyle = '#10151c'; box(406, y, W - 420, h, 14); x.fill(); x.textAlign = 'left'; x.fillStyle = '#8b96a3'; x.font = '600 22px BC'; x.fillText(title, 424, y + 26); x.fillStyle = '#eef2f6'; x.font = '700 38px BC'; x.fillText(val, 424, y + 66, W - 450); if (sub) { x.fillStyle = '#8b96a3'; x.font = '600 24px BC'; x.fillText(sub, 424, y + 104, W - 450); } };
  card(44, 136, 'Route', info.name || '', ''); card(192, 138, 'Lap', info.lap || '', info.best ? 'Best  ' + info.best : '');
}
function drawRadio(x, W, H, info, night) { x.fillStyle = '#0b0602'; x.fillRect(0, 0, W, H); x.fillStyle = night ? '#ffad42' : '#ff9a2e'; x.font = '700 40px BC'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('LAP ' + (info.lap || ''), W / 2, H / 2 + 2); }

// car: the built model; c: its specification; right: steering wheel on the right
export function buildCabin(car, c, right, colour) {
  const G = new THREE.Group(), ud = car.userData, P = ud.P, L = c.Len, s = c.shape, off = ud.off, side = right ? -1 : 1, st = TRIM[c.id] || {}, old = CLASSIC.has(c.id), lit = [];
  const std = (o, k = 16) => inside(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...o }), k), phy = (o, k = 16) => inside(new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, ...o }), k);
  const hide = std({ color: st.hide || '#2a2b2e', roughness: .48, bumpMap: grainT(), bumpScale: 1 }, 18), two = st.two ? std({ color: st.two, roughness: .52, bumpMap: grainT(), bumpScale: 1 }, 18) : hide;
  const suede = phy({ color: '#333438', roughness: 1, sheen: 1, sheenRoughness: .55, sheenColor: '#6e7075', bumpMap: fuzzT(), bumpScale: .6 }, 30), head = old ? std({ color: '#3b3c3f', roughness: .92, bumpMap: fuzzT(), bumpScale: .4 }, 30) : std({ color: '#333438', roughness: 1, bumpMap: fuzzT(), bumpScale: .6 }, 30);   // the roof lining: suede to look at, but too big an area to pay for the sheen
  const plast = std({ color: '#222326', roughness: .66, bumpMap: grainT(), bumpScale: .45 }, 40), rubber = std({ color: '#08080a', roughness: .9 }), piano = phy({ color: '#040405', roughness: .07, clearcoat: 1, clearcoatRoughness: .03 });
  const alu = std({ color: '#c4c8cd', roughness: .26, metalness: 1 }), dalu = std({ color: '#5f6368', roughness: .34, metalness: 1 }), chrome = std({ color: '#f1f3f5', roughness: .05, metalness: 1 }), wood = phy({ map: woodT(), roughness: .42, clearcoat: 1, clearcoatRoughness: .05 }, 3), lens = std({ color: '#cfd3d8', roughness: .35 });
  const trim = st.trim === 'carbon' ? phy({ map: carbonT(), roughness: .3, clearcoat: 1, clearcoatRoughness: .04 }, 45) : st.trim === 'wood' ? wood : st.trim === 'black' ? piano : alu;
  const stitch = std({ color: st.st || '#74777c', roughness: .7, alphaMap: stitchT(), alphaTest: .5 }, 0), mark = std({ color: '#d6ae0c', roughness: .6 });
  const screenM = t => { const m = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: t, emissiveIntensity: 1.15, roughness: .14, metalness: 0 }); lit.push(m); return m; };
  const add = (g, m, x = 0, y = 0, z = 0, to = G) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.userData.cabin = 1; to.add(o); return o; };
  const put = (g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, to = G) => { if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz); return add(g.translate(x, y, z), m, 0, 0, 0, to); };
  const soft = g => toCreasedNormals(g, .7);   // extrusions come out faceted: round the curves, keep the edges
  const rbox = (w, h, d, r, b = .004) => soft(new THREE.ExtrudeGeometry(roundRect(w - b * 2, h - b * 2, Math.max(.0008, Math.min(r, w / 2 - b, h / 2 - b) - b)), { depth: Math.max(.0008, d - b * 2), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 6 }).translate(0, 0, -(d - b * 2) / 2));
  const mk = (v, ix, flip) => { if (flip) for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]]; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); return g; };
  const tube = (pts, r, m, seg = 24, to = G) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), seg, r, 10), m, 0, 0, 0, to);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const seam = (pts, outs, to = G, w = .0024) => { const v = [], uv = [], ix = []; let d = 0; pts.forEach((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], t = V3().subVectors(b, a).normalize(), o = outs[i] || outs, n = V3().crossVectors(t, o).normalize().multiplyScalar(w / 2), q = p.clone().addScaledVector(o, .0012); if (i) d += p.distanceTo(pts[i - 1]); v.push(q.x + n.x, q.y + n.y, q.z + n.z, q.x - n.x, q.y - n.y, q.z - n.z); uv.push(d / .0095, 0, d / .0095, 1); if (i) { const k = i * 2; ix.push(k - 2, k - 1, k, k - 1, k + 1, k); } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return add(g, stitch, 0, 0, 0, to); };
  const Z = z => off - z, zb = s.cowl * L + .10, zf = s.rf * L - .01, zr = Math.min(s.rr, .66) * L, A = P(zb), B = P(zf);
  const ex = side * Math.min(.37, B.ew * .60), ey = B.top - .205, ez = zf + Math.max(.34, (s.rp - s.rf) * L + .10), eye = V3(ex, ey, Z(ez));
  const dw = A.bw * 2 - .16, ty = Math.min(A.edge, ey - .235) - .012, dz = Math.max(.34, ez - zb - .72), face = Z(zb + dz), wy = Math.min(ey - .275, ty - .035), wz = Z(ez) + .47;

  for (const q of [1, -1]) { // windscreen pillars, roof rails, and the doors with their sills, armrests and handles
    tube([[q * (A.ew + .015), A.edge - .03, Z(zb + .1)], [q * mix(A.ew, B.ew, .5) * 1.005, mix(A.edge, B.edge, .56), Z(mix(zb, zf, .52))], [q * (B.ew + .01), B.edge - .012, Z(zf + .03)]], .025, head);
    const rail = []; for (let i = 0; i < 12; i++) { const z = mix(zf - .02, zr + .25, i / 11), p = P(z); rail.push([q * (p.ew - .01), p.edge - .022, Z(z)]); } tube(rail, .027, head);
    const loft = (prof, m, n = 20) => { const v = [], ix = []; let k = 0; for (let i = 0; i <= n; i++) { const z = mix(zb - .06, zr + .3, i / n), pr = prof(P(z)); k = pr.length; for (const [w, h] of pr) v.push(q * w, h, Z(z)); } for (let i = 0; i < n; i++) for (let j = 0; j < k - 1; j++) { const a = i * k + j; ix.push(a, a + 1, a + k, a + 1, a + k + 1, a + k); } return add(mk(v, ix, q > 0), m); };
    loft(p => [[p.bw, p.belt - .004], [p.bw - .075, p.belt + .012], [p.bw - .10, p.belt - .03], [p.bw - .088, p.belt - .10]], hide);
    loft(p => [[p.bw - .088, p.belt - .10], [p.bw - .09, p.belt - .16], [p.bw - .14, p.belt - .24], [p.bw - .13, p.belt - .5]], two);
    { const sp = []; for (let i = 0; i <= 16; i++) { const z = mix(zb - .03, zr + .25, i / 16), p = P(z); sp.push(V3(q * (p.bw - .09), p.belt - .0132, Z(z))); } seam(sp, V3(-q * .86, .51, 0)); }
    const za = mix(zb, ez, .30), zc = ez + .28, pm = P((za + zc) / 2), ax = q * (pm.bw - .15), ay = pm.belt - .205;
    put(rbox(.07, .042, zc - za, .016, .006), hide, ax, ay, Z((za + zc) / 2)); seam([V3(ax - q * .029, ay + .0205, Z(za + .03)), V3(ax - q * .029, ay + .0205, Z(zc - .03))], V3(-q * .4, .9, 0));
    put(rbox(.05, .012, .085, .006, .002), piano, ax + q * .004, ay + .026, Z(za + .07)); for (const d of [-.018, .018]) put(new THREE.BoxGeometry(.014, .007, .018), plast, ax + q * .004, ay + .034, Z(za + .07) + d);
    const zh = mix(zb, ez, .52), ph = P(zh); put(rbox(.03, .045, .13, .012, .003), piano, q * (ph.bw - .108), ph.belt - .095, Z(zh)); put(new THREE.CylinderGeometry(.0055, .0055, .11, 10), chrome, q * (ph.bw - .12), ph.belt - .088, Z(zh), Math.PI / 2);
    const pk = P(zb + .14); put(new THREE.CircleGeometry(.055, 32), rubber, q * (pk.bw - .138), pk.belt - .37, Z(zb + .14), 0, Math.PI / 2); put(new THREE.TorusGeometry(.058, .004, 8, 40), old ? plast : dalu, q * (pk.bw - .139), pk.belt - .37, Z(zb + .14), 0, Math.PI / 2);
    const ts = []; for (let i = 0; i <= 12; i++) { const z = mix(zb - .02, zr + .2, i / 12), p = P(z); ts.push([q * (p.bw - .089), p.belt - .105, Z(z)]); } tube(ts, .0035, c.id === 'mustang67' ? chrome : old ? plast : dalu, 30);
  }
  { // scuttle: closes the space between the dashboard and the foot of the windscreen
    const z = zb, p = P(z), v = [], ix = [], m = 24, low = A.edge - .42; for (let k = 0; k <= m; k++) { const t = k / m * 2 - 1, a = Math.abs(t), y = (a > .74 ? mix(mix(p.edge, p.top, .62), p.edge, (a - .74) / .26) : mix(p.top, mix(p.edge, p.top, .62), (a / .74) ** 2)) - .022; v.push(t * (p.ew + .03), y, Z(z), t * (p.ew + .03), y - .008, Z(z + .10), t * (p.ew + .03), low, Z(z + .12)); if (k < m) for (let i = 0; i < 2; i++) { const b = k * 3 + i; ix.push(b, b + 1, b + 3, b + 1, b + 4, b + 3); } }
    add(mk(v, ix, true), plast);
  }
  { // headlining, the strip above the windscreen, sun visors and the roof console
    const v = [], ix = [], n = 10, m = 12; for (let i = 0; i <= n; i++) { const z = mix(zf - .03, zr + .25, i / n), p = P(z); for (let k = 0; k <= m; k++) { const t = k / m * 2 - 1; v.push(t * p.ew, mix(p.top, p.edge, t * t) - .03, Z(z)); } }
    for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) { const a = i * (m + 1) + k; ix.push(a, a + 1, a + m + 1, a + 1, a + m + 2, a + m + 1); } add(mk(v, ix, true), head);
    tube([...Array(11)].map((_, i) => { const t = i / 5 - 1; return [t * B.ew, mix(B.top, B.edge, t * t) - .024, Z(zf - .01)]; }), .02, head, 40);
    for (const q of [1, -1]) put(rbox(.33, .135, .016, .03, .005), head, q * B.ew * .47, mix(B.top, B.edge, .22) - .05, Z(zf + .085), -Math.PI / 2 + .06);
    put(rbox(.17, .10, .03, .015, .006), plast, 0, B.top - .048, Z(zf + .11), -Math.PI / 2); for (const q of [1, -1]) put(new THREE.CircleGeometry(.017, 24), lens, q * .045, B.top - .0645, Z(zf + .11), Math.PI / 2);
  }
  { // dashboard: a leather top that rolls over towards you, a trim strip, a softer lower half
    const across = (sh, m) => add(soft(new THREE.ExtrudeGeometry(sh, { depth: dw, bevelEnabled: false, curveSegments: 14 }).translate(0, 0, -dw / 2).rotateY(Math.PI / 2)), m, 0, ty, Z(zb));
    const a = new THREE.Shape(); a.moveTo(-.20, -.06); a.lineTo(0, 0); a.bezierCurveTo(dz * .5, .035, dz * .8, .02, dz, -.035); a.bezierCurveTo(dz + .05, -.06, dz + .035, -.10, dz, -.115); a.lineTo(dz - .05, -.13); a.lineTo(-.20, -.13); a.lineTo(-.20, -.06); across(a, old ? plast : hide);
    const b = new THREE.Shape(); b.moveTo(dz - .02, -.14); b.bezierCurveTo(dz + .03, -.20, dz + .02, -.33, dz - .10, -.44); b.lineTo(-.20, -.44); b.lineTo(-.20, -.14); b.lineTo(dz - .02, -.14); across(b, plast);
    put(new THREE.BoxGeometry(dw - .012, old ? .05 : .026, .022), trim, 0, ty - (old ? .14 : .128), face - .005); if (!old || st.trim === 'wood') put(new THREE.BoxGeometry(dw - .012, .0035, .024), old ? chrome : alu, 0, ty - .1145, face - .006);
    if (!old) seam([V3(-dw / 2 + .03, ty - .0465, face - .0195), V3(dw / 2 - .03, ty - .0465, face - .0195)], V3(0, .74, -.67));
  }
  const vent = (x, y, z, r) => { put(new THREE.TorusGeometry(r, .0062, 10, 40), chrome, x, y, z); put(new THREE.CylinderGeometry(r, r, .03, 40, 1, true), rubber, x, y, z + .015, Math.PI / 2); put(new THREE.CircleGeometry(r, 40), rubber, x, y, z + .004); for (const i of [-1, 0, 1]) put(new THREE.BoxGeometry(r * 1.86 * Math.sqrt(1 - (i * .5) ** 2), .0032, .012), alu, x, y + i * r * .5, z - .003); put(new THREE.CylinderGeometry(.0075, .0075, .016, 16), alu, x, y, z - .007, Math.PI / 2); };
  const slot = (x, y, z, w, h) => { put(rbox(w + .014, h + .014, .014, .009, .003), piano, x, y, z + .007); put(new THREE.PlaneGeometry(w, h), rubber, x, y, z - .001); for (const i of [-1, 1]) put(new THREE.BoxGeometry(w - .004, .003, .01), alu, x, y + i * h * .22, z - .006); };
  for (const q of [1, -1]) vent(q * (dw / 2 - .085), ty - .088, face - .038, old ? .036 : .041);
  let mid = null, midT = null;
  if (!old) { // centre stack: screen, vents and climate controls on a gloss black panel
    put(rbox(.32, .30, .09, .02, .006), piano, 0, ty - .17, face - .011);
    mid = cv(640, 344); midT = new THREE.CanvasTexture(mid); midT.colorSpace = THREE.SRGBColorSpace; midT.anisotropy = 8;
    const o = add(unitUV(new THREE.ShapeGeometry(roundRect(.29, .152, .01), 6)), screenM(midT), 0, ty - .095, face - .0575); o.rotation.y = Math.PI;
    for (const q of [1, -1]) slot(q * .072, ty - .212, face - .0575, .12, .03);
    for (const x of [-.10, -.05, 0, .05, .10]) put(new THREE.CylinderGeometry(.0085, .0085, .012, 20), alu, x, ty - .262, face - .062, Math.PI / 2);
    for (const q of [1, -1]) put(new THREE.TorusGeometry(.016, .0035, 8, 28), alu, q * .135, ty - .262, face - .059);
  } else { // a radio with an amber display, two small vents and the heater slides
    put(rbox(.26, .23, .07, .012, .004), st.trim === 'wood' ? wood : plast, 0, ty - .19, face - .005);
    put(rbox(.185, .055, .02, .006, .003), piano, 0, ty - .15, face - .049);
    mid = cv(256, 64); midT = new THREE.CanvasTexture(mid); midT.colorSpace = THREE.SRGBColorSpace;
    const o = add(unitUV(new THREE.PlaneGeometry(.09, .0225)), screenM(midT), 0, ty - .15, face - .0595); o.rotation.y = Math.PI;
    for (const q of [1, -1]) put(new THREE.CylinderGeometry(.0105, .0105, .012, 24), chrome, q * .071, ty - .15, face - .062, Math.PI / 2);
    for (const q of [1, -1]) vent(q * .075, ty - .228, face - .047, .024);
    put(new THREE.BoxGeometry(.17, .022, .01), plast, 0, ty - .285, face - .043); for (const x of [-.05, 0, .05]) put(new THREE.BoxGeometry(.008, .016, .012), chrome, x, ty - .285, face - .05);
  }
  // instruments under a hood
  const clu = cv(1024, 400), cluT = new THREE.CanvasTexture(clu); cluT.colorSpace = THREE.SRGBColorSpace; cluT.anisotropy = 8; const cz = face - .02, cy = ty + .004;
  { const hw = old ? .215 : .205, hh = old ? .08 : .088, hood = new THREE.Shape(); hood.absellipse(0, 0, hw, hh, 0, Math.PI); hood.lineTo(-(hw - .012), 0); hood.absellipse(0, 0, hw - .012, hh - .012, Math.PI, 0, true);
    add(soft(new THREE.ExtrudeGeometry(hood, { depth: .17, bevelEnabled: true, bevelSize: .004, bevelThickness: .004, bevelSegments: 2, curveSegments: 28 })), old ? plast : hide, ex, cy, cz - .045);
    if (!old) { const sp = [], so = []; for (let i = 1; i < 28; i++) { const a = i / 28 * Math.PI, nx = Math.cos(a) / hw, ny = Math.sin(a) / hh, l = Math.hypot(nx, ny); sp.push(V3(ex + Math.cos(a) * (hw + .0035), cy + Math.sin(a) * (hh + .0035), cz - .032)); so.push(V3(nx / l, ny / l, 0)); } seam(sp, so); }
    const o = add(unitUV(new THREE.ShapeGeometry(roundRect(.375, .145, .012), 6)), screenM(cluT), ex, cy - .004, cz - .030); o.rotation.set(.14, Math.PI, 0); o.scale.setScalar(.92);
    put(new THREE.PlaneGeometry(.40, .20), plast, ex, cy - .01, cz + .05); }
  // steering wheel: a stitched rim, thicker where the hands go, flat at the bottom on modern cars
  const wheel = new THREE.Group(), spin = new THREE.Group(), wr = .178; wheel.position.set(ex, wy, wz); wheel.rotation.x = .40; wheel.add(spin); G.add(wheel);
  const fat = a => { const d = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))), g = Math.exp(-(((Math.min(d, Math.PI - d)) / .33) ** 2)); return old ? [.0128, .0128] : [.0175 + .0028 * g, .0205 + .0032 * g]; };
  const ring = (a0, a1, m, fatF, flat, seams) => { const N = Math.max(6, Math.ceil((a1 - a0) / (Math.PI * 2) * 110)), M = 12, v = [], nn = [], uv = [], ix = [], sp = seams ? seams.map(() => []) : [], so = seams ? seams.map(() => []) : [];
    const at = a => { const x = Math.cos(a) * wr; let y = Math.sin(a) * wr; if (flat && y < -wr * .86) y = -wr * .86 + (y + wr * .86) * .15; return [x, y]; };
    for (let i = 0; i <= N; i++) { const a = mix(a0, a1, i / N), [x, y] = at(a), [x2, y2] = at(a + .002), [x1, y1] = at(a - .002), tx = x2 - x1, ty2 = y2 - y1, tl = Math.hypot(tx, ty2) || 1, rx = ty2 / tl, ry = -tx / tl, [hw, hd] = fatF(a);
      for (let j = 0; j <= M; j++) { const t = j / M * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t), nx = rx * cs / hw, ny = ry * cs / hw, nz = sn / hd, l = Math.hypot(nx, ny, nz); v.push(x + rx * cs * hw, y + ry * cs * hw, sn * hd); nn.push(nx / l, ny / l, nz / l); uv.push(i / N, j / M); }
      (seams || []).forEach((t, k) => { const cs = Math.cos(t), sn = Math.sin(t), nx = rx * cs / hw, ny = ry * cs / hw, nz = sn / hd, l = Math.hypot(nx, ny, nz); sp[k].push(V3(x + rx * cs * hw, y + ry * cs * hw, sn * hd)); so[k].push(V3(nx / l, ny / l, nz / l)); });
      if (i < N) for (let j = 0; j < M; j++) { const p = i * (M + 1) + j; ix.push(p, p + M + 1, p + 1, p + 1, p + M + 1, p + M + 2); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); add(g, m, 0, 0, 0, spin);
    sp.forEach((p, k) => seam(p, so[k], spin, .0018)); };
  const rimM = st.rim === 'wood' ? wood : hide;
  if (old) ring(0, Math.PI * 2, rimM, fat, false, st.rim === 'wood' ? null : [Math.PI + .45]);
  else { ring(Math.PI / 2 - .6, Math.PI / 2 + .6, st.suede ? suede : hide, fat, true, [Math.PI + .45]); ring(Math.PI / 2 + .6, Math.PI * 2.5 - .6, hide, fat, true, [Math.PI + .45]); if (st.suede) ring(Math.PI / 2 - .035, Math.PI / 2 + .035, mark, a => fat(a).map(v => v + .0007), true); }
  if (!old) {
    for (const q of [1, -1]) { const sh = new THREE.Shape(); sh.moveTo(.04, -.028); sh.lineTo(wr - .012, -.017); sh.quadraticCurveTo(wr + .002, 0, wr - .012, .017); sh.lineTo(.04, .026); sh.lineTo(.04, -.028);
      const g = soft(new THREE.ExtrudeGeometry(sh, { depth: .012, bevelEnabled: true, bevelSize: .004, bevelThickness: .004, bevelSegments: 3, curveSegments: 6 })); if (q < 0) g.rotateZ(Math.PI); put(g, hide, 0, -.008, -.012, 0, 0, 0, spin);
      put(rbox(.06, .038, .006, .007, .002), piano, q * .088, -.007, -.0205, 0, 0, 0, spin); for (const [dx, dy] of [[-.013, .008], [.013, .008], [-.013, -.008], [.013, -.008]]) put(rbox(.018, .011, .004, .003, .001), plast, q * .088 + dx, -.007 + dy, -.0245, 0, 0, 0, spin); }
    for (const d of [-.17, .17]) put(new THREE.BoxGeometry(.011, .125, .007).translate(0, -.0975, 0), alu, 0, 0, -.006, 0, 0, d, spin);
    const hb = new THREE.Shape(); hb.absellipse(0, 0, .062, .05, 0, Math.PI * 2); put(soft(new THREE.ExtrudeGeometry(hb, { depth: .02, bevelEnabled: true, bevelSize: .008, bevelThickness: .008, bevelSegments: 4, curveSegments: 28 })), hide, 0, 0, -.034, 0, 0, 0, spin);
    for (const q of [1, -1]) put(rbox(.026, .072, .004, .01, .0015), st.trim === 'carbon' ? trim : dalu, q * .133, -.014, .030, 0, 0, -q * .12, spin);
  } else {
    const four = /^(930|911rs27|959|supra|carreragt)$/.test(c.id), angs = four ? [.42, Math.PI - .42, Math.PI + .42, -.42] : [0, Math.PI, -Math.PI / 2], spokeM = c.id === 'mustang67' ? alu : plast;
    for (const a of angs) put(new THREE.BoxGeometry(wr - .05, four ? .026 : .022, .006).translate((wr - .05) / 2 + .045, 0, 0), spokeM, 0, 0, -.004, 0, 0, a, spin);
    const big = c.id === 'supra' || c.id === 'ae86'; put(new THREE.CylinderGeometry(big ? .07 : .055, big ? .075 : .06, .03, 36), big ? hide : plast, 0, 0, -.019, Math.PI / 2, 0, 0, spin); if (!big) put(new THREE.TorusGeometry(.051, .0022, 8, 40), c.id === 'mustang67' ? chrome : dalu, 0, 0, -.034, 0, 0, 0, spin);
  }
  put(new THREE.CircleGeometry(.0125, 28), chrome, 0, 0, old ? -.0345 : -.0425, 0, Math.PI, 0, spin); put(new THREE.TorusGeometry(.0135, .0016, 6, 28), chrome, 0, 0, old ? -.0345 : -.0425, 0, 0, 0, spin);
  put(new THREE.CylinderGeometry(.03, .036, .22, 20), plast, 0, 0, .12, Math.PI / 2, 0, 0, wheel);   // the column does not turn
  for (const q of [1, -1]) put(new THREE.CylinderGeometry(.006, .008, .14, 10), plast, q * .095, .015, .085, 0, 0, Math.PI / 2 + q * .15, wheel);
  // centre console and gear lever, where the driver's hand goes to change gear
  const lx = ex * .14, ly = wy - .215, lz = wz - .10, yc = ly - .115;
  { const z0 = face + .02, z1 = lz + .16, z2 = Z(ez) - .05, yt = ty - .30, yb = yc - .26, sh = new THREE.Shape(); sh.moveTo(-z0, yt); sh.lineTo(-z1, yc); sh.lineTo(-z2, yc); sh.lineTo(-z2, yb); sh.lineTo(-z0, yb); sh.lineTo(-z0, yt);
    add(soft(new THREE.ExtrudeGeometry(sh, { depth: .21, bevelEnabled: true, bevelSize: .012, bevelThickness: .012, bevelSegments: 3 }).translate(0, 0, -.105).rotateY(Math.PI / 2)), two);
    const len = Math.hypot(z0 - z1, yt - yc), th = Math.atan2(yc - yt, z0 - z1), nY = Math.cos(th), nZ = Math.sin(th); put(new THREE.BoxGeometry(.18, .006, len - .04), piano, 0, (yt + yc) / 2 + nY * .015, (z0 + z1) / 2 + nZ * .015, th);
    put(new THREE.BoxGeometry(.17, .006, z1 - z2 - .08), piano, 0, yc + .015, (z1 + z2) / 2 - .01);
    put(new THREE.CylinderGeometry(old ? .042 : .038, old ? .058 : .052, old ? .07 : .045, 24), hide, lx, yc + (old ? .05 : .035), lz);
    put(new THREE.CylinderGeometry(.0075, .0075, Math.max(.02, ly - yc - .03), 12), old ? chrome : alu, lx, (ly + yc) / 2, lz);
    put(new THREE.SphereGeometry(old ? .024 : .026, 24, 16).scale(1, old ? 1 : .78, old ? 1 : 1.15), st.knob === 'wood' ? wood : hide, lx, ly - .004, lz); if (!old) put(new THREE.CircleGeometry(.017, 24), alu, lx, ly + .0165, lz, -Math.PI / 2); }
  // rear-view mirror on the windscreen, turned halfway towards the driver
  const mir = new THREE.Group(); mir.position.set(0, B.top - .105, Z(zf - .085)); G.add(mir);
  add(soft(new THREE.ExtrudeGeometry(roundRect(.245, .066, .028), { depth: .018, bevelEnabled: true, bevelSize: .005, bevelThickness: .007, bevelSegments: 3 })), piano, 0, 0, 0, mir); add(new THREE.CylinderGeometry(.009, .012, .09, 10), plast, 0, .062, .03, mir).rotation.x = -.5;
  mir.rotation.set(.06, -Math.atan2(eye.x, mir.position.z - eye.z) * .5, 0);

  mergeCar(spin, false); mergeCar(wheel, false); mergeCar(G, false); G.updateMatrixWorld(true);
  { // how much sky and screen light each corner of the cabin gets, and grain the same size everywhere
    const p = V3(), n = V3(), d = V3(), nm = new THREE.Matrix3(), cl = V3(ex, cy, cz - .03), md = V3(0, ty - .1, face - .06), lo = A.belt - .55, hi = A.belt - .02;
    G.traverse(o => { if (!o.isMesh || o.material.userData.box === undefined) return; const g = o.geometry, P0 = g.attributes.position, N0 = g.attributes.normal, cab = new Float32Array(P0.count * 2); nm.getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < P0.count; i++) { p.fromBufferAttribute(P0, i).applyMatrix4(o.matrixWorld); n.fromBufferAttribute(N0, i).applyMatrix3(nm).normalize();
        const under = smooth(0, .16, p.z - face) * smooth(0, .10, ty - .02 - p.y), ao = mix(.2, 1, smooth(lo, hi, p.y)) * (1 - .75 * under) * (1 - .55 * Math.max(0, -n.y));
        const lightOf = (c0, r, k) => k * Math.exp(-p.distanceTo(c0) / r) * (.35 + .65 * Math.max(0, n.dot(d.copy(c0).sub(p).normalize())));
        cab[i * 2] = clamp(ao, .08, 1); cab[i * 2 + 1] = clamp(lightOf(cl, .22, .9) + lightOf(md, .25, old ? .25 : .6), 0, 1); }
      g.setAttribute('cab', new THREE.BufferAttribute(cab, 2)); if (o.material.userData.box) boxUV(g, o.material.userData.box); });
  }
  G.traverse(o => { o.castShadow = false; o.receiveShadow = true; o.userData.cabin = 1; noMirror(o); });

  // Seen from the driver's seat the body is not drawn, but its roof and pillars still have to keep the sun off the cabin:
  // copies of the outside panels that only ever draw into the shadow map.
  if (!ud.shade) { const shell = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, shadowSide: THREE.DoubleSide }); ud.shade = [];
    for (const o of ud.inside?.out || []) { if (!o.isMesh || !o.castShadow || !o.geometry?.attributes.position || o.isInstancedMesh) continue; const g = o.geometry, Pp = g.attributes.position, I = g.index, keep = [], tri = (I ? I.count : Pp.count) / 3, id = k => I ? I.getX(k) : k;
      for (let t = 0; t < tri; t++) { const a = id(t * 3), b = id(t * 3 + 1), e = id(t * 3 + 2), x = (Pp.getX(a) + Pp.getX(b) + Pp.getX(e)) / 3, y = (Pp.getY(a) + Pp.getY(b) + Pp.getY(e)) / 3, zn = off - (Pp.getZ(a) + Pp.getZ(b) + Pp.getZ(e)) / 3, p = P(clamp(zn, 0, L)), hw = mix(p.bw, p.ew, clamp((y - p.belt) / Math.max(.05, p.edge - p.belt), 0, 1)) - .06;
        if (Math.abs(x) < hw && y > p.b + .08 && y < p.top - .06 && zn > zb - .3 && zn < zr + .45) continue; keep.push(a, b, e); }
      if (!keep.length) continue; const pg = new THREE.BufferGeometry(), cnt = keep.length; pg.setAttribute('position', Pp); pg.setIndex(keep); pg.computeBoundingSphere(); pg.setDrawRange(0, 0);
      const m = new THREE.Mesh(pg, shell); m.castShadow = true; m.receiveShadow = false; m.visible = false; m.frustumCulled = false; m.matrixAutoUpdate = false; m.matrix.copy(o.matrix);
      m.onBeforeShadow = () => pg.setDrawRange(0, cnt); m.onAfterShadow = () => pg.setDrawRange(0, 0); instShadow(m); noMirror(m); o.parent.add(m); ud.shade.push(m); } }

  let t0 = 0, n = 0, dark = false; G.visible = false; if (ud.inside) ud.inside.seats.scale.x = side; ud.driver?.place(side);
  Object.assign(G.userData, { eye, centre(on) { mir.visible = on; }, show(on) { G.visible = on; ud.inside?.out.forEach(o => o.visible = !on); ud.inside?.in?.forEach(o => o.visible = on); ud.shade?.forEach(o => o.visible = on); ud.driver?.view(on); },
    night(on) { dark = on; CAB.env.value = on ? .35 : 1; CAB.glow.value.set(on ? '#6f8fc4' : '#000000').multiplyScalar(on ? 4 : 0); lit.forEach(m => m.emissiveIntensity = on ? .62 : 1.15); ud.driver?.night(on); t0 = 0; },
    update(v, steer, map, dt, info) {
      spin.rotation.z = (ud.driver ? ud.driver.st : steer) * 2.1; if ((t0 -= dt) > 0) return; t0 = 1 / 30; const x = clu.getContext('2d'); if (old) drawClassic(x, 1024, 400, v, dark, c.top); else drawModern(x, 1024, 400, v); cluT.needsUpdate = true; if (n++ % 6) return;
      if (old) drawRadio(mid.getContext('2d'), 256, 64, info, dark); else drawMid(mid.getContext('2d'), 640, 344, map, info); midT.needsUpdate = true;
    },
    mirror(tex) { const o = new THREE.Mesh(unitUV(new THREE.ShapeGeometry(roundRect(.238, .060, .026), 8)), glass(tex, 1)); o.position.z = -.0085; o.rotation.y = Math.PI; o.userData.cabin = 1; noMirror(o); mir.add(o); } });
  return G;
}
/* ---------- cars whose model has a finished interior ---------- */
// You sit in the real thing: its own steering wheel turns, and its screens, dials and mirrors come alive.
// eye: height and place of the driver's eyes; glow: where the light of the instruments comes from at night; screens: what they show, their middle, the way they face, width, height
const REAL = {
  c458: { eye: [1.02, .045], glow: [.345, .81, .76], screens: [['revs', [.345, .818, .8495], [0, .17, -.985], .108, .108], ['info', [.475, .790, .8375], [0, .17, -.985], .108, .080], ['speed', [.2155, .790, .8375], [0, .17, -.985], .108, .080]] },
  cspy: { eye: [.97, -.03], glow: [.36, .82, .68], screens: [['wide', [.36, .775, .7575], [0, .41, -.91], .28, .098], ['nav', [0, .55, .545], [0, .84, -.54], .122, .18]] },
  ci8r: { w: 1.2, eye: [1.07, -.12], glow: [.395, .90, .56], screens: [['wide', [.395, .8555, .6505], [0, .19, -.98], .262, .128], ['nav', [-.015, .92, .652], [.22, .19, -.96], .2155, .082]], mid: [[-.0035, 1.1435, .3262], [0, -.073, -.997], .238, .047] },
};
const WHITE = '#eef2f6', GREY = '#8b96a3';
function drawRevs(x, S, v) { // a yellow dial with a red hand, like the real one
  const c = S / 2, r = S * .455, a0 = Math.PI * .70, a1 = Math.PI * 2.14, top = Math.ceil(v.redline / 1000 + .4), at = t => mix(a0, a1, t); x.fillStyle = '#070708'; x.fillRect(0, 0, S, S);
  const m = x.createLinearGradient(0, 0, S, S); m.addColorStop(0, '#e8ebee'); m.addColorStop(.4, '#4d5157'); m.addColorStop(.6, '#7b8087'); m.addColorStop(1, '#dfe2e6'); ring2(x, c, c, r + S * .022, 0, 7, S * .03, m);
  const f = x.createRadialGradient(c, c * .8, r * .1, c, c, r); f.addColorStop(0, '#ffd426'); f.addColorStop(1, '#e2a200'); x.fillStyle = f; x.beginPath(); x.arc(c, c, r, 0, 7); x.fill(); const red = v.redline / 1000 / top; ring2(x, c, c, r * .955, at(red), a1, S * .03, '#d0160c');
  x.textAlign = 'center'; x.textBaseline = 'middle'; for (let i = 0; i <= top * 5; i++) { const q = at(i / (top * 5)), big = i % 5 === 0, l = big ? .13 : .065; x.strokeStyle = '#111214'; x.lineWidth = S * (big ? .013 : .006); x.beginPath(); x.moveTo(c + Math.cos(q) * r * .97, c + Math.sin(q) * r * .97); x.lineTo(c + Math.cos(q) * r * (.97 - l), c + Math.sin(q) * r * (.97 - l)); x.stroke(); if (big) { x.fillStyle = i / 5 / top >= red - 1e-6 ? '#c4140b' : '#111214'; x.font = `italic 700 ${S * .105 | 0}px BC`; x.fillText(i / 5, c + Math.cos(q) * r * .70, c + Math.sin(q) * r * .70); } }
  x.fillStyle = '#23242a'; x.font = `600 ${S * .045 | 0}px BC`; x.fillText('rpm x 1000', c, c - r * .30); x.fillStyle = '#08090b'; x.beginPath(); x.roundRect(c - S * .085, c + r * .30, S * .17, S * .19, S * .02); x.fill(); x.fillStyle = WHITE; x.font = `700 ${S * .17 | 0}px BC`; x.fillText(gearOf(v), c, c + r * .30 + S * .10);
  const q = at(clamp(v.rpm / 1000 / top, 0, 1.01)); x.save(); x.translate(c, c); x.rotate(q); x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = S * .012; x.shadowOffsetY = S * .008; x.fillStyle = '#d3170c'; x.beginPath(); x.moveTo(-r * .22, -S * .013); x.lineTo(r * .90, -S * .004); x.lineTo(r * .90, S * .004); x.lineTo(-r * .22, S * .013); x.fill(); x.restore();
  const h = x.createRadialGradient(c - S * .015, c - S * .02, 1, c, c, S * .06); h.addColorStop(0, '#5b5f66'); h.addColorStop(1, '#0c0d0f'); x.fillStyle = h; x.beginPath(); x.arc(c, c, S * .055, 0, 7); x.fill();
}
const plainBg = (x, W, H) => { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0d1116'); g.addColorStop(1, '#030405'); x.fillStyle = g; x.fillRect(0, 0, W, H); x.textBaseline = 'middle'; };
function drawInfo(x, W, H, v, map, info, K) { // forces, temperatures and pedals
  plainBg(x, W, H); const gx = W * .30, gy = H * .46, gr = H * .30; ring2(x, gx, gy, gr, 0, 7, 3, '#323b46'); ring2(x, gx, gy, gr / 2, 0, 7, 2, '#232a33'); x.strokeStyle = '#232a33'; x.beginPath(); x.moveTo(gx - gr, gy); x.lineTo(gx + gr, gy); x.moveTo(gx, gy - gr); x.lineTo(gx, gy + gr); x.stroke();
  x.fillStyle = '#ffb020'; x.beginPath(); x.arc(gx - clamp(v.accY / 9.81, -1.2, 1.2) * gr * .8, gy - clamp(v.accX / 9.81, -1.2, 1.2) * gr * .8, 11, 0, 7); x.fill(); x.textAlign = 'center'; x.fillStyle = WHITE; x.font = '700 40px BC'; x.fillText((Math.hypot(v.accX, v.accY) / 9.81).toFixed(1) + ' g', gx, H * .90);
  K.oil = mix(K.oil ?? 84, 88 + 26 * clamp(v.rpm / v.redline, 0, 1), .01); K.air = mix(K.air ?? 86, 87 + 8 * v.load, .01); [['Oil', K.oil, 60, 130], ['Water', K.air, 60, 120]].forEach(([n, t, a, b], i) => { const y = H * (.16 + i * .30), w = W * .34, X = W * .58; x.textAlign = 'left'; x.fillStyle = GREY; x.font = '600 28px BC'; x.fillText(n, X, y); x.textAlign = 'right'; x.fillStyle = WHITE; x.font = '700 38px BC'; x.fillText(Math.round(t) + '°', X + w, y); x.fillStyle = '#1b222b'; x.fillRect(X, y + 28, w, 9); x.fillStyle = '#7cc7ff'; x.fillRect(X, y + 28, w * clamp((t - a) / (b - a), 0, 1), 9); });
  [[v.load, '#3fd17a'], [v.brakeOn, '#ff4b35']].forEach(([k, c], i) => { x.fillStyle = '#1b222b'; x.fillRect(W * .58, H * (.78 + i * .10), W * .34, 11); x.fillStyle = c; x.fillRect(W * .58, H * (.78 + i * .10), W * .34 * clamp(k, 0, 1), 11); });
}
function drawSpeed(x, W, H, v, map, info) { plainBg(x, W, H); x.textAlign = 'center'; x.fillStyle = WHITE; x.font = '700 190px BC'; x.fillText(Math.round(v.kmh), W / 2, H * .36); x.fillStyle = GREY; x.font = '600 34px BC'; x.fillText('km/h', W / 2, H * .68); x.fillStyle = '#1b222b'; x.fillRect(W * .08, H * .775, W * .84, 3); x.textAlign = 'left'; x.fillStyle = WHITE; x.font = '700 38px BC'; x.fillText(info.lap || '', W * .09, H * .885); x.textAlign = 'right'; x.fillStyle = '#ffb020'; x.fillText(info.best ? info.best : '', W * .91, H * .885); }
function drawNav(x, W, H, v, map, info) { // map, route and lap, standing or lying
  plainBg(x, W, H); const d = new Date(), tall = H > W, p = H * (tall ? .02 : .05), box = (a, b, w, h) => { x.beginPath(); x.roundRect(a, b, w, h, 14); }, mw = tall ? W - 2 * p : H * 1.25, mh = tall ? H * .56 : H - 2 * p;
  x.save(); box(p, p, mw, mh); x.clip(); x.fillStyle = '#101720'; x.fillRect(p, p, mw, mh); if (map?.width) { const k = Math.min(mw / map.width, mh / map.height) * 1.02; x.drawImage(map, p + (mw - map.width * k) / 2, p + (mh - map.height * k) / 2, map.width * k, map.height * k); } x.restore();
  const X = tall ? p : mw + 2 * p, Y = tall ? mh + 2 * p : p, w = tall ? W - 2 * p : W - X - p, L = [['Route', info.name || ''], ['Lap', info.lap || ''], [info.best ? 'Best' : 'Time', info.best || `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`]], h = (H - Y - p * (L.length)) / L.length;
  L.forEach(([a, b], i) => { const y = Y + i * (h + p); x.fillStyle = '#121922'; box(X, y, w, h); x.fill(); x.textAlign = 'left'; x.fillStyle = GREY; x.font = `600 ${h * .30 | 0}px BC`; x.fillText(a, X + 16, y + h * .27); x.fillStyle = WHITE; x.font = `700 ${h * .46 | 0}px BC`; x.fillText(b, X + 16, y + h * .67, w - 30); });
}
const SHOW = { revs: [512, 512, (x, W, H, v) => drawRevs(x, W, v), 1], wide: [1024, 0, (x, W, H, v) => { x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#020304'; x.fillRect(0, 0, W, H); const k = H < 400 ? .84 : 1; x.setTransform(k, 0, 0, k, 512 * (1 - k), H < 400 ? H - 400 * k + 6 : 0); drawModern(x, 1024, 400, v); }, 1], info: [432, 320, drawInfo], speed: [432, 320, drawSpeed], nav: [0, 0, drawNav] };
// The mirror glass of the model: middle, left and right, each with the whole picture fitted to it.
function panes(list) {
  const set = { mid: [], l: [], r: [] }, make = p => { if (!p.length) return null; const n = p.length / 3, u = new Float32Array(n * 2); let a = 9, b = -9, c = 9, d = -9; for (let i = 0; i < n; i++) { a = Math.min(a, p[i * 3]); b = Math.max(b, p[i * 3]); c = Math.min(c, p[i * 3 + 1]); d = Math.max(d, p[i * 3 + 1]); } for (let i = 0; i < n; i++) { u[i * 2] = (b - p[i * 3]) / (b - a); u[i * 2 + 1] = (p[i * 3 + 1] - c) / (d - c); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); g.computeVertexNormals(); return g; };
  for (const o of list) { const P = o.geometry.attributes.position, I = o.geometry.index; for (let i = 0; i < I.count; i += 3) { const t = [0, 1, 2].map(k => I.getX(i + k)), x = t.reduce((s, k) => s + P.getX(k), 0) / 3, q = set[Math.abs(x) < .3 ? 'mid' : x > 0 ? 'l' : 'r']; for (const k of t) q.push(P.getX(k), P.getY(k), P.getZ(k)); } }
  return { mid: make(set.mid), l: make(set.l), r: make(set.r) };
}
export function buildOwn(car, c) {
  const G = new THREE.Group(), ud = car.userData, R = REAL[ud.real], K = {}, lit = [], eye = new THREE.Vector3(ud.sw.x, ...R.eye), live = ud.live = panes(ud.mirrors), face = (o, p, n, off) => { o.position.set(p[0] + n[0] * off, p[1] + n[1] * off, p[2] + n[2] * off); o.lookAt(o.position.x + n[0], o.position.y + n[1], o.position.z + n[2]); return o; };
  const list = R.screens.map(([k, p, n, w, h]) => { let [W, H, draw, fast] = SHOW[k]; if (k === 'wide') H = Math.round(W * h / w); if (k === 'nav') { W = Math.round(w > h ? 800 : 380); H = Math.round(W * h / w); } const cv0 = cv(W, H), t = new THREE.CanvasTexture(cv0); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: t, emissiveIntensity: 1.15, roughness: .3, metalness: 0, envMapIntensity: .4 }); lit.push(m); G.add(face(new THREE.Mesh(k === 'revs' ? new THREE.CircleGeometry(w / 2, 48) : unitUV(new THREE.ShapeGeometry(roundRect(w, h, .004), 4)), m), p, n, .002)); return { x: cv0.getContext('2d'), W, H, draw, fast, t }; });
  const mid = new THREE.Group(), g = R.mid ? unitUV(new THREE.ShapeGeometry(roundRect(R.mid[2], R.mid[3], .011), 6)) : live.mid, put = m => { const o = new THREE.Mesh(g, m); if (R.mid) face(o, R.mid[0], R.mid[1], .0018); return o; }, off = g && put(new THREE.MeshStandardMaterial({ color: '#20242a', roughness: .12, metalness: .8, side: THREE.DoubleSide })); if (off) { off.visible = false; G.add(off); } G.add(mid);
  G.traverse(o => { o.castShadow = false; o.receiveShadow = false; o.userData.cabin = 1; noMirror(o); }); let t0 = 0, n = 0; G.visible = false; const slow = list.filter(s => !s.fast), quick = list.filter(s => s.fast);
  Object.assign(G.userData, { eye, centre(on) { mid.visible = on; if (off) off.visible = !on; }, show(on) { if (G.visible === on) return; G.visible = on; ud.mirrors.forEach(o => o.visible = !on); ud.inside.in.forEach(o => o.visible = on); ud.seat(on ? 1 : 0); ud.driver?.view(on); },
    night(on) { lit.forEach(m => m.emissiveIntensity = on ? .62 : 1.15); ud.glow(...R.glow, on ? R.w || .6 : 0); ud.driver?.night(on); t0 = 0; },
    update(v, steer, map, dt, info) { if ((t0 -= dt) > 0) return; t0 = 1 / 30; const go = s => { s.draw(s.x, s.W, s.H, v, map, info, K); s.t.needsUpdate = true; }; quick.forEach(go); if (n < slow.length) go(slow[n]); else if (n % 3 === 0) go(slow[(n / 3 | 0) % slow.length]); n++; },   // the main dial 30 times a second, the others in turn
    mirror(tex) { if (!g) return; const o = put(glass(tex)); o.userData.cabin = 1; noMirror(o); mid.add(o); } });
  return G;
}

// Mirror glass: the rear picture, slightly darker and bluer, fading at the rim.
export function glass(tex, frame = 0, crop = [0, 1, 0, 1]) {
  return new THREE.ShaderMaterial({ uniforms: { t: { value: tex }, c: { value: new THREE.Vector4(...crop) } }, side: THREE.DoubleSide, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 u;uniform sampler2D t;uniform vec4 c;void main(){vec2 p=vec2(mix(c.y,c.x,u.x),mix(c.z,c.w,u.y));vec3 s=texture2D(t,p).rgb*vec3(.84,.88,.92);${frame ? 'vec2 q=abs(u-vec2(.5,.52));float w=smoothstep(.40,.47,q.x+max(0.,u.y-.5)*.16)+smoothstep(.37,.46,q.y);s=mix(s,vec3(.012,.013,.015),clamp(w,0.,1.)*.93);' : ''}gl_FragColor=vec4(s,1.);}` });
}

// The picture behind the car. One view for the centre mirror, one for the driver's door mirror, drawn in turn.
export class Mirrors {
  constructor(renderer, scene, car, c, right, size = 1) {
    const rt = (w, h) => new THREE.WebGLRenderTarget(w * size | 0, h * size | 0, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: size >= 1 ? 2 : 0 }), P = car.userData.P, off = car.userData.off, s = c.shape, L = c.Len, side = right ? -1 : 1;
    this.r = renderer; this.scene = scene; this.car = car; this.mid = rt(840, 224); this.door = rt(420, 264); this.n = 0;
    const cam = (hf, as, x, y, z, yaw, pitch) => { const k = new THREE.PerspectiveCamera(2 * Math.atan(Math.tan(hf * Math.PI / 360) / as) * 180 / Math.PI, as, .12, 420); k.layers.enable(1); k.position.set(x, y, z); k.rotation.set(pitch, yaw, 0, 'YXZ'); k.updateMatrix(); k.matrixAutoUpdate = k.matrixWorldAutoUpdate = false; return k; };
    const zr = s.rr * L; this.cMid = cam(46, 3.75, 0, P(zr).top - .07, off - L - .12, 0, -.035);
    const mz = s.wa * L + .16, mp = P(mz); this.cDoor = cam(40, 1.59, side * (mp.bw + .16), mp.belt + .10, off - mz - .06, -side * .13, -.05);
    const g = unitUV(new THREE.ShapeGeometry(roundRect(.172, .108, .046), 10)), rg = new THREE.ExtrudeGeometry(roundRect(.184, .120, .050), { depth: .018, bevelEnabled: true, bevelSize: .003, bevelThickness: .003, bevelSegments: 2 }), rm = new THREE.MeshStandardMaterial({ color: '#08090a', roughness: .25 });
    this.glass = [1, -1].map(q => { const o = new THREE.Mesh(g, glass(this.mid.texture, 0, q > 0 ? [.5, 1, .1, .95] : [0, .5, .1, .95])), ring = new THREE.Mesh(rg, rm); o.position.set(q * (mp.bw + .115), mp.belt + .095, off - mz - .0595); o.rotation.y = Math.PI - q * .18; ring.position.copy(o.position); ring.position.z += .006; ring.rotation.y = -q * .18; for (const k of [o, ring]) { k.userData.cabin = 1; k.layers.set(1); } return { o, ring, main: q === side, crop: o.material.uniforms.c.value.clone() }; });
    const live = car.userData.live; if (live) this.glass.forEach((x, i) => { const g = i ? live.r : live.l; x.ring = new THREE.Group(); if (g) { x.o.geometry = g; x.o.position.set(0, 0, 0); x.o.rotation.set(0, 0, 0); } });   // a model with mirror glass of its own shows the picture there
    // the mirror shown at the top of the screen when you are not sitting inside
    this.over = new THREE.Scene(); this.oc = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1); this.pane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { t: { value: this.mid.texture }, px: { value: new THREE.Vector2(600, 170) } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 u;uniform sampler2D t;uniform vec2 px;float box(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
        void main(){vec2 p=(u-.5)*px;float H=px.y;vec2 hb=px*.5-vec2(H*.06);float d=box(p,hb,H*.34),g=box(p,hb-H*.065,H*.285),a=1.-smoothstep(-1.,.8,d);if(a<.003){float sh=exp(-max(d,0.)/(H*.03))*.35;if(sh<.01)discard;gl_FragColor=vec4(0.,0.,0.,sh);return;}
        vec2 e=vec2(dFdx(d),dFdy(d));float rim=smoothstep(-H*.07,0.,d),lit=dot(normalize(e+1e-5),normalize(vec2(-.35,.94)));vec3 c=vec3(.011,.012,.014)+vec3(.30,.34,.40)*pow(max(lit,0.),5.)*rim*.55+vec3(.05)*pow(max(-lit,0.),3.)*rim;
        vec2 v=p/(hb-H*.065)*.5+.5;vec3 s=texture2D(t,vec2(1.-v.x,v.y*.96+.02)).rgb*vec3(.88,.92,.96);s+=vec3(.5,.55,.6)*.012*smoothstep(.55,1.,v.y+v.x*.25);s*=mix(.62,1.,smoothstep(0.,H*.05,-g));c=mix(c,s,1.-smoothstep(-1.2,.4,g));gl_FragColor=vec4(c,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` })); this.pane.frustumCulled = false; this.over.add(this.pane);
  }
  attach(body) { const own = this.car.userData.inside?.in; for (const x of this.glass) { body.add(x.ring, x.o); if (own && this.car.userData.real) { own.push(x.ring, x.o); x.ring.visible = x.o.visible = false; } } }
  render(inside, hide, far) { // draws one view; from inside, the centre and door mirrors take turns
    const R = this.r; this.n++; const door = inside && this.n % 2 === 0, cam = door ? this.cDoor : this.cMid, rt = door ? this.door : this.mid; if (cam.far !== far) { cam.far = far; cam.updateProjectionMatrix(); }
    cam.matrixWorld.multiplyMatrices(this.car.matrixWorld, cam.matrix); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    for (const x of this.glass) { const d = inside && x.main, U = x.o.material.uniforms; if (x.d !== d) { x.d = d; U.t.value = d ? this.door.texture : this.mid.texture; d ? U.c.value.set(0, 1, 0, 1) : U.c.value.copy(x.crop); } x.was = x.o.visible; x.o.visible = false; }
    const vis = hide.map(o => o.visible); hide.forEach(o => o.visible = false); const a = R.shadowMap.autoUpdate, tm = R.toneMapping; R.shadowMap.autoUpdate = false; R.toneMapping = THREE.NoToneMapping; R.setRenderTarget(rt); R.clear(); R.render(this.scene, cam); R.setRenderTarget(null); R.shadowMap.autoUpdate = a; R.toneMapping = tm; hide.forEach((o, i) => o.visible = vis[i]); this.glass.forEach(x => x.o.visible = x.was);
  }
  overlay(w, h, pr) { const W = clamp(w * .30, 250, 620), H = W / 3.45; this.oc.left = 0; this.oc.right = w; this.oc.top = h; this.oc.bottom = 0; this.oc.updateProjectionMatrix(); this.pane.scale.set(W, H, 1); this.pane.position.set(w / 2, h - H / 2 - 8, 0); this.pane.material.uniforms.px.value.set(W * pr, H * pr); const R = this.r, a = R.autoClear; R.autoClear = false; R.setRenderTarget(null); R.render(this.over, this.oc); R.autoClear = a; }
}
