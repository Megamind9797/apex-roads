// How the driver sits and moves: a skeleton posed by hand. The back leans into the seat, both hands stay on the rim, the elbows find their own place.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, DOWN = V(0, -1, 0);
const E = new THREE.Euler(), M = new THREE.Matrix4(), M0 = new THREE.Matrix4(), t1 = V(), t2 = V(), t3 = V(), d = V(), dir = V(), pole = V(), el = V(), bend = V(), fore = V(), thumb = V(), w = V(), s1 = V(), qa = Q(), qb = Q(), hq = Q();
const turnBy = (q, x, y, z) => q.multiply(qa.setFromEuler(E.set(x, y, z, 'YXZ')));
const frame = (q, a, b, a0, b0) => { t1.crossVectors(a, b); t2.crossVectors(a0, b0); M.makeBasis(a, b, t1); M0.makeBasis(a0, b0, t2).transpose(); return q.setFromRotationMatrix(M.multiply(M0)); };
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];
// A hand closed round the rim, seen from the point where the rim runs through it (left hand; the right one is its mirror image).
export const GRIP = { out: .030, up: -.010, back: -.080, aim: [-.10, .02, 1], curl: [[68, 84, 40], [73, 86, 40], [76, 86, 40], [78, 80, 40]], flat: [34, 30, 16], thumb: [[-.40, .70, .42], [-.34, .94, .06], [-.42, .90, .10]] };
export class Body {
  constructor(man) {
    this.man = man; const j = this.j = Object.fromEntries(man.j.map((n, i) => [n, i])), P = this.P = man.p.map(p => V(...p)), n = P.length; this.up = man.up; this.R = P.map(Q); this.X = P.map(p => p.clone()); this.S = new Float32Array(n).fill(1); this.eye = V(...man.eye); this.hips = V(); this.look = 0;
    this.side = [1, -1].map(q => { const s = q > 0 ? 'Left' : 'Right', a = j[s + 'Arm'], f = j[s + 'ForeArm'], h = j[s + 'Hand']; return { q, a, f, h, sh: j[s + 'Shoulder'], U: P[f].distanceTo(P[a]), F: P[h].distanceTo(P[f]), thigh: j[s + 'UpLeg'], shin: j[s + 'Leg'], eye: j[s + 'Eye'], out: V(q, 0, 0), fin: FINGERS.map(k => [1, 2, 3].map(i => j[s + 'Hand' + k + i])), th: [1, 2, 3].map(i => j[s + 'HandThumb' + i]), pos: V(), quat: Q(), hold: 1, flat: [0, 0, 0, 0], at: FINGERS.map(k => P[j[s + 'Hand' + k + '1']].z - P[h].z + GRIP.up) }; });
    for (const s of this.side) { s.tdir = s.th.map((k, i) => i < 2 ? V().subVectors(P[s.th[i + 1]], P[k]).normalize() : V().subVectors(P[k], P[s.th[i - 1]]).normalize()); }
  }
  fk(i) { const u = this.up[i]; if (u < 0) { this.X[i].copy(this.hips); return; } this.X[i].subVectors(this.P[i], this.P[u]).applyQuaternion(this.R[u]).add(this.X[u]); }
  back(nod, lean, turn, tip) { // from the seat up to the head
    const { j, R } = this, set = (n, x, y, z) => { R[j[n]].setFromEuler(E.set(x, y, z, 'YXZ')); this.fk(j[n]); };
    set('Hips', -.44, 0, lean * .15); set('Spine', -.42 + nod * .25, 0, lean * .35); set('Spine1', -.33 + nod * .5, turn * .05, lean * .6); set('Spine2', -.20 + nod * .7, turn * .10, lean * .8); set('Neck', .06 + nod * .9, turn * .45, lean); set('Head', .03 + tip, turn, lean * 1.1 - turn * .12);
    for (const s of this.side) { R[s.eye].copy(R[j.Head]); this.fk(s.eye); }
  }
  // puts the seat where it brings the eyes to (0, y, z)
  sit(y, z) { this.hips.set(0, 0, 0); this.back(0, 0, 0, 0); const h = this.j.Head, e = t3.subVectors(this.eye, this.P[h]).applyQuaternion(this.R[h]).add(this.X[h]); this.hips.set(-e.x, y - e.y, z - e.z); }
  legs() { for (const s of this.side) { const { q } = s; this.R[s.thigh].setFromUnitVectors(DOWN, d.set(q * .17, .20, 1).normalize()); this.fk(s.thigh); this.R[s.shin].setFromUnitVectors(DOWN, d.set(q * .02, -.62, .78).normalize()); this.fk(s.shin); } }
  // the point of the rim a hand holds and how the rim is turned there; hold: 1 closed round the rim, less while it reaches for the lever
  arm(s, at, rim) {
    const { q } = s, G = GRIP; s.pos.copy(at); dir.set(G.aim[0] * q, G.aim[1], G.aim[2]).normalize(); t3.set(-q, 0, 0).addScaledVector(dir, q * dir.x).normalize(); hq.copy(rim).multiply(frame(qb, dir, t3, w.set(q, 0, 0), s1.set(0, -1, 0)));
    const W = this.X[s.h].set(q * G.out, G.up, G.back).applyQuaternion(rim).add(at); this.R[s.h].copy(hq);
    // shoulder blade forward, then two bones and an elbow
    turnBy(this.R[s.sh].copy(this.R[this.j.Spine2]), 0, -q * .20, 0); this.fk(s.sh); this.R[s.a].copy(this.R[s.sh]); this.fk(s.a); const S = this.X[s.a]; d.subVectors(W, S); let D = d.length(); const full = s.U + s.F, k = clamp(D / (full * .985), 1, 1.28), U = s.U * k, F = s.F * k; d.normalize(); this.S[s.a] = this.S[s.f] = k;
    const x = (U * U - F * F + D * D) / (2 * D), h = Math.sqrt(Math.max(1e-5, U * U - x * x)); pole.set(q * .55, -1, -.10); pole.addScaledVector(d, -pole.dot(d)).normalize(); el.copy(S).addScaledVector(d, x).addScaledVector(pole, h); this.X[s.f].copy(el);
    dir.subVectors(el, S).normalize(); fore.subVectors(W, el).normalize(); bend.copy(fore).addScaledVector(dir, -fore.dot(dir)).normalize(); frame(this.R[s.a], dir, bend, s.out, w.set(0, 0, 1));
    t3.copy(bend).addScaledVector(fore, -bend.dot(fore)).normalize(); thumb.set(0, 0, 1).applyQuaternion(hq); thumb.addScaledVector(fore, -thumb.dot(fore)).normalize(); const tw = Math.atan2(s1.crossVectors(t3, thumb).dot(fore), t3.dot(thumb)); t3.applyQuaternion(qa.setFromAxisAngle(fore, tw * .62)); frame(this.R[s.f], fore, t3, s.out, w.set(0, 0, 1));
    this.R[s.a].premultiply(qa.setFromAxisAngle(dir, tw * .16));
    // fingers
    const H = s.hold, X = this.X, R = this.R, P = this.P; s.fin.forEach((l, i) => { qb.copy(hq); let o = s.h; l.forEach((n, k) => { X[n].subVectors(P[n], P[o]).applyQuaternion(R[o]).add(X[o]); qb.multiply(qa.setFromAxisAngle(w.set(0, 0, -q), mix(G.curl[i][k], G.flat[k] + i * 3, s.flat[i]) * Math.PI / 180 * (.45 + .55 * H))); R[n].copy(qb); o = n; }); });
    let o = s.h; s.th.forEach((n, i) => { X[n].subVectors(P[n], P[o]).applyQuaternion(R[o]).add(X[o]); const v = G.thumb[i]; w.set(v[0] * q, v[1], v[2]).normalize().applyQuaternion(rim); s1.copy(s.tdir[i]).applyQuaternion(hq); R[n].copy(hq).premultiply(qa.setFromUnitVectors(s1, w)); o = n; });
  }
  // what the graphics card needs: every joint's move away from the resting pose
  write(A) { const { P, R, X, S } = this; for (let i = 0; i < P.length; i++) { const k = S[i]; M.compose(X[i], R[i], s1.set(k, 1, 1)); const e = M.elements, p = P[i], o = i * 16; for (let c = 0; c < 12; c++) A[o + c] = e[c]; for (let r = 0; r < 3; r++) A[o + 12 + r] = e[12 + r] - (e[r] * p.x + e[4 + r] * p.y + e[8 + r] * p.z); A[o + 15] = 1; } }
}
