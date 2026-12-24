// Car sound. Engines, tyres, crashes, gears, wind, passing cars and the places beside the road are real recordings (makers in
// credits.html). engine-dsp.js joins the engine cycles on the audio thread; this file loads everything and mixes it.
// Until the files have arrived, or if they cannot be read, sounds worked out from noise and ringing metal stand in.
import { unpack } from './engine-dsp.js';
const store = new Map(), once = (k, f) => { if (!store.has(k)) store.set(k, f().catch(() => { store.delete(k); return null; })); return store.get(k); }, clamp = (v, a, b) => v < a ? a : v > b ? b : v, some = l => l[Math.random() * l.length | 0];
const file = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.arrayBuffer(); };
const BANK = { flat6: 'flat6', i6: 'i6', v6: 'i6', v8: 'v8c', v8x: 'v8c', w16: 'v8c', v8f: 'v8f', v10: 'v10', i4: 'i4', i6b: 'i6b' }, bank = n => BANK[n] ? once(BANK[n], async () => unpack(await file(`/sound/${BANK[n]}.bin`))) : Promise.resolve(null);
// how each car differs from the recording it starts from: form > 1 = bigger, deeper pipes; soft < 1 = muffled by turbos
const VOICE = { '911gts': { form: 1.05, soft: .8, pops: .8 }, '911turbos': { form: 1.1, soft: .72 }, '991c4s': { soft: .95 }, '718gt4rs': { form: .96, soft: 1.05, pops: .9 }, carreragt: { pops: .9 }, 959: { form: 1.04, soft: .75, flutter: .35 }, 930: { form: 1.02, soft: .75, flutter: .5 }, amggtr: { soft: .85, pops: 1.1 }, amgblack: { bank: 'v8f', form: .86, soft: .92, pops: 1.3, gain: 1.05 }, m4: { bank: 'i6b', form: 1.05, soft: .88, pops: 1.3 }, mustang67: { pops: .9 }, ae86: { pops: .5 }, '911gt3rs': { form: .92, soft: 1.15, pops: 1 }, '911rs27': { form: .92, soft: 1.1 }, 918: { bank: 'v8f', pops: 1 }, panamera: { form: 1.06, soft: .7 }, cayenne: { form: 1.08, soft: .8, pops: 1 }, macan: { soft: .7 }, gt350: { bank: 'v8f', form: 1.1, soft: 1.1, pops: 1 }, chiron: { form: 1.25, soft: .8 }, huracan: { form: .96, soft: 1.1, pops: 1.1 }, supra: { pops: 1, flutter: 1 }, '458spider': { bank: 'v8f', form: .93, soft: 1.2, pops: 1.1 }, huracanspy: { form: .97, soft: 1.1, pops: 1.2 }, i8: { bank: 'i6', form: 1.05, soft: .9 } };
const PLACE = { california: ['sea', .62], newyork: ['city', 1.3], uk: ['birds', 6.5], saputara: ['birds', 8], dolomiti: ['birds', 5] };
// a loop without a seam: the end is faded into the beginning
function seam(C, b, at, len, g, fade) { const sr = b.sampleRate, o = at * sr | 0, n = Math.min(len * sr | 0, b.length - o), x = Math.min(fade * sr | 0, n >> 1), m = n - x, r = C.createBuffer(b.numberOfChannels, m, sr); for (let c = 0; c < b.numberOfChannels; c++) { const a = b.getChannelData(c), d = r.getChannelData(c); for (let i = 0; i < m; i++) d[i] = a[o + i] * g; for (let i = 0; i < x; i++) { const u = i / x * Math.PI / 2; d[i] = (a[o + i] * Math.sin(u) + a[o + m + i] * Math.cos(u)) * g; } } return r; }
export class Sound {
  constructor() { this.ok = false; this.vol = .9; this.muted = false; this.slots = [null, null, null]; this.tu = 0; this.wob = [0, 0]; this.cool = 0; this.air = 0; }
  async init(spec) {
    this.spec = spec; if (this.busy) return; this.busy = true;
    if (!this.ctx) {
      const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); C.resume();
      // master: a gentle press, then a fast limiter so that a crash never crackles
      this.master = C.createGain(); this.master.gain.value = this.muted ? 0 : this.vol; const press = (t, r, a, e) => { const c = C.createDynamicsCompressor(); c.threshold.value = t; c.ratio.value = r; c.attack.value = a; c.release.value = e; c.knee.value = 6; return c; }, comp = press(-13, 3.5, .004, .2), lim = press(-2.5, 20, .001, .09); this.master.connect(comp); comp.connect(lim); lim.connect(C.destination);
      // surroundings: a short open-air echo, longer between tall buildings
      this.echo = C.createConvolver(); this.wet = C.createGain(); this.wet.gain.value = .16; this.echo.connect(this.wet); this.wet.connect(this.master); this.space(false);
      this.fx = C.createGain(); this.fx.connect(this.master); this.fx.connect(this.echo);
      this.low = C.createBiquadFilter(); this.low.type = 'lowshelf'; this.low.frequency.value = 120; this.low.gain.value = 3.5; this.eng = C.createGain(); this.eng.gain.value = .95; this.tone_ = C.createBiquadFilter(); this.tone_.type = 'lowpass'; this.tone_.frequency.value = 18000; this.eng.connect(this.tone_); this.tone_.connect(this.low); this.low.connect(this.master); this.low.connect(this.echo);
      this.road = C.createGain(); this.road.gain.value = .95; this.road.connect(this.master); this.roll = C.createBiquadFilter(); this.roll.type = 'lowpass'; this.roll.frequency.value = 18000; this.roll.connect(this.road); this.amb = C.createGain(); this.amb.gain.value = 0; this.amb.connect(this.master);
      const n = this.noise = C.createBuffer(1, C.sampleRate * 2, C.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.hornG = C.createGain(); this.hornG.gain.value = 0; this.hornG.connect(this.fx); for (const f of [415, 522]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const b = C.createBiquadFilter(); b.frequency.value = 2600; b.Q.value = 2; o.connect(b); b.connect(this.hornG); o.start(); }
      this.make(); await this.model(); this.load(); if (this.where) this.place(...this.where);
    }
    const v = this.voice = { form: 1, soft: 1, pops: .7, flutter: 0, gain: 1, ...VOICE[spec.id] };
    this.post({ voice: spec.sound || 'flat6', red: spec.redline || 8000, ev: spec.ev ? 1 : 0, turbo: spec.turbo || 0, flutter: v.flutter, pops: v.pops, gain: v.gain, on: 1 }); this.ok = true; this.busy = false;
    const b = await bank(v.bank || spec.sound); if (b && this.spec === spec) this.post({ bank: b, form: v.form, soft: v.soft });
  }
  async model() {
    const C = this.ctx;
    try { await C.audioWorklet.addModule('/js/engine-worklet.js'); const w = new AudioWorkletNode(C, 'car-sound', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2] }); w.connect(this.eng, 0); w.connect(this.road, 1); this.post = m => w.port.postMessage(m); }
    catch { const { CarSound } = await import('./engine-dsp.js'), s = new CarSound(C.sampleRate), p = C.createScriptProcessor(1024, 0, 2), q = [0, 0].map(() => new Float32Array(1024)); p.onaudioprocess = e => { const a = e.outputBuffer.getChannelData(0), b = e.outputBuffer.getChannelData(1); s.run(a, b, q[0], q[1]); for (let i = 0; i < 1024; i++) { a[i] += q[0][i]; b[i] += q[1][i]; } }; p.connect(this.eng); this.node = p; this.post = m => s.set(m); }
  }
  // ---- recordings: one file with every short sound, cut out and decoded once
  async load() {
    const C = this.ctx, K = await once('fx', async () => {
      const b = await file('/sound/fx.bin'), n = new DataView(b).getUint32(0, true), H = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), K = {};
      await Promise.all(Object.entries(H).map(async ([k, q]) => { const a = await C.decodeAudioData(b.slice(4 + n + q.o, 4 + n + q.o + q.n)); K[k] = q.loop ? { b: seam(C, a, q.pre, q.len, q.g, .3) } : { b: a, at: q.pre, len: q.len, g: q.g, pk: q.pk }; })); return K; });
    if (!K) return; this.K = K; this.lanes = {}; for (const k of ['road', 'wind', 'squeal', 'screech', 'burn', 'gravel']) this.lanes[k] = this.lane(K[k].b, .6, k === 'road' ? this.roll : this.road); this.post({ tyres: 0 });
  }
  lane(b, wide, to, g = 0) { const C = this.ctx, out = C.createGain(); out.gain.value = g; out.connect(to); const src = [-wide, wide].map((x, i) => { const s = C.createBufferSource(), p = C.createStereoPanner(); s.buffer = b; s.loop = true; p.pan.value = x; s.connect(p); p.connect(out); s.start(0, b.duration * .47 * i); return s; }); return { out, src, g: 0, r: 1 }; }   // the same loop twice, half a turn apart: wide, and never heard to repeat
  set(k, g, r) { const l = this.lanes[k], t = this.ctx.currentTime; if (Math.abs(g - l.g) > .004 || (g === 0 && l.g)) { l.g = g; l.out.gain.setTargetAtTime(g, t, .045); } if (g > 0 && Math.abs(r - l.r) > .004) { l.r = r; for (const s of l.src) s.playbackRate.setTargetAtTime(r, t, .06); } }
  clip(k, g, rate = 1, pan = 0, wait = 0, to = this.fx) { const q = this.K?.[k]; if (!this.ok || !q) return false; const C = this.ctx, s = C.createBufferSource(), a = C.createGain(), p = C.createStereoPanner(); s.buffer = q.b; s.playbackRate.value = rate; a.gain.value = g * q.g; p.pan.value = clamp(pan, -1, 1); s.connect(a); a.connect(p); p.connect(to); s.start(C.currentTime + wait, q.at, q.len); return { s, a, p }; }
  space(city) { const C = this.ctx; if (!C) return; const T = city ? 1.5 : .75, n = C.sampleRate * T | 0, b = C.createBuffer(2, n, C.sampleRate); for (const c of [0, 1]) { const d = b.getChannelData(c); let l = 0; for (let i = 0; i < n; i++) { const t = i / C.sampleRate; l += ((Math.random() * 2 - 1) - l) * (.5 * Math.exp(-t * 3) + .06); d[i] = t < .012 ? 0 : l * Math.exp(-t * (city ? 4.2 : 8)); } if (city) for (const [t, g] of [[.045, .8], [.071, .6], [.11, .4]]) d[(t + c * .006) * C.sampleRate | 0] += g; } this.echo.buffer = b; this.wet.gain.value = city ? .30 : .15; }
  // the route: its echo, and the sea, the birds or the street beside it
  async place(T, night) {
    this.where = [T, night]; const C = this.ctx; if (!C) return; this.space(!!T.city); const [k, g] = PLACE[T.id] || []; if (!k || (night && k === 'birds')) return;
    const b = await once('amb ' + k, async () => { const a = await C.decodeAudioData(await file(`/sound/${k}.mp3`)); return seam(C, a, .1, a.duration - .15, 1, 1.5); }); if (b && this.where[0] === T && !this.ambL) { this.ambL = this.lane(b, .8, this.amb, g * (night ? .6 : 1)); }
  }
  // the motors of an opening roof: x is how fast they run, 0 to 1
  motor(x) {
    if (!this.ok || !this.hum || (!x && !this.mot)) return; const t = this.ctx.currentTime;
    if (!this.mot) this.mot = this.lane(seam(this.ctx, this.hum, 0, 3, 1, .6), .25, this.fx);
    if (x > .02 && !this.motOn) { this.motOn = 1; this.play(this.clunk, .30, .8); } else if (x < .02 && this.motOn) { this.motOn = 0; this.play(this.clunk, .42, .62); }
    const m = this.mot; if (!m.out || Math.abs(x - m.g) < .004 && x) return; m.g = x; m.out.gain.setTargetAtTime(x * (this.inside ? .55 : .38), t, .09); for (const s of m.src) s.playbackRate.setTargetAtTime(.72 + .28 * x, t, .12);
  }
  ready(sounds) { return Promise.all([...new Set(sounds)].map(bank)); }   // fetch the other cars' engines before the race starts
  // ---- stand-ins, worked out once at start
  make() {
    const C = this.ctx, sr = C.sampleRate, rn = () => Math.random() * 2 - 1, buf = (sec, f) => { const b = C.createBuffer(2, sec * sr | 0, sr), L = b.getChannelData(0), R = b.getChannelData(1); f(L, R, L.length); let m = 0; for (const x of [L, R]) for (const v of x) m = Math.max(m, Math.abs(v)); for (const x of [L, R]) for (let i = 0; i < x.length; i++) x[i] /= m || 1; return b; };
    const ring = (L, R, at, modes, g) => { const o = at * sr | 0; for (const [f, d, a] of modes) { const p = Math.random() * 6, pan = .5 + Math.random() * .5; for (let i = o; i < L.length; i++) { const t = (i - o) / sr, e = Math.exp(-t / d); if (e < .002) break; const v = Math.sin(6.2832 * f * t * (1 - t * .02) + p) * a * g * e; L[i] += v * pan; R[i] += v * (1.5 - pan); } } };
    const crunch = (L, R, at, dur, g, k) => { let l = 0, h = 0, env = 0; for (let i = at * sr | 0; i < Math.min(L.length, (at + dur) * sr); i++) { const t = i / sr - at; if (Math.random() < .012 * Math.exp(-t * 5)) env = .5 + Math.random(); env *= .9965; const w = rn(); l += (w - l) * k; h = l - h * .4; const v = h * (Math.exp(-t * 26) * 1.6 + env * Math.exp(-t * 7)) * g; L[i] += v; R[i] += v * .85; } };
    const panel = () => Array.from({ length: 13 }, (_, i) => [130 + i * i * 21 + Math.random() * 190, .05 + Math.random() * .16 / (1 + i * .2), 1 / (1 + i * .30)]);
    this.boom = buf(.5, (L, R) => { for (let i = 0; i < L.length; i++) { const t = i / sr, v = Math.sin(6.2832 * (34 * t + 4.4 * (1 - Math.exp(-t * 20)))) * Math.exp(-t * 11); L[i] += v; R[i] += v; } });
    this.bang = [0, 1].map(() => buf(1.1, (L, R) => { crunch(L, R, 0, 1, 2.4, .42); ring(L, R, .003, panel(), .34); ring(L, R, .05 + Math.random() * .05, panel(), .22); }));
    this.scr = [0, 1].map(() => buf(.5, (L, R, n) => { const m = panel().map(([f, d, a]) => [f * 3.2, .03, a]); crunch(L, R, 0, .5, .7, .7); for (let k = 0; k < 46; k++) ring(L, R, Math.random() * .42, m.slice(k % 6, k % 6 + 3), .05); for (let i = 0; i < n; i++) { const e = Math.sin(Math.PI * i / n); L[i] *= e; R[i] *= e; } }));
    if (this.spec?.roof) this.hum = buf(3, (L, R, n) => { // the pump and the motors of a roof: a low hum, a clear whine, a little gear noise
      let a = 0, b = 0; const W = [[47, .5], [94, .9], [141, .3], [188, 1], [282, .5], [376, .42], [470, .2], [564, .46], [752, .3], [1128, .20], [1316, .26], [1880, .08], [2632, .06]].flatMap(([f, g]) => [-.7, 0, .6].map(d => [6.2832 * (f + d * f / 300) / sr, g * (.5 + Math.random() * .5), Math.random() * 6]));
      for (let i = 0; i < n; i++) { const t = i / sr, w = 1 + .10 * Math.sin(t * 71) + .06 * Math.sin(t * 23.6); let v = 0; for (const [q, g, p] of W) v += Math.sin(q * i + p + .25 * Math.sin(t * 38)) * g; const r = rn(); a += (r - a) * .22; b += (a - b) * .05; const z = (a - b) * 2.2; L[i] = v * .30 * w + z * w; R[i] = v * .27 * w + z * (2 - w); } });
    this.clunk = buf(.16, (L, R) => { ring(L, R, 0, [[92, .03, 1.2], [310, .014, .5], [1180, .008, .35], [2350, .006, .25]], 1); crunch(L, R, 0, .03, .3, .5); });
  }
  play(b, g, rate = 1, pan = 0, at = 0) { if (!this.ok || !b) return; const C = this.ctx, s = C.createBufferSource(), a = C.createGain(), p = C.createStereoPanner(); s.buffer = b; s.playbackRate.value = rate; a.gain.value = g; p.pan.value = clamp(pan, -1, 1); s.connect(a); a.connect(p); p.connect(this.fx); s.start(C.currentTime + at); }
  update(v, env) {
    if (!this.ok) return; const C = this.ctx, t = C.currentTime, kmh = Math.abs(v.kmh), g = 9.81 * (v.s?.grip || 1.3) * (env.grip || 1), bend = Math.min(1.15, Math.hypot(v.accY / Math.max(v.cap || g, g * .6), Math.min(0, v.accX) / (g * 1.2))), skid = v.skid || 0, spin = v.spin || 0;
    this.post({ rpm: v.stalled ? 0 : v.rpm, load: v.load, red: v.redline, on: v.stalled ? 0 : 1, kmh, skid, corner: bend, rough: env.rough || 0, cut: v.cut > 0 ? 1 : 0 });
    if (t - this.tu < .022) return; const dt = Math.min(.1, t - this.tu); this.tu = t; const box = this.inside ? 1 - .85 * this.air : 0, breeze = this.inside ? this.air : 0, wide = 5000 + kmh * 40;   // box: how closed the cabin is around you; with the roof open it hardly muffles anything
    this.tone_.frequency.setTargetAtTime(18000 * ((1900 + 4600 * v.load) / 18000) ** box, t, .06); this.low.gain.setTargetAtTime(3.5 + 2.5 * box, t, .2); this.roll.frequency.setTargetAtTime(wide * (1500 / wide) ** box, t, .2); if (this.ambL) this.amb.gain.setTargetAtTime((.5 - .25 * box) * clamp((kmh - 5) / 25, 0, 1) * (1 - .55 * clamp(kmh / 110, 0, 1)), t, .35);   // a standing car hears only its own engine
    if (!this.lanes) return; const W = this.wob; W[0] += (Math.random() - .5) * .30 - W[0] * .10; W[1] += (Math.random() - .5) * .30 - W[1] * .10; const off = env.rough > .4, hard = off ? 0 : 1, go = clamp(kmh / 28, 0, 1), slide = clamp((skid - .30) / .6, 0, 1), lean = clamp((bend - .66) / .40, 0, 1) ** 1.5, whirl = clamp((spin - .2) / .6, 0, 1) * clamp(1.4 - kmh / 90, 0, 1);
    this.set('road', (off ? .2 : .58) * clamp(kmh / 250, 0, 1) ** .8 * (1 + .25 * box), .72 + kmh / 420); this.set('wind', Math.min(1.1, .80 * (kmh / 300) ** 2 + breeze * .30 * clamp(kmh / 130, 0, 1) ** 1.4) * (1 - .3 * box), .82 + kmh / 650);
    if (breeze > .02 && !this.askAir) { this.askAir = 1; once('open', async () => { const a = await C.decodeAudioData(await file('/sound/open.mp3')); return seam(C, a, .2, a.duration - .4, .42, 1.6); }).then(b => { if (b && this.lanes) this.lanes.open = this.lane(b, .7, this.road); }); }   // a real open car at speed
    if (this.lanes.open) this.set('open', breeze * clamp(kmh / 135, 0, 1.15) ** 1.5, .82 + kmh / 720);
    this.set('squeal', hard * go * Math.min(1, lean * .62 + clamp((skid - .08) / .5, 0, 1) * .34) * (1 - .45 * slide) * (1 + .25 * W[1]), .84 + .13 * bend + kmh * .0005 + .05 * W[0]); this.set('screech', hard * go * slide ** 1.1 * 1.15 * (1 + .25 * W[0]), .84 + .16 * skid + kmh * .0006 + .06 * W[1]); this.set('burn', hard * whirl * .9, .80 + .22 * spin + .04 * W[0]);
    this.set('gravel', off ? 1.3 * clamp(kmh / 55, 0, 1) ** .8 : 0, .8 + kmh / 260);
    this.cool -= dt; if (hard && this.cool < 0 && ((v.brakeOn > .9 && kmh > 55 && !this.brk) || (spin > .45 && !this.sp0 && kmh > 12))) { this.clip(some(['y1', 'y2', 'y3', 'y4']), .16 + Math.random() * .14, .92 + Math.random() * .2, Math.random() * .6 - .3, 0, this.road); this.cool = 1.6; } this.brk = v.brakeOn > .9; this.sp0 = spin > .45;
  }
  // engines of the three nearest cars: [{ id, sound, rpm, load, x, d (metres), pan, near (m/s, + = coming closer) }]
  others(l) {
    if (!this.ok || this.ctx.state !== 'running') return; const S = this.slots; for (let i = 0; i < 3; i++) if (S[i] && !l.some(c => c.id === S[i].id)) { this.post({ other: { i, g: 0 } }); S[i] = null; }
    for (const c of l.slice(0, 3)) { let i = S.findIndex(s => s?.id === c.id); if (i < 0) { i = S.findIndex(s => !s); if (i < 0) continue; const s = S[i] = { id: c.id }; bank(VOICE[c.car]?.bank || c.sound).then(b => { if (b && S[i] === s) { this.post({ other: { i, bank: b, rpm: c.rpm, g: 0 } }); s.on = 1; } }); } if (S[i].on) this.post({ other: { i, rpm: c.rpm * (1 + clamp(c.near, -90, 90) / 343), load: c.load, x: c.x, pan: c.pan, g: .62 / (1 + (c.d / 8) ** 1.45) * (this.inside ? .6 : 1) } }); }
  }
  // a car going the other way: a real pass-by, started so that its loudest moment falls on the moment of passing
  pass(secs, side, near, rush, big) { const k = big ? 'p5' : some(['p1', 'p2', 'p3', 'p4']), q = this.K?.[k]; if (!this.ok || !q || rush < 8) return; const C = this.ctx, t = C.currentTime, skip = Math.max(0, q.pk - secs), s = C.createBufferSource(), a = C.createGain(), p = C.createStereoPanner(), g = q.g * clamp(rush / 42, .25, 1.15) * (big ? 1.2 : 1) / (1 + Math.max(0, near) / 6) * (this.inside ? .55 : 1); s.buffer = q.b; s.connect(a); a.connect(p); p.connect(this.fx); a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + Math.min(.25, secs)); p.pan.setValueAtTime(side * .2, t); p.pan.linearRampToValueAtTime(side * .85, t + secs); p.pan.linearRampToValueAtTime(side * .5, t + secs + .9); s.start(t + Math.max(0, secs - q.pk), q.at + skip, q.len - skip); }
  burst(type, f, q, g, dur, f2) {
    if (!this.ok) return; const C = this.ctx, t = C.currentTime, s = C.createBufferSource(); s.buffer = this.noise;
    const b = C.createBiquadFilter(); b.type = type; b.frequency.setValueAtTime(f, t); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + dur); b.Q.value = q;
    const a = C.createGain(); a.gain.setValueAtTime(.001, t); a.gain.exponentialRampToValueAtTime(g, t + Math.min(.04, dur * .2)); a.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(b); b.connect(a); a.connect(this.fx); s.start(t, Math.random()); s.stop(t + dur);
  }
  tone(f, f2, g, dur, type = 'sine') { if (!this.ok) return; const C = this.ctx, t = C.currentTime, o = C.createOscillator(), a = C.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(a); a.connect(this.fx); o.start(); o.stop(t + dur); }
  hit(p, pan = 0) {
    if (!this.ok) return;
    const r = .92 + Math.random() * .16; if (!this.K) { if (p > .22) this.play(this.boom, .5 + p, r, pan); return this.play(some(this.bang), .2 + p, r * (1.3 - p * .4), pan); }
    if (p > .22) { const c = some(['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].filter(k => k !== this.last)); this.last = c; this.clip(c, .45 + p * .8, r * (1.1 - p * .18), pan * .6); this.clip(some(['s1', 's2', 's3', 's4', 's5', 's6']), .25 + p * .4, r * .8, pan); this.play(this.boom, .35 + p * .6, r, 0); if (p > .42) this.clip(Math.random() < .5 ? 'glass' : 'lamp', .2 + p * .45, r, -pan * .5, .05); }
    else { this.clip(some(['s1', 's2', 's3', 's4', 's5', 's6', 'hood']), .10 + p * 2.2, r * 1.05, pan); if (p > .1) this.clip('thud', .2 + p, r, pan); }
  }
  scrape(pan = 0) { if (this.ok) this.play(some(this.scr), .22, .9 + Math.random() * .3, pan); }
  shift(down) { if (!this.clip(some(['g1', 'g2', 'g3', 'g4']), .30, .9 + Math.random() * .2)) this.play(this.clunk, .42, .92 + Math.random() * .16); if (this.ok && !this.spec.ev) this.post({ bang: down ? .35 : .6 }); }
  pop() { if (this.ok) this.post({ bang: .8 }); }
  ratchet(off) { if (off) this.play(this.clunk, .26, 1.45 + Math.random() * .1); else for (let i = 0; i < 5; i++) this.play(this.clunk, .13 + i * .03, 2.5 + i * .13 + Math.random() * .08, 0, i * .043); }   // the handbrake: teeth clicking as it is pulled, one knock as it drops
  grind() { for (let i = 0; i < 7; i++) this.play(this.clunk, .5, 1.9 + Math.random() * .5, 0, i * .035); }
  starter() { for (let i = 0; i < 6; i++) { this.play(this.clunk, .3, .7 + (i % 2) * .08, 0, i * .085); } }
  beep(hi) { this.tone(hi ? 1040 : 520, hi ? 1041 : 521, .25, hi ? .7 : .25, 'triangle'); }
  horn(on) { if (this.ok) this.hornG.gain.setTargetAtTime(on ? .14 : 0, this.ctx.currentTime, .01); }
  mute(m) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.vol, this.ctx.currentTime, .08); }
}
