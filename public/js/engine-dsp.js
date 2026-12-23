// The car's voice, one sample at a time. Engines are real recordings cut into single engine cycles and joined again at any
// speed (class Engine). If a recording is missing, a physical model steps in: every cylinder fires into its own pipe.
// Turbo whistle, compressor flutter and overrun pops are made here, because they have to follow the throttle exactly.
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
// ---- real engines
const STEP = [7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767], MOVE = [-1, -1, -1, -1, 2, 4, 6, 8];
export function unpack(buf) { // file: header, start of every engine cycle, then 4-bit sound
  const h = new DataView(buf).getUint32(0, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, h))), o = 4 + h + J.m * 4, marks = new Float32Array(buf.slice(4 + h, o)), d = new Uint8Array(buf, o), pcm = new Float32Array(J.n + 4), g = J.gain / 32768;
  let p = 0, k = 0; for (let i = 0; i < J.n; i++) { const c = i & 1 ? d[i >> 1] >> 4 : d[i >> 1] & 15, st = STEP[k]; let q = st >> 3; if (c & 4) q += st; if (c & 2) q += st >> 1; if (c & 1) q += st >> 2; p = clamp(p + (c & 8 ? -q : q), -32768, 32767); k = clamp(k + MOVE[c & 7], 0, 88); pcm[i] = p * g; }
  return { sr: J.sr, pcm, marks, segs: J.segs };
}
class Layer { // all cycles of one kind: pulling, overrun or idle
  constructor(b, kind) {
    this.pcm = b.pcm; const c = this.c = []; for (const s of b.segs) if (s.k === kind) for (let i = 0; i < s.n - 1; i++) { const m = j => b.marks[s.a + j], lo = Math.max(0, i - 2), hi = Math.min(s.n - 1, i + 3); c.push({ a: m(i), d: m(i + 1) - m(i), r: 120 * b.sr * (hi - lo) / (m(hi) - m(lo)), next: i < s.n - 2 }); }
    this.by = c.map((_, i) => i).filter(i => c[i].next).sort((p, q) => c[p].r - c[q].r); this.min = c.length ? c[this.by[0]].r : 0; this.max = c.length ? c[this.by[this.by.length - 1]].r : 0; this.w = .04;
  }
  aim(r) { return clamp(r, this.min * 1.03, this.max * .97); }
  pick(r) { // a cycle recorded near this speed, one that can run on for a while
    const { c, by } = this, n = by.length; let lo = 0, hi = n; while (lo < hi) { const m = lo + hi >> 1; if (c[by[m]].r < r) lo = m + 1; else hi = m; } let w = .03, a = lo, b = lo; for (;;) { while (a > 0 && c[by[a - 1]].r > r * (1 - w)) a--; while (b < n && c[by[b]].r < r * (1 + w)) b++; if (b - a >= Math.min(n, 18) || w > .1) break; w *= 1.3; } this.w = w;
    if (b <= a) return by[clamp(lo, 0, n - 1)]; let best = -1, at = by[a]; for (let k = 0; k < 4; k++) { let i = by[a + (Math.random() * (b - a) | 0)], run = Math.random() * 3; const s = i; while (run < 24 && c[i + 1].next && Math.abs(c[i + 1].r / r - 1) < w * 1.2) { i++; run++; } if (run > best) { best = run; at = s; } } return at;
  }
}
class Head { // one endless read through a layer; pieces are joined over one whole cycle, in step with the crank
  constructor(l) { this.l = l; this.a = -1; this.b = -1; }
  turn(rpm) { const l = this.l, r = l.aim(rpm), c = l.c; if (this.a < 0) { this.a = l.pick(r); return; } if (this.b >= 0) { this.a = this.b; this.b = -1; } this.a++; if (!c[this.a].next || Math.abs(c[this.a].r / r - 1) > l.w * 1.25) this.b = l.pick(r); }
  one(i, ph) { const c = this.l.c[i], x = this.l.pcm, p = c.a + c.d * ph, k = p | 0, f = p - k, y0 = x[k - 1] || 0, y1 = x[k], y2 = x[k + 1], y3 = x[k + 2], a = (y3 - y0) * .5 + (y1 - y2) * 1.5, b = y0 - 2.5 * y1 + 2 * y2 - .5 * y3; return ((a * f + b) * f + (y2 - y0) * .5) * f + y1; }
  run(ph) { if (this.a < 0) return 0; const y = this.one(this.a, ph); if (this.b < 0) return y; const w = ph * ph * (3 - 2 * ph); return (y * (1 - w) + this.one(this.b, ph) * w) * (1 + .5 * w * (1 - w)); }
}
const ease = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
export class Engine {
  constructor(sr, bank, wide = 2) { // wide = 2: left and right read different cycles, so the hiss and roar spread out and the note stays in the middle
    this.sr = sr; this.ph = Math.random(); this.L = ['on', 'off', 'idle'].map(k => { const l = new Layer(bank, k); return l.c.length ? { l, h: Array.from({ length: wide }, () => new Head(l)), g: 0, t: 0 } : null; }); const [on, off, idle] = this.L.map(q => q && q.l); this.mid = Math.sqrt((idle ? idle.max : 500) * on.min); this.top = off ? off.max : 0; this.lp = [0, 0, 0, 0]; this.k = .5; this.kt = .5; this.n = 0; this.o = [0, 0]; this.f = 1; this.soft = 1;
  }
  step(rpm, load, x) { // one sample; result in this.o
    if (this.n-- <= 0) { this.n = 31; const low = this.L[2] ? 1 - ease(this.mid * .82, this.mid * 1.22, rpm) : 0, pull = ease(0, .3, load), over = this.L[1] ? (1 - pull) * (1 - ease(this.top * 1.05, this.top * 1.4, rpm)) : 0, g = [(1 - over) * (1 - low), over * (1 - low), low]; this.L.forEach((q, i) => { if (q) q.t = Math.sqrt(g[i]) * (i === 1 ? .9 : 1); }); this.kt = 1 - Math.exp(-TAU * Math.min(15500, (800 + 15500 * (.14 + .86 * load) ** 1.35 * (.42 + .58 * x)) * this.soft) / this.sr); }
    this.ph += Math.max(rpm, 60) / 120 / this.sr; const turn = this.ph >= 1; if (turn) this.ph -= 1; let l = 0, r = 0;
    for (const q of this.L) { if (!q) continue; q.g += (q.t - q.g) * .0012; if (q.g < .003) { q.h[0].a = -1; if (q.h[1]) q.h[1].a = -1; continue; } const [a, b] = q.h; if (turn || a.a < 0) { a.turn(rpm * this.f); if (b) b.turn(rpm * this.f); } const y = a.run(this.ph) * q.g; l += y; r += b ? b.run(this.ph) * q.g : y; }
    const z = this.lp; this.k += (this.kt - this.k) * .002; z[0] += (l - z[0]) * this.k; z[1] += (z[0] - z[1]) * this.k; z[2] += (r - z[2]) * this.k; z[3] += (z[2] - z[3]) * this.k; this.o[0] = z[1]; this.o[1] = z[3];
  }
}
// ---- the model that stands in when there is no recording
class Pipe { // an open pipe: the pulse runs out, flips over at the end and comes back softer
  constructor(sr, len, refl, damp) { this.n = 4096; this.b = new Float32Array(this.n); this.w = 0; this.d = clamp(2 * len / 480 * sr, 4, 4000); this.r = refl; this.k = damp; this.l = 0; }
  run(x) { const p = this.w - this.d + this.n, i = Math.floor(p), f = p - i, y = this.b[i % this.n] * (1 - f) + this.b[(i + 1) % this.n] * f; this.l += (y - this.l) * this.k; const o = x - this.l * this.r; this.b[this.w] = o; this.w = (this.w + 1) % this.n; return o; }
}
class Band { constructor() { this.lo = 0; this.bd = 0; } run(x, f, q) { this.lo += f * this.bd; const h = x - this.lo - q * this.bd; this.bd += f * h; return this.bd; } } // state-variable filter; f = 2 sin(pi fc / sr)
export class CarSound {
  constructor(sr) {
    this.sr = sr; this.ph = 0; this.seed = 1234567; this.p = { rpm: 900, load: 0, red: 8000, ev: 0, on: 1, kmh: 0, skid: 0, corner: 0, rough: 0, cut: 0, turbo: 0, flutter: 0, pops: .7, tyres: 1, gain: 1 }; this.s = { ...this.p }; this.eng = null; this.oth = []; this.lift = 0; this.was = 0; this.pe = 0; this.pa = 0; this.pt = 9; this.pl = [0, 0]; this.pp = .5; this.sp = 0; this.se = 0; this.sj = 1; this.hold = 0; this.o = [0, 0]; this.su = new Band(); this.ss = new Band(); this.sw = new Band();
    this.env = [0, 0]; this.pulse = []; this.crack = 0; this.crk = 0; this.dc = [0, 0, 0, 0]; this.lp = [0, 0, 0, 0]; this.mech = new Band(); this.ind = new Band(); this.ind2 = new Band(); this.body = [new Band(), new Band()]; this.pv = [0, 0]; this.boost = 0; this.wh = 0; this.blow = 0; this.gw = 0; this.hum = 0;
    this.sq = [.1, .4, .7].map((p, i) => ({ p, f: 700 + i * 170, t: 700 + i * 170, a: 0 })); this.scrub = new Band(); this.scrub2 = new Band(); this.rub = 0; this.roar = [0, 0]; this.wind = [0, 0]; this.grain = 0; this.gb = new Band(); this.tick = 0; this.voice('flat6');
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) | 0; return this.seed / 2147483648; }
  voice(name) { const v = this.v = VOICE[name] || VOICE.flat6, sr = this.sr; this.head = v.pipe.map(l => new Pipe(sr, l, .55, .5)); this.tail = v.pipe.map((l, i) => new Pipe(sr, v.tail * (1 + i * .07), .38, .28)); this.cyl = v.fire.map(([a, b]) => ({ a, b, amp: 1, base: 1 + this.rnd() * v.uneven, e: 0, t: 9, n: 0 })); }
  set(o) {
    if (o.voice) this.voice(o.voice); if ('bank' in o) { this.eng = o.bank ? new Engine(this.sr, o.bank) : null; if (this.eng) { this.eng.f = o.form || 1; this.eng.soft = o.soft || 1; } } for (const k in o) if (k in this.p) this.p[k] = o[k];
    if (o.bang) { if (this.eng) this.bang(o.bang); else this.crack = Math.max(this.crack, o.bang); }
    if (o.other) { const { i, bank, ...q } = o.other, t = this.oth[i] ||= { p: { rpm: 900, load: 0, g: 0, pan: 0, x: .5 }, g: 0, rpm: 900, load: 0, pan: 0 }; if (bank) { t.e = new Engine(this.sr, bank, 1); t.rpm = q.rpm || 900; } Object.assign(t.p, q); }
  }
  bang(a) { this.pa = a; this.pe = Math.max(this.pe, a); this.pt = 0; this.pp = .3 + .4 * Math.random(); } // unburnt fuel going off in the exhaust
  // writes stereo engine sound to L/R and tyres, wind and road to TL/TR
  // a big turbo: it whistles up with the boost, and when the throttle shuts the trapped air beats back through the wheel: su-su-su-su
  turbo(load, x, w, w2) {
    const { p, sr } = this, big = p.turbo, want = load * clamp((x - .20) * 2, 0, 1), o = this.o; this.boost += (want - this.boost) * (want > this.boost ? 1.9 / big : this.blow > .02 ? 1.5 : 4) / sr;
    if (load < .2 && this.boost > .28 && this.blow < .02 && !this.hold) { this.blow = this.boost; this.sp = 0; this.hold = 1; } if (load > .3) { this.hold = 0; this.blow *= 1 - 14 / sr; }
    const b = this.boost, f0 = 2300 + 6200 * b ** .8, fl = p.flutter; this.wh += TAU * (f0 * (1 + .006 * w) * (1 - .20 * fl * this.se * Math.min(1, this.blow * 3))) / sr; if (this.wh > TAU) this.wh -= TAU;
    const rush = this.sw.run(w, .16 + .22 * b, .55) * b * load * .035 * (.6 + .4 * big); let l = (Math.sin(this.wh) + .25 * Math.sin(this.wh * 2)) * (b * b * .010 * big + this.blow * fl * .032) + rush, r = l;
    if (this.blow > .01) {
      this.blow *= 1 - (fl ? 1.45 : 4.6) / sr; const a = this.blow;
      if (fl) { // compressor flutter: one puff per beat, quick and sharp at first, slower and deeper as the wheel runs down
        this.sp += (10.5 + 12 * a) / sr; if (this.sp >= 1) { this.sp -= 1; this.sj = .8 + .4 * Math.random(); } const q = this.sp, e = this.se = q < .10 ? q / .10 : Math.exp(-(q - .10) * 4.6), c = Math.min(1.1, (820 + 2700 * e * (.45 + .55 * a)) * TAU / sr);
        const u = this.su.run(w, c, .42) * e, hi = this.ss.run(w2, Math.min(1.2, TAU * (4300 + 1900 * a) / sr), .7) * e * e, g = 1.7 * fl * a ** .62 * this.sj; const y = (u * .50 + hi * .20 + Math.sin(TAU * q * 2) * Math.exp(-q * 9) * .05) * g; l += y; r += y * .92;
      } else { const y = (this.su.run(w, Math.min(1.1, TAU * (1500 + 2600 * a) / sr), .8) * .22 + this.ss.run(w2, .75, .9) * .08) * a * big; l += y; r += y * .95; }
    } else this.se = 0;
    o[0] = l; o[1] = r;
  }
  run(L, R, TL, TR) {
    const { s, p, sr, v } = this, n = L.length, k1 = 1 / (sr * .018), kf = 1 / (sr * .03);
    for (let i = 0; i < n; i++) {
      s.rpm += (p.rpm - s.rpm) * k1; s.load += (p.load - s.load) * kf; s.kmh += (p.kmh - s.kmh) * kf; s.skid += (p.skid - s.skid) * kf * .7; s.corner += (p.corner - s.corner) * kf * .5; s.rough += (p.rough - s.rough) * kf; s.on += (p.on - s.on) * kf * .4; s.cut += (p.cut - s.cut) * k1;
      const w = this.rnd(), w2 = this.rnd(), x = clamp(s.rpm / p.red, 0, 1.05), load = s.load * (1 - s.cut); let l = 0, r = 0, tl = 0, tr = 0;
      if (!p.ev && s.on > .002) {
        if (this.eng) { // the recording: louder with throttle and revs, pressed a little like a microphone near the exhaust
          const o = this.eng; o.step(s.rpm, load, x); const lev = (.30 + .70 * load ** .8) * (.52 + .48 * x) * (1 + .35 * (1 - x) ** 8) * (1 - s.cut * .72) * s.on * p.gain * 2.5 * (1 - .45 * (1 - clamp(s.kmh / 9, 0, 1)) * (1 - clamp(load / .12, 0, 1)));   // standing still the engine only murmurs
          l = Math.tanh(o.o[0] * lev) * .86; r = Math.tanh(o.o[1] * lev) * .86;
          // lifting off after a hard pull: unburnt fuel pops in the pipe for a second
          if (s.load > .55 && x > .45) this.lift = Math.min(1, this.lift + 1.1 / sr); else this.lift *= s.load > .25 ? .9998 : 1 - 1.1 / sr; if (p.pops && this.lift > .12 && s.load < .10 && x > .30 && w2 > 1 - 2 * (3 + 9 * p.pops) * this.lift ** 1.5 / sr) this.bang(p.pops * (.14 + .75 * Math.random() ** 2.5) * (.4 + .6 * this.lift));
        } else {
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
        }
        if (this.pe > .002) { this.pe *= 1 - 1 / (sr * .011); this.pt += 1 / sr; this.pl[0] += (w * this.pe - this.pl[0]) * .30; this.pl[1] += (this.pl[0] - this.pl[1]) * .42; const y = this.pl[1] * 1.7 + Math.sin(TAU * (74 + 60 * Math.exp(-this.pt * 60)) * this.pt) * Math.exp(-this.pt * 34) * this.pa * .36; l += y * (1.3 - this.pp); r += y * (.3 + this.pp) ; }
        if (p.turbo) this.turbo(load, x, w, w2); else this.o[0] = this.o[1] = 0; tl = this.o[0]; tr = this.o[1];
        this.gw += TAU * (s.kmh * 7.3 + s.rpm * .04) / sr; if (this.gw > TAU) this.gw -= TAU; const gw = (Math.sin(this.gw) + .4 * Math.sin(this.gw * 2)) * .010 * (.25 + load) * clamp(s.kmh / 90, 0, 1); l += gw; r += gw;
      } else if (p.ev) { const f = 70 + s.kmh * 4.2, a = (.02 + .13 * s.load) * clamp(s.kmh / 40, 0, 1); this.gw += TAU * f / sr; if (this.gw > TAU * 64) this.gw -= TAU * 64; const g = this.gw; l = r = (Math.sin(g) * .5 + Math.sin(g * 2.5) * .28 + Math.sin(g * 6.0625) * .14 + Math.sin(g * 12.125) * .05 * x) * a; l += Math.sin(g * 1.5) * a * .25; r += Math.sin(g * 1.515625) * a * .25; }
      L[i] = l; R[i] = r;
      for (const o of this.oth) if (o && o.e && (o.p.g > .001 || o.g > .001)) { const q = o.p; o.g += (q.g - o.g) * kf * .6; o.rpm += (q.rpm - o.rpm) * k1 * .5; o.load += (q.load - o.load) * kf; o.pan += (q.pan - o.pan) * kf; o.e.step(o.rpm, o.load, q.x); const y = o.e.o[0] * o.g * (.45 + .55 * o.load) * 4; tl += y * Math.sqrt(.5 - .5 * o.pan); tr += y * Math.sqrt(.5 + .5 * o.pan); }
      if (!p.tyres) { TL[i] = tl; TR[i] = tr; continue; }

      // ---- tyres: rolling noise, scrub as they load up in a bend, then the howl when they let go
      const sp = clamp(s.kmh / 60, 0, 1), off = s.rough > .4 ? 1 : 0;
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
