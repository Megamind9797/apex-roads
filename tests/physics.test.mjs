// Drives every car headlessly and checks the numbers are believable. Run: node tests/physics.test.mjs
import fs from 'fs';
import { Vehicle } from '../public/js/physics.js';
const src = fs.readFileSync(new URL('../public/js/cars.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('const S911'), src.indexOf('// Everyday traffic')).replace('export ', '');
const CARS = new Function(body + ';return CARS')();
let bad = 0; const check = (ok, m) => { if (!ok) { bad++; console.log('   FAIL', m); } };
const env = { grip: 1, slope: 0, rough: 0 }, I = o => ({ steer: 0, gas: 0, brake: 0, clutch: 0, hand: 0, tc: 1, ...o }), dt = 1 / 60;
for (const c of CARS) {
  const v = new Vehicle(c); let t = 0, t100 = 0, ev = [];
  while (t < 90) { v.step(dt, I({ gas: 1 }), env, e => ev.push(e)); t += dt; if (!t100 && v.kmh > 100) t100 = t; }
  const top = v.kmh; let d = 0; v.vx = 100 / 3.6; v.gear = 1; t = 0;
  while (v.vx > 0.1 && t < 10) { v.step(dt, I({ brake: 1 }), env, () => {}); d += v.vx * dt; t += dt; }
  const w = new Vehicle(c); w.vx = 25; w.gear = Math.min(3, w.n); let lat = 0; for (let i = 0; i < 180; i++) { w.step(dt, I({ steer: 1, gas: .3, arcade: 1 }), env, () => {}); lat = Math.max(lat, Math.abs(w.accY) / 9.81); }
  // manual: clutch launch, then lift clutch with no gas from rest must stall
  const m = new Vehicle(c); m.setTrans('manual'); if (!c.ev) m.gear = 1; let me = []; for (let i = 0; i < 240; i++) m.step(dt, I({ gas: .6, clutch: Math.max(0, 1 - i / 60) }), env, e => me.push(e)); const launch = m.kmh;
  const q = new Vehicle(c); q.setTrans('manual'); if (!c.ev) q.gear = 1; let qe = []; for (let i = 0; i < 120; i++) q.step(dt, I({ clutch: i < 20 ? 1 : 0 }), env, e => qe.push(e));
  const r = new Vehicle(c); for (let i = 0; i < 180; i++) r.step(dt, I({ brake: 1, arcade: 1 }), env, () => {});
  console.log(c.name.padEnd(24), `0-100 ${t100.toFixed(1)}s  top ${top.toFixed(0)}/${c.top}  stop100 ${d.toFixed(0)}m  lat ${lat.toFixed(2)}g  yaw ${(w.yaw).toFixed(1)}  launch ${launch.toFixed(0)}  rev ${r.vx.toFixed(1)}`);
  { const n = new Vehicle(c); n.setTrans('manual'); let ne = []; for (let i = 0; i < 120; i++) n.step(dt, I({}), env, e => ne.push(e)); check(!ne.includes('stall'), 'idles in neutral on the grid'); }
  check(t100 > 1.8 && t100 < 7.5, '0-100'); check(Math.abs(top / c.top - 1) < .06, 'top speed'); check(d > 24 && d < 55, 'braking'); check(w.yaw < -1 && Number.isFinite(w.yaw), 'steers right'); check(lat > .8, 'grip');
  check(launch > 20, 'manual launch'); check(c.ev || qe.includes('stall'), 'stalls'); check(!me.includes('stall'), 'no stall on clean launch'); check(r.vx < -2, 'reverses');
  const g = new Vehicle(c); g.setTrans('manual'); g.vx = 15; g.rpm = 5000; g.gear = 1; check(c.ev || g.requestGear(4, 0) === 'grind', 'grinds'); g.gear = 1; check(c.ev || g.requestGear(2, 1) === 'shift', 'shifts with clutch');
}
// How it feels in the hands: turning at speed, braking into a bend, turning round, sliding and catching the slide again
const deg = r => r * 180 / Math.PI, at = (c, kmh) => { const v = new Vehicle(c); v.vx = kmh / 3.6; let g = 1; while (g < v.n && v.synced(g) > v.redline * .8) g++; v.gear = g; v.rpm = Math.max(v.idle, v.synced(g)); return v; };
const run = (v, T, f) => { let k = 0; const log = []; for (let t = 0; t < T; t += dt) { const q = f(t, v), m = dt * (q.k ? 3 : 5.5); k += Math.max(-m, Math.min(m, (q.k || 0) - k)); v.step(dt, I({ ...q, steer: -k, arcade: 1 }), env, () => {}); const V = Math.hypot(v.vx, v.vy); log.push({ t, V, vx: v.vx, yaw: Math.abs(deg(v.yaw)), out: V > 1.5 ? deg(-Math.atan2(v.vy, v.vx)) : 0, r: deg(v.r), x: v.x }); } return log; };
for (const c of CARS) {
  const turn = run(at(c, 100), 3, t => ({ k: t < 1.5 ? 1 : 0, gas: 1 })), brk = run(at(c, 100), 1.2, () => ({ k: 1, brake: 1 })), hand = run(at(c, 60), 5, (t, v) => Math.abs(v.yaw) < 2.95 && !v.done ? { k: 1, brake: 1 } : (v.done = 1, { gas: 1 })), slow = run(at(c, 25), 4, (t, v) => Math.abs(v.yaw) < 2.95 ? { k: 1, gas: .5 } : { gas: .5 });
  const drift = run(at(c, 90), 4.6, t => ({ k: t < 3 ? 1 : 0, gas: t > .7 ? 1 : 0, brake: t > .15 && t < .7 ? 1 : 0 })), held = drift.filter(q => q.t > 1.4 && q.t < 3).map(q => q.out), after = drift.filter(q => q.t > 4.2).map(q => Math.abs(q.out)), wide = Math.max(...slow.map(q => q.x)) - Math.min(...slow.map(q => q.x));
  console.log(c.name.padEnd(24), `turn ${turn.find(q => q.t > 1.45).yaw.toFixed(0)}deg in 1.5s  braking ${brk.at(-1).yaw.toFixed(0)}deg  U-turn ${hand.at(-1).yaw.toFixed(0)}deg, slow ${wide.toFixed(1)}m wide  drift ${Math.min(...held).toFixed(0)}-${Math.max(...held).toFixed(0)}deg`);
  check(turn.find(q => q.t > 1.45).yaw > 34, 'turns at speed'); check(turn.filter(q => q.t > 2.2).every(q => Math.abs(q.r) < 8), 'runs straight after a turn'); check(turn.every(q => Math.abs(q.out) < 14), 'no spin in a normal turn'); check(brk.at(-1).yaw > 25, 'turns while braking');
  for (const k of [.25, .4]) check(run(at(c, 120), 2, t => ({ k, brake: t > .3 ? 1 : 0 })).every(q => q.V < 6 || Math.abs(q.out) < 12), 'a gentle turn on the brake does not slide');
  check(Math.abs(hand.at(-1).yaw - 180) < 22 && hand.at(-1).vx > 6, 'U-turn on the brake'); check(slow.some(q => q.yaw > 168) && wide < 11.5, 'slow U-turn'); check(Math.min(...held) > 20 && Math.max(...held) < 65, 'drift holds'); check(Math.max(...after) < 6, 'drift ends cleanly');
}
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
