// Vehicle model: engine + clutch + gearbox feeding a two-axle tyre model with load transfer, plus the help a good driver's hands and feet would give (inp.arcade).
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, ease = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const RAD = Math.PI * 2 / 60, G = 9.81, PI = Math.PI;
const SH = 1.42, BF = 9.2, BR = 11.2, LOCK = .74;                       // tyre curve, and the most the front wheels turn (rad)
const slip = (share, B) => Math.tan(Math.asin(Math.min(share, .985)) / SH) / B;   // how far a tyre has to slip to give this share of its side grip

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
      ax: 0, ay: 0, accX: 0, accY: 0, slipR: 0, slipF: 0, spin: 0, load: 0, steer: 0, cut: 0, skid: 0, brakeOn: 0, u: 0, slide: 0, over: 0, cap: 0, loose: 0, hands: 0, spun: 0, round: 0, big: 0, kick: 0, from: 0, comes: false });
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
    const px = this.x, pz = this.z, pyaw = this.yaw, N = Math.max(1, Math.ceil(dt * 480)), h = dt / N, s = this.s, auto = this.trans === 'auto', man = this.trans === 'manual';
    let { gas, brake } = inp;
    if (auto && this.sel > 0) {
      // holding the brake at a standstill reverses, as in most driving games
      if (inp.arcade) {
        if (!this.arcR) { this.holdR = this.comes || this.round > 0 ? -.5 : brake > 0.3 && gas < 0.1 && this.vx < 0.6 && Math.abs(this.vy) < 1 ? (this.holdR || 0) + dt : 0; if (this.holdR > 0.3) { this.arcR = true; this.gear = -1; } }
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
    const v = Math.abs(this.vx), V = Math.hypot(this.vx, this.vy), mu = s.grip * env.grip, df = s.df || 0, arc = !!inp.arcade && this.gear >= 0, pulled = inp.hand > .3 ? 1 : 0;
    // --- steering. The wheel asks for a share of the grip the tyres have right now, so a full turn is a full turn at 40 km/h and at 240.
    const u0 = -Math.sign(inp.steer) * Math.pow(Math.abs(inp.steer), arc ? 1.05 : 1.25);
    this.u += (u0 - this.u) * (1 - Math.exp(-dt * 15));
    const u = this.u, au = Math.min(1, Math.abs(u)), us = Math.sign(u), gl = arc ? 1.22 + .38 * clamp((V - 14) / 40, 0, 1) : 1, cap = this.cap || mu * gl * G;
    const rMax = Math.min(V * Math.tan(LOCK) / s.L * 1.12, .97 * cap / Math.max(V, 1)), use = Math.min(.97, au * rMax * V / cap);
    const psi0 = V > 2 ? -Math.atan2(this.vy, this.vx) : 0, out = Math.abs(psi0);   // how far the nose points into the bend, away from where the car is going
    // braking while the wheel is turned far sets the tail sliding; held on at town speed it brings the car right round
    this.kick = arc && brake > .3 && au > (this.kick > 0 ? .4 : .55) && V > (this.kick > 0 ? .5 : 6.5) ? this.kick + dt : 0; if (this.kick === dt) this.from = V;
    const flick = this.kick > .06; this.comes = flick && au > .75 && gas < .2 && (this.comes || (V < 13.5 && this.from < 17.5 && this.kick > .24));
    const turn = !pulled && (this.comes || (this.round > 0 && brake > .3)), hand = pulled || turn ? 1 : 0;
    if (turn) brake *= mix(.12, 1, clamp((Math.abs(this.spun) - 1.9) / .8, 0, 1));                 // on the way round it keeps some speed
    const stop = arc && gas > .2 && this.vx < -.8 ? gas : 0;                                          // gas while still rolling backwards: the brakes help first
    // sliding: 0 = tyres hold, 1 = drifting. The brake or handbrake starts it, gas and steering keep it going, letting go of either ends it.
    { let to = 0, q = .28; if (arc && V > (hand || this.round > 0 ? .3 : 3)) { if ((hand && (au > .12 || out > .15)) || this.round > 0) { to = 1; q = .06; } else if (flick) { to = 1; q = .11; } else if (this.slide > .25 && gas > .2 && au > .12 && out < 1.9) { to = 1; q = .12; } else if (s.drive === 'rwd' && this.over > 1.03 && gas > .85 && au > .72 && V < 21) { to = 1; q = .5; } }
      this.slide += (to - this.slide) * (1 - Math.exp(-dt / q)); if (this.slide < .004) this.slide = 0; }
    // a handbrake turn past sideways is a U-turn: it finishes at half a turn by itself and holds that line until the car pulls away
    if (hand && arc && Math.abs(this.spun) > 1.7) this.round = 1.6; else this.round = Math.max(0, this.round - dt); if (!arc || (!hand && ((this.vx > 2.5 && out < .5) || (this.spun * u < -.3 && this.round < 1.3)))) this.round = 0;
    if (!this.round && !hand && !this.kick) this.spun = 0; const swing = arc && (hand || this.round > 0); this.big = hand ? 1 : flick ? Math.max(this.big, clamp(.15 + this.kick * 2.1, 0, 1)) : this.slide > 0 ? this.big : 0;   // a dab on the brake gives a small slide, a longer press a big one
    const D = this.slide, flow = arc && !swing && !this.arcR ? ease(D, .25, .8) * ease(V, 3, 7) : 0, tail = Math.max(D, out < 1.7 ? ease(out, .12, .26) : 0), full = ease(au, .45, 1) * ease(V, 2.5, 8);
    let open;
    if (arc) open = clamp(us * (Math.atan(s.L * au * rMax / Math.max(V, .6)) + slip(use, BF) - .6 * slip(use, BR)), -LOCK, LOCK);
    else { const lock = 0.56 / (1 + v * v / 260) + 0.028, beta = v > 5 ? Math.atan2(this.vy, v) : 0; open = u * lock + (Math.abs(beta) > 0.05 && this.vx > 0 ? clamp(beta * 0.8, -0.3, 0.3) * clamp((v - 5) / 10, 0, 1) : 0); }
    const pull = arc ? mix(1, clamp((mix(6.9, 8.8, D) - V) / 2, 0, 1), ease(au, .6, .95) * (1 - ease(V, 11, 16)) * (1 - flow)) : 1;   // full lock at walking pace: hold back, so the car comes round instead of running wide
    this.loose = Math.max(0, this.loose - dt); const grab = arc ? (1 - .85 * clamp(this.loose / .35, 0, 1)) * (swing ? ease(V, .2, 1) : ease(V, 2, 6)) : 0;
    let caps = 0, ovr = 0;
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
      const Cf = mu * Fzf, Cr = mu * Fzr, tc = inp.tc ? 0.96 : 0.82;
      const lim = (F, C, k) => clamp(F * pull, -C * k, C * k), kf = arc ? mix(tc, .14, full) : tc, kr = arc ? mix(Math.min(mix(tc, .20, full), mix(tc, .50, ease(out, .035, .10))), .70, D) : tc;   // a car that is turning hard keeps its grip for the turn
      const over = Math.max(Math.abs(Fd * (1 - share)) / Cr, Math.abs(Fd * share) / Cf); ovr = Math.max(ovr, Math.abs(Fd * (1 - share)) / Cr);
      this.spin += ((over > 1.02 ? clamp((over - 1) * 1.6, 0, 1) : 0) - this.spin) * Math.min(1, h * 10);
      const hold = clamp(av / 0.4, 0, 1) * dir, FB = Math.max(brake, stop) * 1.14 * mu * W;                         // ABS-limited
      const kb = arc ? 1 - .48 * Math.min(1, au * 1.6) : 1;                                              // brake and turn at the same time
      let Fxf = lim(Fd * share, Cf, kf) - Math.min(FB * 0.62, Cf * 0.96 * kb) * hold, Fxr = lim(Fd * (1 - share), Cr, kr) - Math.min(FB * 0.38, Cr * 0.9 * kb) * hold;
      Fxr -= inp.hand * 0.75 * Cr * hold;
      // --- lateral tyre forces
      const den = Math.max(av, 2.5), bf = Math.atan2(vy + this.a * this.r, den);
      { const to = arc && tail > 0 ? clamp(mix(open, bf * dir + us * slip(au * .97, BF), tail), -LOCK, LOCK) : open, q = (arc ? 6.5 : 3.2) * h; this.steer += clamp(to - this.steer, -q, q); }   // when the tail is out the front wheels point where the car is going
      const d = this.steer, sd = Math.sin(d), cd = Math.cos(d), af = bf - d * dir, ar = Math.atan2(vy - this.b * this.r, den);
      const left = (Fx, C) => Math.sqrt(1 - clamp(Fx / C, -0.97, 0.97) ** 2);
      const Yf = Cf * gl * left(Fxf, Cf) * (turn ? .6 : hand && arc ? 1 - .25 * D : 1), Yr = Cr * gl * left(Fxr, Cr) * (turn ? .5 : hand ? 0.55 : arc ? 1.04 - .12 * D : 1); caps += (Yf + Yr) / s.mass;   // side force each axle can still give
      const Fyf = -Yf * Math.sin(SH * Math.atan(BF * af)), Fyr = -Yr * Math.sin(SH * Math.atan(BR * ar));
      const res = (0.012 + env.rough * 0.05 + (arc ? mu * ease(au, .8, 1) * (1 - D) * (.13 * clamp((av - 8) / 6, 0, 1) + .32 * clamp((av - 7.2) / 1.6, 0, 1) * (1 - ease(av, 11, 15))) : 0)) * s.mass * G * clamp(vx / 0.5, -1, 1) + this.drag * vx * av;
      const slow = clamp(1 - Math.hypot(vx, vy) / 4, 0, 1); let ax = (Fxf * cd - Fyf * sd * (1 - slow) + Fxr - res) / s.mass - env.slope * G, fy = Fyf * cd + Fxf * sd, ay = (fy + Fyr) / s.mass;
      if (flow > 0) { // a drift keeps its speed: the scrub of the sliding tyres may cost only a little, least with the foot on the gas
        const Vs = Math.hypot(vx, vy) || 1, al = (ax * vx + ay * vy) / Vs, most = gas > .15 ? mix(1.9, mix(.25, 1.6, ease(Vs, 32, 62)), ease(gas, .15, .6)) : mix(2.0, 2.4, brake), add = flow * Math.max(0, -most - al); ax += add * vx / Vs; ay += add * vy / Vs; }
      this.vx += (ax + this.r * vy) * h; this.vy += (ay - this.r * vx) * h; this.r += (this.a * fy - this.b * Fyr) / this.Iz * h * (1 - .75 * D * (grab > .5 ? 1 : 0));
      if ((brake > 0.05 || inp.hand > 0.3) && Math.abs(this.vx) < 0.3 && gas < 0.05 && (!arc || Math.abs(this.vy) < .6)) this.vx = 0;
      // roll on rails when nearly stopped: tyre slip angles are undefined there
      if (grab > 0) { // steady hands: turn as fast as asked, never spin, and in a drift let the wheel set the angle
        const Vn = Math.hypot(this.vx, this.vy) || 1, path = clamp((ay * this.vx - ax * this.vy) / Math.max(Vn * Vn, .25), -3, 3), psi = -Math.atan2(this.vy, this.vx), away = Math.abs(psi);
        const safe = .11, most = mix(PI, 1.0, ease(Vn, 17, 28)), room = clamp((PI + .06 - Math.abs(this.spun)) / .55, 0, 1);
        let to = clamp(u * rMax - 5 * Math.sign(psi) * Math.max(0, away - .04) * (1 - ease(au, 0, .4)), path + 4 * (-safe - psi), path + 4 * (safe - psi));
        const back = this.round > 0 && this.spun * u > -.3 ? Math.sign(this.spun) * Math.max(au, .8) : u;
        if (swing) to = mix(to, clamp(back * Math.min(turn ? 2.7 : 2.9, 56 / Vn, .1 + Vn * .9) * (this.spun * back >= 0 ? room : 1), path + 4 * (-most - psi), path + 4 * (most - psi)), D);   // handbrake: swing round, and stop at half a turn
        else if (away > 1.25 && u * psi > -.1) to = path + 3.4 * (Math.sign(psi) * PI - psi);                 // most of the way round: finish the half turn
        else to = mix(to, path + 3.4 * (us * Math.pow(au, .6) * mix(.78, .50, ease(Vn, 14, 50)) * (this.big ? mix(.42, 1, this.big) : .62) - psi), D);
        this.r += (to - this.r) * Math.min(1, h * (this.round > 0 && !hand ? 14 : mix(6, 8, D))) * grab;
      }
      const lo = clamp(1 - Math.hypot(this.vx, this.vy) / (swing ? 1 : 4), 0, 1);
      if (lo > 0) { const rk = this.vx * Math.tan(d) / s.L, t = lo * Math.min(1, h * 30); this.r += (rk - this.r) * t; this.vy += (rk * this.b - this.vy) * t; }
      this.r = clamp(this.r * (1 - h * 0.35), -7, 7);
      const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
      this.x += (this.vx * sn + this.vy * cs) * h; this.z += (this.vx * cs - this.vy * sn) * h; this.yaw += this.r * h; if (swing || this.kick) this.spun += this.r * h;
      this.ax += (ax - this.ax) * Math.min(1, h * 12); axs += ax; ays += ay;
      if (av > 3) { slipF = Math.max(slipF, Math.abs(af)); slipR = Math.max(slipR, Math.abs(ar)); }
    }
    if (!Number.isFinite(this.x + this.z + this.yaw + this.vx + this.vy + this.r + this.rpm + this.steer + this.ax + this.spun + this.slide)) { // a broken number must never reach the picture: stand still at the last good place
      this.x = Number.isFinite(px) ? px : 0; this.z = Number.isFinite(pz) ? pz : 0; this.yaw = Number.isFinite(pyaw) ? pyaw : 0; this.vx = this.vy = this.r = this.ax = this.steer = this.spun = this.slide = this.round = this.spin = this.u = this.kick = 0; this.rpm = this.idle; axs = ays = 0; }
    this.slipF = slipF; this.slipR = slipR; this.accX = axs / N; this.accY = ays / N; this.over = ovr; this.cap = caps / N;
    this.hands = clamp(mix(-u, -this.steer / .55, tail), -1, 1);                                           // where the driver holds the wheel: -1 left .. 1 right
    this.load = this.stalled ? 0 : gas; this.brakeOn = brake;
    this.skid = clamp(Math.max((slipF - 0.14) * 5, (slipR - 0.12) * 6, this.spin * 0.9, brake > 0.92 && v > 6 ? 0.25 : 0, (hand || this.kick > .06) && v > 4 ? 0.8 : 0), 0, 1);
  }
  get kmh() { return Math.abs(this.vx) * 3.6; }
}
