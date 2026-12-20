// Online play: one connection to the room server, a shared clock, and smooth guesses of where the other cars are right now.
const ONLINE = 'apex-roads.onrender.com';
const q = new URLSearchParams(location.search), here = /\./.test(location.hostname) && !/^[\d.]+$/.test(location.hostname) && !/\.(local|lan|home|test|localhost)$/.test(location.hostname);
// The copy on a PC meets friends on the public server too; ?mp=local keeps it on this machine.
export const HOST = here || q.get('mp') === 'local' || sessionStorage.mpLocal ? location.host : ONLINE; if (q.get('mp') === 'local') sessionStorage.mpLocal = 1;
const local = HOST === location.host && location.protocol !== 'https:';
export const invite = code => `${local ? 'http' : 'https'}://${HOST}/?room=${code}`;
export const COLORS = ['#ff8a1e', '#39c2ff', '#7be04a', '#ffd23e', '#c08bff', '#ff5d5d', '#33e0b8', '#ff9ad5'];

export class Net {
  constructor(on) { this.on = on; this.room = null; this.id = 0; this.off = null; this.best = 1e9; this.cars = new Map(); this.ping = 0; this.pid = sessionStorage.mpPid ||= Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 20); }
  get code() { return sessionStorage.mpCode || ''; } set code(v) { v ? sessionStorage.mpCode = v : delete sessionStorage.mpCode; }
  get live() { return this.ws?.readyState === 1 && !!this.room; }
  get host() { return !!this.room && this.room.host === this.id; }
  get me() { return this.room?.players.find(p => p.id === this.id); }
  get now() { return Date.now() + (this.off ?? 0); }   // the server's clock
  connect(me, make) {
    clearTimeout(this.rt); this.want = true; this.who = me; const old = this.ws; this.ws = null; if (old) { old.onclose = null; old.close(); }
    const ws = this.ws = new WebSocket(`${local ? 'ws' : 'wss'}://${HOST}/mp?` + new URLSearchParams({ room: this.code, make: make ? 1 : 0, pid: this.pid, name: me.name, car: me.car, col: me.col })); this.on('state', this.room ? 'again' : 'wait');
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } this.take(m); };
    ws.onclose = e => { if (this.ws !== ws) return; clearInterval(this.pt); this.ws = null;
      const why = { 4004: 'That room does not exist. Check the code.', 4003: 'That room is full.', 4005: 'The server is busy. Try again soon.', 4009: 'This room is open in another tab.' }[e.code];
      if (why || e.code === 4000) { this.want = false; this.room = null; this.code = ''; this.on('end', why || ''); return; }
      if (this.want) { this.tries = (this.tries || 0) + 1; this.on('state', this.room ? 'again' : 'wake'); this.rt = setTimeout(() => this.want && this.connect(this.who, true), Math.min(5000, 900 * this.tries)); } };
  }
  send(o) { if (this.ws?.readyState === 1 && this.ws.bufferedAmount < 60000) this.ws.send(JSON.stringify(o)); }
  leave() { this.want = false; clearTimeout(this.rt); this.send({ t: 'leave' }); const w = this.ws; this.ws = null; clearInterval(this.pt); setTimeout(() => w?.close(), 200); this.room = null; this.code = ''; this.on('end', ''); }
  take(m) {
    if (m.t === 'you') { this.id = m.id; this.code = m.code; this.tries = 0; this.off ??= m.now - Date.now(); const ping = () => this.send({ t: 'ping', c: performance.now() }); ping(); let n = 0; clearInterval(this.pt); this.pt = setInterval(() => { if (n++ < 8 || n % 8 === 0) ping(); }, 400); return; }
    if (m.t === 'pong') { const rtt = performance.now() - m.c; this.ping = this.ping ? this.ping * .7 + rtt * .3 : rtt; this.best += 2; if (rtt < this.best) { this.best = rtt; const o = m.s + rtt / 2 - Date.now(); this.off = this.off == null || Math.abs(o - this.off) > 200 ? o : this.off * .5 + o * .5; } return; }
    if (m.t === 'w') { for (const s of m.w) if (s[0] !== this.id) this.cars.set(s[0], s); this.on('w', m.w); return; }
    if (m.t === 'room') this.room = m;
    this.on(m.t, m);
  }
}

// One other player's car. Messages arrive late and unevenly, so each is carried forward to the present and the picture eased towards it.
export class Ghost {
  constructor() { this.has = false; this.x = this.z = this.yaw = this.ex = this.ez = this.eq = 0; this.vx = this.vz = this.r = 0; this.age = 9; }
  put(s, half) { // [id, time, x, z, yaw, vx, vz, r, steer, prog, flags, revs]
    if (this.at && s[1] <= this.at) return; const old = this.has && this.pose(s[1]); this.at = s[1]; [, , this.sx, this.sz, this.syaw, this.vx, this.vz, this.r, this.steer, this.prog, this.flags, this.revs] = s; this.half = half;
    if (!old) { this.ex = this.ez = this.eq = 0; this.has = true; return; } this.fresh = old;
  }
  pose(now) { const t = Math.max(0, Math.min(.55, (now - this.at + (this.half || 0)) / 1000)), w = this.r * Math.exp(-t * 1.5), a = w * t * .5, c = Math.cos(a), s = Math.sin(a); return [this.sx + (this.vx * c + this.vz * s) * t, this.sz + (this.vz * c - this.vx * s) * t, this.syaw + w * t]; }
  step(now, dt) {
    const p = this.pose(now);
    if (this.fresh) { this.fresh = null; let q = this.yaw - p[2]; q = Math.atan2(Math.sin(q), Math.cos(q)); this.ex = this.x - p[0]; this.ez = this.z - p[1]; this.eq = q; if (Math.hypot(this.ex, this.ez) > 14 || !this.seen) this.ex = this.ez = this.eq = 0; this.seen = true; }
    const k = Math.exp(-dt * 7); this.ex *= k; this.ez *= k; this.eq *= k; this.x = p[0] + this.ex; this.z = p[1] + this.ez; this.yaw = p[2] + this.eq; this.age = (now - this.at) / 1000; if (!this.seen) this.seen = true;
  }
}
