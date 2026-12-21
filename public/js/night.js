// Night lighting: a shaped low beam for the player, and cheap flares plus road glow for everyone else.
import * as THREE from 'three';
const tex = (w, h, f, rgb) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), d = x.createImageData(w, h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = (j * w + i) * 4, v = Math.max(0, Math.min(1, f((i + .5) / w, (j + .5) / h))) * 255; d.data[k] = v * rgb[0]; d.data[k + 1] = v * rgb[1]; d.data[k + 2] = v * rgb[2]; d.data[k + 3] = 255; } x.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const g2 = (x, y, a, b) => Math.exp(-((x / a) ** 2 + (y / b) ** 2));
let T;
const maps = () => T ||= {
  // low beam: twin hot spots, flat cut-off that kicks up on the kerb side (v runs top to bottom of the canvas)
  cookie: tex(256, 256, (u, v) => { const x = u - .5, y = v - .5, cut = 1 / (1 + Math.exp(-(y + .035 + Math.max(0, x) * .10) * 85)); return cut * (.95 * g2(Math.abs(x) - .085, y - .015, .12, .055) + .50 * g2(x, y - .08, .36, .13) + .16 * g2(x, y - .2, .5, .3)) * (1 - Math.min(1, Math.hypot(x, y) * 2) ** 6); }, [1, .97, .90]),
  flare: tex(128, 128, (u, v) => { const r = Math.hypot(u - .5, v - .5) * 2; return Math.max(0, 1 - r) ** 4 + .22 * Math.max(0, 1 - r) ** 1.6 + .25 * g2(u - .5, v - .5, .5, .012) * Math.max(0, 1 - r); }, [1, 1, 1]),
  pool: tex(128, 256, (u, v) => { const x = (u - .5) * 2, y = 1 - v, w = .16 + y * .85; return Math.exp(-((x / w) ** 2) * 2.6) * Math.min(1, y * 7) * Math.max(0, 1 - y) ** 1.6 * (1 - Math.abs(x) ** 6); }, [1, .95, .86]),
  red: tex(64, 64, (u, v) => Math.max(0, 1 - Math.hypot(u - .5, v - .5) * 2) ** 2, [1, .06, .03]),
};
const hide = o => { o.layers.set(1); return o; };
const add = (map, color = '#fff') => new THREE.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
let shared;
export function nightKit(car, spec, player) {
  const t = maps(); shared ||= { pool: add(t.pool), poolG: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2) };
  const L = spec.Len, f = car.userData.off ?? L / 2, b = f - L, y = spec.id === 'truck' ? .95 : .62, x = spec.W * .36, kit = { heads: [], tails: [] };
  const spr = (c, px, py, pz, list) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.flare, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.position.set(px, py, pz); s.userData.c = new THREE.Color(c); s.renderOrder = 6; car.add(s); list.push(s); };
  const { head: hl, tail: tl } = car.userData.lamps || {};
  for (const s of [1, -1]) { spr('#fff0d4', s * (hl?.[0] ?? x), hl?.[1] ?? y, (hl ? Math.max(hl[2], f - .5) : f) + .1, kit.heads); spr('#ff2010', s * (tl?.[0] ?? x), tl?.[1] ?? y + .12, (tl ? Math.min(tl[2], b + .5) : b) - .1, kit.tails); }
  { const p = new THREE.Mesh(shared.poolG, player ? add(t.pool, '#777') : shared.pool); p.scale.set(player ? 9.5 : 8.5, 1, player ? 34 : 26); p.position.set(0, .05, f + (player ? 17 : 13)); p.renderOrder = 3; car.add(hide(p)); kit.pool = p; }
  const r = new THREE.Mesh(shared.poolG, add(t.red)); r.scale.set(spec.W * 2.1, 1, 4.6); r.position.set(0, .05, b - 1.1); r.renderOrder = 3; car.add(hide(r)); kit.red = r;
  const v = new THREE.Vector3(), d = new THREE.Vector3();
  kit.update = (cam, lights, brake) => { // flares fade as the lamps turn away from the camera
    car.getWorldDirection(d); v.copy(cam.position).sub(car.position); const dist = v.length(), c = v.normalize().dot(d), on = lights ? 1 : 0;
    const k = Math.max(0, c) ** 3 * on, m = Math.max(0, -c) ** 2 * on, sh = Math.min(7, .9 + dist * .035), st = Math.min(3.4, .5 + dist * .02);
    for (const s of kit.heads) { s.visible = k > .02; s.scale.setScalar(sh); s.material.color.copy(s.userData.c).multiplyScalar(k * 2.2); }
    for (const s of kit.tails) { s.visible = m > .02 || brake; s.scale.setScalar(st * (brake ? 1.5 : 1)); s.material.color.copy(s.userData.c).multiplyScalar(Math.max(0, -c) * (brake ? 1.5 : .5)); }
    if (kit.pool) kit.pool.visible = !!on; r.visible = on || brake; r.material.color.setScalar(brake ? .30 : .045);
  };
  return kit;
}
export function headBeam(car, spec, shadows) {
  const s = new THREE.SpotLight('#fff4e0', 0, 190, .62, .35, 1.0); s.position.set(0, 1.0, (car.userData.off ?? spec.Len / 2) + .15); s.target.position.set(0, -.35, 30); s.map = maps().cookie;
  s.castShadow = true; s.shadow.mapSize.setScalar(shadows ? 1024 : 256); s.shadow.camera.near = .4; s.shadow.bias = -.0006; s.shadow.normalBias = .05; car.add(s, s.target); return s;
}
