// All sound is synthesised: engine orders through a resonant filter, plus tyres, wind, shifts and impacts.
export class Sound {
  constructor() { this.ok = false; this.vol = 0.8; }
  init(spec) {
    if (!this.ctx) {
      const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = C.createGain(); this.master.gain.value = this.vol;
      const comp = C.createDynamicsCompressor(); this.master.connect(comp); comp.connect(C.destination);
      const n = this.noise = C.createBuffer(1, C.sampleRate * 2, C.sampleRate), d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const loop = (type, f, q) => {
        const s = C.createBufferSource(); s.buffer = n; s.loop = true;
        const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q;
        const g = C.createGain(); g.gain.value = 0; s.connect(b); b.connect(g); g.connect(this.master); s.start(); return { b, g };
      };
      this.wind = loop('lowpass', 500, 0.3); this.road = loop('lowpass', 160, 0.6);
      this.skid = loop('bandpass', 950, 5); this.skid2 = loop('bandpass', 1480, 9); this.intake = loop('bandpass', 700, 1.2);
      this.sh = C.createWaveShaper(); const cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) cv[i] = Math.tanh((i / 512 - 1) * 2.4); this.sh.curve = cv;
      this.lp = C.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 0.9;
      this.body = C.createBiquadFilter(); this.body.type = 'peaking'; this.body.Q.value = 1.1; this.body.gain.value = 7;
      this.eg = C.createGain(); this.eg.gain.value = 0; this.sh.connect(this.lp); this.lp.connect(this.body); this.body.connect(this.eg); this.eg.connect(this.master);
      this.hornG = C.createGain(); this.hornG.gain.value = 0; this.hornG.connect(this.master);
      for (const f of [420, 525]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const b = C.createBiquadFilter(); b.frequency.value = 2400; o.connect(b); b.connect(this.hornG); o.start(); }
    }
    this.ctx.resume();
    (this.osc || []).forEach(o => o.stop());
    this.spec = spec;
    // Strength of each half engine order. The firing order dominates; uneven ones give each layout its character.
    const cyl = spec.cyl || 12, N = 48, im = new Float32Array(N), re = new Float32Array(N);
    for (let i = 1; i < N; i++) {
      const half = i % (cyl / 2) === 0;
      const side = spec.sound === 'v8x' ? (i % 4 === 0 ? 0.5 : i % 2 === 0 ? 0.28 : 0.1) : spec.sound === 'flat6' ? (half ? 0.55 : i % 2 ? 0.07 : 0.13) : half ? 0.4 : 0.05;
      im[i] = (i % cyl === 0 ? 1 : side) / Math.pow(Math.max(1, i / cyl), 0.75); re[i] = im[i] * Math.sin(i * 1.7) * 0.5;
    }
    const w = this.ctx.createPeriodicWave(re, im);
    this.osc = [-6, 7].map(det => {
      const o = this.ctx.createOscillator(); if (spec.ev) o.type = 'triangle'; else o.setPeriodicWave(w);
      o.detune.value = det; const a = this.ctx.createGain(); a.gain.value = 0.5; o.connect(a); a.connect(this.sh); o.start(); return o;
    });
    this.ok = true;
  }
  update(v, env) {
    if (!this.ok) return;
    const t = this.ctx.currentTime, set = (p, x, k = 0.03) => p.setTargetAtTime(x, t, k);
    const x = v.rpm / v.redline, sp = v.kmh, rough = env.rough;
    if (this.spec.ev) {
      this.osc.forEach((o, i) => set(o.frequency, 60 + sp * (3.1 + i * 1.55))); set(this.lp.frequency, 500 + sp * 12);
      set(this.eg.gain, sp < 1 ? 0 : 0.04 + 0.14 * v.load * Math.min(1, sp / 60 + 0.2));
    } else {
      const f = Math.max(v.rpm, 60) / 120;   // one wave cycle every two crank turns
      for (const o of this.osc) set(o.frequency, f * (1 + (Math.random() - 0.5) * 0.004), 0.015);
      set(this.lp.frequency, 260 + x * 2100 + v.load * (700 + x * 4200)); set(this.body.frequency, 150 + x * 260);
      set(this.eg.gain, v.stalled ? 0 : (0.12 + 0.2 * v.load + 0.16 * x) * (v.cut > 0 ? 0.5 : 1), 0.02);
    }
    set(this.intake.g.gain, this.spec.ev || v.stalled ? 0 : v.load * x * 0.09); set(this.intake.b.frequency, 350 + x * 1500);
    set(this.wind.g.gain, Math.min(0.34, (sp / 320) ** 2 * 0.5)); set(this.wind.b.frequency, 250 + sp * 5);
    set(this.road.g.gain, Math.min(0.4, sp / 420 + rough * Math.min(1, sp / 50) * 0.6)); set(this.road.b.frequency, 120 + sp + rough * 260);
    const k = v.skid * Math.min(1, sp / 12) * (rough > 0.4 ? 0.15 : 1);
    set(this.skid.g.gain, k * 0.34, 0.05); set(this.skid.b.frequency, 820 + sp * 1.8 + Math.random() * 60); set(this.skid2.g.gain, k * k * 0.24, 0.05);
  }
  burst(type, f, q, g, dur, f2) {
    if (!this.ok) return;
    const C = this.ctx, t = C.currentTime, s = C.createBufferSource(); s.buffer = this.noise;
    const b = C.createBiquadFilter(); b.type = type; b.frequency.setValueAtTime(f, t); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + dur); b.Q.value = q;
    const a = C.createGain(); a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(b); b.connect(a); a.connect(this.master); s.start(t, Math.random()); s.stop(t + dur);
  }
  tone(f, f2, g, dur, type = 'sine') {
    if (!this.ok) return;
    const C = this.ctx, t = C.currentTime, o = C.createOscillator(), a = C.createGain(); o.type = type;
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    a.gain.setValueAtTime(g, t); a.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(a); a.connect(this.master); o.start(); o.stop(t + dur);
  }
  hit(p) { this.tone(120, 34, 0.9 * p + 0.1, 0.35); this.burst('lowpass', 2600 * p + 500, 0.5, p, 0.4, 180); if (p > 0.3) { this.burst('bandpass', 3200, 3, p * 0.4, 0.7, 1500); this.tone(620, 410, p * 0.14, 0.4, 'triangle'); } }
  scrape() { this.burst('bandpass', 2400, 2, 0.12, 0.12); }
  shift() { this.burst('bandpass', 1500, 1.5, 0.16, 0.06); this.tone(170, 70, 0.22, 0.08); }
  pop() { this.burst('lowpass', 900, 1, 0.4, 0.09, 200); }
  grind() { for (let i = 0; i < 5; i++) setTimeout(() => this.burst('bandpass', 2700 + i * 120, 6, 0.5, 0.06), i * 45); }
  starter() { for (let i = 0; i < 4; i++) setTimeout(() => this.tone(95, 70, 0.3, 0.1, 'sawtooth'), i * 110); }
  beep(hi) { this.tone(hi ? 1040 : 520, hi ? 1041 : 521, 0.25, hi ? 0.7 : 0.25, 'triangle'); }
  horn(on) { if (this.ok) this.hornG.gain.setTargetAtTime(on ? 0.14 : 0, this.ctx.currentTime, 0.01); }
  mute(m) { if (this.ok) this.master.gain.setTargetAtTime(m ? 0 : this.vol, this.ctx.currentTime, 0.08); }
}
