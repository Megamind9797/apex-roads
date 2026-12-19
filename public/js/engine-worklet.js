import { CarSound } from './engine-dsp.js';
registerProcessor('car-sound', class extends AudioWorkletProcessor {
  constructor() { super(); this.s = new CarSound(sampleRate); this.port.onmessage = e => this.s.set(e.data); }
  process(_, out) { const [a, b] = out; this.s.run(a[0], a[1], b[0], b[1]); return true; }
});
