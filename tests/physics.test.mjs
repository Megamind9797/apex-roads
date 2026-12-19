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
  const w = new Vehicle(c); w.vx = 25; w.gear = Math.min(3, w.n); let lat = 0; for (let i = 0; i < 180; i++) { w.step(dt, I({ steer: .5, gas: .3 }), env, () => {}); lat = Math.max(lat, Math.abs(w.accY) / 9.81); }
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
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
