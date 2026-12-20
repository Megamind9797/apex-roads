// Live reflections: the car's paint and glass mirror the road, trees, cliffs and buildings it is passing.
import * as THREE from 'three';
// A small all-round picture is taken from the car, a side at a time. Between pictures each reflected ray is traced to where
// that scenery really stands (the road below, a wall of scenery around), so reflections slide along the body smoothly.
export class Shine {
  constructor(renderer, scene, size = 128) {
    this.r = renderer; this.scene = scene; this.cube = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.pm = new THREE.PMREMGenerator(renderer);
    this.i = 0; this.at = new THREE.Vector3(); this.U = { pPos: { value: new THREE.Vector3() }, pRad: { value: new THREE.Vector2(16, .95) } }; this.out = null;
    const c = this.cc = new THREE.CubeCamera(.6, 260, this.cube); c.coordinateSystem = renderer.coordinateSystem; c.updateCoordinateSystem();
  }
  side(car, hide, y) { // draws one of the six sides; after the sixth, softens the result for rough paint and puts it to use
    const R = this.r, c = this.cc; if (this.i === 0) { this.at.set(car.position.x, y + .95, car.position.z); c.position.copy(this.at); c.updateMatrixWorld(true); }
    const vis = hide.map(o => o.visible); hide.forEach(o => o.visible = false); const a = R.shadowMap.autoUpdate, tm = R.toneMapping; R.shadowMap.autoUpdate = false; R.toneMapping = THREE.NoToneMapping;
    this.cube.texture.generateMipmaps = this.i === 5; R.setRenderTarget(this.cube, this.i); R.clear(); R.render(this.scene, c.children[this.i]); hide.forEach((o, i) => o.visible = vis[i]);
    if (++this.i === 6) { this.i = 0; this.out = this.pm.fromCubemap(this.cube.texture, this.out); this.U.pPos.value.copy(this.at); } R.setRenderTarget(null); R.shadowMap.autoUpdate = a; R.toneMapping = tm;
  }
  all(car, hide, y) { this.i = 0; for (let k = 0; k < 6; k++) this.side(car, hide, y); }
  use(mats, k, radius) {
    this.U.pRad.value.x = radius;
    for (const m of mats) {
      m.envMap = this.out.texture; m.envMapIntensity = k; m.needsUpdate = true;
      const old = m.onBeforeCompile, key = Object.hasOwn(m, 'customProgramCacheKey') ? m.customProgramCacheKey() : '';
      m.onBeforeCompile = (s, r) => { old.call(m, s, r); Object.assign(s.uniforms, this.U);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vShine;').replace('#include <fog_vertex>', '#include <fog_vertex>\nvShine=(modelMatrix*vec4(transformed,1.)).xyz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vShine;uniform vec3 pPos;uniform vec2 pRad;
          vec3 shineDir(vec3 d){vec3 p=vShine-pPos;float a=dot(d.xz,d.xz)+1e-5,b=dot(p.xz,d.xz),c=dot(p.xz,p.xz)-pRad.x*pRad.x,t=(-b+sqrt(max(b*b-a*c,0.)))/a;if(d.y<-.001)t=min(t,(-pRad.y-p.y)/d.y);t=clamp(t,0.,160.);return mix(normalize(p+d*t),d,smoothstep(.25,.75,d.y));}`)
          .replace('#include <envmap_physical_pars_fragment>', THREE.ShaderChunk.envmap_physical_pars_fragment.replace('envMapRotation * reflectVec, roughnessToMip', 'envMapRotation * shineDir( reflectVec ), roughnessToMip')); };
      m.customProgramCacheKey = () => 'shine' + key;
    }
  }
}
