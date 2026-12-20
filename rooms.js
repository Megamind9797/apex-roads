// Multiplayer rooms: up to 8 players share a code. The host picks the route; the server passes positions on and starts races together.
const MAX = 8, GRACE = 15000, BEAT = 60;
const rooms = new Map(), LET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const num = (v, a, b) => Number.isFinite(+v) ? Math.max(a, Math.min(b, +v)) : 0, word = (v, n = 16) => String(v ?? '').replace(/[^a-z0-9_-]/gi, '').slice(0, n);
const clean = v => String(v ?? '').replace(/[\p{C}<>&"'`]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Driver';
const tell = (ws, o) => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 2e5) ws.send(typeof o === 'string' ? o : JSON.stringify(o)); };
const live = p => p.ws?.readyState === 1, set = s => ({ track: word(s?.track) || 'california', tod: word(s?.tod) || 'golden', mode: ['free', 'race1', 'race3'].includes(s?.mode) ? s.mode : 'free' });
const all = (r, o) => { const m = JSON.stringify(o); for (const p of r.players.values()) tell(p.ws, m); };
function info(r) { return { t: 'room', code: r.code, host: r.host, phase: r.phase, round: r.round, set: r.set, players: [...r.players.values()].map(p => ({ id: p.id, name: p.name, car: p.car, col: p.col, on: live(p), in: p.in, ready: p.ready })) }; }
const share = r => all(r, info(r));
function hostCheck(r) { const h = [...r.players.values()].find(p => p.id === r.host); if (!h || (!live(h) && Date.now() - h.left > GRACE)) { const n = [...r.players.values()].find(live); if (n && n.id !== r.host) { r.host = n.id; return true; } } }
function settle(r) { // start a race once everybody has loaded, and reopen the room when the last one is back
  const now = Date.now(), ps = [...r.players.values()], inn = ps.filter(p => p.in && (live(p) || now - p.left < GRACE));
  if (r.phase === 'run' && !inn.length) { r.phase = 'lobby'; r.at = 0; share(r); return; }
  if (r.phase === 'run' && r.set.mode !== 'free' && !r.at) { const rd = inn.filter(p => p.ready); if (rd.length && (rd.length === inn.length || now - r.first > 75000)) { r.at = now + 4200; ps.forEach(p => { if (p.in && !p.ready) p.in = false; }); all(r, { t: 'start', at: r.at, grid: rd.map(p => p.id) }); share(r); } }
}
function launch(r) { r.phase = 'run'; r.round++; r.at = 0; r.first = 0; for (const p of r.players.values()) { p.in = live(p); p.ready = false; p.fin = 0; p.s = null; } all(r, { t: 'launch', round: r.round, set: r.set }); share(r); }

function join(ws, q) {
  let code = word(q.get('room'), 6).toUpperCase(); const make = q.get('make') === '1', pid = word(q.get('pid'), 24);
  if (pid.length < 8) return ws.close(4001, 'bad');
  if (make && !rooms.has(code)) { if (rooms.size > 400) return ws.close(4005, 'busy'); if (!/^[A-Z0-9]{4,6}$/.test(code)) do code = Array.from({ length: 4 }, () => LET[Math.random() * LET.length | 0]).join(''); while (rooms.has(code)); rooms.set(code, { code, players: new Map(), host: 0, next: 1, phase: 'lobby', round: 0, set: set({}), at: 0, used: Date.now() }); }
  const r = rooms.get(code); if (!r) return ws.close(4004, 'none');
  let p = r.players.get(pid); if (!p) { if (r.players.size >= MAX) { for (const [k, o] of r.players) if (!live(o)) { r.players.delete(k); all(r, { t: 'bye', id: o.id }); break; } } if (r.players.size >= MAX) return ws.close(4003, 'full'); p = { id: r.next++, left: 0, in: false }; r.players.set(pid, p); }
  else if (p.ws && p.ws !== ws) { const o = p.ws; p.ws = null; try { o.close(4009, 'replaced'); } catch { } }
  Object.assign(p, { ws, name: clean(q.get('name')), car: word(q.get('car')), col: num(q.get('col'), 0, 20) | 0, s: null }); r.used = Date.now(); if (!r.host) r.host = p.id; ws.alive = true; ws.n = 0;
  hostCheck(r); tell(ws, { t: 'you', id: p.id, code: r.code, now: Date.now() }); share(r);
  if (r.at && p.in) tell(ws, { t: 'start', at: r.at });
  ws.on('pong', () => ws.alive = true); ws.on('error', () => { });
  ws.on('message', d => {
    if (++ws.n > 90) return; let m; try { m = JSON.parse(d); } catch { return; } if (!m || typeof m !== 'object') return; ws.alive = true; r.used = Date.now();
    if (m.t === 's' && Array.isArray(m.s)) { p.s = [p.id, Date.now(), ...m.s.slice(0, 12).map(v => +num(v, -1e6, 1e6).toFixed(3))]; return; }
    if (m.t === 'ping') return tell(ws, { t: 'pong', c: num(m.c, 0, 1e12), s: Date.now() });
    if (m.t === 'me') { p.name = clean(m.name ?? p.name); p.car = word(m.car ?? p.car); p.col = num(m.col, 0, 20) | 0; return share(r); }
    if (m.t === 'set' && p.id === r.host) { r.set = set(m.set); return share(r); }
    if (m.t === 'go' && p.id === r.host) { if (m.set) r.set = set(m.set); return launch(r); }
    if (m.t === 'enter' && r.phase === 'run' && r.set.mode === 'free') { p.in = true; return share(r); }
    if (m.t === 'ready') { p.ready = true; r.first ||= Date.now(); share(r); return settle(r); }
    if (m.t === 'fin') { p.fin = num(m.time, 1, 1e5); return all(r, { t: 'fin', id: p.id, time: p.fin }); }
    if (m.t === 'back') { p.in = p.ready = false; p.s = null; all(r, { t: 'gone', id: p.id }); settle(r); return share(r); }
    if (m.t === 'leave') { r.players.delete(pid); all(r, { t: 'bye', id: p.id }); if (r.host === p.id) r.host = [...r.players.values()].find(live)?.id || 0; settle(r); share(r); ws.close(4000); }
  });
  ws.on('close', () => { if (p.ws !== ws) return; p.ws = null; p.left = Date.now(); p.s = null; if (r.players.get(pid) === p) share(r); });
}
// Everyone's latest position goes out together, so a full room costs no more messages than a pair.
setInterval(() => { for (const r of rooms.values()) { if (r.phase !== 'run') continue; const l = [...r.players.values()].filter(p => p.s); if (!l.length) continue; const m = JSON.stringify({ t: 'w', w: l.map(p => p.s) }); for (const p of r.players.values()) if (p.in && (l.length > 1 || l[0] !== p)) tell(p.ws, m); for (const p of l) p.s = null; } }, BEAT).unref?.();
setInterval(() => { const now = Date.now(); for (const [k, r] of rooms) { for (const [pid, p] of r.players) { if (p.ws) p.ws.n = 0; else if (now - p.left > (r.phase === 'run' ? 60000 : 25000)) { r.players.delete(pid); all(r, { t: 'bye', id: p.id }); share(r); } } if (hostCheck(r)) share(r); settle(r); if (!r.players.size && now - r.used > 60000) rooms.delete(k); } }, 1000).unref?.();
module.exports = { join, rooms };
