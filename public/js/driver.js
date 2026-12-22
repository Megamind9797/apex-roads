// The person at the wheel: a real man with skin, hair and clothes. His hands hold the rim and follow it, his head looks into the corner,
// and with the roof open the wind is in his hair.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noMirror } from './fast.js';
import { Body } from './pose.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, WR = .178;
const damp = (a, b, k, dt) => mix(b, a, Math.exp(-k * dt));

/* ---------- his file ---------- */
const men = new Map(), here = new Map();
async function unpack(url, pics) {
  const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status); const b = await r.arrayBuffer(); await MeshoptDecoder.ready;
  const n = new DataView(b).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), D = new Uint8Array(b, 4 + n), geo = {};
  for (const [name, h] of Object.entries(H.g)) {
    const get = (k, size) => { const t = new Uint8Array(h.n * size); MeshoptDecoder.decodeVertexBuffer(t, h.n, size, D.subarray(h[k][0], h[k][0] + h[k][1])); return t; }, p = new Uint16Array(get('P', 8).buffer), N = new Int8Array(get('N', 4).buffer), P = new Float32Array(h.n * 3), info = new Uint8Array(h.n * 4), k = h.e / 65535;
    for (let i = 0; i < h.n; i++) { for (let j = 0; j < 3; j++) P[i * 3 + j] = h.lo[j] + p[i * 4 + j] * k; info[i * 4] = p[i * 4 + 3] >> 8; info[i * 4 + 1] = p[i * 4 + 3] & 255; info[i * 4 + 2] = Math.max(0, N[i * 4 + 3]) * 2; }
    const g = geo[name] = new THREE.BufferGeometry(), I = new Uint8Array(h.t * 4); MeshoptDecoder.decodeIndexBuffer(I, h.t, 4, D.subarray(h.I[0], h.I[0] + h.I[1])); g.setIndex(new THREE.BufferAttribute(new Uint16Array(new Uint32Array(I.buffer)), 1));
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(N, 4), 3, 0, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(get('U', 4).buffer), 2, true)); g.setAttribute('info', new THREE.BufferAttribute(info, 4));
    if (h.T) g.setAttribute('strand', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(get('T', 4).buffer), 4), 3, 0, true)); if (h.B) { const c = new THREE.InterleavedBuffer(get('B', 8), 8); g.setAttribute('skinIndex', new THREE.InterleavedBufferAttribute(c, 4, 0)); g.setAttribute('skinWeight', new THREE.InterleavedBufferAttribute(c, 4, 4, true)); } g.boundingSphere = new THREE.Sphere(V(0, .8, .2), 1.3);
  }
  H.geo = geo; H.tex = await Promise.all(pics.map(u => new THREE.TextureLoader().loadAsync(u).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; return t; }))); return H;
}
export const fetchMan = (far = 0) => { if (!men.has(far)) men.set(far, unpack(`/cars/man${far ? '.1' : ''}.bin`, ['/cars/man_0.webp', '/cars/man_1.webp']).then(h => { here.set(far, h); return h; }).catch(e => { men.delete(far); console.warn('driver', e.message); })); return men.get(far); };

/* ---------- skin, cloth and hair ---------- */
let cloth; function weave() { // twill: slanting threads with a little unevenness
  if (cloth) return cloth; const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = Math.sin((i + j) / 8 * Math.PI * 2), b = Math.sin((i - j * .5) / 4 * Math.PI * 2), k = (j * S + i) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = 128 + a * 46 + b * 18 + (Math.random() - .5) * 46; im.data[k + 3] = 255; }
  x.putImageData(im, 0, 0); cloth = new THREE.CanvasTexture(c); cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping; cloth.anisotropy = 8; return cloth;
}
const VX = 'attribute vec4 info;varying vec3 vInfo;\n', LT = 'attribute vec3 strand;varying vec3 vStrand;uniform vec4 uWind;\n', PASS = 'vInfo=vec3(info.x,info.y/255.,info.z/200.);';
function outer(U, far) { // kind: 0 cloth, 1 skin, 2 eyes, 3 lashes, 4 mouth
  const m = new THREE.MeshStandardMaterial({ map: null, side: THREE.DoubleSide, alphaTest: .4 });
  m.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.vertexShader = VX + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + PASS);
    s.fragmentShader = 'varying vec3 vInfo;uniform float uAir,uFill;uniform vec3 uCoat;uniform sampler2D uWeave;\n' + s.fragmentShader
      .replace('#include <map_fragment>', `vec4 base=texture2D(map,vMapUv);float kind=vInfo.x,isSkin=step(.5,kind)*step(kind,1.5),isEye=step(1.5,kind)*step(kind,2.5),isCloth=1.-step(.5,kind),thread=texture2D(uWeave,vMapUv*vec2(78.,52.)).r;if(kind<2.5||kind>3.5)base.a=1.;if(kind>4.5)base.rgb=vec3(.034,.023,.016)*(.5+thread);
        base.rgb*=mix(vec3(1.),uCoat*(.72+.56*thread),isCloth);diffuseColor*=base;`)
      .replace('#include <roughnessmap_fragment>', 'float lum=dot(base.rgb,vec3(.3,.6,.1));float roughnessFactor=isEye>.5?.05:isSkin>.5?mix(.62,.46,smoothstep(.25,.62,lum)):kind>4.5?.66:kind>3.5?.3:.93;')
      .replace('#include <normal_fragment_maps>', far ? '' : `{float h=isCloth>.5?thread*.00042:dot(base.rgb,vec3(.2,.7,.1))*.0011*isSkin;vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),r1=cross(sy,normal),r2=cross(normal,sx);float dt=dot(sx,r1)*faceDirection;normal=normalize(abs(dt)*normal-sign(dt)*(dFdx(h)*r1+dFdy(h)*r2));}`)
      .replace('#include <aomap_fragment>', `float sky=vInfo.y*uAir;reflectedLight.indirectDiffuse*=sky;reflectedLight.indirectSpecular*=computeSpecularOcclusion(saturate(dot(geometryNormal,geometryViewDir)),vInfo.y,material.roughness)*uAir;reflectedLight.directDiffuse*=smoothstep(0.,.35,vInfo.y);
        totalEmissiveRadiance+=diffuseColor.rgb*uFill*vInfo.y*(.6+.4*geometryNormal.y);
        #if NUM_DIR_LIGHTS>0
        {float nl=dot(geometryNormal,directLight.direction);float through=smoothstep(-.40,.10,nl)*(1.-smoothstep(.05,.50,nl))*isSkin;reflectedLight.directDiffuse+=directLight.color*diffuseColor.rgb*vec3(.050,.014,.008)*through;}   // light that goes a little way through the skin
        #endif`); };
  m.customProgramCacheKey = () => 'man' + far; return m;
}
function hairy(U, far) {
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .55, alphaTest: far ? .5 : .28, alphaToCoverage: !far });
  m.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.vertexShader = VX + LT + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${PASS}
#ifdef USE_SKINNING
vStrand=normalMatrix*(skinMatrix*vec4(strand,0.)).xyz;
#else
vStrand=normalMatrix*strand;
#endif
{float l=vInfo.z*vInfo.z,a=uWind.w*(7.+3.*sin(position.x*40.)),p=position.x*55.+position.y*38.;transformed+=uWind.xyz*l*(.55+.45*sin(a+p))+vec3(sin(a*1.7+p*1.3),abs(sin(a*1.3+p*.7))*.8,sin(a*2.1+p))*length(uWind.xyz)*.30*l;}`);
    s.fragmentShader = 'varying vec3 vInfo,vStrand;uniform float uAir,uFill;\n' + s.fragmentShader.replace('#include <map_fragment>', 'vec4 base=texture2D(map,vMapUv);diffuseColor.a*=base.a;diffuseColor.rgb*=base.rgb*base.rgb*3.2+base.rgb*.55;')
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse*=vInfo.y*uAir;reflectedLight.indirectSpecular*=vInfo.y*uAir*.6;reflectedLight.directSpecular*=.15;reflectedLight.directDiffuse*=smoothstep(.1,.6,vInfo.y);totalEmissiveRadiance+=diffuseColor.rgb*uFill*vInfo.y;
        #if NUM_DIR_LIGHTS>0
        {vec3 T=normalize(vStrand),L=directLight.direction,H=normalize(L+geometryViewDir),N=dot(normal,geometryViewDir)<0.?-normal:normal;float j=base.g*3.4-.34;float a=dot(normalize(T+N*(j-.10)),H),b=dot(normalize(T+N*(j+.14)),H),lit=smoothstep(-.15,.6,dot(N,L))*smoothstep(.25,.8,vInfo.y);reflectedLight.directSpecular+=directLight.color*lit*(vec3(.020,.017,.014)*pow(max(0.,1.-a*a),60.)+vec3(.022,.012,.006)*pow(max(0.,1.-b*b),14.))*(.25+base.g*9.);}   // two soft bands of shine across the strands
        #endif`); };
  m.customProgramCacheKey = () => 'manhair' + far; return m;
}
const skinDepth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
class Pose extends THREE.Skeleton { // filled in by hand, so the renderer only has to send it on
  constructor(n) { super(Array.from({ length: n }, () => new THREE.Bone()), Array.from({ length: n }, () => new THREE.Matrix4())); this.computeBoneTexture(); }
  update() { if (this.fresh) { this.boneTexture.needsUpdate = true; this.fresh = false; } }
}

/* ---------- sunglasses ---------- */
function shades() { // in the space of the resting head
  const lens = [], rim = [], cy = 1.6815, zf = .0985, face = (x, y) => zf - x * x * 2.9 - (y - cy) * (y - cy) * 2;
  for (const q of [1, -1]) { const out = [], N = 40, cx = q * .0325; for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), f = (v, p) => Math.sign(v) * Math.abs(v) ** p, w = .0262, h = s > 0 ? .0195 : .0215, x = f(c, .72) * w * (1 - .06 * Math.max(0, -s)), y = f(s, .74) * h + (c * q > 0 ? .0022 * c * q : 0); out.push([cx + x, cy + y]); }
    const p = [cx, cy, face(cx, cy) + .0012], ix = []; for (const r of [.5, 1]) for (const [x, y] of out) { const X = cx + (x - cx) * r, Y = cy + (y - cy) * r; p.push(X, Y, face(X, Y) + .0012 * (1 - r * r)); } for (let i = 0; i < N; i++) { const a = 1 + i, b = 1 + (i + 1) % N; ix.push(0, a, b, a, a + N, b, b, a + N, b + N); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); lens.push(g);
    const tube = (pts, r, closed, n) => { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), n, r, 7, closed); g.deleteAttribute('uv'); return g; }; rim.push(tube(out.map(([x, y]) => V(x, y, face(x, y))), .0019, true, 60)); rim.push(tube([V(q * .0578, 1.690, .0885), V(q * .0700, 1.6905, .080), V(q * .0745, 1.690, .062), V(q * .0770, 1.688, .030), V(q * .0790, 1.685, .004), V(q * .0785, 1.670, -.012)], .0017, false, 40)); }
  { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-.0075, 1.6865, zf - .0005), V(0, 1.6895, zf + .001), V(.0075, 1.6865, zf - .0005)]), 10, .0022, 7); g.deleteAttribute('uv'); rim.push(g); }
  return [mergeGeometries(lens), mergeGeometries(rim)];
}
let specs; const bound = (g, j) => { const n = g.attributes.position.count, a = new Uint8Array(n * 4), w = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { a[i * 4] = j; w[i * 4] = 255; } g.setAttribute('skinIndex', new THREE.BufferAttribute(a, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4, true)); g.boundingSphere = new THREE.Sphere(V(0, .8, .2), 1.3); return g; };

export class Driver {
  // hold: how high on the rim the hands sit (radians above the middle), and from where to where a spoke joins the rim there (metres)
  // ex, ey, ez: where the eyes are; wy, wz: centre of the steering wheel (car's own space, +z forward)
  // tilt: how far the wheel leans; wr: from its middle to the middle of the rim; own: the car's own wheel, to be turned instead of the drawn one
  constructor({ ex, ey, ez, wy, wz, coat = '#ffffff', tilt = .40, wr = WR, own = null, hold = [.21, -.024, .024] }) {
    const R = this.root = new THREE.Group(), man = here.get(0); R.position.x = ex; this.ex = ex; this.wr = wr; this.own = own; this.hold = hold; this.dark = false; this.open = 0; this.wind = 0; this.clock = Math.random() * 40;
    const U = this.U = { uAir: { value: .7 }, uFill: { value: .05 }, uCoat: { value: new THREE.Color(coat) }, uWeave: { value: weave() }, uWind: { value: new THREE.Vector4() } };
    // wheel seen from outside; the cabin brings its own
    const W = this.wheel = new THREE.Group(); W.position.set(0, wy, wz); W.rotation.x = tilt; R.add(W); const S = this.spin = new THREE.Group(); W.add(S);
    const paint = (g, c) => { const k = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }, tag = o => { o.userData.cabin = 1; o.castShadow = false; o.receiveShadow = true; return noMirror(o); };
    this.rim = tag(new THREE.Mesh(mergeGeometries([paint(new THREE.TorusGeometry(WR, .0165, 10, 48), '#101113'), paint(new THREE.BoxGeometry(.33, .045, .013), '#1b1d21'), paint(new THREE.BoxGeometry(.034, .17, .013).translate(0, -.085, 0), '#1b1d21'), paint(new THREE.CylinderGeometry(.052, .058, .03, 24).rotateX(Math.PI / 2), '#15171a'), paint(new THREE.TorusGeometry(WR, .0172, 10, 4, .07).rotateZ(Math.PI / 2 - .035), '#d9b400')]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62, side: THREE.DoubleSide }))); S.add(this.rim); this.rim.visible = !own;
    this.st = this.lean = this.nod = this.turn = this.glance = 0; this.side = 1; this.shift = 0; this.gear = null; this.lever = V(-ex * .86, wy - .215, wz - .10); this.go = 0; this.hidden = []; if (!man) return;
    const B = this.body = new Body(man), K = this.bones = new Pose(man.j.length), skin = outer(U, 0), hair = hairy(U, 0); skin.map = man.tex[0]; hair.map = man.tex[1]; this.mats = [skin, hair];
    const add = (g, m, hide) => { const o = tag(new THREE.SkinnedMesh(g, m)); o.bindMode = THREE.DetachedBindMode; o.bind(K, new THREE.Matrix4()); o.boundingSphere = g.boundingSphere; o.customDepthMaterial = skinDepth; R.add(o); if (hide) this.hidden.push(o); return o; }, G = man.geo;
    add(G.head, skin, 1); add(G.torso, skin, 1); add(G.sleeves, skin); add(G.hands, skin); add(G.hair, hair, 1);
    specs ||= shades().map(g => bound(g, man.j.indexOf('Head'))); const dark = new THREE.MeshPhysicalMaterial({ color: '#050608', roughness: .04, metalness: .2, clearcoat: 1, side: THREE.DoubleSide }), horn = new THREE.MeshStandardMaterial({ color: '#0b0b0d', roughness: .22 }); this.shades = [add(specs[0], dark, 1), add(specs[1], horn, 1)];
    B.sit(ey, ez); this.update(null, 0, 0);
  }
  place(side) { this.side = side; this.root.position.x = this.ex * side; this.lever.x = -this.ex * side * .86; this.update(null, 0, 0); }
  view(inside) { this.near = inside; this.look(); this.rim.visible = !inside && !this.own; }
  look() { for (const o of this.hidden) o.visible = !this.near; if (this.shades) for (const o of this.shades) o.visible = !this.near && !this.dark; const u = this.U, a = this.open; u.uAir.value = this.dark ? mix(.55, 1, a) : mix(.62, 1, a); u.uFill.value = this.dark ? .012 : mix(.055, .02, a); }
  night(on) { this.dark = on; this.look(); }
  // steer: -1 to 1; v: the car (its forces move the body); stick: changes gear by hand; air: how far the roof is open
  update(v, steer, dt, stick = false, hit = 0, air = 0) {
    const B = this.body, ax = v ? clamp(v.accX, -14, 12) : 0, ay = v ? clamp(v.accY, -16, 16) : 0; this.st = dt ? damp(this.st, steer, 16, dt) : steer; const ang = this.st * 2.1; this.spin.rotation.z = ang; if (this.own) this.own.rotation.z = ang; if (!B) return;
    this.clock += dt; const t = this.clock, sp = v ? Math.abs(v.vx) : 0; if (Math.abs(this.open - air) > .001) { this.open = air; this.look(); }
    this.lean = damp(this.lean, ay * .0075, 6, dt); this.nod = damp(this.nod, -ax * .0085 + hit * .35, hit > .1 ? 22 : 7, dt); this.turn = damp(this.turn, -steer * .46, 5, dt);
    if (v) { if (this.gear !== null && v.gear !== this.gear && stick) this.shift = .55; this.gear = v.gear; } this.shift = Math.max(0, this.shift - dt);
    // hair: pushed back by the wind of the drive, a little by the car's own movement
    this.wind = damp(this.wind, air * Math.min(1.25, sp / 26), 3, dt); const k = this.wind; this.U.uWind.value.set(-ay * .0006, .010 * k, -.030 * k + ax * .0006, t * (1 + Math.min(1.4, sp / 30)));
    const buzz = sp / 50 * .0012; B.back(this.nod, this.lean * .8, this.turn, this.nod * .4 + Math.sin(t * 1.5) * .004 + Math.sin(t * 61) * buzz); if (!this.sat) { B.legs(); this.sat = 1; }
    this.wheel.updateMatrix(); const turn = 1.05 * Math.tanh(ang / 1.05), [up, lo, hi] = this.hold; M.multiplyMatrices(this.wheel.matrix, M2.makeRotationZ(turn));   // on big turns the rim slides through the hands
    for (const a of B.side) { const q = a.q; pos.set(q * this.wr * Math.cos(up), this.wr * Math.sin(up), 0).applyMatrix4(M); quat.setFromRotationMatrix(M); quat.multiply(qa.setFromEuler(E.set(0, 0, q * up - turn * .22))); a.hold = 1; const o = (up + q * (turn - ang)) * this.wr; for (let i = 0; i < 4; i++) { const y = o + a.at[i], w = y > lo - .008 && y < hi + .008 ? 1 : 0; a.flat[i] = dt ? damp(a.flat[i], w, 14, dt) : w; }   // a finger that meets a spoke lies flat behind it
        // the wrist gives a little, so the hand never looks glued on
      if (q === -this.side) { this.go = damp(this.go, this.shift > 0 ? 1 : 0, 13, dt || .001); if (this.go > .002) { const k = this.go, mid = Math.sin(this.shift / .55 * Math.PI) * .03; p2.copy(this.lever); p2.z += mid; pos.lerp(p2, k); pos.y += Math.sin(k * Math.PI) * .03; quat.slerp(qa.setFromEuler(E.set(1.15, 0, q * .5)), k); a.hold = 1 - .5 * Math.sin(k * Math.PI); } }
      B.arm(a, pos, quat); }
    B.write(this.bones.boneMatrices); this.bones.fresh = true;
  }
}

// The same man for a car you see from outside: posed once, then a plain light mesh. w: that car's steering wheel.
const posed = new Map(); let plain;
export function farMan(c, w) {
  const man = here.get(1); if (!man) return null; let g = posed.get(c.id);
  if (!g) {
    const B = new Body(man), S = man.geo.all.attributes, n = S.position.count, A = new Float32Array(man.j.length * 16), P = new Float32Array(n * 3), N = new Float32Array(n * 3), [up] = c.hold, r = w.r - .016; B.sit(c.seat[0], c.seat[1]); B.back(0, 0, 0, 0); B.legs();
    M.makeRotationX(w.tilt).setPosition(0, w.y, w.z); for (const a of B.side) { pos.set(a.q * r * Math.cos(up), r * Math.sin(up), 0).applyMatrix4(M); quat.setFromRotationMatrix(M).multiply(qa.setFromEuler(E.set(0, 0, a.q * up))); B.arm(a, pos, quat); } B.write(A);
    for (let i = 0; i < n; i++) { const p = [S.position.getX(i), S.position.getY(i), S.position.getZ(i)], q = [S.normal.getX(i), S.normal.getY(i), S.normal.getZ(i)]; for (let k = 0; k < 4; k++) { const f = S.skinWeight.getComponent(i, k), o = S.skinIndex.getComponent(i, k) * 16; if (f) for (let e = 0; e < 3; e++) { P[i * 3 + e] += f * (A[o + e] * p[0] + A[o + 4 + e] * p[1] + A[o + 8 + e] * p[2] + A[o + 12 + e]); N[i * 3 + e] += f * (A[o + e] * q[0] + A[o + 4 + e] * q[1] + A[o + 8 + e] * q[2]); } } }
    g = new THREE.BufferGeometry(); g.setIndex(man.geo.all.index); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', S.uv); g.setAttribute('info', S.info); g.computeBoundingSphere(); posed.set(c.id, g);
  }
  if (!plain) { plain = outer({ uAir: { value: 1 }, uFill: { value: .03 }, uCoat: { value: new THREE.Color('#fff') }, uWeave: { value: weave() }, uWind: { value: new THREE.Vector4() } }, 1); plain.map = man.tex[0]; }
  const o = new THREE.Mesh(g, plain); o.position.x = w.x; o.userData.cabin = 1; o.receiveShadow = true; return o;
}
const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), quat = new THREE.Quaternion(), qa = new THREE.Quaternion(), E = new THREE.Euler(), pos = V(), p2 = V();
