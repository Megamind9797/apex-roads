// One light map per route, read by every lit surface: hill shadows, tree shadows past the sharp shadow area,
// how much open sky each place sees, and sunlight bounced up off the ground.
import * as THREE from 'three';

// Shared by all materials. clone() returns the same object, so every shader looks at these very values.
const own = o => { o.clone = () => o; return o; };
const none = own(new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)); none.needsUpdate = true;
const box = own(new THREE.Vector4(0, 60, 0, 0)), bounce = own(new THREE.Vector3()), map = { value: none };
const cloudTex = { value: none }, drift = own(new THREE.Vector4(0, 0, 0, .0011));   // x, y: how far the clouds have moved, z: how dark their shadows are
function clouds() { if (cloudTex.value !== none) return; const S = 128, d = new Uint8Array(S * S * 4), G = {}; const r = (x, y, p) => G[`${((x % p) + p) % p},${((y % p) + p) % p},${p}`] ??= Math.random(); const n = (x, y, p) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return (r(i, j, p) * (1 - u) + r(i + 1, j, p) * u) * (1 - v) + (r(i, j + 1, p) * (1 - u) + r(i + 1, j + 1, p) * u) * v; };
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { let s = 0, a = .5; for (const p of [4, 8, 16, 32]) { s += n(i / S * p, j / S * p, p) * a; a *= .5; } const q = Math.max(0, Math.min(1, (s - .44) / .13)); d[(j * S + i) * 4] = q * q * (3 - 2 * q) * 255; d[(j * S + i) * 4 + 3] = 255; }
  const t = own(new THREE.DataTexture(d, S, S)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; cloudTex.value = t; }
export function moveClouds(t) { drift.x = t * .0042 % 1; drift.y = t * .0019 % 1; }
const C = THREE.ShaderChunk;
for (const k of ['standard', 'physical']) Object.assign(THREE.ShaderLib[k].uniforms, { lfMap: map, lfBox: { value: box }, lfBounce: { value: bounce }, lfCloud: cloudTex, lfDrift: { value: drift } });
C.lights_pars_begin = 'float lfX=1.;uniform sampler2D lfMap;uniform vec4 lfBox;uniform vec3 lfBounce;uniform sampler2D lfCloud;uniform vec4 lfDrift;\n' + C.lights_pars_begin;
const put = (chunk, a, b) => { if (!C[chunk].includes(a)) throw Error('light map: shader changed at ' + a); C[chunk] = C[chunk].replace(a, b); };
put('lights_fragment_begin', 'IncidentLight directLight;', `IncidentLight directLight;
  float lfSun=1.,lfSky=1.;
  if(lfBox.x>0.){vec3 lfW=((vec4(geometryPosition,1.)-viewMatrix[3])*viewMatrix).xyz;vec2 lfE=abs(lfW.xz)/lfBox.x;float lfI=1.-smoothstep(.94,1.,max(lfE.x,lfE.y));
    vec3 lf=mix(vec3(1.),textureLod(lfMap,lfW.xz/lfBox.x*.5+.5,0.).rgb,lfI);lfSun=lf.r*mix(1.,lf.g,smoothstep(lfBox.y*.65,lfBox.y*1.15,length(geometryPosition)));lfSky=lf.b;lfSun*=lfX;if(lfDrift.z>0.)lfSun*=1.-lfDrift.z*textureLod(lfCloud,lfW.xz*lfDrift.w+lfDrift.xy,0.).r;}`);
put('lights_fragment_begin', 'getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= lfSun;');
put('lights_fragment_begin', 'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', 'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );\n\tirradiance += lfBounce * lfSun * ( .5 - .5 * inverseTransformDirection( geometryNormal, viewMatrix ).y );');
C.lights_fragment_maps += `
#if defined( RE_IndirectDiffuse )
  iblIrradiance *= lfSky;
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  radiance *= mix( .5, 1., lfSky );
#endif
`;
export function noLight() { box.x = 0; drift.z = 0; bounce.set(0, 0, 0); }

// half: half the width of the land; ground(x,z): its height; trees: [x, z, size]; sun: direction to the sun
export function bakeLight({ half, ground, far, trees, sun, near, bounceColor, cloud = 0, size = 1024 }) {
  if (cloud) clouds(); drift.z = cloud;
  const N = size, cell = half * 2 / N, d = new Uint8Array(N * N * 4), L = Math.hypot(sun.x, sun.z), sx = sun.x / L, sz = sun.z / L, rise = sun.y / L, at = i => (i + .5) * cell - half;
  // heights once, then everything reads the table
  const H = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = ground(at(i), at(j));
  const h = (i, j) => H[(j < 0 ? 0 : j >= N ? N - 1 : j | 0) * N + (i < 0 ? 0 : i >= N ? N - 1 : i | 0)];
  const steps = []; for (let t = 6; t < 620; t *= 1.22) steps.push(t);
  const sunV = new Float32Array(N * N), M = N / 2, ao = new Float32Array(M * M), dirs = []; for (let k = 0; k < 8; k++) dirs.push([Math.cos(k * Math.PI / 4), Math.sin(k * Math.PI / 4)]);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const y = H[j * N + i] + .5; let v = 1; for (const t of steps) { const q = (y + rise * t - h(i + sx * t / cell, j + sz * t / cell)) / (1 + t * .035) + .5; if (q < v) { v = q; if (v <= 0) { v = 0; break; } } } sunV[j * N + i] = v * v * (3 - 2 * v); }
  if (far) { const f = (x, z) => { const a = Math.max(0, Math.min(far.n - 1.001, (x + far.half) / far.s)), b = Math.max(0, Math.min(far.n - 1.001, (z + far.half) / far.s)), i = a | 0, j = b | 0, u = a - i, v = b - j, k = j * far.n + i, A = far.a; return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + far.n] * (1 - u) + A[k + far.n + 1] * u) * v; }; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) sunV[j * N + i] *= f(at(i), at(j)); }   // the shade of mountains further off
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const y = h(i * 2, j * 2); let s = 0; for (const [a, b] of dirs) { let m = 0; for (const t of [9, 24, 60, 130]) m = Math.max(m, (h(i * 2 + a * t / cell, j * 2 + b * t / cell) - y) / t); s += 1 - m / Math.hypot(1, m); } ao[j * M + i] = s / 8; }
  const tv = new Float32Array(N * N).fill(1), ta = new Float32Array(N * N).fill(1);
  for (const [x, z, sc] of trees) { // a crown's shadow: a soft streak pointing away from the sun
    const r = 2.2 * sc + .8, tall = Math.min(60, 6.5 * sc / rise), ex = x - sx * tall, ez = z - sz * tall, R = r * 1.7, i0 = Math.floor((Math.min(x, ex) - R + half) / cell), i1 = Math.ceil((Math.max(x, ex) + R + half) / cell), j0 = Math.floor((Math.min(z, ez) - R + half) / cell), j1 = Math.ceil((Math.max(z, ez) + R + half) / cell);
    for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) { const px = at(i) - x, pz = at(j) - z, t = Math.max(0, Math.min(1, -(px * sx + pz * sz) / tall)), q = Math.hypot(px + sx * tall * t, pz + sz * tall * t) / (r * (.35 + .9 * Math.sin(Math.PI * Math.min(1, .12 + t * .9)))), k = j * N + i; if (q < 1.5) tv[k] *= 1 - .72 * Math.min(1, (1.5 - q) * 1.4) * Math.min(1, .3 + t * 1.4); const a = Math.hypot(px, pz) / R; if (a < 1) ta[k] *= 1 - .34 * (1 - a * a); }
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, a = Math.min(M - 1, i >> 1), b = Math.min(M - 1, j >> 1); d[k * 4] = sunV[k] * 255; d[k * 4 + 1] = Math.max(.12, tv[k]) * 255; d[k * 4 + 2] = Math.max(.45, (.25 + .75 * ao[b * M + a]) * Math.max(.5, ta[k])) * 255; d[k * 4 + 3] = 255; }
  const t = own(new THREE.DataTexture(d, N, N)); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; map.value = t; box.set(half, near, 0, 0); bounce.copy(bounceColor); return t;
}
