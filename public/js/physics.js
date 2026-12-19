// Vehicle model: engine + clutch + gearbox feeding a two-axle tyre model with load transfer.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const RAD = Math.PI * 2 / 60, G = 9.81;

export class Vehicle {
  constructor(spec) {
    this.spec = spec;
    const s = this.s = { ...spec, L: spec.wb, hcg: spec.hcg || 0.47, rw: spec.tyre || 0.34 };
    this.b = s.L * spec.front; this.a = s.L - this.b;       // CG to rear / front axle (front = weight share on front axle)
    this.Iz = s.mass * s.L * s.L * 0.27;
    this.ev = !!spec.ev;
    this.idle = this.ev ? 0 : spec.idle || 850; this.redline = spec.redline;
    this.Ie = 0.14 + spec.torque / 6000;
    this.halfW = spec.W / 2; this.halfL = spec.Len / 2;
    // aero drag is set so that peak power balances it at the car's real top speed
    const vt = spec.top / 3.6;
    this.drag = (spec.power * 1000 * 0.88 / vt - 0.012 * s.mass * G) / (vt * vt);
    this.gear = 1;
    this.setTrans('auto');
    this.reset(0, 0, 0);
  }
  setTrans(t) {
    this.trans = t;
    const n = this.ev ? 1 : t === 'manual' ? 6 : this.spec.gears;
    const v1 = (this.spec.v1 || 74) / 3.6, vt = this.spec.top * 1.04 / 3.6, wr = this.redline * RAD;
    this.ratios = [0];
    for (let i = 1; i <= n; i++) this.ratios.push(wr * this.s.rw / (n === 1 ? vt : v1 * Math.pow(vt / v1, Math.pow((i - 1) / (n - 1), 0.82))));
    this.rev = -this.ratios[1]; this.n = n; this.gear = clamp(this.gear, -1, n); if (t === 'manual' && !this.ev && !(Math.abs(this.vx) > 2)) this.gear = 0; else if (t !== 'manual' && !this.gear) this.gear = 1; this.sel = Math.sign(this.gear);
  }
  reset(x, z, yaw) {
    Object.assign(this, { x, z, yaw, vx: 0, vy: 0, r: 0, rpm: this.idle, gear: this.trans === 'manual' && !this.ev ? 0 : 1, sel: 1, shiftT: 0, hold: 0, stalled: false, starting: 0, arcR: false,
      ax: 0, ay: 0, accX: 0, accY: 0, slipR: 0, slipF: 0, spin: 0, load: 0, steer: 0, cut: 0, skid: 0, brakeOn: 0 });
  }
  ratio(g = this.gear) { return g === 0 ? 0 : g < 0 ? this.rev : this.ratios[g]; }
  torqueAt(rpm) { // full-throttle Nm, fitted to the car's peak torque and power
    const p = this.spec;
    if (this.ev) return Math.min(p.torque, p.power * 1000 / Math.max(rpm * RAD, 1));
    const low = p.turbo ? clamp((rpm - 900) / 1500, 0, 1) * 0.5 + 0.5 : 0.55 + 0.45 * clamp(rpm / (p.redline * 0.62), 0, 1) ** 0.8;
    return Math.min(p.torque * low, p.power * 1020 / Math.max(rpm * RAD, 1));
  }
  synced(g) { return Math.abs(this.ratio(g) * this.vx / this.s.rw / RAD); }
  requestGear(g, clutch = 1) { // H-pattern needs the clutch, unless the revs happen to match
    g = clamp(g, -1, this.n);
    if (this.ev && this.trans === 'manual' && g > 0) g = 1;
    const man = this.trans === 'manual';
    if (man && g !== 0 && !this.ev && !this.stalled && clutch < 0.6 && Math.abs(this.synced(g) - this.rpm) > 450) { this.gear = 0; return 'grind'; }
    if ((g < 0 && this.vx > 2.5) || (g > 0 && this.vx < -2.5)) { if (man) { this.gear = 0; return 'grind'; } return null; }
    if (this.trans === 'seq' && g > 0 && g < this.gear && this.synced(g) > this.redline * 1.06) return null;
    if (this.trans === 'auto') { if (g === this.sel) return null; this.sel = g; }
    if (g === this.gear) return null;
    this.gear = g; if (!man) this.shiftT = this.spec.shift || 0.1;
    return g === 0 ? null : 'shift';
  }
  shift(d) { return this.requestGear(this.gear + d); }
  ignition() { if (this.stalled) { this.stalled = false; this.starting = 0.6; this.rpm = 700; return true; } }

  // inp: steer (-1 left .. 1 right), gas, brake, clutch, hand. env: grip, slope (rise per metre ahead), rough
  step(dt, inp, env, ev) {
    const N = Math.max(1, Math.ceil(dt * 480)), h = dt / N, s = this.s, auto = this.trans === 'auto', man = this.trans === 'manual';
    let { gas, brake } = inp;
    if (auto && this.sel > 0) {
      // holding the brake at a standstill reverses, as in most driving games
      if (inp.arcade) {
        if (!this.arcR) { this.holdR = brake > 0.3 && gas < 0.1 && this.vx < 0.6 ? (this.holdR || 0) + dt : 0; if (this.holdR > 0.3) { this.arcR = true; this.gear = -1; } }
        else if (gas > 0.1 && this.vx > -0.8) { this.arcR = false; this.gear = 1; }
        if (this.arcR) [gas, brake] = [brake, gas];
      } else if (this.arcR) { this.arcR = false; this.gear = 1; }
      if (this.gear > 0) {
        this.hold = Math.max(0, this.hold - dt);
        if (this.hold === 0 && this.shiftT <= 0) {
          if (this.gear < this.n && this.synced(this.gear) > this.redline * (0.42 + 0.54 * Math.pow(gas, 1.4))) { this.gear++; this.shiftT = this.spec.shift || 0.1; this.hold = 0.45; ev('shift'); }
          else if (this.gear > 1 && this.synced(this.gear - 1) < this.redline * (0.28 + 0.5 * gas * gas + 0.2 * brake)) { this.gear--; this.shiftT = 0.09; this.hold = 0.3; ev('down'); }
        }
      }
    }
    this.shiftT = Math.max(0, this.shiftT - dt); this.starting = Math.max(0, this.starting - dt);
    // steering lock shrinks with speed so a small phone tilt stays controllable at 250 km/h
    const v = Math.abs(this.vx), lock = 0.56 / (1 + v * v / 260) + 0.028;
    const beta = v > 5 ? Math.atan2(this.vy, v) : 0;
    const help = Math.abs(beta) > 0.05 && this.vx > 0 ? clamp(beta * 0.8, -0.3, 0.3) * clamp((v - 5) / 10, 0, 1) : 0;   // light counter-steer help
    const tgt = -Math.sign(inp.steer) * Math.pow(Math.abs(inp.steer), 1.25) * lock + help;
    this.steer += clamp(tgt - this.steer, -3.2 * dt, 3.2 * dt);

    const mu = s.grip * env.grip, df = s.df || 0;
    let slipR = 0, slipF = 0, axs = 0, ays = 0;
    for (let i = 0; i < N; i++) {
      const vx = this.vx, vy = this.vy, dir = Math.sign(vx) || 1, av = Math.abs(vx);
      const aero = df * vx * vx, W = s.mass * G + aero, dF = s.mass * this.ax * s.hcg / s.L;
      const Fzf = Math.max(W * this.b / s.L - dF, W * 0.06), Fzr = Math.max(W * this.a / s.L + dF, W * 0.06);
      // --- engine and clutch
      const k = this.ratio(), wg = vx / s.rw * k;                   // gearbox input speed, rad/s
      let we = this.rpm * RAD, Tc = 0;
      if (this.ev) {
        Tc = k ? this.torqueAt(this.rpm) * gas - (gas < 0.03 ? s.torque * 0.09 * clamp(wg / 20, -1, 1) : 0) : 0;
        this.rpm = Math.abs(wg) / RAD;
        if (this.rpm > this.redline) Tc = Math.min(Tc, 0);
      } else {
        const bite = man ? 1 - clamp((inp.clutch - 0.15) / 0.6, 0, 1) : this.shiftT > 0 ? 0
          : clamp(Math.max((this.rpm - this.idle * 1.15) / (this.redline * (0.28 + 0.12 * gas) - this.idle), wg / (this.idle * 1.6 * RAD) - 0.4), gas > 0.02 ? 0.06 : 0.015, 1);
        if (this.rpm > this.redline) this.cut = 0.05; else this.cut = Math.max(0, this.cut - h);
        let Te;
        if (this.stalled) Te = -we * 3;
        else {
          const g = Math.max(this.shiftT > 0 ? gas * 0.15 : gas, clamp((this.idle - this.rpm) / 250, 0, 0.45));
          Te = this.torqueAt(Math.max(this.rpm, 500)) * g * (this.cut > 0 ? 0 : 1) - s.torque * (0.04 + 0.14 * this.rpm / this.redline) * (1 - g * 0.8);
        }
        if (k !== 0 && bite > 0) { const cap = bite * s.torque * 2.4; Tc = clamp((we - wg) * (45 + s.torque * 0.06), -cap, cap); }
        we = Math.max(0, we + (Te - Tc) / this.Ie * h); this.rpm = we / RAD;
        if (man) { if (!this.stalled && this.starting <= 0 && this.rpm < 380) { this.stalled = true; ev('stall'); } }
        else { this.rpm = Math.max(this.rpm, this.idle * 0.85); this.stalled = false; }
      }
      // --- longitudinal forces
      const Fd = Tc * k * 0.9 / s.rw, share = s.drive === 'awd' ? 0.36 : s.drive === 'fwd' ? 1 : 0;
      const Cf = mu * Fzf, Cr = mu * Fzr, lim = (F, C) => Math.abs(F) > C ? Math.sign(F) * C * (inp.tc ? 0.96 : 0.82) : F;
      const over = Math.max(Math.abs(Fd * (1 - share)) / Cr, Math.abs(Fd * share) / Cf);
      this.spin += ((over > 1.02 ? clamp((over - 1) * 1.6, 0, 1) : 0) - this.spin) * Math.min(1, h * 10);
      const hold = clamp(av / 0.4, 0, 1) * dir, FB = brake * 1.14 * mu * W;                         // ABS-limited
      let Fxf = lim(Fd * share, Cf) - Math.min(FB * 0.62, Cf * 0.96) * hold, Fxr = lim(Fd * (1 - share), Cr) - Math.min(FB * 0.38, Cr * 0.9) * hold;
      Fxr -= inp.hand * 0.75 * Cr * hold;
      // --- lateral tyre forces
      const d = this.steer, den = Math.max(av, 2.5), sd = Math.sin(d), cd = Math.cos(d);
      const af = Math.atan2(vy + this.a * this.r, den) - d * dir, ar = Math.atan2(vy - this.b * this.r, den);
      const left = (Fx, C) => Math.sqrt(1 - clamp(Fx / C, -0.97, 0.97) ** 2);
      const Fyf = -Cf * left(Fxf, Cf) * Math.sin(1.42 * Math.atan(9.2 * af));
      const Fyr = -Cr * left(Fxr, Cr) * (inp.hand > 0.3 ? 0.55 : 1) * Math.sin(1.42 * Math.atan(11.2 * ar));
      const res = (0.012 + env.rough * 0.05) * s.mass * G * clamp(vx / 0.5, -1, 1) + this.drag * vx * av;
      const ax = (Fxf * cd - Fyf * sd + Fxr - res) / s.mass - env.slope * G, fy = Fyf * cd + Fxf * sd, ay = (fy + Fyr) / s.mass;
      this.vx += (ax + this.r * vy) * h; this.vy += (ay - this.r * vx) * h; this.r += (this.a * fy - this.b * Fyr) / this.Iz * h;
      if ((brake > 0.05 || inp.hand > 0.3) && Math.abs(this.vx) < 0.3 && gas < 0.05) this.vx = 0;
      // roll on rails when nearly stopped: tyre slip angles are undefined there
      const lo = clamp(1 - av / 4, 0, 1);
      if (lo > 0) { const rk = this.vx * Math.tan(d) / s.L, t = lo * Math.min(1, h * 30); this.r += (rk - this.r) * t; this.vy += (rk * this.b - this.vy) * t; }
      this.r *= 1 - h * 0.35;
      const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
      this.x += (this.vx * sn + this.vy * cs) * h; this.z += (this.vx * cs - this.vy * sn) * h; this.yaw += this.r * h;
      this.ax += (ax - this.ax) * Math.min(1, h * 12); axs += ax; ays += ay;
      if (av > 3) { slipF = Math.max(slipF, Math.abs(af)); slipR = Math.max(slipR, Math.abs(ar)); }
    }
    this.slipF = slipF; this.slipR = slipR; this.accX = axs / N; this.accY = ays / N;
    this.load = this.stalled ? 0 : gas; this.brakeOn = brake;
    this.skid = clamp(Math.max((slipF - 0.14) * 5, (slipR - 0.12) * 6, this.spin * 0.9, brake > 0.92 && v > 6 ? 0.25 : 0, inp.hand > 0.3 && v > 4 ? 0.8 : 0), 0, 1);
  }
  get kmh() { return Math.abs(this.vx) * 3.6; }
}
