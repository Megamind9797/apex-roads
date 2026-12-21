// Speed helpers: fewer, bigger draw calls. Looks stay the same; the graphics card just gets asked less often.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const col = new THREE.Color(), M4 = THREE.Matrix4;
// Instanced and single meshes need different shaders, so a plain material used by both gets a twin: otherwise it is re-checked all the time.
const twins = new Map(), plain = THREE.Material.prototype.onBeforeCompile;
export const twin = m => { if (m.onBeforeCompile !== plain || Object.hasOwn(m, 'customProgramCacheKey')) return m; let t = twins.get(m); if (!t) twins.set(m, t = m.clone()); return t; };
// Shadows: solid things share one plain material for single meshes and one for instanced ones. Left to itself the renderer uses the same one for
// both and keeps handing it other pictures, so it has to look up (and now and then build) another program in the middle of a drive.
const DEPTH = [0, 1].map(() => { const m = new THREE.MeshDepthMaterial(); for (const k of ['map', 'alphaMap', 'displacementMap']) Object.defineProperty(m, k, { get: () => null, set() { } }); return m; });
const solid = m => !m.alphaTest && !m.alphaMap && !m.alphaToCoverage && !m.displacementMap;
export const instShadow = o => { if (!o.customDepthMaterial && [].concat(o.material).every(solid)) o.customDepthMaterial = DEPTH[o.isInstancedMesh ? 1 : 0]; return o; };
export const shadeAll = root => { root.traverse(o => { if (o.isMesh) instShadow(o); }); return root; };
// Layer 1 is seen by the player but left out of street reflections, where nobody would notice it.
export const noMirror = o => { o.layers.set(1); return o; };
// One geometry with the same attributes as its neighbours, ready to merge. `tint` writes a flat vertex colour.
function tidy(g, { mat, tint, uv = true, start = 0, count = Infinity } = {}) {
  const n = new THREE.BufferGeometry(), P = g.attributes.position; n.setAttribute('position', P.clone()); if (!g.attributes.normal) { g = g.clone(); g.computeVertexNormals(); } n.setAttribute('normal', g.attributes.normal.clone());
  if (uv) n.setAttribute('uv', g.attributes.uv ? g.attributes.uv.clone() : new THREE.BufferAttribute(new Float32Array(P.count * 2), 2));
  if (tint) { const a = new Float32Array(P.count * 3); col.set(tint); for (let i = 0; i < P.count; i++) a.set([col.r, col.g, col.b], i * 3); n.setAttribute('color', new THREE.BufferAttribute(a, 3)); }
  const src = g.index ? g.index.array : Array.from({ length: P.count }, (_, i) => i); n.setIndex(Array.from(src.slice(start, Math.min(src.length, start + count))));
  if (mat) n.applyMatrix4(mat); return n;
}
export const tinted = list => mergeGeometries(list.map(([g, c]) => tidy(g, { tint: c, uv: false })));
const flatMat = (() => { let m; return () => m ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .35, side: THREE.DoubleSide }); })();
const rimMat = (() => { let m; return () => m ||= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .28, metalness: .85, side: THREE.DoubleSide }); })();

// Joins the fixed parts of a car that share a material. With `simple`, plain coloured parts become one mesh too.
export function mergeCar(G, simple) {
  const ud = G.userData, by = new Map(), keep = [];
  for (const o of [...G.children]) { const m = o.material; if (!o.isMesh || o === ud.contact || Array.isArray(m) || o.renderOrder) { keep.push(o); continue; }
    const flat = simple && !m.map && !m.transparent && m.emissive?.getHex() !== 0xffffff && m !== ud.tail && m !== ud.head && (!m.emissive || m.emissive.getHex() === 0), k = flat ? 'flat' : m.uuid + o.castShadow; o.updateMatrix();
    let b = by.get(k); if (!b) by.set(k, b = { m: flat ? flatMat() : m, cast: false, l: [], flat }); b.cast ||= o.castShadow; b.l.push(o); }
  for (const b of by.values()) { if (b.l.length < 2 && !b.flat) continue; b.l.forEach(o => G.remove(o)); const o = new THREE.Mesh(mergeGeometries(b.l.map(o => tidy(o.geometry, { mat: o.matrix, uv: !b.flat, tint: b.flat ? o.material.color : 0 }))), b.m); o.castShadow = b.cast; o.receiveShadow = true; G.add(o); if (b.flat) noMirror(o); }
  if (simple && ud.contact) noMirror(ud.contact);
  if (simple) instanceWheels(G);
  return G;
}
// All wheels of a car drawn in one go. Call ud.sync() after turning them.
function instanceWheels(G) {
  const ud = G.userData, by = new Map(), tyreLike = m => !!m.map;
  ud.wheels.forEach((w, i) => { const side = w.spin.scale.x < 0 ? new M4().makeRotationY(Math.PI) : new M4(), rims = []; w.spin.scale.x = 1; w.spin.updateWorldMatrix(false, true); const inv = new M4().copy(w.spin.matrixWorld).invert();
    w.spin.traverse(o => { if (!o.isMesh) return; const l = side.clone().multiply(new M4().copy(inv).multiply(o.matrixWorld)), k = o.geometry.uuid + (tyreLike(o.material) ? o.material.uuid : o.material.color.getHexString()); let b = by.get(k); if (!b) by.set(k, b = { o, l: [], tyre: tyreLike(o.material) }); b.l.push([w, l]); });
    G.remove(w.hub); });
  const sets = [...by.values()].map(b => { const g = b.tyre ? b.o.geometry : (b.o.geometry.userData['t' + b.o.material.color.getHexString()] ||= tinted([[b.o.geometry, b.o.material.color]])); const im = new THREE.InstancedMesh(g, b.tyre ? twin(b.o.material) : rimMat(), b.l.length); im.boundingSphere = new THREE.Sphere(new THREE.Vector3(), (ud.spec?.Len || 5)); im.castShadow = b.tyre; G.add(noMirror(instShadow(im))); return { im, l: b.l }; });
  const a = new M4(), r = new M4(), s = new M4(); ud.sync = () => { for (const { im, l } of sets) { l.forEach(([w, m], i) => { a.makeRotationY(w.hub.rotation.y).setPosition(w.hub.position); r.makeRotationX(w.spin.rotation.x); im.setMatrixAt(i, s.copy(a).multiply(r).multiply(m)); }); im.instanceMatrix.needsUpdate = true; } };
  ud.sync();
}

const sig = m => [m.type, m.color?.getHex(), m.roughness, m.metalness, m.map?.uuid, m.normalMap?.uuid, m.emissive?.getHex(), m.emissiveIntensity, m.emissiveMap?.uuid, m.side, m.alphaTest, m.polygonOffsetFactor, m.envMapIntensity, m.vertexColors, m.customProgramCacheKey()].join();
// Joins everything that never moves into one mesh per material and map square.
export function bake(scene, size = 220) {
  const by = new Map(), gone = [], c = new THREE.Vector3();
  for (const top of [...scene.children]) { if (top.userData.keep || top.userData.wheels || top.isLight || top.isInstancedMesh) continue; let whole = true; top.updateMatrixWorld(true);
    top.traverse(o => { if (o.isMesh && !o.isInstancedMesh) { const ms = [].concat(o.material); if (ms.some(m => m.transparent) || o.renderOrder || o.userData.keep) { whole = false; return; } if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); c.copy(o.geometry.boundingSphere.center).applyMatrix4(o.matrixWorld);
      const gs = Array.isArray(o.material) ? o.geometry.groups.map(g => [o.material[g.materialIndex], g.start, g.count]) : [[o.material, 0, Infinity]];
      for (const [m, start, count] of gs) { const k = [sig(m), Math.floor(c.x / size), Math.floor(c.z / size), o.castShadow].join('|'); let b = by.get(k); if (!b) by.set(k, b = { m, cast: o.castShadow, l: [] }); b.l.push(tidy(o.geometry, { mat: o.matrixWorld, start, count })); }
      gone.push(o); } else if (o.isSprite || o.isLine || o.isPoints || o.isInstancedMesh) whole = false; });
    if (whole) scene.remove(top); }
  gone.forEach(o => o.parent?.remove(o));
  for (const b of by.values()) { const g = mergeGeometries(b.l); if (!g) continue; const o = new THREE.Mesh(g, b.m); o.castShadow = b.cast; o.receiveShadow = true; o.matrixAutoUpdate = false; scene.add(o); }
}
