// Glowing streaks for crashes: sparks that fly, bounce and cool down, glints off broken glass, and the flash of the hit.
import * as THREE from 'three';
const K = 640, rnd = k => (Math.random() - .5) * k;
export class Streaks {
  constructor(scene) {
    const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]);
    this.A = {}; for (const [k, n] of [['a', 4], ['b', 3], ['c', 3]]) { const t = new THREE.InstancedBufferAttribute(new Float32Array(K * n), n); t.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, t); this.A[k] = t; }
    // each streak is a glowing capsule from its head (a) to its tail (b), always turned to whoever is looking
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: 2, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 a;attribute vec3 b,c;varying vec2 q;varying float l;varying vec3 k;void main(){k=c;vec3 A=(modelViewMatrix*vec4(a.xyz,1.)).xyz,B=(modelViewMatrix*vec4(b,1.)).xyz;
        float w=max(a.w,a.w>0.?-A.z*.0011:0.);if(a.w<=0.||A.z>-.4||B.z>-.4){gl_Position=vec4(2.,2.,2.,1.);return;}
        vec3 d=B-A;float L=length(d);vec3 t=L>.001?d/L:vec3(1.,0.,0.),s=cross(t,normalize(-A));float sl=length(s);if(sl<.15){t=vec3(1.,0.,0.);s=vec3(0.,1.,0.);L=0.;}else s/=sl;
        l=L/w;q=vec2(mix(-1.,l+1.,position.x),position.y);gl_Position=projectionMatrix*vec4(A+t*w*q.x+s*w*q.y,1.);if(a.w>.15){vec4 n=projectionMatrix*vec4(A*(1.-min(.45,a.w*1.6/-A.z)),1.);gl_Position.z=n.z/n.w*gl_Position.w;}}`,
      fragmentShader: `varying vec2 q;varying float l;varying vec3 k;void main(){float x=q.x-clamp(q.x,0.,l),r=length(vec2(x,q.y));float f=max(0.,1.-r);f*=f;f*=l>.5?1.-.85*clamp(q.x/l,0.,1.):1.;gl_FragColor=vec4(k*f,1.);}` });
    const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 6; scene.add(o); this.L = Array.from({ length: K }, () => ({ l: 0 })); this.i = 0; this.n = 0; g.instanceCount = 1;
  }
  add(o) { const p = this.L[this.i = (this.i + 1) % K]; Object.assign(p, { vx: 0, vy: 0, vz: 0, g: 9.8, tail: .035, w: .012, f: -1e9, glow: 0 }, o); p.T = p.l; this.n = Math.max(this.n, 1); }
  // hot metal thrown off the point of contact; (wx, wz) is how fast the car is travelling
  sparks(x, y, z, wx, wz, n, power = .5) { const sp = Math.hypot(wx, wz); for (let i = 0; i < n; i++) { const h = Math.random(), k = .35 + Math.random() * .6; this.add({ x: x + rnd(.25), y: y + .12 + Math.random() * .5, z: z + rnd(.25), vx: wx * k + rnd(5 + sp * .28), vy: .6 + Math.random() ** 1.6 * (4 + power * 6), vz: wz * k + rnd(5 + sp * .28), w: .008 + h * .010, tail: .022 + Math.random() * .03, l: .3 + Math.random() * (.6 + power * .7), hot: 5 + h * 9, f: y + .02 }); } }
  glass(x, y, z, wx, wz, n) { for (let i = 0; i < n; i++) this.add({ x: x + rnd(.9), y: y + .5 + Math.random() * .5, z: z + rnd(.9), vx: wx * (.4 + Math.random() * .4) + rnd(7), vy: .8 + Math.random() * 4, vz: wz * (.4 + Math.random() * .4) + rnd(7), w: .012, tail: .006, l: .5 + Math.random() * .9, glint: 5 + Math.random() * 20, f: y + .02 }); }
  flash(x, y, z, p) { this.add({ x, y: y + .45, z, g: 0, tail: 0, w: .5 + p * 1.1, l: .10 + p * .06, glow: .8 + p * 1.8 }); this.add({ x, y: y + .4, z, g: 0, tail: 0, w: .2 + p * .35, l: .07, glow: 14 * p + 2 }); }
  step(dt) {
    if (!this.n) return; const { a, b, c } = this.A; let live = 0, j = 0;
    for (const p of this.L) { if (p.l <= 0) continue; p.l -= dt; if (p.l <= 0) continue; live++;
      p.vy -= p.g * dt; const d = Math.exp(-.7 * dt); p.vx *= d; p.vz *= d; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.y < p.f && p.vy < 0) { p.y = p.f; p.vy *= -.42; p.vx *= .8; p.vz *= .8; }
      const t = p.l / p.T; a.setXYZW(j, p.x, p.y, p.z, p.w); b.setXYZ(j, p.x - p.vx * p.tail, Math.max(p.f, p.y - p.vy * p.tail), p.z - p.vz * p.tail);
      if (p.glow) c.setXYZ(j, p.glow * t, p.glow * t * .62, p.glow * t * .28); else if (p.glint) { const s = Math.max(0, Math.sin(p.l * p.glint * 6)) ** 6 * 3 + .1; c.setXYZ(j, s, s * 1.05, s * 1.12); } else { const h = p.hot * t; c.setXYZ(j, h, h * (.16 + .50 * t), h * .30 * t * t); } j++; }
    this.n = live; this.g.instanceCount = Math.max(1, j); if (!j) a.setW(0, 0); for (const k of [a, b, c]) { k.clearUpdateRanges(); k.addUpdateRange(0, Math.max(1, j) * k.itemSize); k.needsUpdate = true; }
  }
}
