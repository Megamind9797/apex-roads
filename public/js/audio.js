// Car sound. The engine and tyres run as a live model on the audio thread (engine-dsp.js); bangs, clunks and scrapes are
// built once from colliding metal, glass and rubble, then played back with a little variation each time.
export class Sound {
  constructor() { this.ok = false; this.vol = .85; this.muted = false; }
  async init(spec) {
    this.spec = spec; if (this.busy) return; this.busy = true;
    if (!this.ctx) {
      const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); C.resume();
      this.master = C.createGain(); this.master.gain.value = this.muted ? 0 : this.vol; const comp = C.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .16; this.master.connect(comp); comp.connect(C.destination);
      // surroundings: a short open-air echo, longer between tall buildings
      this.echo = C.createConvolver(); this.wet = C.createGain(); this.wet.gain.value = .16; this.echo.connect(this.wet); this.wet.connect(this.master); this.space(false);
      this.fx = C.createGain(); this.fx.connect(this.master); this.fx.connect(this.echo);
      this.low = C.createBiquadFilter(); this.low.type = 'lowshelf'; this.low.frequency.value = 130; this.low.gain.value = 4; this.eng = C.createGain(); this.eng.gain.value = .95; this.tone_ = C.createBiquadFilter(); this.tone_.type = 'lowpass'; this.tone_.frequency.value = 16000; this.eng.connect(this.tone_); this.tone_.connect(this.low); this.low.connect(this.master); this.low.connect(this.echo);
      this.road = C.createGain(); this.road.gain.value = .95; this.road.connect(this.master);
      const n = this.noise = C.createBuffer(1, C.sampleRate * 2, C.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.hornG = C.createGain(); this.hornG.gain.value = 0; this.hornG.connect(this.fx); for (const f of [415, 522]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const b = C.createBiquadFilter(); b.frequency.value = 2600; b.Q.value = 2; o.connect(b); b.connect(this.hornG); o.start(); }
      this.make(); await this.model();
    }
    this.post({ voice: spec.sound || 'flat6', red: spec.redline || 8000, ev: spec.ev ? 1 : 0, turbo: spec.turbo ? 1 : 0, on: 1 }); this.ok = true; this.busy = false;
  }
  async model() {
    const C = this.ctx;
    try { await C.audioWorklet.addModule('/js/engine-worklet.js'); const w = new AudioWorkletNode(C, 'car-sound', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 2] }); w.connect(this.eng, 0); w.connect(this.road, 1); this.post = m => w.port.postMessage(m); }
    catch { const { CarSound } = await import('./engine-dsp.js'), s = new CarSound(C.sampleRate), p = C.createScriptProcessor(1024, 0, 2), q = [0, 0].map(() => new Float32Array(1024)); p.onaudioprocess = e => { const a = e.outputBuffer.getChannelData(0), b = e.outputBuffer.getChannelData(1); s.run(a, b, q[0], q[1]); for (let i = 0; i < 1024; i++) { a[i] += q[0][i]; b[i] += q[1][i]; } }; p.connect(this.eng); this.node = p; this.post = m => s.set(m); }
  }
  space(city) { const C = this.ctx; if (!C) return; const T = city ? 1.5 : .75, n = C.sampleRate * T | 0, b = C.createBuffer(2, n, C.sampleRate); for (const c of [0, 1]) { const d = b.getChannelData(c); let l = 0; for (let i = 0; i < n; i++) { const t = i / C.sampleRate; l += ((Math.random() * 2 - 1) - l) * (.5 * Math.exp(-t * 3) + .06); d[i] = t < .012 ? 0 : l * Math.exp(-t * (city ? 4.2 : 8)); } if (city) for (const [t, g] of [[.045, .8], [.071, .6], [.11, .4]]) d[(t + c * .006) * C.sampleRate | 0] += g; } this.echo.buffer = b; this.wet.gain.value = city ? .30 : .15; }
  // ---- crash pieces, worked out once at start
  make() {
    const C = this.ctx, sr = C.sampleRate, rn = () => Math.random() * 2 - 1, buf = (sec, f) => { const b = C.createBuffer(2, sec * sr | 0, sr), L = b.getChannelData(0), R = b.getChannelData(1); f(L, R, L.length); let m = 0; for (const x of [L, R]) for (const v of x) m = Math.max(m, Math.abs(v)); for (const x of [L, R]) for (let i = 0; i < x.length; i++) x[i] /= m || 1; return b; };
    const ring = (L, R, at, modes, g) => { const o = at * sr | 0; for (const [f, d, a] of modes) { const p = Math.random() * 6, pan = .5 + Math.random() * .5; for (let i = o; i < L.length; i++) { const t = (i - o) / sr, e = Math.exp(-t / d); if (e < .002) break; const v = Math.sin(6.2832 * f * t * (1 - t * .02) + p) * a * g * e; L[i] += v * pan; R[i] += v * (1.5 - pan); } } };
    const crunch = (L, R, at, dur, g, k) => { let l = 0, h = 0, env = 0; for (let i = at * sr | 0; i < Math.min(L.length, (at + dur) * sr); i++) { const t = i / sr - at; if (Math.random() < .012 * Math.exp(-t * 5)) env = .5 + Math.random(); env *= .9965; const w = rn(); l += (w - l) * k; h = l - h * .4; const v = h * (Math.exp(-t * 26) * 1.6 + env * Math.exp(-t * 7)) * g; L[i] += v; R[i] += v * .85; } };
    const panel = () => Array.from({ length: 13 }, (_, i) => [130 + i * i * 21 + Math.random() * 190, .05 + Math.random() * .16 / (1 + i * .2), 1 / (1 + i * .30)]);
    this.big = [0, 1, 2].map(() => buf(1.7, (L, R) => { for (let i = 0; i < sr * .45; i++) { const t = i / sr, v = Math.sin(6.2832 * (34 * t + 4.4 * (1 - Math.exp(-t * 20)))) * Math.exp(-t * 11) * 1.5; L[i] += v; R[i] += v; } crunch(L, R, 0, 1, 2.4, .42); ring(L, R, .003, panel(), .34); ring(L, R, .05 + Math.random() * .05, panel(), .22); crunch(L, R, .09, .7, 1.1, .6);
      for (let k = 0; k < 34; k++) ring(L, R, .05 + Math.random() ** 1.6 * 1.1, [[2600 + Math.random() * 5200, .012 + Math.random() * .035, 1], [4100 + Math.random() * 6000, .01 + Math.random() * .02, .6]], .05 + Math.random() * .09); }));   // glass and trim landing
    this.small = [0, 1, 2].map(() => buf(.6, (L, R) => { for (let i = 0; i < sr * .25; i++) { const t = i / sr, v = Math.sin(6.2832 * 72 * t) * Math.exp(-t * 24); L[i] += v; R[i] += v; } crunch(L, R, 0, .3, 1.3, .32); ring(L, R, .002, panel(), .25); }));
    this.scr = [0, 1].map(() => buf(.5, (L, R, n) => { const m = panel().map(([f, d, a]) => [f * 3.2, .03, a]); crunch(L, R, 0, .5, .7, .7); for (let k = 0; k < 46; k++) ring(L, R, Math.random() * .42, m.slice(k % 6, k % 6 + 3), .05); for (let i = 0; i < n; i++) { const e = Math.sin(Math.PI * i / n); L[i] *= e; R[i] *= e; } }));
    this.clunk = buf(.16, (L, R) => { ring(L, R, 0, [[92, .03, 1.2], [310, .014, .5], [1180, .008, .35], [2350, .006, .25]], 1); crunch(L, R, 0, .03, .3, .5); });
    this.rattle = buf(1.1, (L, R) => { for (let k = 0; k < 26; k++) ring(L, R, Math.random() ** 1.4, [[700 + Math.random() * 2400, .02, 1], [1900 + Math.random() * 3000, .012, .6]], .3 * Math.random()); });
  }
  play(b, g, rate = 1, pan = 0, at = 0) { if (!this.ok || !b) return; const C = this.ctx, s = C.createBufferSource(), a = C.createGain(), p = C.createStereoPanner(); s.buffer = b; s.playbackRate.value = rate; a.gain.value = g; p.pan.value = Math.max(-1, Math.min(1, pan)); s.connect(a); a.connect(p); p.connect(this.fx); s.start(C.currentTime + at); }
  any(l) { return l && l[Math.random() * l.length | 0]; }
  update(v, env) {
    if (!this.ok) return; const g = 9.81 * (v.s?.grip || 1.3) * (env.grip || 1);
    this.post({ rpm: v.stalled ? 0 : v.rpm, load: v.load, red: v.redline, on: v.stalled ? 0 : 1, kmh: v.kmh, skid: v.skid, corner: Math.min(1.1, Math.hypot(v.accY, Math.min(0, v.accX)) / g), rough: env.rough || 0, cut: v.cut > 0 ? 1 : 0 });
    this.tone_.frequency.setTargetAtTime(this.inside ? 1500 + 3800 * v.load : 16000, this.ctx.currentTime, .06);
  }
  burst(type, f, q, g, dur, f2) {
    if (!this.ok) return; const C = this.ctx, t = C.currentTime, s = C.createBufferSource(); s.buffer = this.noise;
    const b = C.createBiquadFilter(); b.type = type; b.frequency.setValueAtTime(f, t); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + dur); b.Q.value = q;
    const a = C.createGain(); a.gain.setValueAtTime(.001, t); a.gain.exponentialRampToValueAtTime(g, t + Math.min(.04, dur * .2)); a.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(b); b.connect(a); a.connect(this.fx); s.start(t, Math.random()); s.stop(t + dur);
  }
  tone(f, f2, g, dur, type = 'sine') { if (!this.ok) return; const C = this.ctx, t = C.currentTime, o = C.createOscillator(), a = C.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(a); a.connect(this.fx); o.start(); o.stop(t + dur); }
  hit(p, pan = 0) { const r = .9 + Math.random() * .2; if (p > .22) { this.play(this.any(this.big), .35 + p * 1.0, (1.12 - p * .25) * r, pan); if (p > .45) this.play(this.rattle, .25 * p, r, -pan, .25); } else this.play(this.any(this.small), .25 + p * 2.2, r * 1.1, pan); }
  scrape(pan = 0) { this.play(this.any(this.scr), .22, .9 + Math.random() * .3, pan); }
  shift(down) { this.play(this.clunk, .42, .92 + Math.random() * .16); if (this.ok && !this.spec.ev) this.post({ bang: down ? .5 : .7 }); }
  pop() { if (this.ok) this.post({ bang: .9 }); }
  grind() { for (let i = 0; i < 7; i++) this.play(this.clunk, .5, 1.9 + Math.random() * .5, 0, i * .035); }
  starter() { for (let i = 0; i < 6; i++) { this.play(this.clunk, .3, .7 + (i % 2) * .08, 0, i * .085); } }
  beep(hi) { this.tone(hi ? 1040 : 520, hi ? 1041 : 521, .25, hi ? .7 : .25, 'triangle'); }
  horn(on) { if (this.ok) this.hornG.gain.setTargetAtTime(on ? .14 : 0, this.ctx.currentTime, .01); }
  mute(m) { this.muted = m; if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.vol, this.ctx.currentTime, .08); }
}
