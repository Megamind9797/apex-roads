// Physical-style sound model, one sample at a time. No recordings: every cylinder fires on its own crank angle into
// its own exhaust pipe, the pipes ring, the silencer opens with the throttle, and tyres stick and slip on the road.
const TAU = Math.PI * 2, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
// firing order as [crank position 0..1 over two turns, bank]; pipe = header lengths per bank (m); the rest is voicing
const even = (n, banks) => Array.from({ length: n }, (_, i) => [i / n, banks[i % banks.length]]);
const VOICE = {
  i4: { fire: even(4, [0]), pipe: [.78], tail: 1.7, len: 18, rasp: .62, bright: 1.1, low: .7, uneven: .12, gain: 1.05 },
  flat6: { fire: even(6, [0, 1]), pipe: [.62, .79], tail: 1.55, len: 19, rasp: .55, bright: 1.15, low: .75, uneven: .13, gain: 1 },
  v6: { fire: even(6, [0, 1]), pipe: [.70, .78], tail: 1.9, len: 24, rasp: .35, bright: .85, low: .9, uneven: .10, gain: 1 },
  v8: { fire: even(8, [0, 1]), pipe: [.58, .66], tail: 1.35, len: 20, rasp: .6, bright: 1.25, low: .7, uneven: .10, gain: .95 },
  v8x: { fire: [0, 1, 0, 0, 1, 0, 1, 1].map((b, i) => [i / 8, b]), pipe: [.85, .98], tail: 2.5, len: 28, rasp: .4, bright: .7, low: 1.3, uneven: .16, gain: 1.05 },
  v10: { fire: even(10, [0, 1]), pipe: [.50, .56], tail: 1.15, len: 22, rasp: .5, bright: 1.4, low: .6, uneven: .09, gain: .9 },
  w16: { fire: even(16, [0, 1, 1, 0]), pipe: [.80, .95], tail: 2.2, len: 26, rasp: .45, bright: .8, low: 1.2, uneven: .13, gain: 1 },
};
class Pipe { // an open pipe: the pulse runs out, flips over at the end and comes back softer
  constructor(sr, len, refl, damp) { this.n = 4096; this.b = new Float32Array(this.n); this.w = 0; this.d = clamp(2 * len / 480 * sr, 4, 4000); this.r = refl; this.k = damp; this.l = 0; }
  run(x) { const p = this.w - this.d + this.n, i = Math.floor(p), f = p - i, y = this.b[i % this.n] * (1 - f) + this.b[(i + 1) % this.n] * f; this.l += (y - this.l) * this.k; const o = x - this.l * this.r; this.b[this.w] = o; this.w = (this.w + 1) % this.n; return o; }
}
class Band { constructor() { this.lo = 0; this.bd = 0; } run(x, f, q) { this.lo += f * this.bd; const h = x - this.lo - q * this.bd; this.bd += f * h; return this.bd; } } // state-variable filter; f = 2 sin(pi fc / sr)
export class CarSound {
  constructor(sr) {
    this.sr = sr; this.ph = 0; this.seed = 1234567; this.p = { rpm: 900, load: 0, red: 8000, ev: 0, on: 1, kmh: 0, skid: 0, corner: 0, rough: 0, cut: 0, city: 0, turbo: 0, gear: 0 }; this.s = { ...this.p };
    this.env = [0, 0]; this.pulse = []; this.crack = 0; this.crk = 0; this.dc = [0, 0, 0, 0]; this.lp = [0, 0, 0, 0]; this.mech = new Band(); this.ind = new Band(); this.ind2 = new Band(); this.body = [new Band(), new Band()]; this.pv = [0, 0]; this.boost = 0; this.wh = 0; this.blow = 0; this.gw = 0; this.hum = 0;
    this.sq = [.1, .4, .7].map((p, i) => ({ p, f: 700 + i * 170, t: 700 + i * 170, a: 0 })); this.scrub = new Band(); this.scrub2 = new Band(); this.rub = 0; this.roar = [0, 0]; this.wind = [0, 0]; this.grain = 0; this.gb = new Band(); this.tick = 0; this.voice('flat6');
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) | 0; return this.seed / 2147483648; }
  voice(name) { const v = this.v = VOICE[name] || VOICE.flat6, sr = this.sr; this.head = v.pipe.map(l => new Pipe(sr, l, .55, .5)); this.tail = v.pipe.map((l, i) => new Pipe(sr, v.tail * (1 + i * .07), .38, .28)); this.cyl = v.fire.map(([a, b]) => ({ a, b, amp: 1, base: 1 + this.rnd() * v.uneven, e: 0, t: 9, n: 0 })); }
  set(o) { if (o.voice) this.voice(o.voice); for (const k in o) if (k in this.p) this.p[k] = o[k]; if (o.bang) this.crack = Math.max(this.crack, o.bang); }
  // writes stereo engine sound to L/R and tyres, wind and road to TL/TR
  run(L, R, TL, TR) {
    const { s, p, sr, v } = this, n = L.length, k1 = 1 / (sr * .018), kf = 1 / (sr * .03);
    for (let i = 0; i < n; i++) {
      s.rpm += (p.rpm - s.rpm) * k1; s.load += (p.load - s.load) * kf; s.kmh += (p.kmh - s.kmh) * kf; s.skid += (p.skid - s.skid) * kf * .7; s.corner += (p.corner - s.corner) * kf * .5; s.rough += (p.rough - s.rough) * kf; s.on += (p.on - s.on) * kf * .4; s.cut += (p.cut - s.cut) * k1;
      const w = this.rnd(), w2 = this.rnd(), x = clamp(s.rpm / p.red, 0, 1.05), load = s.load * (1 - s.cut); let l = 0, r = 0;
      if (!p.ev && s.on > .002) {
        const dp = Math.max(s.rpm, 40) / 120 / sr, was = this.ph; this.ph += dp; if (this.ph >= 1) this.ph -= 1;
        const ex = this.env; let e0 = 0, e1 = 0, clat = 0, N = 0;
        for (const c of this.cyl) {
          let d = this.ph - c.a; if (d < 0) d += 1; let q = was - c.a; if (q < 0) q += 1;
          if (d < q) { const rag = .05 + .16 * (1 - x) * (1 - load) ; c.amp = c.base * (1 + this.rnd() * rag) * (.16 + .84 * load + .30 * (1 - x) ** 4 * (1 - load)) * (1 - s.cut * .85); c.t = (d - dp) * 720;   // spark
            if (load < .12 && x > .42 && this.rnd() > .90 - .10 * x) { c.amp = .5 + Math.abs(this.rnd()) * 1.1; c.n = 1; } else if (this.crack > .05) { c.amp += this.crack * 1.5; c.n = 1; this.crack *= .55; } else c.n = 0; }
          c.t += dp * 720; const a = c.t; // degrees since the exhaust valve opened
          if (a < 300) { const up = a < 9 ? a / 9 : 1, g = c.amp * up * up * (Math.exp(-a / v.len) - .30 * Math.exp(-(((a - 95) / 34) ** 2))); const z = g + (c.n ? w * Math.exp(-a / 70) * c.amp * .9 : w * Math.max(0, g) * v.rasp * .45 * (.25 + .75 * load)); if (c.b) e1 += z; else e0 += z; N += Math.max(0, g); if (a < 9) clat = 1; }
        }
        // pipes, then the silencer: closed and dull on a light throttle, open and bright flat out
        const open = clamp(.10 + .42 * x * x + .50 * load * (.35 + .65 * x), .06, 1) * v.bright, kl = clamp(open * .62, .05, .92); let o0 = this.tail[0].run(this.head[0].run(e0)), o1 = this.tail[1].run(this.head[1].run(e1));
        const lp = this.lp; lp[0] += (o0 - lp[0]) * kl; lp[1] += (o1 - lp[1]) * kl; lp[2] += (lp[0] - lp[2]) * Math.min(.95, kl * 1.5); lp[3] += (lp[1] - lp[3]) * Math.min(.95, kl * 1.5); o0 = lp[2]; o1 = lp[3]; const rad = 5 + 7 * open, h0 = o0 - this.pv[0], h1 = o1 - this.pv[1]; this.pv[0] = o0; this.pv[1] = o1; o0 = o0 * .62 + h0 * rad; o1 = o1 * .62 + h1 * rad;   // an open tailpipe throws out the edges of each pulse
        const b0 = this.body[0].run(o0, .0125 + x * .006, .55), b1 = this.body[1].run(o1, .0145 + x * .006, .55); // chest
        const dc = this.dc; dc[0] += (o0 - dc[0]) * .0042; dc[1] += (o1 - dc[1]) * .0042; const drive = 1.15 + .9 * load; o0 = Math.tanh(((o0 - dc[0]) * .95 + b0 * v.low * .55) * drive) * .72; o1 = Math.tanh(((o1 - dc[1]) * .95 + b1 * v.low * .55) * drive) * .72;
        const lev = (.50 + .30 * load + .10 * x) * (1 + 2.2 * (1 - x) ** 6) * v.gain * s.on; l = (o0 * .68 + o1 * .50) * lev; r = (o1 * .68 + o0 * .50) * lev;
        // air being pulled in, and the ticking of valves and injectors
        const thr = w2 * (.25 + .75 * Math.min(1, N)), ind = this.ind.run(thr, .05 + x * .13, .5) * load * (.10 + .30 * x) + this.ind2.run(thr, .16 + x * .2, .9) * load * x * .10, mech = this.mech.run(w * clat + this.rnd() * .05, .52, .6) * (.018 + .03 * x) * s.on; l += ind * .5 + mech; r += ind * .5 + mech * .8;
        if (p.turbo) { const want = load * clamp((x - .22) * 1.9, 0, 1); this.boost += (want - this.boost) * (want > this.boost ? 1.6 : 5) / sr; if (this.boost - want > .35 && this.blow <= 0) this.blow = this.boost; this.wh += TAU * (3400 + 6800 * this.boost) / sr; if (this.wh > TAU) this.wh -= TAU; const ws = Math.sin(this.wh + w * .25) * this.boost ** 2 * .016 + w * this.boost * .006; this.blow = Math.max(0, this.blow - 3.1 / sr); const bo = w2 * this.blow * this.blow * .09 * (.7 + .3 * Math.sin(this.blow * 190)); l += ws + bo; r += ws + bo; }
        this.gw += TAU * (s.kmh * 7.3 + s.rpm * .04) / sr; if (this.gw > TAU) this.gw -= TAU; const gw = (Math.sin(this.gw) + .4 * Math.sin(this.gw * 2)) * .010 * (.25 + load) * clamp(s.kmh / 90, 0, 1); l += gw; r += gw;
      } else if (p.ev) { const f = 70 + s.kmh * 4.2, a = (.02 + .13 * s.load) * clamp(s.kmh / 40, 0, 1); this.gw += TAU * f / sr; if (this.gw > TAU * 64) this.gw -= TAU * 64; const g = this.gw; l = r = (Math.sin(g) * .5 + Math.sin(g * 2.5) * .28 + Math.sin(g * 6.0625) * .14 + Math.sin(g * 12.125) * .05 * x) * a; l += Math.sin(g * 1.5) * a * .25; r += Math.sin(g * 1.515625) * a * .25; }
      L[i] = l; R[i] = r;

      // ---- tyres: rolling noise, scrub as they load up in a bend, then the howl when they let go
      const sp = clamp(s.kmh / 60, 0, 1), off = s.rough > .4 ? 1 : 0; let tl = 0, tr = 0;
      this.roar[0] += (w - this.roar[0]) * (.012 + s.kmh * .00016); this.roar[1] += (w2 - this.roar[1]) * (.012 + s.kmh * .00016); const ro = Math.min(1, s.kmh / 260) ** 1.1 * 1.5 + .05 * sp; this.hum += TAU * s.kmh * 1.45 / sr; if (this.hum > TAU) this.hum -= TAU; const hm = Math.sin(this.hum) * .012 * sp; tl += this.roar[0] * ro + hm; tr += this.roar[1] * ro + hm;
      this.wind[0] += (w2 - this.wind[0]) * .09; this.wind[1] += (this.wind[0] - this.wind[1]) * .09; const wi = (s.kmh / 300) ** 2.2 * 1.6; tl += this.wind[1] * wi; tr += (this.wind[1] * .8 + this.wind[0] * .1) * wi;
      const hard = 1 - off, cn = clamp((s.corner - .30) / .6, 0, 1) * sp * hard, sc = this.scrub.run(w * .7 + w2 * .3, .075 + .05 * s.corner, .35) * (cn * .30 + s.skid * .34 * sp * hard) + this.scrub2.run(w2, .22, .5) * (cn * cn * .07 + s.skid * .12 * sp * hard); tl += sc; tr += sc * .9;
      if ((this.tick = (this.tick + 1) % 256) === 0) for (const q of this.sq) { if (Math.random() < .05) q.t = (560 + 210 * s.skid + s.kmh * 1.3) * (1 + this.rnd() * .16) * (1 + this.sq.indexOf(q) * .23); q.f += (q.t - q.f) * .06; q.a += (clamp(.55 + this.rnd() * .75, 0, 1) - q.a) * .10; }
      const howl = (clamp((s.skid - .12) / .6, 0, 1) ** 1.2 * .85 + clamp((s.corner - .72) / .35, 0, 1) * .22) * clamp(s.kmh / 22, 0, 1) * hard;
      if (howl > .002) { let a = 0, b = 0; this.rub += (w - this.rub) * .05; for (let j = 0; j < 3; j++) { const q = this.sq[j]; q.p += q.f * (1 + this.rub * .10) / sr; if (q.p >= 1) q.p -= 1; const t = TAU * q.p, y = (Math.sin(t) + .52 * Math.sin(2 * t + .6) + .30 * Math.sin(3 * t + 1.9) + .16 * Math.sin(4 * t) + .09 * Math.sin(6 * t)) * q.a * (.72 + .6 * this.rub + .28 * w * s.skid); if (j !== 1) a += y; if (j !== 0) b += y; } tl += Math.tanh(a * .8) * howl * .16; tr += Math.tanh(b * .8) * howl * .16; }
      if (off) { if (Math.random() < (.0006 + s.kmh * .00007)) this.grain = .4 + Math.random() * .6; this.grain *= .985; const gr = this.gb.run(w * this.grain + w2 * .12, .34, .5) * Math.min(1, s.kmh / 45) * .42 + this.roar[0] * Math.min(1, s.kmh / 60) * 1.6; tl += gr; tr += gr * .85 + this.roar[1] * .3; }
      TL[i] = tl; TR[i] = tr;
    }
  }
}
