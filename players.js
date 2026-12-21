// Who played: when a drive starts, the game sends the player's name, car and route.
// The owner reads the list at /players/<key>; the key is in players.key (or the PLAYERS_KEY setting).
// Only what the player typed and picked is kept: no addresses, no browser details.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const DIR = path.join(__dirname, 'data'), FILE = path.join(DIR, 'players.log'), KEEP = 3000, MAXFILE = 5e6;
const KEY = String(process.env.PLAYERS_KEY || (() => { try { return fs.readFileSync(path.join(__dirname, 'players.key'), 'utf8'); } catch { return ''; } })()).trim();
const list = [];
try { for (const l of fs.readFileSync(FILE, 'utf8').split('\n').slice(-KEEP)) { try { if (l) list.push(JSON.parse(l)); } catch { } } } catch { }
const since = list[0]?.at || new Date().toISOString();   // when this list begins: the oldest saved drive, or this start of the server

const text = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
let budget = 60, refill = Date.now();   // about one new entry a second at most, whoever sends them, so nobody can flood the list

async function record(req, res) {
  if (req.method !== 'POST') { res.writeHead(405).end(); return; }
  let body = ''; for await (const c of req) { body += c; if (body.length > 2048) { res.writeHead(413).end(); req.destroy(); return; } }
  const now = Date.now(); budget = Math.min(60, budget + (now - refill) / 1000); refill = now;
  if (budget < 1) { res.writeHead(429).end(); return; } budget--;
  let m; try { m = JSON.parse(body); } catch { res.writeHead(400).end(); return; }
  const e = { at: new Date().toISOString(), name: text(m.name, 24), car: text(m.car, 40), route: text(m.route, 40), mode: text(m.mode, 12), tod: text(m.tod, 12), online: !!m.online };
  if (!e.name) { res.writeHead(400).end(); return; }
  list.push(e); if (list.length > KEEP) list.splice(0, list.length - KEEP);
  console.log(`Player: ${e.name} | ${e.car} | ${e.route} | ${e.mode}${e.online ? ' | online' : ''}`);   // also kept by the web host's log page
  try { fs.mkdirSync(DIR, { recursive: true }); if ((fs.statSync(FILE, { throwIfNoEntry: false })?.size || 0) < MAXFILE) fs.appendFileSync(FILE, JSON.stringify(e) + '\n'); } catch { }
  res.writeHead(204).end();
}

const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function page(req, res, key) {
  if (!KEY || !same(key, KEY)) { res.writeHead(404).end('Not found'); return; }
  // drives by the same name less than half an hour apart are one visit
  const rows = []; for (const e of list) { const r = rows.findLast(r => r.name.toLowerCase() === e.name.toLowerCase()); if (r && Date.parse(e.at) - Date.parse(r.last) < 30 * 60e3) { r.last = e.at; r.n++; r.cars.add(e.car); r.routes.add(e.route); r.online ||= e.online; } else rows.push({ name: e.name, first: e.at, last: e.at, n: 1, cars: new Set([e.car]), routes: new Set([e.route]), online: e.online }); }
  const people = new Set(list.map(e => e.name.toLowerCase())).size, t = s => `<time datetime="${esc(s)}">${esc(s.slice(0, 16).replace('T', ' '))} UTC</time>`;
  const body = rows.reverse().map(r => `<tr><td>${t(r.first)}</td><td class="n">${esc(r.name)}${r.online ? ' <span>online</span>' : ''}</td><td>${r.n}</td><td>${[...r.cars].map(esc).join(', ')}</td><td>${[...r.routes].map(esc).join(', ')}</td></tr>`).join('');
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Who played Apex Roads</title>
<style>body{margin:0;background:#0b0d10;color:#eef1f5;font:16px/1.45 system-ui,sans-serif}main{max-width:1000px;margin:0 auto;padding:28px 18px}h1{font-size:30px;margin:0 0 4px}p{color:#aeb6c1;margin:6px 0 18px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #222831;vertical-align:top}th{color:#aeb6c1;font-weight:600;font-size:14px}td.n{font-weight:700}td span{font-size:12px;color:#ff8a1e;font-weight:600;margin-left:4px}tr:hover td{background:#12161c}.none{padding:30px 10px;color:#aeb6c1}small{display:block;color:#7d8692;margin-top:22px;line-height:1.5}</style></head>
<body><main><h1>Who played</h1><p>${list.length} drive${list.length === 1 ? '' : 's'} by ${people} ${people === 1 ? 'person' : 'people'}. Newest first. Times are in your own time zone.</p>
${rows.length ? `<table><thead><tr><th>When</th><th>Name</th><th>Drives</th><th>Cars</th><th>Routes</th></tr></thead><tbody>${body}</tbody></table>` : '<div class="none">Nobody has played since the list started.</div>'}
<small>The list started ${t(since)}. Players type their own names, so a name can be anything. On a free web host the list starts again whenever the server restarts or goes to sleep; each drive is also written to the host's log as a line starting with “Player:”. Keep this page's address to yourself: anyone with it can see the list.</small></main>
<script>for(const t of document.querySelectorAll('time'))t.textContent=new Date(t.dateTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });</script></body></html>`);
}

module.exports = { record, page };
