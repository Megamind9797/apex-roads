// Photo-scanned surfaces, plants, rocks and skies (Poly Haven, CC0), plus the multi-angle tree impostors.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const TL = new THREE.TextureLoader(), cache = {};
const tex = (url, srgb, flip, aniso) => cache[url] ||= TL.loadAsync(url).then(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = flip; t.anisotropy = aniso; return t; });
export const surf = async (name, aniso = 8) => { const [map, normal] = await Promise.all([tex(`/scan/t/${name}_d.webp`, true, true, aniso), tex(`/scan/t/${name}_n.webp`, false, true, aniso)]); return { map, normal }; };
export const pic = (name, aniso = 8) => tex(`/scan/t/${name}_d.webp`, true, true, aniso);
export const skin = async name => { const [map, normal] = await Promise.all([tex(`/scan/m/${name}_d.webp`, true, false, 4), tex(`/scan/m/${name}_n.webp`, false, false, 4)]); return { map, normal }; };
export const leaves = name => tex(`/scan/m/${name}_d.webp`, true, false, 8).then(map => ({ map }));   // colour only: leaves and bark
export const skyMap = name => cache['sky' + name] ||= new HDRLoader().loadAsync(`/scan/sky/${name}.hdr`).then(t => { t.wrapS = THREE.RepeatWrapping; return t; });
// Where the sun sits in each photographed sky: elevation in degrees, horizontal position 0..1
export const SKY = { golden: { el: 19.1, u: .600, gain: .72 }, day: { el: 47.9, u: .595, gain: 1.15 }, overcast: { el: 30, u: .611, gain: .62 }, night: { el: 40, u: .708, gain: 1 } };

export async function model(name) { // -> [[material name, geometry]]
  const b = await (await fetch(`/scan/m/${name}.bin`)).arrayBuffer(), n = new DataView(b).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), o = 4 + n;
  return h.map(m => { const g = new THREE.BufferGeometry(), F = k => new Float32Array(b, o + m[k][0], m[k][1]), c = F('c'), c3 = new Float32Array(c.length * 3); c.forEach((v, i) => c3[i * 3] = c3[i * 3 + 1] = c3[i * 3 + 2] = v);
    g.setAttribute('position', new THREE.BufferAttribute(F('p'), 3)); g.setAttribute('normal', new THREE.BufferAttribute(F('n'), 3)); g.setAttribute('uv', new THREE.BufferAttribute(F('u'), 2)); g.setAttribute('color', new THREE.BufferAttribute(c3, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(b, o + m.i[0], m.i[1]), 1)); return [m.mat, g]; });
}

// GLSL: smooth noise, tiling-free sampling and colour matching
export const GL = `
float sh2(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float sn2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(sh2(i),sh2(i+vec2(1,0)),f.x),mix(sh2(i+vec2(0,1)),sh2(i+vec2(1,1)),f.x),f.y);}
float sf2(vec2 p){return sn2(p)*.5+sn2(p*2.07+3.1)*.27+sn2(p*4.3+7.7)*.15+sn2(p*8.9+1.3)*.08;}
vec3 ntg(sampler2D t,sampler2D tn,vec2 x,vec2 dx,vec2 dy,out vec3 n){
#ifdef LITE
  n=textureGrad(tn,x,dx,dy).xyz*2.-1.;return textureGrad(t,x,dx,dy).rgb;
#endif
  float l=sn2(x*.33)*8.,i=floor(l),f=fract(l);vec2 a=sin(vec2(3.,7.)*i),b=sin(vec2(3.,7.)*(i+1.));
  vec3 ca=textureGrad(t,x+a,dx,dy).rgb,cb=textureGrad(t,x+b,dx,dy).rgb;float k=smoothstep(.2,.8,f-.12*dot(ca-cb,vec3(1.)));n=mix(textureGrad(tn,x+a,dx,dy).xyz,textureGrad(tn,x+b,dx,dy).xyz,k)*2.-1.;return mix(ca,cb,k);}
vec3 nt(sampler2D t,sampler2D tn,vec2 x,out vec3 n){return ntg(t,tn,x,dFdx(x),dFdy(x),n);}
vec3 avg(sampler2D t){return textureLod(t,vec2(.5),12.).rgb;}
vec3 rc(vec3 c,vec3 m,vec3 tg,float k){return mix(c,c/max(m,vec3(.004))*tg,k);}`;

/* ---------- impostors: eight photographs around the plant, with normals ---------- */
const V = 'varying vec2 u;varying vec3 n,c;void main(){u=uv;n=normal;c=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
export function photograph(renderer, parts, h, w, bg) { // parts: [geometry, map, alphaTest, colour]
  const tw = 256, th = Math.round(Math.max(96, Math.min(512, 256 * h / w)) / 4) * 4, mk = () => { const r = new THREE.WebGLRenderTarget(tw * 4, th * 2, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 }); r.texture.anisotropy = 4; return r; };
  const A = mk(), N = mk(), cam = new THREE.OrthographicCamera(-w / 2, w / 2, h, -.02 * h, .1, 200), auto = renderer.autoClear, cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(); renderer.autoClear = false;
  for (const [rt, nor] of [[A, 0], [N, 1]]) {
    const s = new THREE.Scene(); for (const [g, map, at, col] of parts) s.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexColors: true, uniforms: { m: { value: map }, k: { value: new THREE.Color(col || '#fff') } }, vertexShader: V, fragmentShader: `uniform sampler2D m;uniform vec3 k;varying vec2 u;varying vec3 n,c;void main(){vec4 t=texture2D(m,u);if(${at ? 't.a<.2' : 'false'})discard;gl_FragColor=vec4(${nor ? 'normalize(n)*.5+.5' : 'sqrt(clamp(t.rgb*k*c,0.,1.))'},1.);}` })));
    renderer.setClearColor('#000', 0);   // premultiplied: the shader divides by alpha, so empty space never darkens a distant plant
    rt.viewport.set(0, 0, tw * 4, th * 2); renderer.setRenderTarget(rt); renderer.clear();
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; cam.position.set(Math.sin(a) * 80, 0, Math.cos(a) * 80); cam.lookAt(0, 0, 0); rt.viewport.set(i % 4 * tw, (i / 4 | 0) * th, tw, th); renderer.setRenderTarget(rt); renderer.render(s, cam); }
  }
  renderer.setRenderTarget(null); renderer.autoClear = auto; renderer.setClearColor(cc, ca); return { map: A.texture, normal: N.texture, w, h };
}
const VX = `
  vec3 ip=(modelMatrix*instanceMatrix[3]).xyz,ax=instanceMatrix[0].xyz;float th=atan(-ax.z,ax.x);vec2 cd=cameraPosition.xz-ip.xz;float az=atan(cd.x,cd.y)-th;vTh=th;
  vAz=az/6.2831853*8.;vQ=uv;transformed=vec3(cos(az)*position.x,position.y,-sin(az)*position.x);`;
const FR = 'flat varying float vTh,vAz;varying vec2 vQ;uniform sampler2D iA,iN;vec4 tile(sampler2D t,float i,vec2 dx,vec2 dy){i=mod(i,8.);vec2 o=vec2(mod(i,4.),floor(i/4.)),q=clamp(vQ,.004,.996);return textureGrad(t,(q+o)/vec2(4.,2.),dx,dy);}';
export function impostor(ph, glow, camU, hide) { // hidden nearer than `hide` metres, where the real mesh stands in
  const g = new THREE.PlaneGeometry(ph.w, ph.h * 1.02).translate(0, ph.h * .49, 0), U = { iA: { value: ph.map }, iN: { value: ph.normal }, uC: camU };
  const vert = s => { Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nflat varying float vTh,vAz;varying vec2 vQ;uniform vec3 uC;').replace('#include <begin_vertex>', '#include <begin_vertex>' + VX + (hide ? `if(distance(uC.xz,ip.xz)<${hide.toFixed(1)})transformed*=0.;` : '')); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FR); };
  const pick = 'vec2 dx=dFdx(vQ)/vec2(4.,2.),dy=dFdy(vQ)/vec2(4.,2.);float fi=floor(vAz),fk=smoothstep(.15,.85,fract(vAz));vec4 ia=mix(tile(iA,fi,dx,dy),tile(iA,fi+1.,dx,dy),fk);float ra=max(ia.a,.02);ia.rgb/=ra;{vec2 ts=vec2(textureSize(iA,0));ia.a*=1.+.40*max(0.,log2(max(length(dx*ts),length(dy*ts))));}';
  const m = new THREE.MeshStandardMaterial({ roughness: .85, alphaTest: .3, side: THREE.DoubleSide });
  m.onBeforeCompile = s => { vert(s); s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', pick + 'diffuseColor.rgb*=ia.rgb*ia.rgb;diffuseColor.a=ia.a;')
    .replace('#include <normal_fragment_begin>', 'vec3 nl=mix(tile(iN,fi,dx,dy),tile(iN,fi+1.,dx,dy),fk).xyz/ra*2.-1.;float ct=cos(vTh),st=sin(vTh);vec3 normal=normalize((viewMatrix*vec4(ct*nl.x+st*nl.z,nl.y,-st*nl.x+ct*nl.z,0.)).xyz);vec3 nonPerturbedNormal=normal;')
    .replace('#include <opaque_fragment>', glow + '\n#include <opaque_fragment>'); };
  m.customProgramCacheKey = () => 'imp' + glow + hide;
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: .3, side: THREE.DoubleSide }); d.onBeforeCompile = s => { vert(s); s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', pick + 'diffuseColor.a=ia.a;'); }; d.customProgramCacheKey = () => 'impd' + hide;
  m.userData.depth = d; return [g, m];
}
