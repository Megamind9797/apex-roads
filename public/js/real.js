// Real car models. Each one is a packed file of shapes whose corners already know what they are made of (paint, glass, chrome,
// rubber, lamps) and how much open sky they see, so a whole body is drawn in one go and still has soft shading in every gap.
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { noMirror } from './fast.js';

const files = new Map(), pics = new Map(), ready = new Map();
async function unpack(url) {
  const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status); const b = await r.arrayBuffer(); await MeshoptDecoder.ready;
  const n = new DataView(b).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), D = new Uint8Array(b, 4 + n), part = {}, L = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const h of H.b) {
    const get = (k, size, count = h.n) => { const t = new Uint8Array(count * size); MeshoptDecoder.decodeVertexBuffer(t, count, size, D.subarray(h[k][0], h[k][0] + h[k][1])); return t; };
    const p = new Uint16Array(get('P', 8).buffer), P = new Float32Array(h.n * 3), k = h.e / 65535; for (let i = 0; i < h.n; i++) for (let j = 0; j < 3; j++) P[i * 3 + j] = h.lo[j] + p[i * 4 + j] * k;
    const s = new Int16Array(get('N', 8).buffer), N = new Int16Array(h.n * 3); for (let i = 0; i < h.n; i++) { N[i * 3] = s[i * 4]; N[i * 3 + 1] = s[i * 4 + 1]; N[i * 3 + 2] = s[i * 4 + 2]; }
    const I = new Uint8Array(h.t * 4); MeshoptDecoder.decodeIndexBuffer(I, h.t, 4, D.subarray(h.I[0], h.I[0] + h.I[1])); const ix = new Uint32Array(I.buffer);
    const g = new THREE.BufferGeometry(), cc = get('C', 8), c = new THREE.InterleavedBuffer(cc, 8);
    if (h.part === 'body' || h.part === 'front') for (let i = 0; i < h.n; i++) { const l = cc[i * 8 + 6], o = l === 60 ? 0 : l === 120 ? 4 : -1, x = Math.abs(P[i * 3]); if (o < 0 || x < .3) continue; L[o] += x; L[o + 1] += P[i * 3 + 1]; L[o + 2] += P[i * 3 + 2]; L[o + 3]++; }   // where the lamps are
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3, true));
    g.setAttribute('tint', new THREE.InterleavedBufferAttribute(c, 3, 0, true)); g.setAttribute('mat', new THREE.InterleavedBufferAttribute(c, 4, 3, true)); g.setAttribute('sky', new THREE.InterleavedBufferAttribute(c, 1, 7, true));
    if (h.U) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(get('U', 8).buffer), 2)); g.setIndex(new THREE.BufferAttribute(h.n < 65536 ? new Uint16Array(ix) : ix, 1)); g.computeBoundingSphere(); (part[h.part] ||= []).push({ k: h.k, g });
  }
  const at = o => L[o + 3] > 3 ? [L[o] / L[o + 3], L[o + 1] / L[o + 3], L[o + 2] / L[o + 3]] : null; return { part, w: H.w, tx: Array.isArray(H.tx) ? H.tx : Array.from({ length: H.tx }, (_, i) => `_${i}`), mask: H.mask, lamps: { head: at(0), tail: at(4) } };
}
const pic = url => { if (!pics.has(url)) pics.set(url, new THREE.TextureLoader().loadAsync(url).then(t => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.solid = /\/t\w+_b\.|\/twheel/.test(url); return t; })); return pics.get(url); };   // `solid` pictures have no see-through parts
// Fetches a model once; afterwards `has` is true and it can be built at any moment.
export function fetchCar(id, far = 0) {
  const key = id + '.' + far; if (!files.has(key)) files.set(key, (async () => { const f = await unpack(`/cars/${id}${far ? '.' + far : ''}.bin`); f.tex = await Promise.all(f.tx.map(n => pic(`/cars/${n[0] === '_' ? id + n : n}.webp`))); ready.set(key, f); return f; })().catch(e => { files.delete(key); console.warn('car model', id, e.message); }));
  return files.get(key);
}
export const has = (id, far = 0) => ready.has(id + '.' + far);

/* ---------- what the parts are made of ---------- */
const V = 'attribute vec3 tint;attribute vec4 mat;attribute float sky;varying vec3 vTint;varying vec4 vMat;varying float vSky;\n', F = 'varying vec3 vTint;varying vec4 vMat;varying float vSky;uniform vec3 uPaint;uniform float uHead,uTail,uHeat;\n';
function wear(m, U, key, more) {
  m.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.vertexShader = V + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint=pow(tint,vec3(2.2));vMat=mat;vSky=sky;');
    s.fragmentShader = F + s.fragmentShader.replace('#include <color_fragment>', 'float isPaint=step(.9,vMat.z),back=gl_FrontFacing?0.:isPaint;diffuseColor.rgb*=mix(vTint*mix(vec3(1.),uPaint,isPaint),vec3(.006),back);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(max(vMat.x,.03),.9,back);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vMat.y*(1.-back);')
      .replace('#include <emissivemap_fragment>', 'float lamp=vMat.w*4.25;totalEmissiveRadiance+=lamp<.5?vec3(0.):lamp<1.5?vec3(1.,.96,.88)*uHead*(.35+.65*diffuseColor.rgb):lamp<2.5?vec3(1.,.035,.012)*uTail*(.25+diffuseColor.rgb*1.4)*smoothstep(.2,.07,diffuseColor.g/max(diffuseColor.r,.004)):lamp>4.1?vec3(1.,.12,.015)*uHeat:vec3(0.);')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat*=step(.4,vMat.z)*(1.-back);\n#endif`)
      .replace('#include <aomap_fragment>', `float open=vSky,near=smoothstep(.02,.42,open);reflectedLight.directDiffuse*=near;reflectedLight.directSpecular*=near;reflectedLight.indirectDiffuse*=open;
        #ifdef USE_CLEARCOAT\nclearcoatSpecularIndirect*=smoothstep(.05,.55,open);clearcoatSpecularDirect*=near;\n#endif
        reflectedLight.indirectSpecular*=computeSpecularOcclusion(saturate(dot(geometryNormal,geometryViewDir)),open,material.roughness);`); more?.(s); };
  m.customProgramCacheKey = () => key; return m;
}
const BLACK = new THREE.Color(0, 0, 0);
function wardrobe(near) { // one set of materials per car, so each has its own colour and lamps
  const U = { uPaint: { value: new THREE.Color() }, uHead: { value: 1 }, uTail: { value: .25 }, uHeat: { value: 0 } }, Mat = near ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial, lac = near ? { clearcoat: 1, clearcoatRoughness: .025 } : {}, by = {};
  const solid = () => wear(new Mat({ side: THREE.DoubleSide, ...lac }), U, 'car' + near, near ? null : s => { s.fragmentShader = s.fragmentShader.replace('float roughnessFactor=mix(max(vMat.x,.03),.9,back);', 'float roughnessFactor=mix(mix(max(vMat.x,.03),.17,step(.4,vMat.z)),.9,back);').replace('float metalnessFactor=vMat.y*(1.-back);', 'float metalnessFactor=mix(vMat.y,.22,isPaint)*(1.-back);'); });
  const pane = wear(new Mat({ transparent: true, depthWrite: false, ior: 1.7 }), U, 'pane' + near, s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float face=1.-pow(1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.),5.),clear=vMat.z>.9?.90:vMat.z>.4?.35:.62,gA=1.-clear*face;vec3 body=vMat.z>.4&&vMat.z<.9?diffuseColor.rgb*.22+totalEmissiveRadiance:vec3(.0012,.002,.0018);gl_FragColor=vec4((totalSpecular+body)/gA,gA);'); });
  // everyday cars carry their paint as grey shades plus a mask, so one picture serves every colour
  const dyed = s => { s.fragmentShader = s.fragmentShader.replace('float isPaint=step(.9,vMat.z),back=gl_FrontFacing?0.:isPaint;', 'float pm=clamp((1.-diffuseColor.a)*2.8333,0.,1.),isPaint=0.,back=0.;diffuseColor.a=1.;').replace('vec3(.006),back);', 'vec3(.006),back);diffuseColor.rgb*=mix(vec3(1.),uPaint*1.36,pm);').replace('float roughnessFactor=mix(max(vMat.x,.03),.9,back);', 'float roughnessFactor=mix(.5,.17,pm);').replace('float metalnessFactor=vMat.y*(1.-back);', 'float metalnessFactor=.2*pm;'); };
  const of = (k, tex, mask) => by[k] ||= mask ? wear(new Mat({ map: tex, side: THREE.DoubleSide }), U, 'cardyed', dyed) : k === 'g' ? pane : k[0] === 'o' ? solid() : k[0] === 'p' ? wear(new Mat({ map: plate(), side: THREE.DoubleSide, ...lac }), U, 'carmap' + near) : wear(new Mat({ map: tex, side: THREE.DoubleSide, alphaTest: k[0] === 't' && !tex?.solid ? .4 : 0, transparent: k[0] === 'x', depthWrite: k[0] !== 'x', ...lac }), U, 'carmap' + near + k[0]);
  return { U, of };
}
let plateT; function plate() { // a number plate of the game's own
  if (plateT) return plateT; const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#eceeee'; x.fillRect(0, 0, 512, 128); x.strokeStyle = '#1a1b1d'; x.lineWidth = 7; x.beginPath(); x.roundRect(7, 7, 498, 114, 12); x.stroke(); x.fillStyle = '#17181a'; x.font = '700 96px BC, Arial Narrow, Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('APEX 911', 256, 70, 440);
  plateT = new THREE.CanvasTexture(c); plateT.colorSpace = THREE.SRGBColorSpace; plateT.flipY = false; plateT.anisotropy = 8; return plateT;
}
const lampOf = (U, k) => ({ get emissiveIntensity() { return U[k].value; }, set emissiveIntensity(v) { U[k].value = v; }, emissive: BLACK.clone() });

/* ---------- putting a car together ---------- */
// near: the player's own car, with every part; otherwise a lighter copy for rivals, friends and traffic
export function realCar(id, color, near, shadow) {
  const f = ready.get(id + '.' + (near ? 0 : 1)), G = new THREE.Group(), ud = G.userData, { U, of } = wardrobe(near ? 1 : 0); U.uPaint.value.set(color); ud.real = id; ud.wheels = []; ud.paints = [{ color: U.uPaint.value }]; ud.setColor = c => U.uPaint.value.set(c); ud.head = lampOf(U, 'uHead'); ud.tail = lampOf(U, 'uTail'); const out = [];
  ud.lamps = f.lamps; const mesh = (b, to, cast = true) => { const i = +b.k.slice(1), o = new THREE.Mesh(b.g, of(b.k, f.tex[i], f.mask && f.tx[i]?.endsWith('_b'))), clear = b.k === 'g' || b.k[0] === 'x'; o.castShadow = cast && !clear && b.k !== 'p'; o.receiveShadow = !clear; if (clear) o.renderOrder = 3; to.add(o); return o; };
  for (const p of ['front', 'body']) for (const b of f.part[p] || []) { const o = mesh(b, G); if (p === 'body') out.push(o); }
  if (near) { ud.disc = { emissive: new THREE.Color(), get emissiveIntensity() { return U.uHeat.value; }, set emissiveIntensity(v) { U.uHeat.value = v; } };
    for (const [w, p] of Object.entries(f.w)) { const l = w[0] + 'l', hub = new THREE.Group(), spin = new THREE.Group(), turn = new THREE.Group(), fix = new THREE.Group(); hub.position.set(p.x, p.y, p.z); if (w[1] === 'r') { turn.rotation.y = Math.PI; fix.scale.x = -1; } for (const b of f.part['w' + l] || []) mesh(b, turn); for (const b of f.part['c' + l] || []) mesh(b, fix, false); spin.add(turn); hub.add(fix, spin); G.add(hub); ud.wheels.push({ hub, spin, front: w[0] === 'f' }); }
  } else { // far cars: all four wheels in one or two draws
    const sets = [], M = THREE.Matrix4, a = new M(), r = new M(), s = new M(), half = new M().makeRotationY(Math.PI), one = new M(); for (const [w, p] of Object.entries(f.w)) ud.wheels.push({ hub: { position: new THREE.Vector3(p.x, p.y, p.z), rotation: new THREE.Euler() }, spin: { rotation: new THREE.Euler() }, front: w[0] === 'f', right: w[1] === 'r' });
    for (const l of ['fl', 'rl']) for (const b of f.part['w' + l] || []) { const ws = ud.wheels.filter(w => w.front === (l[0] === 'f')), m = of(b.k + '~', f.tex[parseInt(b.k.slice(1))]), o = new THREE.InstancedMesh(b.g, m, ws.length); o.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4); o.castShadow = true; G.add(noMirror(o)); sets.push([o, ws]); }
    ud.sync = () => { for (const [o, ws] of sets) { ws.forEach((w, i) => { a.makeRotationY(w.hub.rotation.y).setPosition(w.hub.position); r.makeRotationX(w.spin.rotation.x); o.setMatrixAt(i, s.copy(a).multiply(r).multiply(w.right ? half : one)); }); o.instanceMatrix.needsUpdate = true; } }; ud.sync(); }
  if (shadow) { G.add(shadow); ud.contact = shadow; if (!near) noMirror(shadow); }
  ud.inside = { out, in: [] }; return G;
}
