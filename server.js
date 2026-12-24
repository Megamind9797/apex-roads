// Serves the game to this PC and relays phone-controller input over WebSockets.
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const os = require('os'), dgram = require('dgram'), { exec, spawn } = require('child_process');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const selfsigned = require('selfsigned');
const multi = require('./rooms.js');
const players = require('./players.js');

const PORT = +process.env.PORT || 3000, SPORT = PORT + 443;
const HOSTED = !!(process.env.HOSTED || process.env.RENDER);
// The owner took the game off the public link: online, every address answers with this short page and no game file is sent out.
// At home nothing changes. To open the public game again, give the hosted server below its handler() and upgrade() back.
const CLOSED = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Apex Roads</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;background:#0d1117;color:#e8ecf1;font:18px/1.5 system-ui,sans-serif}h1{margin:0 0 .3em;font-size:32px}p{margin:0;color:#9aa6b2}</style><h1>Apex Roads is offline</h1><p>The game has been taken down. Thanks for playing!</p></html>';
function offline(req, res) { res.writeHead(req.url === '/' ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(req.method === 'HEAD' ? undefined : CLOSED); }
const PUB = path.join(__dirname, 'public');
const VENDOR = {
  '/vendor/three/': path.join(__dirname, 'node_modules/three/'),
  '/vendor/font/': path.join(__dirname, 'node_modules/@fontsource/barlow-condensed/'),
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };

// The address the OS would use to reach the network. UDP connect sends no packets.
function primaryIP() {
  return new Promise(res => {
    const s = dgram.createSocket('udp4');
    s.on('error', () => { s.close(); res(null); });
    s.connect(53, '8.8.8.8', () => { const a = s.address().address; s.close(); res(a); });
  });
}
async function addresses() {
  const first = await primaryIP(), list = [];
  for (const [name, ifs] of Object.entries(os.networkInterfaces()))
    for (const i of ifs) if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) list.push({ name, ip: i.address });
  const rank = a => a.ip === first ? 0 : /wsl|hyper|virtual|vmware|docker/i.test(a.name) ? 9 : /tailscale|vpn/i.test(a.name) ? 5 : 2;
  return list.sort((a, b) => rank(a) - rank(b));
}
// Opened through a public address (a web host or tunnel), the phone uses that same address instead of this machine's Wi-Fi one.
function publicHost(req) {
  const h = req.headers.host || '', n = h.replace(/:\d+$/, '');
  return /^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/i.test(h) && !/\.(local|lan|home|internal|localhost|test)$/i.test(n) ? h : null;
}
const isLocal = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  if (p === '/api/played') return players.record(req, res);
  if (p.startsWith('/players/')) return players.page(req, res, p.slice(9));
  if (p === '/api/pair') {
    const room = (url.searchParams.get('room') || '').replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const out = [], pub = publicHost(req);
    for (const a of pub ? [{ name: 'Online', online: true }] : await addresses()) {
      const secure = pub ? `https://${pub}/c?r=${room}` : `https://${a.ip}:${SPORT}/c?r=${room}`, plain = pub ? secure : `http://${a.ip}:${PORT}/c?r=${room}`;
      const o = { margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0d10', light: '#ffffff' } };
      out.push({ ...a, secure, plain, qrSecure: await QRCode.toString(secure, { type: 'svg', ...o }), qrPlain: await QRCode.toString(plain, { type: 'svg', ...o }) });
    }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(out));
    return;
  }
  // Development helper (DEV=1, this PC only): saves track thumbnails rendered by the game.
  if (process.env.DEV && req.method === 'POST' && p.startsWith('/dev/img/') && isLocal(req)) {
    const chunks = []; for await (const c of req) chunks.push(c);
    fs.writeFileSync(path.join(PUB, 'img', path.basename(p)), Buffer.concat(chunks)); res.end('ok'); return;
  }
  if (p === '/') p = '/index.html';
  if (p === '/c') p = '/controller.html';
  let root = PUB, rel = p;
  for (const k in VENDOR) if (p.startsWith(k)) { root = VENDOR[k]; rel = p.slice(k.length - 1); }
  const file = path.join(root, rel);
  if (!file.startsWith(path.normalize(root))) { res.writeHead(403).end(); return; }
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-length': st.size,
      'cache-control': root === PUB && !/^\/(scan|cars|land|sound)\//.test(p) ? 'no-cache' : 'max-age=86400' });
    fs.createReadStream(file).pipe(res);
  });
}

// One room = one game screen + up to four phones. Each phone keeps its number, so it gets its own car back after a dropped connection.
const rooms = new Map(), PHONES = 4;
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
const send = (ws, o) => ws && ws.readyState === 1 && ws.send(typeof o === 'string' ? o : JSON.stringify(o));
wss.on('connection', (ws, req, role, id, pid) => {
  const room = rooms.get(id) || { game: null, phones: new Map(), next: 1 }; rooms.set(id, room);
  const live = () => [...room.phones.values()].filter(p => p.ws), list = () => send(room.game, { t: 'phones', l: live().map(p => p.id) }), tidy = () => { if (!room.game && !live().length) rooms.delete(id); };
  ws.alive = true; ws.on('pong', () => ws.alive = true); ws.on('error', () => {});
  if (role === 'game') {
    if (room.game) { const o = room.game; room.game = null; send(o, { t: 'replaced' }); o.close(); }
    room.game = ws; list(); live().forEach(p => send(p.ws, { t: 'peer', on: true }));
    ws.on('message', d => { const s = d.toString(), to = /^\{"to":(\d+),/.exec(s); if (to) { const p = live().find(p => p.id === +to[1]); if (p) send(p.ws, s); } });
    ws.on('close', () => { if (room.game !== ws) return; room.game = null; live().forEach(p => send(p.ws, { t: 'peer', on: false })); tidy(); });
    return;
  }
  let p = room.phones.get(pid);
  if (p?.ws) { const o = p.ws; p.ws = null; send(o, { t: 'replaced' }); o.close(); }
  if (live().length >= PHONES) { send(ws, { t: 'full' }); ws.close(4003, 'full'); return; }
  if (!p) { if (room.phones.size > 12) for (const [k, o] of room.phones) if (!o.ws) { room.phones.delete(k); break; } p = { id: room.next++ }; room.phones.set(pid, p); }
  p.ws = ws; list(); send(ws, { t: 'peer', on: !!room.game });
  ws.on('message', d => { const s = d.toString(); if (s.startsWith('{"t":')) send(room.game, `{"f":${p.id},` + s.slice(1)); });
  ws.on('close', () => { if (p.ws !== ws) return; p.ws = null; list(); tidy(); });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 4000);
function upgrade(req, sock, head) {
  const u = new URL(req.url, 'http://x'), role = u.searchParams.get('role'), id = u.searchParams.get('room') || '';
  if (u.pathname === '/mp') { sock.setNoDelay(true); return wss.handleUpgrade(req, sock, head, ws => multi.join(ws, u.searchParams)); }
  if (u.pathname !== '/ws' || !['game', 'phone'].includes(role) || !/^[A-Z0-9]{4,8}$/.test(id)) return sock.destroy();
  sock.setNoDelay(true);
  wss.handleUpgrade(req, sock, head, ws => wss.emit('connection', ws, req, role, id, (u.searchParams.get('pid') || 'phone').replace(/[^a-z0-9]/gi, '').slice(0, 24)));
}

// Phones only expose tilt sensors to HTTPS pages, so we make a certificate for this PC and keep it.
async function certificate() {
  const f = path.join(__dirname, '.cert.json');
  const ips = (await addresses()).map(a => a.ip);
  try {
    const c = JSON.parse(fs.readFileSync(f));
    if (c.expires > Date.now() && ips.every(i => c.ips.includes(i))) return c;
  } catch {}
  const days = 365;
  const pem = await selfsigned.generate([{ name: 'commonName', value: 'Apex Roads (this PC)' }], {
    notAfterDate: new Date(Date.now() + days * 864e5), keySize: 2048, algorithm: 'sha256',
    extensions: [{ name: 'basicConstraints', cA: false }, { name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...ips.map(ip => ({ type: 7, ip }))] }] });
  const c = { key: pem.private, cert: pem.cert, ips, expires: Date.now() + (days - 2) * 864e5 };
  fs.writeFileSync(f, JSON.stringify(c));
  return c;
}

// Opens the game in its own window with a flag that asks for the fast graphics card: laptops otherwise tend to pick the basic one.
function openGame() {
  const url = `http://localhost:${PORT}`, at = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const exe = ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].flatMap(e => at.map(a => path.join(a, e))).find(f => fs.existsSync(f));
  if (!exe) return exec(`start "" ${url}`);
  spawn(exe, ['--app=' + url, '--user-data-dir=' + path.join(__dirname, '.play'), '--force_high_performance_gpu', '--start-maximized', '--no-first-run', '--no-default-browser-check', '--disable-sync', '--autoplay-policy=no-user-gesture-required'], { detached: true, stdio: 'ignore' }).unref();
}

(async () => {
  if (HOSTED) { // the web host adds HTTPS in front of us
    http.createServer(offline).listen(PORT, '0.0.0.0', () => console.log('Apex Roads is running on port ' + PORT));
    return;
  }
  const c = await certificate();
  const a = http.createServer(handler), b = https.createServer({ key: c.key, cert: c.cert }, handler); let busy = false;
  for (const s of [a, b]) {
    s.on('upgrade', upgrade);
    s.on('error', async e => {
      if (busy) return; busy = true;   // already running, and started once more: just show the game again
      if (e.code === 'EADDRINUSE' && process.argv.includes('--open') && await fetch(`http://localhost:${PORT}/`).then(r => r.text()).then(t => /Apex Roads/.test(t), () => false)) { openGame(); return setTimeout(() => process.exit(0), 1500); }
      console.error(e.code === 'EADDRINUSE' ? `\n  Port ${e.port} is busy - the game may already be running at http://localhost:${PORT}\n` : e); process.exit(1); });
  }
  b.listen(SPORT, '0.0.0.0');
  a.listen(PORT, '0.0.0.0', async () => {
    console.log(`\n  APEX ROADS is running\n\n  Play on this PC:  http://localhost:${PORT}\n  Phone addresses:  ${(await addresses()).map(x => `https://${x.ip}:${SPORT}`).join('\n                    ')}\n\n  Keep this window open while playing. Close it to stop the game.\n`);
    if (process.argv.includes('--open')) openGame();
  });
})();
