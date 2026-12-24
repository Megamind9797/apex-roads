import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { CARS, TRAFFIC, buildCar, buildTruck, buildRickshaw } from './cars.js';
import { fetchCar, has } from './real.js';
import { opens } from './roof.js';
import { fetchMan } from './driver.js';
import { noMirror, shadeAll } from './fast.js';
import { TRACKS, TOD, trackById } from './tracks.js';
import { buildWorld } from './world.js';
import { Vehicle } from './physics.js';
import { Sound } from './audio.js';
import { makeSky } from './sky.js';
import { Streaks } from './crash.js';
import { nightKit, headBeam } from './night.js';
import { buildCabin, buildOwn, Mirrors } from './cabin.js';
import { Shine } from './shine.js';
import { Net, Ghost, COLORS, invite, HOST } from './net.js';

const $ = s => (me && HUD.has(s) && me.el.querySelector(s)) || document.querySelector(s), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, damp = (a, b, k, dt) => mix(a, b, 1 - Math.exp(-k * dt));
const HUD = new Set(['#tach', '#map', '#pos', '#lap', '#time', '#best', '#skill', '#sc', '#sn', '#msg', '#count', '#run']);
let me = null, PL = [];   // several people on one screen: PL holds each player, me is the one whose turn it is right now
const QUERY = new URLSearchParams(location.search);
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('apex.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('apex.' + k, JSON.stringify(v)); } catch { } } };
const QUAL = {
  lite: { cell: 8, shadow: 1024, shadowR: 40, treeNear: 22, grass: .4, grassD: 60, bush: 140, dist: .8, px: .9, msaa: 0, ao: 0, lite: 1 },
  low: { cell: 8, shadow: 1024, shadowR: 42, treeNear: 26, grass: .35, grassD: 60, bush: 130, dist: .7, px: .85, msaa: 0, ao: 0 },
  medium: { cell: 6, shadow: 2048, shadowR: 58, treeNear: 38, grass: .65, grassD: 80, bush: 200, dist: 1, px: 1, msaa: 2, ao: 0, mirror: .33, shine: 64 },
  high: { cell: 5, shadow: 2048, shadowR: 62, treeNear: 55, grass: 1, grassD: 100, bush: 260, dist: 1, px: 1.25, msaa: 4, ao: 1, mirror: .4, shine: 128 },
  ultra: { cell: 4, shadow: 4096, shadowR: 95, treeNear: 80, grass: 1.5, grassD: 135, bush: 360, dist: 1.4, px: 1.5, msaa: 4, ao: 1, mirror: .7, shine: 256 },
};
const opt = { car: '911gts', color: 0, track: 'california', mode: 'free', tod: 'golden', trans: 'auto', traf: 16, qual: 'auto', cam: 0, roof: 0, ...store.get('opt', {}) };
if (!opt.v) { opt.qual = 'auto'; opt.v = 2; }
for (const k of ['car', 'track', 'mode', 'tod', 'trans', 'qual']) if (QUERY.get(k)) opt[k] = QUERY.get(k);
if (QUERY.has('traf')) opt.traf = +QUERY.get('traf');
const save = () => { if (!G.mp && !me?.i) store.set('opt', opt); };
let Q = QUAL.high;

/* ---------- renderer and post ---------- */
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: false, powerPreference: 'high-performance' }); } catch (e) { $('#err').hidden = false; $('#err').textContent = 'This browser could not start 3D graphics. Turn on hardware acceleration in its settings, or open the game in Chrome or Edge.'; throw e; }
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.info.autoReset = false; renderer.debug.checkShaderErrors = !!QUERY.get('check');
// Laptops often hand games to the small built-in chip. Find out which one is in use, and pick detail to suit it.
const GPU = (() => { const g = renderer.getContext(), x = g.getExtension('WEBGL_debug_renderer_info'); return x ? String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; })();
const WEAK = /Intel(?!.*Arc)|UHD|Iris|Radeon\(TM\) Graphics|Radeon Graphics|Vega \d|SwiftShader|Basic Render|Mali|Adreno/i.test(GPU);
const quality = () => Q = QUAL[opt.qual] || (WEAK ? QUAL.lite : QUAL.high); quality();
const camera = new THREE.PerspectiveCamera(58, 1, .25, 9000); camera.layers.enable(1);
let composer, finalPass, aoPass, pxScale = 1;
const FINAL = { uniforms: { tDiffuse: { value: null }, blur: { value: 0 }, time: { value: 0 }, hit: { value: 0 }, sat: { value: 1.10 }, tone: { value: new THREE.Vector3(1, 1, 1) }, shade: { value: new THREE.Vector3() }, punch: { value: .34 }, px: { value: new THREE.Vector2(.001, .001) }, sun: { value: new THREE.Vector4() }, sunC: { value: new THREE.Color(1, .9, .75) }, sharp: { value: new THREE.Vector2(.45, .05) } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `varying vec2 u;uniform sampler2D tDiffuse;uniform float blur,time,hit,sat,punch;uniform vec3 tone,shade;uniform vec2 px,sharp;uniform vec4 sun;uniform vec3 sunC;
  float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+time)*43758.5453);}
  float L(vec2 p){return dot(texture2D(tDiffuse,p).rgb,vec3(.2126,.7152,.0722));}
  float disc(vec2 p,vec2 c,float r){return smoothstep(r,r*.82,length((p-c)*vec2(sun.w,1.)));}
  void main(){vec2 c=u-vec2(.5,.54);float r=length(c*vec2(1.25,1.));float car=smoothstep(.0,.30,length((u-vec2(.5,.36))*vec2(1.2,1.1))-.10);
    float a=blur*smoothstep(.12,.75,r)*car;vec3 s=vec3(0.);float j=h(gl_FragCoord.xy);
    if(a>.002){for(int i=0;i<10;i++){s+=texture2D(tDiffuse,u-c*a*(float(i)+j)/10.).rgb;}s/=10.;}
    else{s=texture2D(tDiffuse,u).rgb;vec3 n=(texture2D(tDiffuse,u+vec2(px.x,0.)).rgb+texture2D(tDiffuse,u-vec2(px.x,0.)).rgb+texture2D(tDiffuse,u+vec2(0.,px.y)).rgb+texture2D(tDiffuse,u-vec2(0.,px.y)).rgb)*.25;s+=clamp((s-n)*sharp.x,-sharp.y,sharp.y);}
    if(sun.z>.001){vec2 d=sun.xy-u;float g=0.;for(int i=0;i<12;i++){vec2 p=u+d*(float(i)+j)/12.;g+=smoothstep(.80,1.,L(p))*exp(-6.*length((p-sun.xy)*vec2(sun.w,1.)));}g/=12.;
      float v=0.;for(int i=0;i<4;i++){float k=float(i)*1.571+.4;v+=smoothstep(.75,.95,L(sun.xy+vec2(cos(k),sin(k)*sun.w)*.006));}v*=.25*sun.z;
      vec3 f=sunC*g*sun.z*.55;vec2 q=vec2(.5)-sun.xy;f+=v*(vec3(.06,.035,.02)*disc(u,sun.xy+q*.62,.035)+vec3(.02,.04,.05)*disc(u,sun.xy+q*1.35,.075)+vec3(.045,.03,.05)*disc(u,sun.xy+q*1.62,.028)+vec3(.02,.035,.02)*disc(u,sun.xy+q*2.05,.12));s=1.-(1.-s)*(1.-clamp(f,0.,1.));}
    if(hit>.03){vec2 e=c*hit*(.010+.016*r);vec3 m=vec3(texture2D(tDiffuse,u-e).r,texture2D(tDiffuse,u-e*.5).g,texture2D(tDiffuse,u-e*.15).b);s=mix(s,m,min(1.,hit*2.5));}s*=1.-.35*hit*r;
    float l=dot(s,vec3(.2126,.7152,.0722));float hi=max(s.r,max(s.g,s.b)),lo=min(s.r,min(s.g,s.b));s=max(mix(vec3(l),s,sat+(1.-clamp(hi-lo,0.,1.)/max(hi,.001))*.22),0.);s=mix(s,s*s*(3.-2.*s),punch);s*=mix(vec3(1.),tone,smoothstep(.12,.75,l));s+=shade*(1.-smoothstep(0.,.42,l))*smoothstep(0.,.06,l);
    s*=1.-.28*smoothstep(.45,1.05,r);s+=(j-.5)*.012;gl_FragColor=vec4(s,1.);}` };
function setupPost(scene) {
  composer?.dispose(); const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.msaa }); if (Q.ao) rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
  composer = new EffectComposer(renderer, rt); composer.addPass(new RenderPass(scene, camera)); aoPass = null;
  if (Q.ao) { // contact shading, read from the picture's own depth at half size, so the scene is not drawn twice
    const g = aoPass = new GTAOPass(scene, camera, 4, 4, { depthTexture: composer.renderTarget1.depthTexture }); g.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 8 }); g.updatePdMaterial({ samples: 8 });
    const size = g.setSize.bind(g), draw = g.render.bind(g); g.setSize = (w, h) => size(Math.ceil(w / 2), Math.ceil(h / 2)); g.render = (R, w, rd, ...a) => { g.gtaoMaterial.uniforms.tDepth.value = g.pdMaterial.uniforms.tDepth.value = rd.depthTexture; draw(R, w, rd, ...a); }; composer.addPass(g);
    // depth is too coarse for contact shading far away, so fade it out
    const gm = g.gtaoMaterial; gm.fragmentShader = gm.fragmentShader.replace('vec3 viewNormal = getViewNormal(vUv);', 'if(viewPos.z<-90.){discard;}vec3 viewNormal = getViewNormal(vUv);').replace('ao = pow(ao, scale);', 'ao = mix(pow(ao, scale), 1., smoothstep(35.,90.,-viewPos.z));'); }
  if (!Q.lite) { const b = new UnrealBloomPass(new THREE.Vector2(256, 256), .24, .62, 1.15), f = b.materialHighPassFilter; f.fragmentShader = f.fragmentShader.replace(/vec4 texel = (.*?);/, 'vec4 texel = $1; texel.rgb *= min( 1., 7. / max( .001, max( texel.r, max( texel.g, texel.b ) ) ) );'); composer.addPass(b); composer.glow = b; } composer.addPass(new OutputPass()); composer.addPass(finalPass = new ShaderPass(FINAL)); resize();
}
function resize() { let w = innerWidth, h = innerHeight; const r = Math.min(devicePixelRatio, Q.px) * pxScale; renderer.setPixelRatio(r); renderer.setSize(w, h, false); if (PL.length) { arrange(); w = PL[0].w; h = PL[0].hh; } composer?.setPixelRatio(r); composer?.setSize(w, h); camera.aspect = w / h; camera.near = opt.cam === 2 ? .16 : .25; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

/* ---------- phone link ---------- */
const room = store.get('room') || (() => { const c = Array.from(crypto.getRandomValues(new Uint8Array(5)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join(''); store.set('room', c); return c; })();
const still = { s: 0, g: 0, b: 0, c: 0 }, phones = new Map(), none = { on: false, ...still }; let phone = none, ws, pair = [], secure = true, linked = false;
const TINT = ['#e8318a', '#39c2ff', '#7be04a', '#ffd23e'], ready = () => [...phones.values()].filter(p => p.on).sort((a, b) => a.id - b.id);
// The phone that drives when this screen has one car: it keeps the car until it leaves, or falls silent while another one is in use (an old tab, say).
const QUIET = 2500; let lead = null; const first = () => { const t = performance.now(), l = ready().sort((a, b) => b.at - a.at); if (!lead?.on || (t - lead.at > QUIET && l[0] && t - l[0].at < 1000)) lead = l[0] || null; return lead; };
// Who plays on this screen: one car per phone, plus the keyboard if somebody wants it. The first player uses the car shown in the menu.
function crew() {
  const l = ready(), a = []; if (net.room || net.want || !l.length) return [{ ph: first(), kb: true, o: opt }];
  if (opt.kbp) a.push({ ph: null, kb: true, o: opt }); for (const ph of l.slice(0, 4 - a.length)) { const i = a.length; a.push({ ph, kb: !i, o: i ? ph.o ||= pick(ph.id) : opt }); } return a;
}
const pick = id => { const s = JSON.parse(sessionStorage.crew || '{}')[id]; if (s) return s; const c = CARS[(CARS.findIndex(c => c.id === opt.car) + (id - 1) * 2 + 1) % CARS.length]; return { car: c.id, color: 1 % c.colors.length, trans: 'auto', cam: 0, roof: 0 }; };
function keepCrew() { sessionStorage.crew = JSON.stringify(Object.fromEntries([...phones.values()].filter(p => p.o).map(p => [p.id, p.o]))); }
function phoneList(l) { // the server's list of connected phones
  linked = true; for (const id of l) { const p = phones.get(id); if (!p) phones.set(id, { id, up: true, on: false, at: 0, q: 0, dAt: -1e9, ...still }); else p.up = true; }
  for (const p of phones.values()) if (p.up && !l.includes(p.id)) { p.up = false; p.off = performance.now(); if (performance.now() - p.dAt > 1000) Object.assign(p, still); }
}
function left(p) { if (!p.on) return; p.on = false; Object.assign(p, still); gone(p); }
setInterval(() => { const t = performance.now(); for (const p of phones.values()) if (p.on && !p.up && t - Math.max(p.off, p.dAt) > (G.state === 'drive' ? 2500 : 300)) { left(p); hang(p); } }, 250);   // a short drop on a weak network goes unnoticed
function came(p) { // somebody tapped Start on a phone
  p.at = performance.now(); p.q = 0; if (p.on) return push(true); p.on = true; if (G.state !== 'drive') { if (G.state === 'menu') phone = first() || none; crewUI(); return push(true); }
  if (!claim(p) && !PL.length && !G.mp) say('Another phone joined. Open the menu to drive together', 4000); push(true);
}
function claim(p) { // gives a phone the car that nobody steers just now; false if every car has its driver
  if (PL.length) { const o = PL.find(q => q.ph === p) || PL.find(q => !q.kb && !q.ph?.on) || (PL[0].ph && !PL[0].ph.on ? PL[0] : null); if (!o) return false; o.ph = p; for (const q of PL) if (q === me) phone = q.ph || none; as(o, () => say('Phone connected', 1500)); return true; }
  if (phone !== p) { if (phone.on && performance.now() - phone.at < QUIET) return false; phone = lead = p; } say('Phone connected', 1500); if (G.lost) pause(false); push(true); return true;
}
function gone(p) {
  if (G.state === 'menu') { phone = first() || none; crewUI(); push(true); return; } if (G.state !== 'drive') return;
  if (PL.length) { const o = PL.find(q => q.ph === p); if (o) as(o, () => say('Phone disconnected', 2500)); } else if (p === phone) { const l = ready(); if (l.length) return claim(l[0]); say('Phone disconnected', 2500); if (!G.over && !G.paused && !G.away) { pause(true); G.lost = true; $('#ob').textContent = 'Your phone left. The drive goes on by itself when it is back.'; } }
}
function from(p, m) { // a message from one phone
  if (m.t === 'i') { if (m.q) { if (m.q <= p.q) return; p.q = m.q; } p.at = performance.now(); if (p !== phone && p.on && G.state === 'drive' && !PL.length) claim(p);
    p.s = clamp(+m.s || 0, -1, 1); p.g = clamp(+m.g || 0, 0, 1); p.b = clamp(+m.b || 0, 0, 1); p.c = clamp(+m.c || 0, 0, 1); p.h = clamp(+m.h || 0, 0, 1); return; }
  if (m.t === 'hello') { if (m.in) came(p); else left(p); return; } if (!p.on) return; p.at = performance.now(); if (m.t === 'ping') return tell({ t: 'pong', c: m.c }, p);
  const run = () => { if (m.t === 'mode') setTrans(m.trans); else if (m.t === 'gear') gear(m.g); else if (m.t === 'btn') button(m.k, 1); };
  if (G.state === 'drive') { if (PL.length) { const o = PL.find(q => q.ph === p); if (o) as(o, run); } else if (p === phone) run(); return; }
  if (G.state !== 'menu') return; const q = crew().find(q => q.ph === p); if (!q) return; if (q.o === opt) { if (m.t === 'btn' && m.k === 'colNext') { const c = CARS.find(c => c.id === opt.car); pickCar(c.id, (opt.color + 1) % c.colors.length); } else run(); return; }
  if (m.t === 'mode' && ['auto', 'seq', 'manual'].includes(m.trans)) q.o.trans = m.trans; else if (m.t === 'btn' && m.k === 'roof') q.o.roof = q.o.roof ? 0 : 1;
  else if (m.t === 'btn' && /^(car|col)/.test(m.k)) { const i = CARS.findIndex(c => c.id === q.o.car); if (m.k === 'colNext') q.o.color = (q.o.color + 1) % CARS[i].colors.length; else { q.o.car = CARS[(i + (m.k === 'carNext' ? 1 : CARS.length - 1)) % CARS.length].id; q.o.color = 0; } }
  else if (m.t === 'btn') return button(m.k, 1); keepCrew(); crewUI(); push(true);
}
function link() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=game&room=${room}`);
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'phones') { phoneList(m.l); pairUI(); } else if (m.f) { const p = phones.get(m.f); if (p) m.t === 'rtc' ? direct(p, m) : from(p, m); } };
  ws.onclose = e => { phoneList([]); pairUI(); if (e.code !== 4000) setTimeout(link, 1200); };
}
const tell = (o, p = phone) => { if (!p.on) return; const s = JSON.stringify(o); if (p.ch?.readyState === 'open' && performance.now() - p.dAt < 1200 && p.ch.bufferedAmount < 9000) p.ch.send(s); else if (ws?.readyState === 1) ws.send(`{"to":${p.id},` + s.slice(1)); };
// On the public link the phone and this PC look for a direct way to each other; the server only introduces them. Steering then no longer travels to a far server and back.
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] }, hang = p => { p.pc?.close(); p.pc = p.ch = null; };
function direct(p, m) {
  p.job = (p.job || Promise.resolve()).then(async () => {
    const back = o => ws?.readyState === 1 && ws.send(JSON.stringify({ to: p.id, t: 'rtc', n: m.n, ...o }));
    if (m.d) {
      hang(p); p.n = m.n; const c = p.pc = new RTCPeerConnection(ICE); c.onicecandidate = e => { if (e.candidate && p.pc === c) back({ c: e.candidate }); };
      c.ondatachannel = e => { const h = e.channel; if (h.label === 'b') p.ch = h; h.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } p.dAt = performance.now(); if (p.pc === c && m.t !== 'rtc') from(p, m); }; };
      await c.setRemoteDescription(m.d); await c.setLocalDescription(); back({ d: c.localDescription });
    } else if (m.c && p.pc && p.n === m.n) await p.pc.addIceCandidate(m.c);
  }).catch(() => { });
}
function crewUI() { // the list of players under the QR code
  const n = ready().length, up = [...phones.values()].filter(p => p.up).length, l = crew(), online = !!(net.room || net.want); $('#pq').hidden = n >= 4 || (online && n > 0); $('#pq').classList.toggle('more', n > 0);
  $('#pt').textContent = n > 1 && !online ? `${l.length} players on this screen` : n ? 'Phone connected' : 'Scan to drive with your phone'; $('#pp').textContent = online ? (n > 1 ? 'Online, each screen drives one car. The first phone is yours.' : n ? 'Your phone drives your car.' : 'Scan with your phone to drive your car.') : up > n ? 'Now tap Start on the phone.' : n >= 4 ? 'The screen is full. Press Drive.' : n ? 'More friends here? Let them scan too. Each phone gets its own car.' : 'Up to 4 phones can scan this. Each phone drives its own car on this screen. ' + (pair[0]?.online ? 'Any network works.' : 'Use the same Wi-Fi as this PC.');
  $('#crew').hidden = !n || online; $('#crew').replaceChildren(...l.map((p, i) => { const li = document.createElement('li'), d = document.createElement('i'), b = document.createElement('b'), c = document.createElement('span'); d.style.background = TINT[i]; b.textContent = `Player ${i + 1}`; const q = CARS.find(c => c.id === p.o.car) || CARS[0]; c.textContent = `${q.name}${p.ph ? '' : ' (keys)'}`; li.append(d, b, c); return li; }));
  $('#kbp').hidden = !n || online || (n >= 4 && !opt.kbp); $('#kbp').textContent = opt.kbp ? 'Remove keyboard player' : 'Add a keyboard player'; if (!net.room && G.state === 'menu') $('#go').textContent = l.length > 1 ? `DRIVE (${l.length})` : 'DRIVE';
}
$('#kbp').onclick = () => { opt.kbp = !opt.kbp; save(); crewUI(); push(true); $('#kbp').blur(); };
function pairUI() { if (G.state === 'menu') crewUI(); $('#ctl').innerHTML = phone.on ? '' : 'Arrows or WASD drive and brake &nbsp; Space handbrake &nbsp; brake + steer: drift &nbsp; Q/E shift &nbsp; C camera &nbsp; O roof &nbsp; R reset &nbsp; M mirror &nbsp; F fps &nbsp; Esc menu'; $('#gpu').hidden = !WEAK; if (WEAK) $('#gpu').textContent = 'Running on the basic graphics chip, so detail is reduced. On a laptop with an NVIDIA or AMD card, plug in the charger (on battery Windows keeps the basic chip) and open the game with Start Game.bat.'; }
let pairT, pairWas = ''; async function loadPair() { clearTimeout(pairT); if (!pair[0]?.online) pairT = setTimeout(() => G.state === 'menu' && loadPair(), 9000); try { const t = await (await fetch('/api/pair?room=' + room)).text(), at = $('#net').value; if (t === pairWas) return; pair = JSON.parse(t); pairWas = t; $('#net').innerHTML = pair.map((p, i) => `<option value="${i}"></option>`).join(''); [...$('#net').options].forEach((o, i) => o.textContent = pair[i].name); if (pair[+at]) $('#net').value = at || '0'; $('#net').hidden = pair.length < 2; $('#alt').hidden = $('#cert').hidden = !!pair[0]?.online; pairUI(); showQR(); } catch { pairWas = ''; $('#url').textContent = 'The game server is not responding. Start it again with Start Game.bat.'; } }
function showQR() { const p = pair[+$('#net').value || 0]; if (!p) { $('#url').textContent = 'No network found. Connect this PC to Wi-Fi, then reload.'; return; } $('#qr').innerHTML = secure ? p.qrSecure : p.qrPlain; $('#url').textContent = secure ? p.secure : p.plain; $('#alt').textContent = secure ? 'Page will not open?' : 'Back to tilt steering'; $('#cert').textContent = secure ? 'Your phone will warn about the connection once. Tap Advanced, then Proceed: the page is served by your own PC.' : 'Simple link: no warning, but touch steering only. Phones allow tilt only on the secure link.'; }
$('#alt').onclick = () => { secure = !secure; showQR(); }; $('#net').onchange = showQR;

/* ---------- input ---------- */
const keys = new Set(); let kSteer = 0, padPrev = [], horn = false;
addEventListener('keydown', e => { if (e.target.matches?.('select,input')) return; if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (e.repeat) return; keys.add(e.code); const k = { KeyE: 'up', KeyQ: 'down', KeyC: 'camera', KeyR: 'reset', KeyL: 'lights', KeyH: 'horn', KeyI: 'start', KeyF: 'fps', KeyM: 'mirror', KeyO: 'roof', Escape: 'pause' }[e.code];
  if (G.state === 'menu') { if (e.code === 'ArrowRight') button('carNext'); if (e.code === 'ArrowLeft') button('carPrev'); if (e.code === 'KeyO') button('roof'); if (e.code === 'Enter' && e.target === document.body) button('go'); return; }
  as(PL.find(p => p.kb), () => { if (k) button(k); if (/^Digit[0-7]$/.test(e.code)) gear(+e.code[5]); if (e.code === 'KeyX') gear(-1); }); });
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'KeyH') as(PL.find(p => p.kb), () => button('hornOff')); }); addEventListener('blur', () => keys.clear());
function readInput(dt) {
  const kb = !me || me.kb, K = (...c) => kb && c.some(x => keys.has(x)) ? 1 : 0, o = { steer: 0, gas: K('ArrowUp', 'KeyW'), brake: K('ArrowDown', 'KeyS'), clutch: K('ShiftLeft', 'ShiftRight'), hand: K('Space'), tc: 1, arcade: 1 };
  const t = K('ArrowRight', 'KeyD') - K('ArrowLeft', 'KeyA'); if (kb) { const q = dt * (t && t * kSteer >= 0 ? 3 : 5.5); kSteer += clamp(t - kSteer, -q, q); o.steer = kSteer; }
  if (phone.on) { if (Math.abs(phone.s) > Math.abs(o.steer)) o.steer = phone.s; o.gas = Math.max(o.gas, phone.g); o.brake = Math.max(o.brake, phone.b); o.clutch = Math.max(o.clutch, phone.c); o.hand = Math.max(o.hand, phone.h || 0); }
  const pad = kb && navigator.getGamepads?.().find(p => p?.connected && p.mapping === 'standard');
  if (pad) { const x = pad.axes[0]; if (Math.abs(x) > .08) o.steer = x; o.gas = Math.max(o.gas, pad.buttons[7].value); o.brake = Math.max(o.brake, pad.buttons[6].value); o.hand = Math.max(o.hand, pad.buttons[0].value); o.clutch = Math.max(o.clutch, pad.buttons[4].value); [[5, 'up'], [2, 'down'], [3, 'camera'], [9, 'pause'], [1, 'reset'], [12, 'roof']].forEach(([i, k]) => { const d = pad.buttons[i].pressed; if (d && !padPrev[i]) button(k); padPrev[i] = d; }); G.pad = pad; }
  handbrake(o); if (G.bot) bot(o); if (G.away) Object.assign(o, { steer: 0, gas: 0, brake: .6, hand: 0, arcade: 0 }); return o;
}
// The handbrake works while it is held. Pulled up with the car standing it stays on, like a parking brake, until the gas or a second pull lets it go.
function handbrake(o) {
  const v = G.v, held = o.hand > .3; if (held && !G.pull) { G.pull = G.park ? 2 : 1; G.park = 0; snd.ratchet?.(G.pull === 2); push(true); }   // 2: this pull only lets go
  if (!held && G.pull) { if (G.pull === 1 && v && Math.hypot(v.vx, v.vy) < .8) G.park = 1; else if (G.pull === 1) snd.ratchet?.(true); G.pull = 0; push(true); }
  if (G.park && o.gas > .12 && v && v.gear !== 0) { G.park = 0; snd.ratchet?.(true); push(true); } if (G.pull === 2) o.hand = 0; else if (G.park) o.hand = 1;
}
function bot(o) { const v = G.v, T = G.W.track, a = T.point(G.loc.s + 8 + v.vx * .55, -G.lane * .9 || 0, {}), want = Math.atan2(a.x - v.x, a.z - v.z); let d = want - v.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); o.steer = clamp(-d * 3.2, -1, 1); let lim = G.bot > 1 ? G.bot : 60; for (let q = 0; q < 130; q += 6) { const k = Math.abs(T.at(G.loc.s + q).k); lim = Math.min(lim, Math.sqrt(8 / Math.max(k, 1e-4) + 2 * 7 * q)); } o.gas = v.vx < lim ? 1 : 0; o.brake = v.vx > lim + 2 ? .7 : 0; o.hand = 0; }
function gear(g) { if (G.state !== 'drive' || !G.v) return; shiftFx(G.v.requestGear(clamp(+g || 0, -1, 7), G.inp?.clutch || 0)); }
function shiftFx(r) { if (r === 'shift') { snd.shift(); tell({ t: 'e', k: 'shift' }); G.kick = .5; } if (r === 'grind') { snd.grind(); tell({ t: 'e', k: 'grind' }); say('Use the clutch', 900); } }
function setTrans(t) { if (!['auto', 'seq', 'manual'].includes(t)) return; opt.trans = t; $('#trans').value = t; save(); G.v?.setTrans(t); push(true); }
function button(k, ph) { // ph: pressed on a phone
  if (G.state === 'menu') { const c = CARS.findIndex(c => c.id === opt.car), t = TRACKS.findIndex(c => c.id === opt.track), w = (i, n) => (i + n) % n; if (k === 'carNext') pickCar(CARS[w(c + 1, CARS.length)].id); if (k === 'carPrev') pickCar(CARS[w(c - 1, CARS.length)].id); if (k === 'roof') moveRoof(show.car); if (k === 'trackNext') pickTrack(TRACKS[w(t + 1, TRACKS.length)].id); if (k === 'trackPrev') pickTrack(TRACKS[w(t - 1, TRACKS.length)].id); if (k === 'go') (ph ? f => f() : needName)(() => { if (!net.room) go(); else if (net.host) net.send({ t: 'go', set: { track: opt.track, tod: opt.tod, mode: opt.mode } }); else if (net.room.phase === 'run' && net.room.set.mode === 'free') go(); }); push(true); return; }
  if (G.state !== 'drive') return;
  if (k === 'pause') return ended() ? quit() : pause(!(G.paused || G.away));
  if (G.paused || G.away) return;
  if (k === 'up') shiftFx(G.v.shift(1)); if (k === 'down') shiftFx(G.v.shift(-1)); if (k === 'camera') { opt.cam = (opt.cam + 1) % 5; G.camInit = false; save(); say(['Chase view', 'Far view', 'Driver view', 'Bonnet view', 'Bumper view'][opt.cam], 1000); } if (k === 'mirror') { opt.mir = opt.mir === 0 ? 1 : 0; save(); mirrorUI(); say(opt.mir ? (PL.length && opt.cam !== 2 ? 'Mirror on, seen in driver view' : 'Back mirror on') : 'Back mirror off', 1100); push(true); } if (k === 'roof') moveRoof(G.car); if (k === 'reset') { respawn(); repair(); } if (k === 'lights') G.lights = !G.lights; if (k === 'fps') { opt.fps = !opt.fps; save(); }
  if (k === 'horn') snd.horn(true); if (k === 'hornOff') snd.horn(false); if (k === 'start' && G.v.ignition()) snd.starter();
}

// Opens or closes the roof of cars that have one, standing or at speed.
function moveRoof(car) {
  const r = car?.userData.roof; if (!r) { if (G.state === 'drive') say('This car has a fixed roof', 1600); return; }
  opt.roof = r.to ? 0 : 1; r.set(opt.roof); save(); roofUI(); push(true);
}
function roofUI() { const r = (G.state === 'menu' ? show?.car : G.car)?.userData.roof; for (const e of [$('#roofM'), $('#roofb')]) { e.hidden = !r || (e.id === 'roofb' && PL.length > 1); e.textContent = r?.to ? 'Close roof' : 'Open roof'; } }

/* ---------- menu ---------- */
const G = { state: 'boot', bot: +QUERY.get('bot') || 0 }; let snd = new Sound(), show; window.G = G;
async function playerCar(c, col) { await Promise.all([c.model && fetchCar(c.model), fetchMan()]); return buildCar(c, c.colors[col] || c.colors[0]); }
const farCars = l => Promise.all([...new Set(l.map(c => c.model).filter(Boolean))].map(m => fetchCar(m, 1)).concat(fetchMan(1))).then(a => { for (const f of a) for (const t of f?.tex || []) if (t) renderer.initTexture(t); return a; });   // light copies for rivals and friends, their pictures sent to the graphics card now rather than the first time one drives into view
function buildMenu() {
  const s = new THREE.Scene(), sky = makeSky({ sun: [-.62, .20, -.55], zenith: '#22406e', horizon: '#f0b892', sunColor: '#ffb070', clouds: .5, ground: '#2a2422' }); s.add(sky.dome); sky.dome.material.uniforms.gain.value = 1;
  const e = new THREE.Scene(); e.add(sky.env); const soft = (w, h, x, y, z, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); e.add(m); }; soft(14, 3, 6, 9, 7, 5); soft(3, 10, -11, 4, 4, 3);
  s.environment = new THREE.PMREMGenerator(renderer).fromScene(e, 0, .1, 6000).texture;
  const l = new THREE.DirectionalLight('#ffc596', 3.2); l.position.set(-9, 4.6, -7); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); Object.assign(l.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 }); l.shadow.normalBias = .03; const k = new THREE.DirectionalLight('#dfe9ff', 1.5); k.position.set(5, 6, 8); s.add(l, k);
  const f = new THREE.Mesh(new THREE.CircleGeometry(2500, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#34302e', roughness: .82, metalness: 0 })); f.receiveShadow = true; s.add(f); s.fog = new THREE.Fog('#e3b697', 14, 130);
  show = { s, sky, car: null, yaw: 0, drag: 0 };
  $('#tod').innerHTML = Object.entries(TOD).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('');
  $('#tracks').innerHTML = TRACKS.map(t => `<button class="tc" data-id="${t.id}" style="background-image:url(/img/${t.id}.jpg)"><div><b>${t.name}</b><span>${t.place}</span></div></button>`).join(''); $('#tracks').querySelectorAll('button').forEach(b => b.onclick = () => pickTrack(b.dataset.id));
  for (const k of ['mode', 'tod', 'trans', 'traf', 'qual', 'mir']) { const el = $('#' + k); el.value = opt[k] ?? 1; if (el.selectedIndex < 0) { el.selectedIndex = 0; opt[k] = el.value; } el.onchange = () => { opt[k] = k === 'traf' || k === 'mir' ? +el.value : el.value; if (k === 'mir') mirrorUI(); quality(); save(); if (k === 'qual') setupPost(show.s); el.blur(); push(true); tellRoom(); }; }
  $('#roofM').onclick = () => { button('roof'); $('#roofM').blur(); }; $('#prev').onclick = () => button('carPrev'); $('#next').onclick = () => button('carNext'); $('#go').onclick = () => button('go');
  $('#c').onpointerdown = () => show.hold = true; addEventListener('pointerup', () => show.hold = false); addEventListener('pointermove', e => { if (show.hold && G.state === 'menu') { show.yaw += e.movementX * .008; } });
}
let carReq = 0;
async function pickCar(id, col) {
  const c = CARS.find(c => c.id === id) || CARS[0]; if (c.id !== opt.car) opt.color = 0; opt.car = c.id; if (col != null) opt.color = col; save();
  $('#brand').textContent = c.brand; $('#cname').textContent = c.name; const t100 = accel(c); $('#stats').innerHTML = [[Math.round(c.power * 1.341), 'hp'], [c.top, 'km/h top'], [t100.toFixed(1) + 's', '0-100'], [c.mass, 'kg']].map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('');
  $('#cols').innerHTML = c.colors.map((k, i) => `<button style="background:${k}" class="${i === opt.color ? 'sel' : ''}" aria-label="Colour ${i + 1}"></button>`).join(''); $('#cols').querySelectorAll('button').forEach((b, i) => b.onclick = () => pickCar(c.id, i));
  const r = ++carReq, m = await playerCar(c, opt.color); if (r !== carReq) return; if (show.car) show.s.remove(show.car); show.car = m; show.s.add(m); m.userData.roof?.set(opt.roof, true); roofUI(); push(true); tellRoom(); m.userData.wheels.forEach(w => { if (w.front) w.hub.rotation.y = .38; }); const i = CARS.indexOf(c); for (const k of [1, CARS.length - 1]) { const n = CARS[(i + k) % CARS.length]; if (n.model) fetchCar(n.model); }
}
const accCache = {}; function accel(c) { if (accCache[c.id]) return accCache[c.id]; const v = new Vehicle(c); let t = 0; while (v.kmh < 100 && t < 12) { v.step(1 / 60, { steer: 0, gas: 1, brake: 0, clutch: 0, hand: 0, tc: 1 }, { grip: 1, slope: 0, rough: 0 }, () => { }); t += 1 / 60; } return accCache[c.id] = t; }
function pickTrack(id) { if (net.room && !net.host) return; opt.track = trackById(id).id; save(); document.querySelectorAll('.tc').forEach(b => b.classList.toggle('sel', b.dataset.id === opt.track)); tellRoom(); }
function menu() { G.state = 'menu'; $('#menu').hidden = false; $('#load').hidden = true; buildMenu(); pickCar(opt.car, opt.color); pickTrack(opt.track); pairUI(); loadPair(); lobbySetup(); setupPost(show.s); renderer.toneMappingExposure = .95; push(true); }

/* ---------- drive ---------- */
async function go() {
  if (G.state !== 'menu' && G.state !== 'boot') return; G.state = 'loading'; if (net.live && net.room.phase === 'run') { G.mp = true; for (const k of ['track', 'tod', 'mode']) if (net.room.set[k]) opt[k] = net.room.set[k]; if (opt.mode === 'free') net.send({ t: 'enter' }); } G.race = opt.mode.startsWith('race') ? +opt.mode[4] : 0;
  const gang = crew(); if (gang.length > 1) { keepCrew(); sessionStorage.gang = gang.length; if (opt.qual === 'auto') Q = WEAK || gang.length > 2 ? { ...QUAL.lite, px: 1 } : { ...QUAL.medium, grass: .4, dist: .8, bush: 150 }; } else { delete sessionStorage.gang; phone = gang[0].ph || none; }
  const T = trackById(opt.track), c = CARS.find(c => c.id === opt.car) || CARS[0]; $('#menu').hidden = true; $('#load').hidden = false; $('#load').style.backgroundImage = `url(/img/${T.id}.jpg)`; $('#lt').textContent = T.name; $('#lp').textContent = T.blurb; push(true);
  const loud = navigator.userActivation?.hasBeenActive !== false; if (loud && gang.length < 2) snd.init(c);
  await new Promise(r => setTimeout(r, 60));
  try {
    const W = G.W = await buildWorld(T, opt.tod, Q, renderer, (p, t) => { $('#bar i').style.width = p * 100 + '%'; $('#lp').textContent = t; });
    makeFx(W.scene); const seat = async c => { // one driver: the car, its lamps, cabin and mirrors
      G.v = new Vehicle(c); G.v.setTrans(opt.trans); G.car = await playerCar(c, opt.color); G.car.userData.roof?.set(opt.roof, true); W.scene.add(G.car); G.lane = (T.side === 'right' ? 1 : -1) * (T.city ? 2 : T.halfW / 2 - .2);   // own lane = -lane laterally
      G.lights = W.night; G.beam = W.night ? headBeam(G.car, c, Q.shadow > 1024) : null; if (G.beam && PL.length) G.beam.castShadow = false; G.kit = nightKit(G.car, c, true); rig(W, T, c); snd.place(T, W.night); };
    if (gang.length > 1) { PL = gang.map(seatFor); cars = []; for (const p of PL) { use(p); await seat(CARS.find(c => c.id === opt.car) || CARS[0]); if (loud) { snd.init(G.v.spec); snd.place(T, W.night); } } use(PL[0]); } else await seat(c);
    if (G.mp) { cars = []; G.rivals = []; await farCars((net.room?.players || []).map(p => CARS.find(c => c.id === p.car) || CARS[0])); crowd(); } else { await farCars(T.traffic.map(k => TRAFFIC[k] || {})); spawnTraffic(); if (G.race) { await farCars(rivalCars()); spawnRivals(); snd.ready(G.rivals.map(r => r.spec.sound)); } } mapBase(); each(i => respawn(G.mp ? gridSpot() : G.race ? -7 * 6 - 8 - i * 6 : -18 - i * 8)); if (PL.length) PL.forEach(p => { p.c = local(p); });
    $('#bar i').style.width = '96%'; setupPost(W.scene); renderer.toneMappingExposure = W.tod.exposure; { const g = W.night ? [[1.03, 1, .97], [-.004, 0, .014]] : W.tod.warm ? [[1.05, 1, .90], [-.006, .002, .020]] : [[1.02, 1, .97], [-.006, .002, .013]]; finalPass.uniforms.tone.value.set(...g[0]); finalPass.uniforms.shade.value.set(...g[1]); if (composer.glow) composer.glow.threshold = W.night ? 1.15 : 2.2; } renderer.shadowMap.needsUpdate = true;
    each(() => { frameWorld(0, 1 / 60); if (!PL.length) { dent(.1, G.car.position.x, G.car.position.z); repair(); } }); fx.bits.count = 1; W.scene.updateMatrixWorld(true); firstShine(); await warm(W); fx.bits.count = 0;
  } catch (e) { console.error(e); $('#err').hidden = false; $('#err').textContent = 'The route could not be loaded. Reload the page and try Graphics: Low. (' + e.message + ')'; return; }
  if (G.mp && !net.room) { location.href = location.pathname; return; }   // the room closed while the route was loading
  G.t = 0; each(() => { G.lapT = 0; G.lap = 0; G.total = 0; G.prog = G.loc.s > W_len() / 2 ? G.loc.s - W_len() : G.loc.s; G.best = store.get('best.' + T.id); G.over = false; }); G.done = false; G.count = G.race ? (G.mp ? 99 : 3.99) : 0; G.state = 'drive'; played(T); G.paused = false; G.over = false; if (!PL.length) { if (!phone.on && first()) claim(lead); } else for (const p of ready()) if (!PL.some(q => q.ph === p)) claim(p); if (G.mp) { net.send({ t: 'ready' }); if (G.startAt) G.count = 4.2; crowd(); } each(i => { if (opt.trans === 'manual' && !G.v.ev) setTimeout(() => as(PL[i], () => G.v.gear === 0 && say('Clutch in, then 1st gear', 4000)), 3200); if (PL.length && !G.race) say(`Player ${i + 1}`, 2600); }); $('#load').hidden = true; $('#hud').hidden = !!PL.length; $('#views').hidden = !PL.length; setTimeout(() => $('#ctl').hidden = true, 12000); if (!G.race && !PL.length) say(T.name, 2600); roofUI(); each(() => { const who = me, r = G.car.userData.roof, n = store.get('tip.roof', 0); if (!r || n > 5) return; store.set('tip.roof', n + 1); setTimeout(() => as(who, () => { if (G.state === 'drive' && !G.paused && !r.to && !r.busy) say(phone.on ? 'Tap Open roof on your phone' : 'Press O to open the roof', 3200); }), 3600); }); if (!PL.length && !G.W.T.speed && !store.get('tip.slide')) setTimeout(() => { if (G.state !== 'drive' || G.paused || G.over) return; store.set('tip.slide', 1); say('Brake while you steer to drift', 4200); }, G.race ? 14000 : 9000); push(true); last = performance.now();
}
// Draw everything once behind the loading screen: shaders, textures and shapes are then ready, so nothing stutters on first sight.
async function warm(W) {
  const S = shadeAll(W.scene), seen = []; S.traverse(o => { if (o.isGroup && !o.visible) { seen.push([o, false, true]); o.visible = true; } if (o.isMesh || o.isSprite || o.isLine || o.isPoints) { seen.push([o, o.visible, o.frustumCulled]); if (o.userData.warm !== 0) o.visible = true; o.frustumCulled = false; if (o.isInstancedMesh) { o.updateMatrix(); if (!o.parent?.userData.wheels) o.matrixAutoUpdate = false; } } });
  S.matrixWorldAutoUpdate = false; S.updateMatrixWorld(true); const k = pxScale; pxScale = .25; resize(); await renderer.compileAsync(S, camera); W.mirror?.render(camera); G.mir?.render(true, [], 300); G.mir?.render(true, [], 300); composer.render(); pxScale = k; resize(); seen.forEach(([o, v, f]) => { o.visible = v; o.frustumCulled = f; });
  S.updateMatrixWorld(true); W.mirror?.render(camera); composer.render(); renderer.getContext().finish(); await new Promise(r => setTimeout(r, 60));
}
const W_len = () => G.W.track.length;
function respawn(s = G.loc?.s ?? 0) { const p = G.W.track.point(s, -G.lane, {}); G.v.reset(p.x, p.z, p.yaw); G.loc = G.W.track.locate(p.x, p.z); G.camInit = false; G.combo = null; if ((G.race && G.count > 0) || (me?.i % 2 && G.state === 'loading')) { const q = G.W.track.point(s, G.race && me?.i % 2 ? -G.lane : G.lane); Object.assign(G.v, { x: q.x, z: q.z }); } }
const quit = () => { each(() => snd.mute(true)); if (G.mp) net.send({ t: 'back' }); setTimeout(() => location.href = location.pathname, G.mp ? 120 : 0); };
function pause(p) { G.lost = false; if (G.mp) { G.away = p; if (!p && G.over) return; } else G.paused = p; each(() => { snd.mute(p && !G.mp); snd.horn(false); }); const over = ended(); $('#over').hidden = !p; if (p) { $('#ot').textContent = over ? G.overTitle : G.mp ? 'Menu' : 'Paused'; $('#resume').hidden = over; $('#restart').hidden = !!G.mp; $('#quit').textContent = G.mp ? 'Back to room' : 'Change car or route'; if (!over) $('#ob').innerHTML = ''; $(over ? (G.mp ? '#quit' : '#restart') : '#resume').focus(); } last = performance.now(); push(true); }
$('#roofb').onclick = () => { if (PL.length) use(PL[0]); moveRoof(G.car); pause(false); }; $('#mirb').onclick = () => { if (PL.length) use(PL[0]); button('mirror'); }; $('#resume').onclick = () => pause(false); $('#quit').onclick = quit; $('#restart').onclick = () => { save(); location.href = location.pathname + '?go=1'; };
function say(m, ms = 1500) { const e = $('#msg'); e.textContent = m; e.classList.add('on'); clearTimeout(e.off); e.off = setTimeout(() => e.classList.remove('on'), ms); }

/* ---------- several players on one screen ---------- */
// The game is written around one driver. With more, each takes a turn: their own values are put in place, the step runs, and the next driver swaps in.
const OWN = 'v car cabin mir shine loc lane lights beam kit camInit kick shake rot heat inp env lastGas prog total lap lapT lapMax best fin over combo skill snT hitT hitP scrT hudT pushT hitV run park pull'.split(' '), MINE = ['car', 'color', 'trans', 'cam', 'roof'];
function use(p) {
  if (!p || me === p) return; if (me) { for (const k of OWN) me.g[k] = G[k]; for (const k of MINE) me.o[k] = opt[k]; }
  me = p; for (const k of OWN) G[k] = p.g[k]; for (const k of MINE) opt[k] = p.o[k]; C = p.C; fx.prev = p.prev; phone = p.ph || none; snd = p.snd;
}
const as = (p, f) => { const was = me; if (p) use(p); f(); if (p) use(was); }, each = f => { if (!PL.length) return f(0); const was = me; PL.forEach((p, i) => { use(p); f(i); }); use(was); };
const mates = () => PL.filter(p => p !== me), ended = () => PL.length ? !!G.done : G.over, val = (p, k) => p === me ? G[k] : p.g[k];
function seatFor(m, i) {
  const el = document.createElement('div'), h = document.createElement('div'), b = document.createElement('b'); el.className = 'view'; h.className = 'hudv'; h.innerHTML = $('#hud').innerHTML; h.querySelector('#ctl').remove(); b.className = 'who'; b.textContent = `Player ${i + 1}`; b.style.color = TINT[i]; el.append(h, b); $('#views').append(el);
  const s = i ? new Sound() : snd; s.vol = .6; const p = { i, ph: m.ph, kb: m.kb, o: { car: m.o.car, color: m.o.color, trans: m.o.trans, cam: m.o.cam || 0, roof: m.o.roof || 0 }, el, h, g: {}, C: { ...C }, prev: [null, null, null, null], snd: s, eye: new THREE.PerspectiveCamera() }; return p;
}
function arrange() { // two side by side, more in quarters
  const n = PL.length, cols = 2, rows = n > 2 ? 2 : 1, w = innerWidth / cols, h = innerHeight / rows, k = rows > 1 ? .56 : .74;
  PL.forEach((p, i) => { p.x = (i % 2) * w; p.y = (i / 2 | 0) * h; p.w = w; p.hh = h; Object.assign(p.el.style, { left: p.x + 'px', top: p.y + 'px', width: w + 'px', height: h + 'px' }); Object.assign(p.h.style, { width: w / k + 'px', height: h / k + 'px', transform: `scale(${k})` }); });
}
function local(p) { // how the others see this player's car: solid, with a name above it
  const g = val(p, 'car'), v = val(p, 'v'), s = v.spec; p.tag = nameTag(`Player ${p.i + 1}`, TINT[p.i]); G.W.scene.add(p.tag);
  const c = { kind: 'local', pl: p, g, sp: s, spec: s, name: `Player ${p.i + 1}`, mass: v.s.mass, hw: s.W / 2, hl: s.Len / 2, dir: 1, near: 99, vl: 0, yo: 0, yr: 0 }; cars.push(c); p.c = c; as(p, () => mirrorMe()); return c;
}
function mirrorMe() { const v = G.v, c = me.c, sh = v.b - v.s.L / 2, [x, z] = worldVel(v); c.x = v.x - Math.sin(v.yaw) * sh; c.z = v.z - Math.cos(v.yaw) * sh; c.yaw = v.yaw; c.s = G.loc.s; c.lat = G.loc.lat; const q = v.yaw - G.loc.yaw; c.dir = Math.cos(q) < 0 ? -1 : 1; c.wx = x; c.wz = z; c.v = Math.abs(v.vx * Math.cos(q)); c.brk = v.brakeOn > .05 && v.vx > -.5; }
function teamResults() {
  const L = W_len(), rows = [...PL.map(p => ({ n: `Player ${p.i + 1}`, t: TINT[p.i], c: val(p, 'v').spec.name, f: val(p, 'fin') })), ...(G.rivals || []).map(r => ({ n: r.name, c: r.spec.name, f: r.fin ?? G.t + (L * G.race - r.prog) / 45 }))].sort((a, b) => a.f - b.f); const top = rows.filter(r => r.t)[0];
  G.overTitle = `${top.n} wins`; $('#ob').innerHTML = '<table>' + rows.map((r, i) => `<tr style="${r.t ? 'color:' + r.t : ''}"><td>${i + 1}</td><td>${r.n}</td><td>${r.c}</td><td>${fmt(r.f)}</td></tr>`).join('') + '</table>';
}
const glow = (k, on, brk) => { if (!k) return; k.update(camera, on, brk); for (const s of [...k.heads, ...k.tails]) if (s.visible) s.updateMatrixWorld(); };
const tv = new THREE.Vector3(), tf = new THREE.Vector3();
function team(raw, dt) { // one frame for everybody
  G.t += dt; PL.forEach((p, i) => { use(p); if (p.bump) { const b = p.bump; p.bump = null; crash(...b); } drive(dt, !i); mirrorMe(); }); use(PL[0]); stepCars(dt);
  for (const p of PL) { use(p); stepFx(dt, p.i ? 1 : 2); listen(); snd.update(G.v, G.env || { rough: 0 }); pose(G.t, dt); sight(G.t, dt); p.eye.copy(camera, false); hud(dt); push(false, dt); } moveFx(dt);
  G.W.rear = 0; G.W.detail(G.t, dt, PL.map(p => p.eye)); use(PL[0]); govern(raw, dt);
}
function teamDraw() {
  const R = renderer, W = G.W; W.scene.updateMatrixWorld(); R.setScissorTest(true);
  for (const p of PL) { use(p); camera.copy(p.eye, false); camera.updateMatrixWorld(); tf.set(Math.sin(C.yaw), 0, Math.cos(C.yaw)); W.aim(p.eye, tv.copy(G.car.position), tf); for (const o of [W.sun, W.sun.target, W.sky.dome]) o.updateMatrixWorld();
    const lamps = []; if (W.night) for (const q of mates()) { const b = q.g.beam; if (!b) continue; const dx = p.c.x - q.c.x, dz = p.c.z - q.c.z, d = Math.hypot(dx, dz); if (d < 60 && (dx * Math.sin(q.c.yaw) + dz * Math.cos(q.c.yaw)) > d * .6) { lamps.push([b, b.intensity]); b.intensity *= opt.cam === 2 ? 0 : .2 + .8 * (d / 60) ** 2; } }   // a car right behind must not light this one through its bodywork
    for (const q of PL) { if (q !== p) q.g.cabin?.userData.show(false); else G.cabin?.userData.show(opt.cam === 2); const g = val(q, 'car'), cd = camera.position.distanceTo(g.position), t = q.tag; t.visible = q !== p && cd > 4 && cd < 650; if (t.visible) { const k = Math.max(1.5, cd * .13); t.scale.set(k, k / 4, 1); t.position.set(g.position.x, g.position.y + q.c.sp.H + .28, g.position.z); t.updateMatrixWorld(); } if (W.night) glow(val(q, 'kit'), val(q, 'lights'), q.c.brk); }
    if (W.night) for (const c of cars) if (c.g.visible) glow(c.g.userData.kit, true, c.brk);
    fx.m.uniforms.h.value = R.domElement.height * p.hh / innerHeight; finish(); if (W.mirror && mirrorOn) W.mirror.render(camera); if (opt.cam === 2 && G.mir && (frameNo + p.i) % 2 === 0) G.mir.render(true, [G.cabin, G.kit.pool, G.kit.red, ...G.kit.heads, ...G.kit.tails], W.T.city ? 150 : 220);
    const y = innerHeight - p.y - p.hh; R.setRenderTarget(null); R.setViewport(p.x, y, p.w, p.hh); R.setScissor(p.x, y, p.w, p.hh); composer.render(); for (const [b, i] of lamps) b.intensity = i; }
  R.setScissorTest(false); use(PL[0]); frameNo++;
}

/* ---------- other cars ---------- */
let cars = [];
const makeTraffic = k => k === 'truck' ? buildTruck() : k === 'india' ? buildTruck('india') : k === 'rick' ? buildRickshaw() : TRAFFIC[k].mass && !has(TRAFFIC[k].model, 1) ? buildTruck() : buildCar(TRAFFIC[k], TRAFFIC[k].colors[Math.random() * TRAFFIC[k].colors.length | 0], 1);
function addCar(g, o) { g.userData.tail.emissiveIntensity = G.W.night ? 1.2 : .25; g.userData.head.emissiveIntensity = G.W.night ? 3 : .6; G.W.scene.add(g); const sp = g.userData.spec; if (G.W.night) g.userData.kit = nightKit(g, sp); shadeAll(g); cars.push({ g, sp, v: 0, vl: 0, yo: 0, yr: 0, s: 0, lat: 0, dir: 1, rot: 0, hw: sp.W / 2, hl: sp.Len / 2, mass: sp.id === 'truck' ? 7500 : sp.mass || 1450, near: 99, ...o }); return cars.at(-1); }
const laneFor = dir => { const T = G.W.T, l = T.city ? (Math.random() < .5 ? 2 : 6) : T.halfW / 2 - .1; return -dir * (T.side === 'right' ? 1 : -1) * l; };
function spawnTraffic() { cars = []; const T = G.W.T, n = T.speed ? 0 : G.race ? Math.min(opt.traf, 6) : opt.traf; for (let i = 0; i < n; i++) { const k = T.traffic[i % T.traffic.length], slow = k === 'rick' ? .62 : TRAFFIC[k]?.big || /truck|india/.test(k) ? .8 : 1; const c = addCar(makeTraffic(k), { slow, kind: 'traffic' }); place(c, 70 + i / n * 560); } }
function place(c, ahead) { c.dir = Math.random() < .5 ? 1 : -1; const b = PL.length && G.state === 'drive' ? val(PL[Math.random() * PL.length | 0], 'loc').s : G.loc ? G.loc.s : 0; c.s = b + ahead; c.lat = c.home = laneFor(c.dir); c.cruise = (14 + Math.random() * 8) * c.slow; c.v = c.cruise; c.vl = c.yo = c.yr = 0; c.hurt = 0; c.near = 99; }
const rivalCars = () => { const me = G.v.spec.power / G.v.spec.mass, d = c => Math.abs(c.power / c.mass - me) + (c.model ? 0 : .12); return CARS.filter(c => c.id !== opt.car).sort((a, b) => d(a) - d(b)).slice(0, 6); };   // closest match first, real models before drawn ones
function spawnRivals() { const pool = rivalCars(), N = ['Maya', 'Arjun', 'Luca', 'Keiko', 'Owen', 'Zara']; G.rivals = N.map((name, i) => { const s = pool[i], c = addCar(buildCar(s, s.colors[i % s.colors.length], 1), { kind: 'rival', name, skill: .80 + i * .028, spec: s }); c.s = -8 - i * 6; c.home = c.lat = (i % 2 ? -1 : 1) * Math.abs(G.lane); c.prog = c.s; return c; }); }
const tmp = {}, tmp2 = {};
function stepCars(dt) {
  const T = G.W.track, L = T.length, v = G.v, ps = G.prog ?? 0;
  const gap = (a, b) => { let d = (b - a) % L; if (d > L / 2) d -= L; if (d < -L / 2) d += L; return d; };
  const away = s => { if (!PL.length) return gap(G.loc.s, s); let m = 1e9; for (const p of PL) { const d = gap(p.c.s, s); if (Math.abs(d) < Math.abs(m)) m = d; } return m; }, lead1 = PL.length ? Math.max(...PL.map(p => val(p, 'total') || 0)) : G.total;
  for (const c of cars) {
    if (c.kind === 'local') continue; if (c.kind === 'player') { stepPlayer(c, dt); continue; }
    if (c.kind === 'traffic') { const d = away(c.s); if (Math.abs(d) > 640 || (c.hurt > 6 && Math.abs(d) > 120)) place(c, (Math.random() < .78 ? 1 : -1) * (430 + Math.random() * 190) * (v.vx < -1 ? -1 : 1)); }
    T.at(c.s + c.dir * 14, tmp); let want;
    if (c.kind === 'rival') {
      if (G.count > 0) want = 0; else { const P = c.spec; want = P.top / 3.6; const mu = P.grip * 12 * c.skill * c.skill * (G.W.env.grip); for (let q = 0; q < 170; q += 9) { const k = Math.abs(T.at(c.s + q, tmp2).k); want = Math.min(want, Math.sqrt(mu / Math.max(k, 2e-4) + 2 * 7.5 * q)); } const lead = c.prog - lead1; want *= clamp(1 - lead * .0007, .88, 1.10); c.home = clamp(-tmp.k * 260, -1, 1) * (T.halfW - 1.5) * -.75; }
    } else want = c.hurt > 0 ? (c.hurt < 4 ? 0 : c.cruise * .6) : Math.min(c.cruise, Math.sqrt(3.2 / Math.max(Math.abs(tmp.k), 1e-4)));
    // look for anything in the way
    let block = 1e9, bv = 0; const see = (s, lat, sv, hw, hl) => { const d = gap(c.s, s) * c.dir; if (d > 0 && d < 60 && Math.abs(lat - c.lat) < c.hw + hw + .35) { const q = d - c.hl - hl; if (q < block) { block = q; bv = sv; } } };
    for (const o of cars) if (o !== c) see(o.s, o.lat, o.v * o.dir * c.dir, o.hw, o.hl); if (!PL.length) see(G.loc.s, G.loc.lat, v.vx * Math.cos(v.yaw - G.loc.yaw) * c.dir, v.halfW, v.halfL);
    if (c.kind === 'rival' && block < 45 && c.v > bv + 1) c.dodge = (c.dodge || (c.lat > 0 ? -1 : 1)); else if (block > 55) c.dodge = 0;
    if (block < 50) { const safe = bv + Math.sqrt(Math.max(0, 2 * 6 * (block - 3))); want = Math.min(want, c.dodge ? Math.max(safe, c.v * .93) : Math.max(0, safe)); }
    const acc = c.kind === 'rival' ? Math.min(c.spec.grip * 7, c.spec.power * 800 / (c.spec.mass * Math.max(c.v, 5))) * (1 - .8 * (c.v / (c.spec.top / 3.6)) ** 2) : 2.4;
    c.v += clamp(want - c.v, -(c.kind === 'rival' ? 11 : 8) * dt, acc * dt); c.brk = want < c.v - .8;
    if (c.hurt > 0) c.hurt += dt; if (c.hurt > 9) c.hurt = 0;
    const home = c.dodge ? c.dodge * (T.halfW - 1.3) : c.home, lt = clamp((home - c.lat) * .9, -2.6, 2.6) * clamp(c.v / 8, 0, 1); c.vl += (lt - c.vl) * Math.min(1, dt * (c.hurt ? 1.2 : 3)); c.lat += c.vl * dt; const lm = (c.lat > 0 ? T.limL : T.limR) - c.hw - .1; if (Math.abs(c.lat) > lm) { c.lat = Math.sign(c.lat) * lm; c.vl *= -.3; c.v *= .97; }
    c.yr *= Math.exp(-dt * 2.2); c.yo += c.yr * dt; if (!c.hurt || c.hurt > 3) c.yo *= Math.exp(-dt * 2);
    T.at(c.s, tmp); const ds = c.v * c.dir * dt / Math.max(.6, 1 - tmp.k * c.lat); c.s += ds; if (c.kind === 'rival') c.prog += ds;
    T.point(c.s, c.lat, tmp); const yaw = tmp.yaw + (c.dir < 0 ? Math.PI : 0) + c.yo + Math.atan2(c.vl, Math.max(c.v, 6)) * c.dir; c.x = tmp.x; c.z = tmp.z; c.yaw = yaw;
    c.g.position.set(tmp.x, tmp.y + T.crown(c.lat), tmp.z); c.g.rotation.set(-Math.atan(tmp.slope) * Math.cos(yaw - tmp.yaw), yaw, c.rk ? c.rk * Math.cos(c.rt * 13) * Math.exp(-(c.rt += dt) * 3.2) : 0, 'YXZ'); if (c.rt > 2) c.rk = 0; const vis = Math.abs(away(c.s)) < 520; c.g.visible = vis; if (vis) { c.rot += c.v * dt / c.sp.tyre; if (c.rot !== c.rot0) { c.rot0 = c.rot; c.g.userData.wheels.forEach(w => w.spin.rotation.x = c.rot); c.g.userData.sync?.(); } }
    const ti = (G.W.night ? 1.1 : .25) + (c.brk ? 2.4 : 0); c.g.userData.tail.emissiveIntensity = ti; if (vis) c.g.userData.kit?.update(camera, true, c.brk);
  }
}
// oriented-box overlap on the ground plane; returns the push-out normal (from b to a) and depth
function overlap(a, b) {
  const ax = (o, q) => [Math.sin(o.yaw + q), Math.cos(o.yaw + q)], axes = [ax(a, 0), ax(a, Math.PI / 2), ax(b, 0), ax(b, Math.PI / 2)], dx = a.x - b.x, dz = a.z - b.z; let best = 1e9, n;
  const ext = (o, x) => Math.abs(x[0] * Math.sin(o.yaw) + x[1] * Math.cos(o.yaw)) * o.hl + Math.abs(x[0] * Math.cos(o.yaw) - x[1] * Math.sin(o.yaw)) * o.hw;
  for (const x of axes) { const d = dx * x[0] + dz * x[1], p = ext(a, x) + ext(b, x) - Math.abs(d); if (p <= 0) return null; if (p < best) { best = p; n = d < 0 ? [-x[0], -x[1]] : x; } } return { n, d: best };
}
function setVel(v, wx, wz) { const s = Math.sin(v.yaw), c = Math.cos(v.yaw); v.vx = wx * s + wz * c; v.vy = wx * c - wz * s; }
const worldVel = v => { const s = Math.sin(v.yaw), c = Math.cos(v.yaw); return [v.vx * s + v.vy * c, v.vx * c - v.vy * s]; };
function collide(dt) {
  const v = G.v, T = G.W.track, box = { x: v.x, z: v.z, yaw: v.yaw, hl: v.halfL * .97, hw: v.halfW * .96 };
  for (const c of cars) { if (c.x == null || c.ghost || (c.pl && c.pl === me)) continue; const dx = c.x - v.x, dz = c.z - v.z; if (dx * dx + dz * dz > 90) { c.near = 99; continue; }
    const b = { x: c.x, z: c.z, yaw: c.yaw, hl: c.hl * .97, hw: c.hw * .96 }, o = overlap(box, b); if (!o) { if (!c.hurt) nearMiss(c); continue; }
    v.x += o.n[0] * o.d; v.z += o.n[1] * o.d; box.x = v.x; box.z = v.z; const [wx, wz] = worldVel(v), p = T.at(c.s, tmp), sd = c.dir, cx = c.pl ? c.wx : c.kind === 'player' ? c.net.vx : p.tx * c.v * sd + p.tz * c.vl, cz = c.pl ? c.wz : c.kind === 'player' ? c.net.vz : p.tz * c.v * sd - p.tx * c.vl, rn = (wx - cx) * o.n[0] + (wz - cz) * o.n[1];
    if (rn >= 0) continue; const m1 = v.s.mass, m2 = c.mass, J = -1.25 * rn / (1 / m1 + 1 / m2), jx = J * o.n[0], jz = J * o.n[1]; setVel(v, wx + jx / m1, wz + jz / m1);
    const rx = (c.x - v.x) * .5, rz = (c.z - v.z) * .5; v.r += clamp((rz * jx - rx * jz) / v.Iz * .55, -2.2, 2.2); c.yr += clamp(-(rz * jx - rx * jz) / (m2 * 3) * .5, -3, 3);
    if (c.pl) { const w = c.pl.g.v; setVel(w, c.wx - jx / m2, c.wz - jz / m2); w.r += clamp(-(rz * jx - rx * jz) / w.Iz * .55, -2.2, 2.2); [c.wx, c.wz] = worldVel(w); const hx = v.x - o.n[0] * v.halfW, hz = v.z - o.n[1] * v.halfW; if (-rn > .8) c.pl.bump = [-rn / 15, hx, hz]; crash(-rn / 15, hx, hz); continue; }
    if (c.kind === 'player') { crash(-rn / 15, v.x - o.n[0] * v.halfW, v.z - o.n[1] * v.halfW); continue; } const nx = cx - jx / m2, nz = cz - jz / m2; c.v = Math.max(0, (nx * p.tx + nz * p.tz) * sd); c.vl = nx * p.tz - nz * p.tx; c.rk = clamp(-rn * .018, 0, .22) * (Math.random() < .5 ? -1 : 1); c.rt = 0; if (c.kind === 'traffic' && -rn > 2) c.hurt = .01; crash(-rn / 15, v.x - o.n[0] * v.halfW, v.z - o.n[1] * v.halfW);
  }
  // barriers
  T.locate(v.x, v.z, G.loc.i, G.loc); const rel = v.yaw - G.loc.yaw, ext = Math.abs(Math.sin(rel)) * v.halfL + Math.abs(Math.cos(rel)) * v.halfW, side = G.loc.lat > 0 ? 1 : -1, lim = side > 0 ? T.limL : T.limR, over = Math.abs(G.loc.lat) + ext - lim, align = Math.atan2(Math.sin(rel), Math.cos(rel)), V = Math.hypot(v.vx, v.vy), round = Math.abs(v.u) > .3 && Math.abs(align) > .4 && V < 11;
  // beside a barrier the car may turn a little tighter than its wheels allow, but only as far as it rolls: a standing car never turns
  if (round && over > -.15 && V < 7 && Math.sin(rel) * side > 0) { const q = Math.sign(v.u) * Math.min(1, Math.abs(v.u) * 1.4) * clamp(v.vx * .5, -1.9, 1.9); v.yaw += q * dt; v.r = q; }
  if (over > -.05 && G.inp.gas > .5 && V < .4 && Math.sin(rel) * side > .3) { if ((G.stuck = (G.stuck || 0) + dt) > 1.1) { G.stuck = -6; say(v.trans === 'auto' ? 'Hold the brake to go back' : 'Shift to R to go back', 2400); } } else if (V > 1 || G.stuck < 0) G.stuck = Math.min(0, (G.stuck || 0) + dt);
  if (over > 0) { const nx = -side * G.loc.tz, nz = side * G.loc.tx; v.x += nx * over; v.z += nz * over; const [wx, wz] = worldVel(v), vn = wx * nx + wz * nz, al = wx * G.loc.tx + wz * G.loc.tz;
    if (vn < 0) { const p = -vn / 13, keep = 1 - Math.min(.45, -vn * .022), bn = -vn * .22; setVel(v, G.loc.tx * al * keep + nx * bn, G.loc.tz * al * keep + nz * bn); const tgt = round ? (v.u * align > 0 ? Math.sign(align) * Math.PI : 0) : Math.abs(align) > Math.PI / 2 ? Math.sign(align) * Math.PI : 0; v.r = v.r * .4 + clamp((tgt - align) * 3, -1.8, 1.8) * clamp((V - .3) / 3, 0, 1); if (-vn > .8) crash(p, v.x - nx * v.halfW, v.z - nz * v.halfW); if (Math.abs(al) > 5) grind(v.x - nx * v.halfW * .96 , v.z - nz * v.halfW * .96, Math.abs(al)); if (-vn <= .8 && Math.abs(al) > 6) { v.vx *= .997; if (G.t - (G.scrT || 0) > .11) { G.scrT = G.t; snd.scrape(side * .6); tell({ t: 'e', k: 'hit', p: .12 }); } } } }
}
// a car turns only as far as it moves: wheels that spin against a barrier must not swing a standing car round
function rolled(v, was, dt) { const V = Math.hypot(v.vx, v.vy), most = Math.max(0, V - .25) * .9; if (V < 2.5 && Math.abs(v.yaw - was) > most * dt) { v.yaw = was + Math.sign(v.yaw - was) * most * dt; v.r = clamp(v.r, -most, most); } }
function crash(p, x, z) { p = clamp(p, .05, 1); if (G.t - (G.hitT || -9) < .16 && p < (G.hitP || 0) + .1) return; G.hitT = G.t; G.hitP = p; const cl = (x - G.v.x) * Math.cos(G.v.yaw) - (z - G.v.z) * Math.sin(G.v.yaw), cf = (x - G.v.x) * Math.sin(G.v.yaw) + (z - G.v.z) * Math.cos(G.v.yaw); snd.hit(p, -cl * .6); tell({ t: 'e', k: 'hit', p: +p.toFixed(2) }); G.shake = Math.max(G.shake || 0, p * 1.3); G.hitV = p; if (p > .2) G.v.loose = Math.max(G.v.loose, .15 + p * .9); spark(x, z, 10 + p * 130, p); if (p > .1) fx.st.flash(x, G.loc.y, z, p); wreck(p, x, z); if (p > .3) G.dmg = Math.min(1, (G.dmg || 0) + p * .55); if (p > .6) G.smokeT = 1 + p * 1.6; if (p > .12) dent(p, x, z); C.vr += Math.sign(cl || 1) * p * 2.1; C.vp += (cf > .8 ? 1 : -.4) * p * 1.5; C.vy += p * 1.5; C.push = p; C.side = Math.sign(cl || 1); if (p > .62 && !PL.length) G.slow = .34; G.pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 120 + p * 400, strongMagnitude: p, weakMagnitude: p * .7 }).catch(() => { }); if (p > .16 && G.combo) { G.combo = null; $('#sn').textContent = 'Combo lost'; G.snT = 1.4; } }

/* ---------- skill score ---------- */
function score(name, pts, dt) { const c = G.combo ||= { p: 0, m: 1, n: new Set() }; c.p += pts; c.t = 2.2; c.last = name; if (!dt || !c.n.has(name)) { c.n.add(name); c.m = Math.min(8, c.m + .5); } }
// What the ears pick up from the other cars: rivals' engines by distance and side, and the rush of traffic going by
const ear = [], revs = (s, v) => { const n = s.gears || 1, top = s.top / 3.6, v1 = (s.v1 || 70) / 3.6; let g = 0, vt = v1; while (g < n - 1 && v > vt * .96) vt = v1 * (top / v1) ** (++g / (n - 1)); return clamp(v / vt, .13, 1); };
function around() {
  const v = G.v; if (!snd.ok) return; ear.length = 0; const ch = Math.cos(v.yaw), sh = Math.sin(v.yaw), [wx, wz] = worldVel(v);
  for (const c of cars) {
    if (c.x == null || c.gone) continue; const dx = c.x - v.x, dz = c.z - v.z, d = Math.hypot(dx, dz); if (d > 170) { c.heard = 0; continue; } const fwd = dx * sh + dz * ch, side = dx * ch - dz * sh, cv = c.v || 0, rx = Math.sin(c.yaw) * cv - wx, rz = Math.cos(c.yaw) * cv - wz, near = -(dx * rx + dz * rz) / Math.max(d, .5), pan = clamp(-side / Math.max(4, d * .8), -1, 1);
    if (c.kind !== 'traffic') { const s = c.spec; if (!s || s.ev) continue; const x = revs(s, Math.abs(c.v || 0)), acc = (c.v || 0) - (c.v0 ?? c.v ?? 0); c.v0 = c.v || 0; c.gas = mix(c.gas ?? .5, c.brk ? 0 : acc > .004 ? 1 : .35, .12); ear.push({ id: c.id || c.name, car: s.id, sound: s.sound, rpm: x * s.redline * .97, load: c.gas, x, d, pan, near }); }
    const rush = -(rx * sh + rz * ch); if (c.kind === 'local' || Math.abs(side) > 9) continue; if (fwd > 0 && rush > 8 && !c.heard && fwd / rush < 1.8) { c.heard = 1; if (c.kind === 'traffic') snd.pass(fwd / rush, -Math.sign(side) || 1, Math.abs(side) - c.hw - v.halfW, rush, c.sp.id === 'truck' || c.sp.W > 2.2); } else if (fwd < -12 || fwd > 130) c.heard = 0;
  }
  ear.sort((a, b) => a.d - b.d); snd.others(ear);
}
function nearMiss(c) { const v = G.v, lon = (c.x - v.x) * Math.sin(v.yaw) + (c.z - v.z) * Math.cos(v.yaw), lat = Math.abs((c.x - v.x) * Math.cos(v.yaw) - (c.z - v.z) * Math.sin(v.yaw)) - c.hw - v.halfW; if (c.near > 0 && lon <= 0 && c.near < 90 && lat < 1.15 && Math.abs(v.vx - c.v * c.dir * Math.cos(c.yaw - v.yaw)) > 8) { score(lat < .45 ? 'Paint-scraper' : 'Near miss', lat < .45 ? 600 : 300); snd.burst('bandpass', 700, .8, .35, .35, 260); } c.near = lon; }
// Speed road: times a run from a standstill and remembers the fastest this car has gone.
function speedRun(dt, inp) {
  const v = G.v, k = v.kmh, id = 'top.' + v.spec.id; let r = G.run ||= { on: 0, t: 0, d: 0, l: [], top: 0, best: store.get(id, 0) }; const first = !r.on;
  if (Math.abs(k) < 2 && inp.gas < .05) { if (r.on) { r.on = 0; r.arm = 1; } } if (first && Math.abs(k) < 4 && inp.gas > .05) { r.on = 1; r.t = r.d = 0; r.l = []; r.top = 0; r.next = [100, 200, 300]; r.q = 402.336; }
  if (r.on) { const k0 = r.k || 0; r.t += dt; r.d += Math.max(0, v.vx) * dt; const mark = (n, t, x = '') => { r.l.push([n, t.toFixed(2) + ' s' + x]); say(`${n}   ${t.toFixed(2)} s`, 1800); };
    if (k >= r.next[0]) { const n = r.next.shift(); mark(`0-${n} km/h`, r.t - dt * clamp((k - n) / Math.max(.01, k - k0), 0, 1)); } if (r.q && r.d >= r.q) { mark('400 m', r.t - (r.d - r.q) / Math.max(1, v.vx), `  at ${Math.round(k)}`); r.q = 0; } }
  r.k = k; r.top = Math.max(r.top, k); if (r.top > r.best + .5) { r.best = r.top; r.save = 1; } if (r.save && k < r.best - 3) { r.save = 0; store.set(id, Math.round(r.best)); }
  if ((r.h = (r.h || 0) - dt) < 0) { r.h = .1; const row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`; $('#run').innerHTML = (r.on ? row('Time', r.t.toFixed(1) + ' s') : row('Ready', 'Foot down')) + r.l.map(x => row(...x)).join('') + row('Top speed', Math.round(r.top) + ' km/h') + row('Best in this car', Math.round(r.best) + ' km/h'); }
}
function stepScore(dt) { const v = G.v, V = Math.hypot(v.vx, v.vy), b = V > 3 ? Math.abs(Math.atan2(v.vy, v.vx)) : 0; if (V > 8 && b > .16 && b < 2.4) score(b > .45 ? 'Big drift' : 'Drift', Math.min(b, .9) * V * 34 * dt, dt); if (!v.round) G.uT = 0; else if (!G.uT && Math.abs(v.spun) > 2.8) { G.uT = 1; score('U-turn', 800); } if (v.kmh > 220) score('Flat out', 140 * dt, dt); const c = G.combo; if (c && (c.t -= dt) <= 0) { G.skill = (G.skill || 0) + Math.round(c.p * c.m); $('#sn').textContent = `+${Math.round(c.p * c.m).toLocaleString()}`; G.snT = 1.6; G.combo = null; } else if (c) { $('#sn').textContent = `${c.last}  ${Math.round(c.p).toLocaleString()} x${c.m}`; } else if ((G.snT = (G.snT || 0) - dt) < 0) $('#sn').textContent = ''; $('#sc').textContent = G.skill ? G.skill.toLocaleString() : ''; }

/* ---------- smoke, dust, sparks, skid marks ---------- */
let fx, puffT;
function puff() { // a billow of smoke: soft lumps piled up, brighter on top
  if (puffT) return puffT; const S = 256, c = document.createElement('canvas'); c.width = S * 2; c.height = S; const x = c.getContext('2d'), im = x.createImageData(S * 2, S), H = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const N = (a, b) => { const i = Math.floor(a), j = Math.floor(b); let u = a - i, v = b - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return mix(mix(H(i, j), H(i + 1, j), u), mix(H(i, j + 1), H(i + 1, j + 1), u), v); }, F = (a, b) => N(a, b) * .5 + N(a * 2.1 + 3, b * 2.1) * .26 + N(a * 4.3, b * 4.3 + 7) * .15 + N(a * 8.7, b * 8.7) * .09;
  for (const t of [0, 1]) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const u = i / S - .5, v = j / S - .5, r = Math.hypot(u, v) * 2, w = F(u * 5 + 9 + t * 17, v * 5 + 4), e = F(u * 5 + 9.25 + t * 17, v * 5 + 3.7), k = (j * S * 2 + i + t * S) * 4, al = clamp((1 - r) * 1.5 + (w - .5) * 1.9 - .12, 0, 1) * clamp((1 - r) * 5, 0, 1); im.data[k] = im.data[k + 1] = im.data[k + 2] = clamp(.74 + (w - e) * 2.4, 0, 1) * 255; im.data[k + 3] = al * 255; }
  x.putImageData(im, 0, 0); return puffT = new THREE.CanvasTexture(c);
}
function makeFx(scene) {
  const N = 640, pos = new Float32Array(N * 3), col = new Float32Array(N * 4), size = new Float32Array(N * 2), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('col', new THREE.BufferAttribute(col, 4)); g.setAttribute('size', new THREE.BufferAttribute(size, 2));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { h: { value: innerHeight }, t: { value: puff() } }, vertexShader: 'attribute vec4 col;attribute vec2 size;varying vec4 c;varying vec3 q;uniform float h;void main(){c=col;q=vec3(sin(size.y),cos(size.y),step(.5,fract(size.y*3.7))*.5);vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;c.a*=smoothstep(.6,2.6,-p.z);gl_PointSize=min(1000.,size.x*h*projectionMatrix[1][1]*.5/max(.1,-p.z));if(c.r>1.5)gl_PointSize=clamp(gl_PointSize,1.5,c.b>1.3?40.:h*.007);}', fragmentShader: 'varying vec4 c;varying vec3 q;uniform sampler2D t;void main(){vec2 p=gl_PointCoord-.5;float r=length(p)*2.;if(c.r>1.5){float a=c.a*step(r,1.)*(1.-r);if(a<.004)discard;gl_FragColor=vec4(c.rgb,a);return;}p=vec2(p.x*q.y-p.y*q.x,p.x*q.x+p.y*q.y)*.98;if(max(abs(p.x),abs(p.y))>.49)discard;vec4 s=texture2D(t,vec2((p.x+.5)*.5+q.z,p.y+.5));float a=c.a*s.a;if(a<.004)discard;gl_FragColor=vec4(c.rgb*(s.r*1.25),a);}' });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 5; scene.add(p);
  // bits that break off in a crash: paint, plastic and glass, each tumbling and bouncing on the road
  const D = 240, sh = new THREE.BufferGeometry(); sh.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, -.4, .55, .06, -.3, .2, -.05, .5, .55, .06, -.3, .7, 0, .35, .2, -.05, .5], 3)); sh.computeVertexNormals(); const bits = new THREE.InstancedMesh(sh, new THREE.MeshStandardMaterial({ side: 2, roughness: .35, metalness: .3 }), D); bits.setColorAt(0, new THREE.Color()); bits.frustumCulled = false; bits.castShadow = false; bits.count = 0; scene.add(bits);
  const S = 1600, sp = new Float32Array(S * 12), sa = new Float32Array(S * 4), si = []; for (let i = 0; i < S; i++) si.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3); const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('a', new THREE.BufferAttribute(sa, 1)); sg.setIndex(si);
  const sm = new THREE.Mesh(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: 'attribute float a;varying float v;void main(){v=a;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float v;void main(){gl_FragColor=vec4(.012,.012,.013,v);}' })); sm.frustumCulled = false; sm.renderOrder = 1; scene.add(sm);
  fx = { st: new Streaks(scene), bits, B: [], D, acc: 0, N, pos, col, size, g, m, P: Array.from({ length: N }, () => ({ l: 0 })), i: 0, S, sp, sa, sg, k: 0, prev: [null, null, null, null] };
}
const emit = o => { const p = fx.P[fx.i = (fx.i + 1) % fx.N]; p.drag = 0; p.fl = G.loc.y; Object.assign(p, o); p.l = p.L = o.life; p.r0 = Math.random() * 6.28; p.w = (Math.random() - .5) * .9; };
const rnd = k => (Math.random() - .5) * k;
function spark(x, z, n, p = .3) { const [wx, wz] = worldVel(G.v); fx.st.sparks(x, G.loc.y, z, wx, wz, Math.round(n), p); }
function wreck(p, x, z) { // dust, smoke off the tyres, and pieces: splinters, torn panels and broken glass
  const [wx, wz] = worldVel(G.v), y = G.loc.y, n = p < .14 ? 0 : Math.round(8 + p * 70), paint = G.v.spec.colors[opt.color] || G.v.spec.colors[0], br = G.W.night ? .12 : .75;
  for (let i = 0; i < 2 + p * 8; i++) { const d = i % 3 ? [.62, .58, .52] : [.34, .33, .32]; emit({ x: x + rnd(.8), y: y + .3 + Math.random() * .6, z: z + rnd(.8), vx: wx * .4 + rnd(5), vy: .6 + Math.random() * 2.2, vz: wz * .4 + rnd(5), c: d.map(q => q * br), s: .3, gs: 1.1 + p * 1.2, a: .06 + p * .09, g: -.12, drag: 1.9, life: .4 + Math.random() * .6 }); }
  if (p > .2) fx.st.glass(x, y, z, wx, wz, Math.round(p * 90));
  for (let i = 0; i < n; i++) { const r = Math.random(), glass = r < .34, panel = p > .3 && r > .93, o = { x: x + rnd(.7), y: y + .35 + Math.random() * .6, z: z + rnd(.7), vx: wx * (.35 + Math.random() * .45) + rnd(8), vy: 1.2 + Math.random() * 4.8 * (.5 + p), vz: wz * (.35 + Math.random() * .45) + rnd(8), a: Math.random() * 6, b: Math.random() * 6, wa: rnd(panel ? 12 : 30), wb: rnd(panel ? 12 : 30), s: glass ? .02 + Math.random() * .035 : panel ? .13 + Math.random() * .1 : .04 + Math.random() ** 2 * .16, k: panel ? 1.8 : 1 + Math.random() * 1.4, t: (panel ? 9 : 5) + Math.random() * 4, c: glass ? '#cfe0ea' : panel || Math.random() < .5 ? paint : Math.random() < .15 ? '#a01410' : '#15171a', f: y + .02 }; fx.B.push(o); if (fx.B.length > fx.D) fx.B.shift(); }
}
const bm = new THREE.Matrix4(), bq = new THREE.Quaternion(), be = new THREE.Euler(), bp = new THREE.Vector3(), bs = new THREE.Vector3(), bc = new THREE.Color();
function grind(x, z, sp) { // metal dragged along a wall: sparks, and a little paint dust
  if (G.t - (G.grT || 0) < .016) return; const d = Math.min(.05, G.t - (G.grT || 0)); G.grT = G.t; const [wx, wz] = worldVel(G.v), sn = Math.sin(G.v.yaw), cs = Math.cos(G.v.yaw), f = rnd(G.v.halfL * 1.6); x += sn * f; z += cs * f;
  fx.st.sparks(x, G.loc.y, z, wx, wz, Math.round(d * clamp(sp, 8, 45) * 6 + Math.random()), .15); if (Math.random() < .3) fx.st.add({ x, y: G.loc.y + .4, z, vx: wx, vz: wz, g: 0, tail: 0, w: .35, l: .06, glow: 1.5 });
  if (Math.random() < .12) emit({ x, y: G.loc.y + .4, z, vx: wx * .4 + rnd(1), vy: .5, vz: wz * .4 + rnd(1), c: G.W.night ? [.07, .07, .065] : [.5, .48, .44], s: .25, gs: 1, a: .06, g: -.1, drag: 1.5, life: .5 });
}
function stepBits(dt) { const L = fx.B; if (!L.length && !fx.bits.count) return; let n = 0; fx.B = L.filter(o => (o.t -= dt) > 0); for (const o of fx.B) { o.vy -= 9.8 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; o.a += o.wa * dt; o.b += o.wb * dt; if (o.y < o.f) { o.y = o.f; if (o.vy < -.6) { o.vy *= -.34; o.vx *= .72; o.vz *= .72; o.wa *= .6; o.wb *= .6; } else { const k = Math.exp(-dt * 5); o.vy = 0; o.vx *= k; o.vz *= k; o.wa *= k; o.wb *= k; } } const s = o.s * Math.min(1, o.t * 2); bm.compose(bp.set(o.x, o.y, o.z), bq.setFromEuler(be.set(o.a, o.b, 0)), bs.set(s, s, s * (o.k || 1))); fx.bits.setMatrixAt(n, bm); fx.bits.setColorAt(n++, bc.set(o.c)); } fx.bits.count = n; fx.bits.instanceMatrix.needsUpdate = fx.bits.instanceColor.needsUpdate = true; }
// Pushes the bodywork in around the point of impact.
function dent(p, x, z) {
  const ud = G.car.userData, c = Math.cos(G.v.yaw), s = Math.sin(G.v.yaw), dx = x - G.car.position.x, dz = z - G.car.position.z, lx = clamp(dx * c - dz * s, -G.v.spec.W / 2, G.v.spec.W / 2), lz = clamp(dx * s + dz * c, -G.v.spec.Len / 2, G.v.spec.Len / 2), R = .42 + p * .45, push = .05 + p * .15, done = new Map();
  (ud.body || G.car).traverse(o => { if (!o.isMesh || o.userData.cabin || o === ud.contact || !o.geometry?.attributes.normal || o.geometry.attributes.position.count < 300) return; if (!o.userData.own) { const g = o.geometry.clone(); o.userData.own = { pos: g.attributes.position.array.slice(), nor: g.attributes.normal.array.slice() }; o.geometry = g; }
    const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, O = o.userData.own.pos; let hit = false; for (let i = 0; i < P.count; i++) { const X = P.getX(i), Y = P.getY(i), Z = P.getZ(i), d = Math.hypot(X - lx, (Y - .5) * .75, Z - lz); if (d > R) continue; const k = (1 - d / R) ** 1.3, w = Math.sin(X * 23 + Z * 17) * Math.sin(Y * 29 + Z * 13), q = push * k * (1 + w * .45), il = 1 / (Math.hypot(lx, lz) || 1); let nx = X - lx * il * q * (Math.abs(lx) > G.v.spec.W * .4 ? 1.5 : .5), ny = Y - q * .12 + w * .012 * k, nz = Z - lz * il * q * (Math.abs(lz) > G.v.spec.Len * .38 ? 1.3 : .1); const j = i * 3, m = .24; P.setXYZ(i, clamp(nx, O[j] - m, O[j] + m), clamp(ny, O[j + 1] - m, O[j + 1] + m), clamp(nz, O[j + 2] - m, O[j + 2] + m)); const a = Math.cos(X * 23 + Z * 17) * k * .55, b = Math.cos(Y * 29 + Z * 13) * k * .55, ax = N.getX(i) + a, ay = N.getY(i) + b, az = N.getZ(i) - a, l = Math.hypot(ax, ay, az) || 1; N.setXYZ(i, ax / l, ay / l, az / l); hit = true; } if (hit) P.needsUpdate = N.needsUpdate = true; });
}
function repair() { G.dmg = G.smokeT = 0; G.car?.traverse(o => { const w = o.userData.own; if (w) { o.geometry.attributes.position.array.set(w.pos); o.geometry.attributes.normal.array.set(w.nor); o.geometry.attributes.position.needsUpdate = o.geometry.attributes.normal.needsUpdate = true; } }); }
function flame() { const v = G.v, at = G.car.userData.pipes || [[0, .36]]; if (v.ev || !at.length) return; const sn = Math.sin(v.yaw), cs = Math.cos(v.yaw), L = v.spec.Len, [wx, wz] = worldVel(v), q = G.car.position; for (const [px, py] of at) for (let i = 0; i < 7; i++) { const t = i * .09; emit({ x: q.x - sn * (L / 2 + .08 + t) + cs * px, y: q.y + py, z: q.z - cs * (L / 2 + .08 + t) - sn * px, vx: wx - sn * (2 + i), vy: .2, vz: wz - cs * (2 + i), c: i < 3 ? [1.7, 2, 4] : [4, 1.9, 1.4], s: (at.length > 1 ? .11 : .15) - i * .009, gs: .08, a: .5, g: 0, b: 1, life: .06 + Math.random() * .05 }); } }
function stepFx(dt, turn = 0) {
  const v = G.v, T = G.W.track, city = G.W.T.city, off = Math.abs(G.loc.lat) > T.halfW + .2 && !city, dust = G.W.T.salt ? [.80, .76, .70] : G.W.T.id === 'arizona' ? [.62, .38, .24] : [.46, .39, .29], br = G.W.night ? .13 : .86, sp = Math.hypot(v.vx, v.vy), sn = Math.sin(v.yaw), cs = Math.cos(v.yaw), [wx, wz] = worldVel(v);
  if (turn !== 1) { fx.acc += dt * 62; fx.shots = Math.min(3, Math.floor(fx.acc)); fx.acc -= fx.shots; } const shots = fx.shots;   // the same amount of smoke at any frame rate
  const heat = v.heat ||= [0, 0], dry = G.W.T.salt || G.W.T.id === 'arizona' || G.W.T.id === 'kutch' ? 1 : .4, front = clamp((v.slipF - .16) * 5, 0, 1), rear = Math.max(clamp((v.slipR - .13) * 5, 0, 1), v.spin * .9, (G.inp?.hand || 0) > .3 && sp > 4 ? .7 : 0);
  [rear, front].forEach((k, i) => { const to = clamp((k * clamp(sp / 6 + v.spin, 0, 1) - .45) / .55, 0, 1); heat[i] += (to - heat[i]) * (1 - Math.exp(-dt * (to > heat[i] ? 1.3 : 3.5))); });
  for (let i = 0; i < 4; i++) { const s = i % 2 ? -1 : 1, fr = i > 1, k = (fr ? front : rear) * clamp(sp / 6 + v.spin, 0, 1), hot = heat[fr ? 1 : 0], bx = fr ? v.a : -v.b, lx = s * (v.halfW - .16), x = v.x + sn * bx + cs * lx, z = v.z + cs * bx - sn * lx, y = G.loc.y + T.crown(G.loc.lat);
    for (let q = 0; q < shots; q++) {
      if (!off && hot > .12 && Math.random() < hot * (fr ? .10 : .34)) { const L = .7 + Math.random() * (.5 + hot * .7); emit({ x: x + rnd(.3), y: y + .12, z: z + rnd(.3), vx: wx * .22 - sn * v.spin * 4 + rnd(1.6), vy: .35 + Math.random() * .9, vz: wz * .22 - cs * v.spin * 4 + rnd(1.6), c: [.80 * br, .81 * br, .84 * br], s: .28, gs: 1 + hot * 1.5, a: .035 + .085 * hot, g: -.2, drag: 1.1, life: L }); }
      if (off && sp > 5 && Math.random() < .10 + .16 * dry) { emit({ x, y: y + .1, z, vx: wx * .15 + rnd(2), vy: .6 + Math.random() * 1.3, vz: wz * .15 + rnd(2), c: dust.map(q => q * br), s: .4, gs: 1.3 + 1.2 * dry, a: (.07 + .12 * dry) * clamp(sp / 20, .2, 1), g: .1, drag: .9, life: .8 + Math.random() * (.5 + .6 * dry) }); if (Math.random() < .35) emit({ x, y: y + .1, z, vx: wx * .4 + rnd(5), vy: 1.5 + Math.random() * 3, vz: wz * .4 + rnd(5), c: dust.map(q => q * br * .5), s: .06, gs: 0, a: .9, g: 9.8, b: 1, life: .8 }); } }
    const pr = fx.prev[i]; if (!off && k > .16 && sp > 2) { const dk = clamp(k * .8, 0, .66), w = fr ? .10 : .135, yy = y + .012, a = [x - cs * w, yy, z + sn * w], b = [x + cs * w, yy, z - sn * w], d = pr && Math.hypot(pr.a[0] - a[0], pr.a[2] - a[2]); if (!pr || d > 4) fx.prev[i] = { a, b, q: 0 }; else if (d > .35) { const n = fx.k = (fx.k + 1) % fx.S; fx.sp.set([...pr.a, ...pr.b, ...a, ...b], n * 12); fx.sa.set([pr.q, pr.q, dk, dk], n * 4); fx.sg.attributes.position.needsUpdate = fx.sg.attributes.a.needsUpdate = true; fx.prev[i] = { a, b, q: dk }; } } else fx.prev[i] = null; }
  if (G.smokeT > 0) { G.smokeT -= dt; const k = G.dmg * clamp(G.smokeT / 3, 0, 1), e = v.spec.front < .44 ? -1 : 1, d = v.spec.Len * .36 * e; for (let q = 0; q < shots; q++) if (Math.random() < k * .22) { const g = .5 * br; emit({ x: v.x + sn * d + rnd(.7), y: G.loc.y + .85, z: v.z + cs * d + rnd(.7), vx: wx * .55 + rnd(.6), vy: 1 + Math.random(), vz: wz * .55 + rnd(.6), c: [g, g, g * 1.04], s: .18, gs: .7, a: .03 + k * .04, g: -.5, drag: .8, life: .5 + Math.random() * .5 }); } }
  if (!turn) moveFx(dt);
}
function moveFx(dt) {
  stepBits(dt); fx.st.step(dt); const P = fx.pos, K = fx.col, Z = fx.size;
  for (let i = 0; i < fx.N; i++) { const p = fx.P[i]; if (p.l <= 0) { Z[i * 2] = 0; continue; } p.l -= dt; p.vy -= p.g * dt; if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy *= k; } p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.b && p.y < p.fl + .03 && p.vy < 0) { p.y = p.fl + .03; p.vy *= -.4; } const t = clamp(1 - p.l / p.L, 0, 1), f = p.gs ? Math.min(1, t * 9) * (1 - t) ** 1.4 : 1 - t; P[i * 3] = p.x; P[i * 3 + 1] = p.y + (p.gs ? p.gs * Math.sqrt(t) * .22 : 0); P[i * 3 + 2] = p.z; K[i * 4] = p.c[0]; K[i * 4 + 1] = p.c[1]; K[i * 4 + 2] = p.c[2]; K[i * 4 + 3] = p.a * f; Z[i * 2] = p.s + p.gs * Math.sqrt(t); Z[i * 2 + 1] = p.r0 + p.w * t * p.L; }
  for (const k of ['position', 'col', 'size']) fx.g.attributes[k].needsUpdate = true; fx.m.uniforms.h.value = renderer.domElement.height;
}

/* ---------- camera and car pose ---------- */
let C = { yaw: 0, fov: 60, y: 0, pit: 0, rol: 0, vp: 0, vr: 0, hv: 0, vy: 0, push: 0, side: 1, lean: 0 };
const cp = new THREE.Vector3(), look = new THREE.Vector3(), fwd = new THREE.Vector3(), focus = new THREE.Vector3();
const wob = s => Math.sin(s * .83) * .5 + Math.sin(s * 1.97 + 1.3) * .28 + Math.sin(s * 4.31 + .4) * .14 + Math.sin(s * 9.7) * .08;   // unevenness of the tarmac
function frameWorld(t, dt) { pose(t, dt); sight(t, dt); fwd.set(Math.sin(C.yaw), 0, Math.cos(C.yaw)); focus.copy(G.car.position); G.W.update(t, dt, camera, focus, fwd); finish(); }
function pose(t, dt) {
  const v = G.v, c = v.spec, T = G.W.track, loc = G.loc, rel = v.yaw - loc.yaw, y = loc.y + T.crown(loc.lat), slope = loc.slope * Math.cos(rel), rough = G.env?.rough || 0, sh = v.b - v.s.L / 2;
  if (!G.camInit) { C.yaw = v.yaw; C.y = y; C.slope = slope; C.dist = 0; }
  C.slope = damp(C.slope, slope, 14, dt); C.y = damp(C.y, y, 40, dt);
  // the body rides on springs: it squats, dives, leans in bends and settles again
  { const n = Math.max(1, Math.ceil(dt / .008)), h = dt / n, tp = clamp(-v.accX * .0046, -.052, .055), tr = clamp(v.accY * .0056, -.078, .078), bump = wob(loc.s) * Math.min(1, v.kmh / 70) * (.0075 + rough * .06); for (let i = 0; i < n; i++) { C.vp += ((tp + bump * .35 - C.pit) * 150 - C.vp * 13) * h; C.pit += C.vp * h; C.vr += ((tr + wob(loc.s + 40) * .0035 * (1 + rough * 12) - C.rol) * 120 - C.vr * 10) * h; C.rol += C.vr * h; C.vy += ((bump - C.hv) * 190 - C.vy * 15) * h; C.hv += C.vy * h; } C.pit = clamp(C.pit, -.14, .14); C.rol = clamp(C.rol, -.2, .2); C.hv = clamp(C.hv, -.05, .12); }
  const px = v.x - Math.sin(v.yaw) * sh, pz = v.z - Math.cos(v.yaw) * sh, car = G.car;
  car.position.set(px, C.y, pz); car.rotation.set(-Math.atan(C.slope), v.yaw, 0, 'YXZ');
  const ud = car.userData, wheelSet = new Set(ud.wheels.map(w => w.hub)); G.rot = (G.rot || 0) + (v.vx + v.spin * 12 * Math.sign(v.ratio() || 1)) * dt / v.s.rw;
  ud.body ||= (() => { const b = new THREE.Group(), keep = [...wheelSet, ud.contact, G.beam?.target, G.kit.red, G.kit.pool]; [...car.children].forEach(o => { if (!keep.includes(o) && !o.isLight) b.add(o); }); car.add(b); if (G.cabin) b.add(G.cabin); G.mir?.attach(b); return b; })();
  ud.body.rotation.set(C.pit, 0, C.rol); ud.body.position.y = C.hv - Math.abs(C.pit) * .1;
  G.heat = clamp((G.heat || 0) + (v.brakeOn * Math.max(0, v.vx) * .011 - (G.heat || 0) * (.16 + Math.max(0, v.vx) * .006)) * dt, 0, 1); if (ud.disc) { ud.disc.emissive.setRGB(1, .12, .015); ud.disc.emissiveIntensity = G.heat ** 2 * 2.6; }
  ud.roof?.step(dt); ud.driver?.update(v, v.hands, dt, opt.trans === 'manual', G.hitV || 0, ud.roof?.air || 0);
  ud.wheels.forEach(w => { w.spin.rotation.x = G.rot; if (w.front) w.hub.rotation.y = clamp(v.steer, -.62, .62); });
  ud.tail.emissiveIntensity = damp(ud.tail.emissiveIntensity, (G.lights ? 1.3 : .25) + (v.brakeOn > .05 && v.vx > -.5 ? 3.5 : 0), 25, dt); ud.head.emissiveIntensity = G.lights ? 4 : .9; if (G.beam) G.beam.intensity = G.lights ? 1500 : 0; G.kit.update(camera, G.lights && G.W.night, G.W.night && v.brakeOn > .05 && v.vx > -.5);
}
function sight(t, dt) { // where this player looks from
  const v = G.v, c = v.spec, T = G.W.track, loc = G.loc, rel = v.yaw - loc.yaw, y = loc.y + T.crown(loc.lat), rough = G.env?.rough || 0, car = G.car, ud = car.userData, px = car.position.x, pz = car.position.z;
  const V = Math.hypot(v.vx, v.vy), sp = Math.max(0, v.vx), sn = Math.min(1, V / 80), ang = Math.atan2(v.vy, v.vx), ss = THREE.MathUtils.smoothstep, vy = v.yaw + clamp(ang, -1.1, 1.1) * .6 * ss(V, 2, 7) * (1 - ss(Math.abs(ang), 1.9, 3)); let d = vy - C.yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d)); C.yaw += d * (1 - Math.exp(-dt * (5 + sp * .06)));   // in a slide the view stays between the nose and the way the car is going
  G.kick = damp(G.kick || 0, 0, 9, dt); G.shake = damp(G.shake || 0, 0, 4.5, dt); const S = (G.shake || 0) * .20 + rough * sn * .045 + Math.max(0, sn - .4) * .012, ct = t * 38; C.push = damp(C.push, 0, 5, dt); let rq = 0; const R = () => (Math.sin(ct * (1 + rq * .37) + rq * 2.1) * .6 + Math.sin(ct * 2.3 + (rq++) * 4.7) * .4) * S, m = opt.cam;
  if (m < 2) { C.dist = damp(C.dist || 0, clamp(v.accX * .05, -.55, .5), 3, dt); const D = (m ? 7.8 : 5.5) + (c.Len - 4.5) * .7 + C.dist + sn * .35, hgt = (m ? 2.35 : 1.42) + (c.H - 1.3) * .8; const sY = Math.sin(C.yaw), cY = Math.cos(C.yaw), g = Math.max(T.at(loc.s - D * Math.cos(rel), tmp).y, y - D * .25); cp.set(px - sY * D + R(), g + hgt + R(), pz - cY * D + R()); look.set(px + sY * 5, y + .92 + (c.H - 1.3) * .5 + C.slope * 5 * .6, pz + cY * 5); G.cabin?.userData.show(false); }
  else if (m === 2 && G.cabin) { const e = G.cabin.userData; e.show(true); e.update(v, v.hands, $('#map'), dt, { name: G.W.T.name, lap: fmt(G.lapT || 0), best: G.best && fmt(G.best) }); car.updateMatrixWorld(); C.hx = damp(C.hx || 0, clamp(v.accY * .0035, -.035, .035), 6, dt); C.hz = damp(C.hz || 0, clamp(-v.accX * .003, -.03, .035), 6, dt); C.look = damp(C.look || 0, clamp(v.steer * .55, -.22, .22), 4, dt); C.sky = (ud.roof?.air || 0) * (c.seat?.[2] || 0); cp.copy(e.eye); const lift = c.seat?.[3] ? ud.roof?.air || 0 : 0; cp.x -= C.hx - R() * .12; cp.y += R() * .12 + lift * (c.seat?.[3] || 0); cp.z += C.hz + lift * (c.seat?.[4] || 0); look.set(Math.sin(C.look) * 10, -1.2 + C.sky, Math.cos(C.look) * 10).add(cp); ud.body.localToWorld(cp); ud.body.localToWorld(look); }
  else { G.cabin?.userData.show(false); const z = m === 3 ? c.wb * .30 : c.Len / 2 + .02, h = m === 3 ? c.H * .99 : .62, s2 = Math.sin(v.yaw), c2 = Math.cos(v.yaw); cp.set(px + s2 * z + R() * .5, C.y + h + C.slope * z + R() * .5, pz + c2 * z + R() * .5); look.set(px + s2 * 30, C.y + h + C.slope * 30 - (m === 3 ? 1.6 : .4) - C.pit * 18, pz + c2 * 30); }
  G.camInit = true; camera.position.copy(cp); camera.lookAt(look); C.lean = damp(C.lean, clamp(v.accY * .0022, -.03, .03), 3, dt); camera.rotateZ(m === 2 ? -C.rol * .8 : m >= 2 ? -C.rol * .5 : C.lean - C.push * C.side * .05 * Math.cos(t * 21)); C.fov = damp(C.fov, (m ? 62 : 56) + (PL.length === 2 ? 6 : 0) + (m === 2 ? (C.sky || 0) * 4 : 0) + sn * (m === 2 ? 8 : 21) - (G.kick || 0) * 2 - C.push * 9, 4, dt); if (Math.abs(camera.fov - C.fov) > .01) { camera.fov = C.fov; camera.near = opt.cam === 2 ? .16 : .25; camera.updateProjectionMatrix(); }
  if (G.shot) G.shot(camera, px, y, pz, v.yaw);
  C.sp = sp; G.hitV = damp(G.hitV || 0, 0, 6, dt);
  renderer.toneMappingExposure = damp(renderer.toneMappingExposure, G.W.tod.exposure * (m === 2 ? (G.W.night ? 1.08 : 1.22 - .17 * (ud.roof?.air || 0)) : 1), 3, dt);   // from the seat the eye opens up a little for the darker cabin
}
function listen() { const r = G.car.userData.roof; snd.inside = opt.cam === 2; snd.air = r ? r.air : 0; snd.motor(r ? r.speed : 0); }   // what the driver hears of the outside, and the roof's motors
function finish() { // speed blur, sun rays and the darkening after a hit
  const sp = C.sp, m = opt.cam, t = G.t || 0; if (finalPass) { finalPass.uniforms.blur.value = clamp((sp - 12) / 75, 0, 1) * (m === 2 ? .025 : m >= 2 ? .05 : .065); finalPass.uniforms.time.value = t % 7; sunOnScreen(finalPass.uniforms); finalPass.uniforms.hit.value = G.hitV || 0; }
}

/* ---------- HUD ---------- */
let mapBg, mapF;
function mapBase() { const T = G.W.track, c = mapBg = document.createElement('canvas'); c.width = c.height = 380; const x = c.getContext('2d'); let a = 1e9, b = -1e9, p = 1e9, q = -1e9; for (let i = 0; i < T.n; i++) { a = Math.min(a, T.px[i]); b = Math.max(b, T.px[i]); p = Math.min(p, T.pz[i]); q = Math.max(q, T.pz[i]); } const k = 330 / Math.max(b - a, q - p); mapF = (X, Z) => [190 - (X - (a + b) / 2) * k, 190 - (Z - (p + q) / 2) * k]; const path = () => { x.beginPath(); for (let i = 0; i <= T.n; i += 4) { const r = mapF(T.px[i % T.n], T.pz[i % T.n]); i ? x.lineTo(...r) : x.moveTo(...r); } x.closePath(); x.stroke(); }; x.lineJoin = 'round'; x.strokeStyle = 'rgba(8,11,16,.55)'; x.lineWidth = 15; path(); x.strokeStyle = '#fff'; x.lineWidth = 7; path(); const [sx, sz] = mapF(T.px[0], T.pz[0]); x.fillStyle = '#e8318a'; x.fillRect(sx - 7, sz - 7, 14, 14); }
const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`, GN = g => g < 0 ? 'R' : g === 0 ? 'N' : g;
function hud(dt) {
  if ((G.hudT = (G.hudT || 0) - dt) > 0) return; G.hudT = PL.length ? 1 / 20 : 1 / 32; const v = G.v, x = $('#tach').getContext('2d'), cx = 250, cy = 250, r = 205, A = Math.PI * .75, B = Math.PI * 2.25, f = clamp(v.rpm / v.redline, 0, 1.03), mx = v.redline / 1000;
  x.clearRect(0, 0, 500, 500); x.beginPath(); x.arc(cx, cy, 238, 0, 7); x.fillStyle = 'rgba(10,13,19,.50)'; x.fill(); x.lineCap = 'butt'; const arc = (a, b, c, w) => { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.arc(cx, cy, r, mix(A, B, a), mix(A, B, b)); x.stroke(); }; arc(0, 1, 'rgba(255,255,255,.18)', 18); arc(.91, 1, '#d22', 18); arc(0, f, f > .91 ? '#ff3b30' : '#fff', 18);
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#e4e8ee'; x.font = '600 25px BC'; if (!v.ev) for (let i = 0; i <= mx; i++) { const a = mix(A, B, i / mx); x.fillText(i, cx + Math.cos(a) * 170, cy + Math.sin(a) * 170); }
  x.fillStyle = f > .93 && opt.trans !== 'auto' && v.gear < v.n ? '#ff3b30' : '#fff'; x.font = 'italic 700 150px BC'; x.fillText(Math.round(v.kmh), cx, 238); x.font = '600 28px BC'; x.fillStyle = '#c9d0d9'; x.fillText('km/h', cx, 318); x.font = 'italic 700 92px BC'; x.fillStyle = v.stalled ? '#ff8a1e' : '#fff'; x.fillText(v.stalled ? 'STALL' : v.ev && v.gear > 0 ? 'D' : GN(v.gear), cx, 408);
  if (G.park || G.pull === 1) { x.strokeStyle = x.fillStyle = '#ff3b30'; x.lineWidth = 4; x.beginPath(); x.arc(cx, 139, 16, 0, 7); x.stroke(); for (const s of [0, Math.PI]) { x.beginPath(); x.arc(cx, 139, 25, s - .8, s + .8); x.stroke(); } x.font = '700 25px BC'; x.fillText('P', cx, 140.5); }   // handbrake lamp
  const bar = (y, k, c) => { x.fillStyle = 'rgba(255,255,255,.16)'; x.fillRect(y, 452, 70, 9); x.fillStyle = c; x.fillRect(y, 452, 70 * k, 9); }; bar(135, G.inp.clutch, '#5aa7ff'); bar(215, G.inp.brake, '#ff5a36'); bar(295, G.inp.gas, '#4fd08a');
  const m = $('#map').getContext('2d'); m.clearRect(0, 0, 380, 380); m.drawImage(mapBg, 0, 0); const dot = (X, Z, c, s) => { const [a, b] = mapF(X, Z); m.beginPath(); m.arc(a, b, s, 0, 7); m.fillStyle = c; m.fill(); m.lineWidth = 3; m.strokeStyle = '#10141b'; m.stroke(); }; (G.rivals || []).forEach(c => c.x != null && !c.gone && dot(c.x, c.z, c.tint || '#ff8a1e', G.mp ? 10 : 8)); for (const p of mates()) dot(p.c.x, p.c.z, TINT[p.i], 10); dot(v.x, v.z, TINT[me?.i || 0], 12);
  if (G.race) { $('#pos').innerHTML = `${place_()}<small> / ${G.rivals.filter(r => !r.gone || r.fin != null).length + 1 + mates().length}</small>`; $('#lap').textContent = `Lap ${clamp(G.lap + 1, 1, G.race)} of ${G.race}`; } $('#time').textContent = fmt(G.lapT); $('#best').textContent = G.best ? `Best ${fmt(G.best)}` : '';
}
const place_ = () => 1 + [...(G.rivals || []), ...mates().map(p => ({ fin: p.g.fin, prog: p.g.total }))].filter(r => !r.gone || r.fin != null).filter(r => (r.fin ?? 1e9) < (G.fin ?? 1e9) || (r.fin == null && G.fin == null && r.prog > G.total)).length;
function push(force, dt = 0) {
  G.pushT = (G.pushT || 0) - dt; if (!force && G.pushT > 0) return; G.pushT = .07;
  if (G.state !== 'drive') { const l = crew(); ready().forEach(ph => { const i = l.findIndex(q => q.ph === ph), o = i < 0 ? opt : l[i].o; tell({ t: 's', menu: G.state === 'menu', trans: o.trans, car: CARS.find(c => c.id === o.car)?.name, track: trackById(opt.track).name, pl: i + 1, n: l.length, tint: TINT[Math.max(0, i)], vib: 0, roof: opens(CARS.find(c => c.id === o.car)?.model) ? (o.roof ? 1 : 0) : -1, note: i < 0 ? 'Online, each screen drives one car' : '' }, ph); }); return; }
  if (force && PL.length && !force.one) return each(() => push({ one: 1 })); if (force && !PL.length) ready().forEach(ph => ph !== phone && tell({ t: 's', menu: false, vib: 0, pl: 0, n: 1, note: G.mp ? 'Online, each screen drives one car' : 'The others are driving. You join the next drive.' }, ph));
  const menuOn = G.state !== 'drive' || G.paused || G.away, v = G.v, c = CARS.find(c => c.id === opt.car), o = { t: 's', menu: G.state === 'menu', trans: opt.trans, mir: opt.mir === 0 ? 0 : 1, pk: G.park ? 1 : G.pull === 1 ? 2 : 0, roof: G.car?.userData.roof ? G.car.userData.roof.to : -1, car: c?.name, track: trackById(opt.track).name, pl: (me?.i || 0) + 1, n: PL.length || 1, tint: TINT[me?.i || 0], note: '' }; if (v) { const x = v.rpm / v.redline, rough = G.env?.rough || 0; Object.assign(o, { v: Math.round(v.kmh), r: +x.toFixed(2), g: v.gear, st: v.stalled, vib: menuOn ? 0 : +clamp((v.stalled ? 0 : v.load * (.16 + .55 * (v.ev ? Math.min(1, v.kmh / 90) : x)) + (v.ev ? 0 : .03)) + v.skid * .35 + rough * Math.min(1, v.kmh / 40) * .7 + Math.max(0, v.kmh - 150) / 900, 0, 1).toFixed(2) }); } tell(o); }

/* ---------- laps ---------- */
function progress(dt) {
  const L = W_len(); let d = (G.loc.s - G.prog) % L; if (d > L / 2) d -= L; if (d < -L / 2) d += L; G.prog += d; G.total += 0; G.total = G.prog; G.lapT += dt; G.race && !G.mp && G.rivals.forEach(r => { if (r.fin == null && r.prog >= L * G.race) r.fin = G.t; });
  const lap = Math.floor(G.prog / L); if (lap > (G.lapMax ?? -1)) { const first = G.lapMax == null && G.prog < L * .5; G.lapMax = lap; if (!first && lap > 0) { const t = G.lapT; if (!G.best || t < G.best) { G.best = t; store.set('best.' + G.W.T.id, t); say(`Best lap  ${fmt(t)}`, 2600); } else say(`Lap ${fmt(t)}`, 2200); snd.beep(1); } G.lapT = 0; G.lap = Math.max(0, lap);
    if (PL.length && G.race && lap >= G.race && G.fin == null) { G.fin = G.t; G.over = true; say(`Finished ${place_()}${['', 'st', 'nd', 'rd'][place_()] || 'th'}`, 5000); if (PL.every(p => val(p, 'over'))) { G.done = true; teamResults(); setTimeout(() => pause(true), 1800); } return; }
    if (G.race && lap >= G.race && G.fin == null) { G.fin = G.t; G.over = true; if (G.mp) { G.fin = (net.now - G.startAt) / 1000; net.send({ t: 'fin', time: G.fin }); } results(); setTimeout(() => pause(true), 1800); } }
}

function results() { const L = W_len(), p = place_(); G.overTitle = p === 1 ? 'You won' : `You finished ${p}${['', 'st', 'nd', 'rd'][p] || 'th'}`; const rows = [{ n: 'You', f: G.fin, me: 1 }, ...G.rivals.filter(r => !r.gone || r.fin != null).map(r => ({ n: r.name, c: r.spec.name, f: r.fin ?? (G.mp ? 1e6 - r.prog : G.t + (L * G.race - r.prog) / 45), run: G.mp && r.fin == null }))].sort((a, b) => a.f - b.f); $('#ob').innerHTML = '<table>' + rows.map((r, i) => `<tr style="${r.me ? 'color:#ff8a1e' : ''}"><td>${i + 1}</td><td></td><td>${r.c || G.v.spec.name}</td><td>${r.run ? 'still racing' : fmt(r.f)}</td></tr>`).join('') + '</table>'; $('#ob').querySelectorAll('tr').forEach((t, i) => t.children[1].textContent = rows[i].n); $('#ot').textContent = G.overTitle; }

/* ---------- friends online ---------- */
let netMsg = '', firstSet = false;
const net = new Net((t, m) => {
  if (t === 'launch') { G.startAt = 0; if (net.room) { net.room.phase = 'run'; net.room.set = m.set; net.room.players.forEach(p => { p.in = p.on; p.ready = false; }); } if (G.state === 'menu') go(); else { sessionStorage.mpGo = 1; snd.mute(true); location.href = location.pathname; } }
  else if (t === 'start') { G.startAt = m.at; }
  else if (t === 'room') { if (G.state === 'menu') { if (firstSet && net.host) { firstSet = false; tellRoom(); } lobby(); if (sessionStorage.mpGo && net.room.phase === 'run') { delete sessionStorage.mpGo; go(); } } else if (G.mp) crowd(); }
  else if (t === 'w') { const now = net.now; for (const c of G.rivals || []) { const s = c.net && net.cars.get(c.id); if (s) c.net.put(s, Math.min(150, net.ping / 2)); } }
  else if (t === 'fin') { const c = (G.rivals || []).find(c => c.id === m.id); if (c && c.fin == null) { c.fin = m.time; say(`${c.name} finished`, 1800); if (G.over) results(); } }
  else if (t === 'gone' || t === 'bye') { net.cars.delete(m.id); const c = (G.rivals || []).find(c => c.id === m.id); if (c && !c.gone) { c.gone = true; c.g.visible = false; c.tag.visible = false; c.ghost = true; say(`${c.name} left`, 1500); if (G.over) results(); } }
  else if (t === 'state' || t === 'end') { netMsg = t === 'end' ? m : { wait: 'Connecting...', wake: 'Waking up the online server. This can take a minute.', again: 'Connection lost. Trying again...' }[m]; if (G.state === 'menu') lobby(); else if (G.mp && netMsg) say(netMsg, 2500); }
});
// The person who runs the game can see who played, so a name is asked for once, before the first drive.
function needName(then) {
  if (store.get('name')) return then();
  const box = $('#who'), i = $('#whoName'); box.hidden = false; i.focus();
  $('#whoF').onsubmit = e => { e.preventDefault(); const n = i.value.trim().slice(0, 14); if (!n) { i.focus(); return; } store.set('name', n); $('#mpName').value = n; box.hidden = true; then(); };
  $('#whoNo').onclick = () => { box.hidden = true; }; box.onkeydown = e => { if (e.key === 'Escape') box.hidden = true; };
}
// Tells the server who started a drive, for the owner's private list of players: once per car and route every 20 minutes.
function played(T) {
  const name = store.get('name') || 'No name', c = CARS.find(c => c.id === opt.car); if (!c) return;
  const k = [name, c.id, T.id, opt.mode].join('|'); let s = {}; try { s = JSON.parse(sessionStorage.played || '{}'); } catch { }
  if (Date.now() - (s[k] || 0) < 20 * 60e3) return; s[k] = Date.now(); sessionStorage.played = JSON.stringify(s);
  fetch('/api/played', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, car: `${c.brand} ${c.name}`, route: T.name, mode: opt.mode, tod: opt.tod, online: !!G.mp }), keepalive: true }).catch(() => { });
}
const myName = () => (store.get('name') || '').slice(0, 14) || 'Driver ' + (store.get('num') || (store.set('num', 10 + Math.random() * 89 | 0), store.get('num'))), meNow = () => ({ name: myName(), car: opt.car, col: opt.color });
const tintOf = id => COLORS[(id - 1) % COLORS.length];
// Adds a car for every other player in this run, and drops nobody's twice.
function crowd() {
  if (!G.W || !net.room) return; for (const p of net.room.players) { if (p.id === net.id || !p.in) continue; let c = G.rivals.find(c => c.id === p.id); if (c) { if (c.gone && p.on) { c.gone = false; c.net = new Ghost(); } continue; }
    const s = CARS.find(x => x.id === p.car) || CARS[0]; if (s.model && !has(s.model, 1)) { Promise.all([fetchCar(s.model, 1), fetchMan(1)]).then(([f]) => { if (!f) s.model = null; crowd(); }); continue; } c = addCar(buildCar(s, s.colors[p.col] || s.colors[0], 1), { kind: 'player', id: p.id, name: p.name, spec: s, net: new Ghost(), prog: -50, tint: tintOf(p.id), ghost: true }); c.g.visible = false; c.tag = nameTag(p.name, c.tint); G.W.scene.add(c.tag); G.rivals.push(c); const l = net.cars.get(p.id); if (l) c.net.put(l, 0); if (G.state === 'drive' && !G.race) say(`${p.name} joined`, 1600); }
}
function nameTag(name, col) { const c = document.createElement('canvas'); c.width = 384; c.height = 96; const x = c.getContext('2d'); x.font = '700 50px BC'; const w = Math.min(350, x.measureText(name).width + 56); x.fillStyle = 'rgba(10,13,19,.72)'; x.beginPath(); x.roundRect(192 - w / 2, 8, w, 66, 12); x.fill(); x.fillStyle = col; x.fillRect(192 - w / 2 + 14, 24, 8, 34); x.beginPath(); x.moveTo(182, 74); x.lineTo(202, 74); x.lineTo(192, 88); x.fill(); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(name, 198, 43, 300); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false, toneMapped: false })); s.center.set(.5, 0); s.renderOrder = 9; s.visible = false; noMirror(s); return s; }
function gridSpot() { const ids = (net.room?.players || []).filter(p => p.in).map(p => p.id).sort((a, b) => a - b), i = Math.max(0, ids.indexOf(net.id)); G.slot = i; return G.race ? -8 - i * 7 : -18 - i * 9; }
function waiting() { const l = net.room?.players.filter(p => p.in) || []; $('#msg').textContent = `Waiting for players  ${l.filter(p => p.ready).length} / ${l.length}`; $('#msg').classList.add('on'); clearTimeout($('#msg').off); $('#msg').off = setTimeout(() => $('#msg').classList.remove('on'), 400); }
function stepPlayer(c, dt) {
  const T = G.W.track, n = c.net; if (c.gone || !n.has) { c.ghost = true; c.g.visible = c.tag.visible = false; return; }
  n.step(G.clock ?? net.now, dt); const L = c.loc = T.locate(n.x, n.z, c.loc ? c.loc.i : -1, c.loc || {}), ext = c.hw; const lim = L.lat > 0 ? T.limL : T.limR; if (Math.abs(L.lat) > lim - ext) { const o = Math.abs(L.lat) - lim + ext, k = Math.sign(L.lat); n.x -= k * L.tz * o; n.z += k * L.tx * o; L.lat = k * (lim - ext); }
  c.x = n.x; c.z = n.z; c.yaw = n.yaw; c.s = L.s; c.lat = L.lat; c.prog = n.prog; c.v = Math.hypot(n.vx, n.vz); c.vl = 0; c.dir = Math.cos(n.yaw - L.yaw) < 0 ? -1 : 1; const stale = n.age > 2.5, d = Math.hypot(c.x - G.v.x, c.z - G.v.z), fl = n.flags | 0; c.ghost = stale || !!(fl & 8) || (G.race && G.count > 0) || (c.ghost && d < 4.6);
  const rel = n.yaw - L.yaw, g = c.g, ud = g.userData; const y = L.y + T.crown(L.lat); g.position.set(c.x, y, c.z); const acc = clamp((c.v - (c.pv ?? c.v)) / Math.max(dt, .004), -12, 10); c.pv = c.v; c.pit = damp(c.pit || 0, -acc * .0035, 5, dt); c.rol = damp(c.rol || 0, clamp(n.r * c.v * .0045, -.06, .06), 6, dt); g.rotation.set(-Math.atan(L.slope) * Math.cos(rel) + c.pit, n.yaw, c.rol, 'YXZ');
  const vis = d < 900 && !stale; g.visible = vis; c.brk = !!(fl & 1); if (vis) { const f = n.vx * Math.sin(n.yaw) + n.vz * Math.cos(n.yaw); c.rot += f * dt / c.sp.tyre; ud.wheels.forEach(w => { w.spin.rotation.x = c.rot; if (w.front) w.hub.rotation.y = n.steer; }); if (d < 260) ud.sync?.(); }
  if (ud.roof) { ud.roof.set(fl & 16, !c.seen); c.seen = 1; ud.roof.step(dt); }
  const lit = !!(fl & 2); ud.tail.emissiveIntensity = (lit ? 1.1 : .25) + (c.brk ? 3 : 0); ud.head.emissiveIntensity = lit ? 3.4 : .7; if (vis) ud.kit?.update(camera, lit, c.brk);
  if (vis && (fl & 4) && d < 220 && (c.sm = (c.sm || 0) + dt) > .055) { c.sm = 0; const br = G.W.night ? .13 : .86, sn = Math.sin(n.yaw), cs = Math.cos(n.yaw), q = Math.random() < .5 ? -1 : 1; emit({ x: c.x - sn * c.sp.wb * .5 + cs * q * c.hw * .85, y: y + .12, z: c.z - cs * c.sp.wb * .5 - sn * q * c.hw * .85, vx: n.vx * .2 + rnd(1.5), vy: .5 + Math.random() * .8, vz: n.vz * .2 + rnd(1.5), c: [.8 * br, .81 * br, .84 * br], s: .3, gs: 1.9, a: .08, g: -.2, drag: 1.1, life: .8 + Math.random() * .8 }); }
  const cd = camera.position.distanceTo(g.position), t = c.tag; t.visible = vis && cd > 6 && cd < 650; if (t.visible) { const k = Math.max(1.5, cd * .105); t.scale.set(k, k / 4, 1); t.position.set(c.x, y + c.sp.H + .28, c.z); t.material.opacity = clamp((650 - cd) / 150, 0, 1) * clamp((cd - 6) / 3, 0, 1); }
}
let netT = 0; function report(dt) { // tell the others where this car is, about 16 times a second
  if (!G.mp || (netT -= dt) > 0) return; netT = .06; const v = G.v, [wx, wz] = worldVel(v), sh = v.b - v.s.L / 2; let y = v.yaw % (Math.PI * 2);
  const f = (v.brakeOn > .05 && v.vx > -.5 ? 1 : 0) | (G.lights ? 2 : 0) | (v.skid > .45 && v.kmh > 12 ? 4 : 0) | (document.hidden ? 8 : 0) | (G.car.userData.roof?.to ? 16 : 0);
  net.send({ t: 's', s: [v.x - Math.sin(v.yaw) * sh, v.z - Math.cos(v.yaw) * sh, y, wx, wz, v.r, clamp(v.steer, -.62, .62), G.prog ?? 0, f, v.rpm / (v.redline || 1)].map(n => +n.toFixed(3)) });
}
function lobby() { // the "Play with friends" box in the menu
  const on = !!net.room, R = net.room; $('#mpOff').hidden = on || net.want; $('#mpOn').hidden = !on; $('#mpMsg').hidden = !netMsg || net.live; $('#mpMsg').textContent = netMsg; $('#mpStop').hidden = on || !net.want; if (G.state === 'menu') crewUI();
  const guest = on && !net.host, busy = on && R.phase === 'run'; if (on) $('#go').textContent = net.host ? (busy ? 'NEW START' : 'START') : busy && R.set.mode === 'free' ? 'JOIN' : 'WAIT'; $('#go').disabled = on && guest && !(busy && R.set.mode === 'free');
  for (const k of ['mode', 'tod']) $('#' + k).disabled = guest; $('#tracks').classList.toggle('lock', guest); $('#traf').disabled = on;
  if (!on) { for (const k of ['mode', 'tod']) $('#' + k).value = opt[k]; return; }
  $('#mpCode').textContent = R.code; $('#mpHint').textContent = net.host ? 'You choose the route and press Start.' : busy && R.set.mode !== 'free' ? 'A race is running. You join the next one.' : busy ? 'They are driving now. Press Join.' : 'The host chooses the route and starts.';
  $('#mpList').replaceChildren(...R.players.map(p => { const li = document.createElement('li'), d = document.createElement('i'), n = document.createElement('b'), c = document.createElement('span'); d.style.background = p.id === net.id ? '#e8318a' : tintOf(p.id); n.textContent = p.name + (p.id === net.id ? ' (you)' : ''); c.textContent = (p.id === R.host ? 'Host, ' : '') + (!p.on ? 'away' : p.in && busy ? 'driving' : CARS.find(x => x.id === p.car)?.name || ''); li.append(d, n, c); return li; }));
  if (guest) { for (const k of ['mode', 'tod']) $('#' + k).value = R.set[k]; document.querySelectorAll('.tc').forEach(b => b.classList.toggle('sel', b.dataset.id === R.set.track)); }
}
const tellRoom = () => { if (!net.live) return; net.who = meNow(); net.send({ t: 'me', ...net.who }); if (net.host) net.send({ t: 'set', set: { track: opt.track, tod: opt.tod, mode: opt.mode } }); };
function lobbySetup() {
  $('#mpName').value = store.get('name') || ''; $('#mpName').placeholder = myName(); $('#mpName').onchange = () => { store.set('name', $('#mpName').value.trim()); tellRoom(); };
  $('#mpMake').onclick = () => needName(() => { netMsg = ''; net.code = ''; net.connect(meNow(), true); firstSet = true; lobby(); }); const join = () => needName(() => { const c = $('#mpIn').value.trim().toUpperCase().replace(/.*ROOM=/, '').replace(/[^A-Z0-9]/g, ''); if (c.length < 4) { netMsg = 'Type the 4-letter room code.'; return lobby(); } netMsg = ''; net.code = c; net.connect(meNow(), false); lobby(); }); $('#mpJoin').onclick = join; $('#mpIn').onkeydown = e => { if (e.key === 'Enter') join(); };
  $('#mpLeave').onclick = () => net.leave(); $('#mpStop').onclick = () => { netMsg = ''; net.leave(); }; $('#mpCopy').onclick = async () => { const u = invite(net.code); try { await navigator.clipboard.writeText(u); $('#mpCopy').textContent = 'Link copied'; } catch { prompt('Copy this link', u); } setTimeout(() => $('#mpCopy').textContent = 'Copy invite link', 2000); };
  const c = QUERY.get('room'); if (c) { net.code = c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); history.replaceState(0, '', location.pathname); net.connect(meNow(), !!sessionStorage.mpBack); } else if (net.code) net.connect(meNow(), true); lobby();
}

/* ---------- mirrors and reflections ---------- */
const sv = new THREE.Vector3(); function sunOnScreen(U) { // where the sun is in the picture, for rays and lens glints
  const W = G.W; U.px.value.set(1 / Math.max(1, renderer.domElement.width), 1 / Math.max(1, renderer.domElement.height)); if (W.night || Q.lite || !W.sky.sun || W.tod.sunI < 2) { U.sun.value.z = 0; return; }
  sv.copy(W.sky.sun).multiplyScalar(500).add(camera.position).project(camera); const e = Math.max(Math.abs(sv.x), Math.abs(sv.y)); U.sun.value.set(sv.x * .5 + .5, sv.y * .5 + .5, sv.z < 1 ? clamp((1.25 - e) * 4, 0, 1) : 0, camera.aspect);
}
function rig(W, T, c) { // the cabin, the mirrors, and paint that reflects the surroundings
  const own = !!G.car.userData.sw, right = T.side === 'left' && !own, col = c.colors[opt.color] || c.colors[0];   // a model with its own interior keeps its wheel where it was built G.mir = G.cabin = G.shine = null; if (!G.car.userData.P) return;
  G.cabin = own ? buildOwn(G.car, c) : buildCabin(G.car, c, right, col); G.cabin.userData.night(W.night); G.mir = new Mirrors(renderer, W.scene, G.car, c, right, Q.lite ? .5 : Q.ao ? 1 : .7); G.cabin.userData.mirror(G.mir.mid.texture); G.cabin.userData.centre(opt.mir !== 0);
  if (Q.shine && !PL.length) G.shine = new Shine(renderer, W.scene, Q.shine);
}
function mirrorUI() { const on = opt.mir !== 0; $('#mir').value = on ? 1 : 0; $('#mirb').textContent = on ? 'Back mirror: on' : 'Back mirror: off'; if (PL.length) each(() => G.cabin?.userData.centre(on)); else G.cabin?.userData.centre(on); }
const mirrorShown = () => G.mir && (opt.cam === 2 || opt.mir !== 0);
// Extra views are shared out over the frames, one at most per frame, so none of them costs much.
function extras() {
  const W = G.W, street = W.mirror && mirrorOn, rear = mirrorShown(), n = frameNo, far = W.T.city ? 170 : 300; W.rear = rear ? 75 : 0; const sh = G.shine && rung < 3;
  const turn = street ? (rear ? (sh ? 'SMSP' : 'SM') : sh ? 'SP' : 'S-') : rear ? (sh ? 'MPM-' : 'M-') : sh ? 'P-' : '-', k = turn[n % turn.length];
  if (k === 'S') W.mirror.render(camera); else if (k === 'M') { const tags = (G.rivals || []).map(r => r.tag).filter(Boolean); G.mir.render(opt.cam === 2, [G.cabin, G.kit.pool, G.kit.red, ...G.kit.heads, ...G.kit.tails, ...tags], far); } else if (k === 'P') G.shine.side(G.car, shell(G.car), G.loc.y + W.track.crown(G.loc.lat));
}
// Runs once behind the loading screen.
const shell = car => car.children.filter(o => !o.isLight);   // hides the car but leaves its lamps on: a change in the number of lights makes every material on the road start over
function firstShine() { if (!G.shine) return; const W = G.W, ms = new Set(); G.shine.all(G.car, shell(G.car), G.loc.y); (G.car.userData.body || G.car).traverse(o => { if (o.isMesh && o.material.isMeshPhysicalMaterial) ms.add(o.material); }); G.shine.use(ms, W.night ? 1.5 : 1.1, W.T.city ? 11 : 15); }

/* ---------- main loop ---------- */
let last = performance.now(), slow = 0, fast = 0, avg = 16, settle = 0;
function loop(now) {
  requestAnimationFrame(loop); tick(now);
}
// Keeps the picture at the screen's own rate (up to 120 a second) by easing detail down a ladder, and back up when there is room.
const LADDER = [[1, 1], [.9, 1], [.8, 1], [.8, 0], [.7, 0], [.6, 0], [.52, 0], [.45, 0]]; let rung = 0, ceiling = 0, hz = 60, frameNo = 0, mirrorOn = true, calm = 0, tryAt = null; const gaps = [];
function rate(raw) { if (raw > 3 && raw < 40) { gaps.push(raw); if (gaps.length > 90) { gaps.sort((a, b) => a - b); const f = 1000 / gaps[45]; hz = Math.max(hz, [60, 75, 90, 100, 120, 144, 165, 180, 240].reduce((a, b) => Math.abs(b - f) < Math.abs(a - f) ? b : a)); gaps.length = 0; } } }
function setRung(i) { rung = clamp(i, 0, LADDER.length - 1); const [p, ao] = LADDER[rung]; if (aoPass) aoPass.enabled = !!ao; if (p !== pxScale) { pxScale = p; resize(); } finalPass?.uniforms.sharp.value.set(.45 + (1 - p) * 2.2, .05 + (1 - p) * .15); }   // a softer picture is sharpened harder, so the step down is hard to see
function govern(raw, dt) {
  if (raw > 200 || document.hidden) return; rate(raw); avg = mix(avg, raw, .05); if (G.t < 1.5 || QUERY.has('fixed')) return; settle -= dt; if (settle > 0) return;
  const goal = 1000 / Math.min(hz, WEAK || PL.length ? 120 : 60), low = PL.length ? 5 : WEAK ? 4 : 2;   // one player on a real graphics card keeps the shading and most of the sharpness, and only gives any up below about 50 frames a second
  if (tryAt) { const t = tryAt; tryAt = null; if (!WEAK && avg > t.avg * .97 && t.from < rung) { setRung(t.from); ceiling = G.t + 30; settle = 25; return; } }   // a softer picture did not help, so give the sharpness back
  if (avg > goal * 1.16 && rung < low) { tryAt = { from: rung, avg }; ceiling = G.t + 25; setRung(rung + (avg > goal * 1.6 ? 2 : 1)); settle = 1.1; calm = 0; }
  else if (avg < goal * 1.05 && rung > 0) { if ((calm += dt) > 5 && G.t > ceiling) { setRung(rung - 1); settle = 2; calm = 0; } } else calm = 0;
}
// One driver's controls, car, collisions and progress. The countdown runs once, for the first driver.
function drive(dt, first) {
  const inp = G.inp = readInput(dt), v = G.v, T = G.W.track;
    if (G.count > 0) { const a = Math.ceil(G.count - .99); if (G.mp) G.count = G.startAt ? Math.max(.5, (G.startAt - net.now) / 1000 + .99) : 99; else if (first) G.count -= dt; const b = Math.ceil(G.count - .99); $('#count').textContent = b > 0 && b < 5 ? b : ''; if (G.mp && !G.startAt) waiting(); if (first && b < 5 && (a !== b || G.t < dt * 2)) snd.beep(b <= 0); if (G.count <= .99) { G.count = 0; each(() => { $('#count').textContent = ''; say('GO', 900); }); } inp.brake = 1; inp.arcade = 0; if (opt.trans !== 'manual') { v.rpm = mix(v.rpm, v.idle + (v.redline * .7 - v.idle) * inp.gas, .1); } const g = inp.gas; inp.gas = 0; inp.hand = 1; v.step(dt, inp, { grip: 1, slope: 0, rough: 0 }, () => { }); if (!v.ev && opt.trans !== 'manual') v.rpm = Math.max(v.rpm, mix(v.idle, v.redline * .8, g)); v.vx = v.vy = 0; }
    else { if (G.over) { inp.gas = 0; inp.brake = .5; inp.arcade = 0; } const off = Math.abs(G.loc.lat) > T.halfW + .25 && !G.W.T.city, wet = G.W.env.grip; if (G.W.T.speed && inp.gas < .05 && inp.brake < .05 && Math.abs(v.kmh) < 9) inp.hand = 1;   // no creeping: a run starts from a standstill
      const env = G.env = { grip: off ? .66 : wet, rough: off ? .55 : 0, slope: G.loc.slope * Math.cos(v.yaw - G.loc.yaw) }; const pg = G.lastGas || 0, was = v.yaw; v.step(dt, inp, env, e => { if (e === 'shift' || e === 'down') { snd.shift(e === 'down'); if (e === 'shift' && inp.gas > .8 && v.rpm > v.redline * .6) flame(); tell({ t: 'e', k: 'shift' }); if (e === 'shift') G.kick = .6; } if (e === 'stall') { tell({ t: 'e', k: 'stall' }); say('Stalled: clutch in, then Engine (I)', 2600); } }); if (pg > .6 && inp.gas < .1 && v.rpm > v.redline * .62 && !v.ev) { const s = snd, who = me; s.pop(); flame(); setTimeout(() => { s.pop(); if (G.state === 'drive') as(who, flame); }, 110); } G.lastGas = inp.gas; T.locate(v.x, v.z, G.loc.i, G.loc); collide(dt); rolled(v, was, dt); progress(dt); stepScore(dt); if (G.W.T.speed) speedRun(dt, inp); }
}
function tick(now) {
  const raw = now - last; let dt = clamp(raw / 1000, .001, .05); if (G.slow > 0 && !G.paused) { G.slow -= dt; dt *= .38; } last = now; renderer.info.reset();
  if (G.state === 'menu' && show?.car) { show.car.userData.roof?.step(dt); show.car.userData.driver?.update(null, 0, dt, false, 0, show.car.userData.roof?.air || 0); if (!show.hold) show.yaw += dt * .16; const a = -.55 + show.yaw, wide = camera.aspect > 1.4; camera.position.set(Math.sin(a) * 6.9, 1.35, Math.cos(a) * 6.9); camera.fov = 40; camera.setViewOffset(innerWidth, innerHeight, wide ? innerWidth * .05 : 0, innerHeight * .12, innerWidth, innerHeight); camera.lookAt(0, .62, 0); show.sky.time(now / 1000); composer.render(); push(false, dt); rate(raw); return; }
  if (G.state !== 'drive') return; if (camera.view) camera.clearViewOffset();
  if (!G.paused) {
    if (G.mp) { const w = net.now, c = (G.clock ?? w) + raw; G.clock = Math.abs(w - c) > 250 ? w : c + (w - c) * .04; }
    if (PL.length) team(raw, dt); else {
    G.t += dt; drive(dt, true); const v = G.v;
    stepCars(dt); report(dt); stepFx(dt); listen(); snd.update(v, G.env || { rough: 0 }); around(); frameWorld(G.t, dt); hud(dt); push(false, dt);
    if (G.pad && v.load > .1 && (G.rumT = (G.rumT || 0) - dt) < 0) { G.rumT = .12; G.pad.vibrationActuator?.playEffect?.('dual-rumble', { duration: 140, weakMagnitude: v.load * .25 * (v.rpm / v.redline), strongMagnitude: (G.env?.rough || 0) * .5 }).catch(() => { }); }
    govern(raw, dt); }
    { const e = $('#fps'); if (!!opt.fps === e.hidden) e.hidden = !opt.fps; if (opt.fps && (G.fpsT = (G.fpsT || 0) - dt) < 0) { G.fpsT = .4; e.textContent = `${Math.round(1000 / avg)} fps`; } }
  }
  if (!G.skip && PL.length) teamDraw(); else if (!G.skip) { G.W.scene.updateMatrixWorld(); extras(); composer.render(); if (mirrorShown() && opt.cam !== 2) G.mir.overlay(innerWidth, innerHeight, renderer.getPixelRatio()); frameNo++; }
}
G.tick = tick; G.snd = snd; G.net = net; G.dbg = { renderer, camera, get composer() { return composer; }, cars: () => cars, get players() { return PL; }, phones, get phone() { return phone; }, get avg() { return avg; }, get px() { return pxScale; }, get hz() { return hz; }, opt, GPU, WEAK };
document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'drive' && !G.paused && !G.away && !G.bot) pause(true); });
addEventListener('pointerdown', () => { if (G.state === 'drive') each(() => snd.ok || snd.init(G.v.spec)); }); addEventListener('keydown', () => { if (G.state === 'drive') each(() => snd.ok || snd.init(G.v.spec)); });
link(); await document.fonts.load('700 20px BC').catch(() => { });
if (QUERY.has('go')) { const want = +(sessionStorage.gang || QUERY.get('players') || 0); for (let i = 0; i < 100 && want > 1 && crew().length < want; i++) await new Promise(r => setTimeout(r, 50)); phone = ready()[0] || none; pairUI(); await go(); if (QUERY.get('go') === '1') history.replaceState(0, '', location.pathname); } else menu();
requestAnimationFrame(loop);
