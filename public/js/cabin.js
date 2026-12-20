// The inside of the car, and mirrors that show what is really behind you.
import * as THREE from 'three';
import { mergeCar, noMirror } from './fast.js';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t;
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const roundRect = (w, h, r) => { const s = new THREE.Shape(), x = -w / 2, y = -h / 2; s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return s; };
const unitUV = g => { g.computeBoundingBox(); const b = g.boundingBox, p = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, (p.getX(i) - b.min.x) / (b.max.x - b.min.x), (p.getY(i) - b.min.y) / (b.max.y - b.min.y)); return g; };

let leather; function grain() { // pebbled leather
  if (leather) return leather; const S = 256, c = cv(S, S), x = c.getContext('2d'); x.fillStyle = '#808080'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 5200; i++) { const a = Math.random() * S, b = Math.random() * S, r = 1.2 + Math.random() * 2.6, v = 105 + Math.random() * 70 | 0; x.strokeStyle = `rgba(${v},${v},${v},.55)`; x.lineWidth = .8; for (const ox of [0, S, -S]) { x.beginPath(); x.arc(a + ox, b, r, 0, 7); x.stroke(); } }
  leather = new THREE.CanvasTexture(c); leather.wrapS = leather.wrapT = THREE.RepeatWrapping; leather.repeat.set(5, 5); return leather;
}

// car: the built model; c: its specification; right: steering wheel on the right
export function buildCabin(car, c, right, colour) {
  const G = new THREE.Group(), ud = car.userData, P = ud.P, L = c.Len, s = c.shape, off = ud.off, side = right ? -1 : 1, ei = 1.25;
  const M = o => new THREE.MeshStandardMaterial({ envMapIntensity: ei, side: THREE.DoubleSide, emissive: o.metalness > .5 ? '#000' : o.color, emissiveIntensity: .9, ...o }), bump = grain();
  const dark = M({ color: '#26282b', roughness: .58, bumpMap: bump, bumpScale: 1.2 }), soft = M({ color: '#1c1d20', roughness: .92 }), roof = M({ color: '#3a3b3e', roughness: 1 }), gloss = M({ color: '#08090a', roughness: .12, metalness: .2 }), metal = M({ color: '#a9aeb4', roughness: .28, metalness: 1 }), accent = M({ color: colour, roughness: .3, metalness: .4 });
  const add = (g, m, x = 0, y = 0, z = 0, to = G) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.userData.cabin = 1; to.add(o); return o; };
  const Z = z => off - z, zb = s.cowl * L + .10, zf = s.rf * L - .01, zr = Math.min(s.rr, .66) * L, A = P(zb), B = P(zf);
  const tube = (pts, r, m, seg = 24) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), seg, r, 10), m);
  const ex = side * Math.min(.37, B.ew * .60), ey = B.top - .205, ez = zf + Math.max(.34, (s.rp - s.rf) * L + .10), eye = new THREE.Vector3(ex, ey, Z(ez));
  for (const q of [1, -1]) { // windscreen pillars, roof rails, door tops
    tube([[q * (A.ew + .015), A.edge - .03, Z(zb + .1)], [q * mix(A.ew, B.ew, .5) * 1.005, mix(A.edge, B.edge, .56), Z(mix(zb, zf, .52))], [q * (B.ew + .01), B.edge - .012, Z(zf + .03)]], .023, soft);
    const rail = [], zs = [...Array(12)].map((_, i) => mix(zf - .02, zr + .25, i / 11)); for (const z of zs) { const p = P(z); rail.push([q * (p.ew - .01), p.edge - .022, Z(z)]); } tube(rail, .026, roof);
    const g = new THREE.BufferGeometry(), v = [], uv = [], ix = [], n = 18;
    for (let i = 0; i <= n; i++) { const z = mix(zb - .06, zr + .3, i / n), p = P(z); for (const [w, h] of [[p.bw, p.belt - .004], [p.bw - .075, p.belt + .012], [p.bw - .10, p.belt - .03], [p.bw - .085, p.belt - .16], [p.bw - .14, p.belt - .24], [p.bw - .13, p.belt - .5]]) { v.push(q * w, h, Z(z)); uv.push(i * .12, h); } if (i < n) for (let k = 0; k < 5; k++) { const a = i * 6 + k; ix.push(a, a + 1, a + 6, a + 1, a + 7, a + 6); } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); add(g, dark);
    { const z = mix(zb, ez, .55), p = P(z); add(new THREE.BoxGeometry(.018, .016, .24), gloss, q * (p.bw - .098), p.belt - .115, Z(z)); }
  }
  { // scuttle: closes the space between the dashboard and the foot of the windscreen
    const z = zb, p = P(z), v = [], ix = [], m = 24, low = A.edge - .42, g = new THREE.BufferGeometry(); for (let k = 0; k <= m; k++) { const t = k / m * 2 - 1, a = Math.abs(t), y = (a > .74 ? mix(mix(p.edge, p.top, .62), p.edge, (a - .74) / .26) : mix(p.top, mix(p.edge, p.top, .62), (a / .74) ** 2)) - .022; v.push(t * (p.ew + .03), y, Z(z), t * (p.ew + .03), y - .008, Z(z + .10), t * (p.ew + .03), low, Z(z + .12)); if (k < m) for (let i = 0; i < 2; i++) { const b = k * 3 + i; ix.push(b, b + 1, b + 3, b + 1, b + 4, b + 3); } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); add(g, soft);
  }
  { // headlining and the strip above the windscreen
    const g = new THREE.BufferGeometry(), v = [], ix = [], n = 8, m = 10;
    for (let i = 0; i <= n; i++) { const z = mix(zf - .03, zr + .25, i / n), p = P(z); for (let k = 0; k <= m; k++) { const t = k / m * 2 - 1; v.push(t * p.ew, mix(p.top, p.edge, t * t) - .03, Z(z)); } }
    for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) { const a = i * (m + 1) + k; ix.push(a, a + 1, a + m + 1, a + 1, a + m + 2, a + m + 1); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); add(g, roof);
    tube([-1, -.5, 0, .5, 1].map(t => [t * B.ew, mix(B.top, B.edge, t * t) - .022, Z(zf - .01)]), .019, roof);
    const sv = new THREE.BoxGeometry(.40, .012, .15); for (const q of [1, -1]) { const o = add(sv, roof, q * B.ew * .50, B.top - .052, Z(zf + .05)); o.rotation.x = .12; }
  }
  // dashboard: one long moulding with a trim strip and air vents
  const dw = A.bw * 2 - .16, ty = Math.min(A.edge, ey - .235) - .012, dz = Math.max(.34, ez - zb - .72), sh = new THREE.Shape();
  sh.moveTo(-.20, -.06); sh.lineTo(0, 0); sh.bezierCurveTo(dz * .5, .035, dz * .8, .02, dz, -.035); sh.bezierCurveTo(dz + .05, -.06, dz + .035, -.10, dz, -.115); sh.lineTo(dz - .01, -.19); sh.bezierCurveTo(dz + .05, -.22, dz + .02, -.34, dz - .10, -.44); sh.lineTo(-.2, -.44); sh.lineTo(-.2, -.06);
  const dash = add(new THREE.ExtrudeGeometry(sh, { depth: dw, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -dw / 2).rotateY(Math.PI / 2), dark, 0, ty, Z(zb)); dash.geometry.computeVertexNormals();
  const face = Z(zb + dz); add(new THREE.BoxGeometry(dw - .02, .030, .012), accent, 0, ty - .150, face + .004); add(new THREE.BoxGeometry(dw - .02, .004, .014), metal, 0, ty - .132, face + .003);
  for (const x of [-dw * .42, -.10, .10, dw * .42]) { const g = new THREE.Group(); g.position.set(x, ty - .080, face - .032); G.add(g); add(new THREE.ExtrudeGeometry(roundRect(.15, .048, .012), { depth: .012, bevelEnabled: false }), gloss, 0, 0, -.006, g); for (let i = -1; i < 2; i++) { const f = add(new THREE.BoxGeometry(.135, .004, .02), metal, 0, i * .012, -.01, g); f.rotation.x = .5; } }
  add(new THREE.BoxGeometry(.26, .30, 1.0), dark, 0, ty - .42, face - .42);   // centre console
  { const o = add(new THREE.ExtrudeGeometry(roundRect(.30, .165, .012), { depth: .014, bevelEnabled: false }), gloss, 0, ty - .105, face - .052); o.rotation.x = .10; }
  const mid = cv(512, 280), midT = new THREE.CanvasTexture(mid); midT.colorSpace = THREE.SRGBColorSpace;
  const lit = [], screen = (w, h, t) => { const o = new THREE.Mesh(unitUV(new THREE.ShapeGeometry(roundRect(w, h, .008), 4)), new THREE.MeshBasicMaterial({ map: t, fog: false })); o.userData.cabin = 1; lit.push(o.material); G.add(o); return o; };
  { const o = screen(.285, .152, midT); o.rotation.set(.10, Math.PI, 0); o.position.set(0, ty - .105, face - .054); }
  // instruments
  const clu = cv(1024, 400), cluT = new THREE.CanvasTexture(clu); cluT.colorSpace = THREE.SRGBColorSpace; cluT.anisotropy = 4; const cz = face - .02, cy = ty + .004;
  { const hood = new THREE.Shape(); hood.absellipse(0, 0, .205, .088, 0, Math.PI); hood.lineTo(-.193, 0); hood.absellipse(0, 0, .193, .076, Math.PI, 0, true); add(new THREE.ExtrudeGeometry(hood, { depth: .17, bevelEnabled: true, bevelSize: .004, bevelThickness: .004, bevelSegments: 2, curveSegments: 22 }), dark, ex, cy, cz - .045);
    const o = screen(.375, .145, cluT); o.rotation.set(.14, Math.PI, 0); o.position.set(ex, cy - .004, cz - .030); o.scale.setScalar(.92); const bk = add(new THREE.PlaneGeometry(.40, .20), soft, ex, cy - .01, cz + .05); bk.rotation.y = Math.PI; }
  // steering wheel
  const wheel = new THREE.Group(), spin = new THREE.Group(), wr = .178; wheel.position.set(ex, Math.min(ey - .275, ty - .035), Z(ez) + .47); wheel.rotation.x = .40; wheel.add(spin); G.add(wheel);
  add(new THREE.TorusGeometry(wr, .0165, 14, 64), dark, 0, 0, 0, spin);
  for (const a of [0, Math.PI]) { const t = add(new THREE.TorusGeometry(wr, .0182, 12, 14, .7), soft, 0, 0, 0, spin); t.rotation.z = a - .35 + (a ? -.12 : .12); }
  const mk = add(new THREE.TorusGeometry(wr, .0186, 12, 4, .07), M({ color: '#d9b400', roughness: .7 }), 0, 0, 0, spin); mk.rotation.z = Math.PI / 2 - .035;
  add(new THREE.CylinderGeometry(.052, .060, .034, 28).rotateX(Math.PI / 2), dark, 0, 0, .006, spin); add(new THREE.TorusGeometry(.050, .0022, 6, 32), metal, 0, 0, -.011, spin);
  const spoke = (a, w0, w1) => { const g = new THREE.Shape(); g.moveTo(.04, -w0); g.lineTo(wr - .008, -w1); g.lineTo(wr - .008, w1); g.lineTo(.04, w0); const o = add(new THREE.ExtrudeGeometry(g, { depth: .012, bevelEnabled: true, bevelSize: .003, bevelThickness: .003, bevelSegments: 2 }), gloss, 0, 0, -.004, spin); o.rotation.z = a; const h = add(new THREE.BoxGeometry(.05, .012, .006), soft, Math.cos(a) * .10, Math.sin(a) * .10, -.009, spin); h.rotation.z = a; };
  spoke(-.04, .026, .020); spoke(Math.PI + .04, .026, .020); spoke(-Math.PI / 2, .016, .013);
  const badge = add(new THREE.CircleGeometry(.0115, 20), M({ color: '#c9a53a', roughness: .3, metalness: .9 }), 0, 0, -.0125, spin); badge.rotation.y = Math.PI;
  for (const q of [1, -1]) { const p = add(new THREE.ExtrudeGeometry(roundRect(.032, .105, .012), { depth: .004, bevelEnabled: false }), gloss, q * .125, .035, .030, spin); p.rotation.z = -q * .12; const o = add(new THREE.CylinderGeometry(.007, .010, .15, 10).rotateZ(Math.PI / 2), soft, ex + q * .13, wheel.position.y + .02, wheel.position.z + .075); o.rotation.z = q * .15; }
  // rear-view mirror on the windscreen, turned halfway towards the driver
  const mir = new THREE.Group(); mir.position.set(0, B.top - .105, Z(zf - .085)); G.add(mir);
  add(new THREE.ExtrudeGeometry(roundRect(.245, .066, .028), { depth: .018, bevelEnabled: true, bevelSize: .005, bevelThickness: .007, bevelSegments: 3 }), gloss, 0, 0, 0, mir); add(new THREE.CylinderGeometry(.009, .012, .09, 10), soft, 0, .062, .03, mir).rotation.x = -.5;
  mir.rotation.set(.06, -Math.atan2(eye.x, mir.position.z - eye.z) * .5, 0);
  mergeCar(G, false); G.traverse(o => { o.castShadow = o.receiveShadow = false; o.userData.cabin = 1; noMirror(o); });

  const dial = (x, w, h, v) => { // the instrument display
    x.fillStyle = '#050608'; x.fillRect(0, 0, w, h); const cx = w / 2, cy2 = 214, r = 168, a0 = Math.PI * .80, a1 = Math.PI * 2.20, f = clamp(v.rpm / v.redline, 0, 1.02), glow = '#f4f6f8', n = v.ev ? 10 : v.redline / 1000;
    x.lineWidth = 3; x.strokeStyle = '#3a4048'; x.beginPath(); x.arc(cx, cy2, r + 12, 0, 7); x.stroke(); x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let i = 0; i <= n * 5; i++) { const q = i / (n * 5), a = mix(a0, a1, q), big = i % 5 === 0; x.strokeStyle = q > .9 ? '#ff3326' : glow; x.lineWidth = big ? 6 : 2.5; x.beginPath(); x.moveTo(cx + Math.cos(a) * r, cy2 + Math.sin(a) * r); x.lineTo(cx + Math.cos(a) * (r - (big ? 24 : 13)), cy2 + Math.sin(a) * (r - (big ? 24 : 13))); x.stroke(); if (big && (!v.ev || (i / 5) % 2 === 0)) { x.fillStyle = glow; x.font = '600 34px BC'; x.fillText(v.ev ? i * 2 : i / 5, cx + Math.cos(a) * (r - 48), cy2 + Math.sin(a) * (r - 48)); } }
    const a = mix(a0, a1, f); x.strokeStyle = '#ff4a2a'; x.lineWidth = 7; x.lineCap = 'round'; x.beginPath(); x.moveTo(cx + Math.cos(a) * 62, cy2 + Math.sin(a) * 62); x.lineTo(cx + Math.cos(a) * (r - 8), cy2 + Math.sin(a) * (r - 8)); x.stroke(); x.lineCap = 'butt'; x.fillStyle = glow; x.font = '700 92px BC'; x.fillText(v.gear < 0 ? 'R' : v.gear === 0 ? 'N' : v.ev ? 'D' : v.gear, cx, cy2 + 6);
    x.font = '700 124px BC'; x.fillText(Math.round(v.kmh), 180, 190); x.font = '600 34px BC'; x.fillStyle = '#9aa4b0'; x.fillText('km/h', 180, 268);
    const row = (y, k, val) => { x.textAlign = 'left'; x.fillStyle = '#9aa4b0'; x.fillText(k, 760, y); x.fillStyle = glow; x.textAlign = 'right'; x.fillText(val, 980, y); }; row(130, 'Throttle', Math.round(v.load * 100) + '%'); row(190, 'Brake', Math.round(v.brakeOn * 100) + '%'); row(250, 'G-force', (Math.hypot(v.accX, v.accY) / 9.81).toFixed(1));
  };
  let t0 = 0, n = 0; G.visible = false; if (ud.inside) ud.inside.seats.scale.x = side; ud.driver?.place(side);
  Object.assign(G.userData, { eye, centre(on) { mir.visible = on; }, show(on) { G.visible = on; ud.inside?.out.forEach(o => o.visible = !on); ud.inside?.in?.forEach(o => o.visible = on); ud.driver?.view(on); },
    night(on) { G.traverse(o => { const m = o.material; if (m?.envMapIntensity != null) { m.envMapIntensity = on ? .22 : ei; m.emissiveIntensity = on ? .12 : 2.6; } }); lit.forEach(m => m.color.setScalar(on ? .55 : 1.15)); ud.driver?.night(on); },
    update(v, steer, map, dt, info) {
      spin.rotation.z = (ud.driver ? ud.driver.st : steer) * 2.1; if ((t0 -= dt) > 0) return; t0 = 1 / 30; dial(clu.getContext('2d'), 1024, 400, v); cluT.needsUpdate = true; if (n++ % 6) return;
      const x = mid.getContext('2d'); x.fillStyle = '#0a0d12'; x.fillRect(0, 0, 512, 280); x.drawImage(map, 10, 5, 270, 270); x.fillStyle = '#e9edf2'; x.font = '700 44px BC'; x.fillText(info.name, 290, 80, 212); x.fillStyle = '#9aa4b0'; x.font = '600 36px BC'; x.fillText('Lap  ' + info.lap, 290, 140, 212); if (info.best) x.fillText('Best  ' + info.best, 290, 190, 212); midT.needsUpdate = true;
    },
    mirror(tex) { const o = new THREE.Mesh(unitUV(new THREE.ShapeGeometry(roundRect(.238, .060, .026), 8)), glass(tex, 1)); o.position.z = -.0085; o.rotation.y = Math.PI; o.userData.cabin = 1; mir.add(o); } });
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
