import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CARS, TRAFFIC, buildCar, buildTruck, buildRickshaw } from './cars.js';
import { TRACKS, TOD, trackById } from './tracks.js';
import { buildWorld } from './world.js';
import { Vehicle } from './physics.js';
import { Sound } from './audio.js';
import { makeSky } from './sky.js';
import { nightKit, headBeam } from './night.js';

const $ = s => document.querySelector(s), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, damp = (a, b, k, dt) => mix(a, b, 1 - Math.exp(-k * dt));
const QUERY = new URLSearchParams(location.search);
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('apex.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('apex.' + k, JSON.stringify(v)); } catch { } } };
const QUAL = {
  low: { cell: 8, shadow: 1024, shadowR: 42, treeNear: 12, grass: .3, grassD: 55, bush: 130, dist: .7, px: .75, msaa: 0, ao: 0 },
  medium: { cell: 6, shadow: 2048, shadowR: 58, treeNear: 18, grass: .65, grassD: 80, bush: 200, dist: 1, px: 1, msaa: 2, ao: 0, mirror: .33 },
  high: { cell: 5, shadow: 4096, shadowR: 78, treeNear: 30, grass: 1, grassD: 105, bush: 280, dist: 1, px: 1.25, msaa: 4, ao: 1, mirror: .5 },
  ultra: { cell: 4, shadow: 4096, shadowR: 95, treeNear: 55, grass: 1.6, grassD: 140, bush: 380, dist: 1.4, px: 1.5, msaa: 4, ao: 1, mirror: .75 },
};
const opt = { car: '911gts', color: 0, track: 'california', mode: 'free', tod: 'golden', trans: 'auto', traf: 16, qual: 'high', cam: 0, ...store.get('opt', {}) };
for (const k of ['car', 'track', 'mode', 'tod', 'trans', 'qual']) if (QUERY.get(k)) opt[k] = QUERY.get(k);
if (QUERY.has('traf')) opt.traf = +QUERY.get('traf');
const save = () => store.set('opt', opt);
let Q = QUAL[opt.qual] || QUAL.high;

/* ---------- renderer and post ---------- */
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: false, powerPreference: 'high-performance' }); } catch (e) { $('#err').hidden = false; $('#err').textContent = 'This browser could not start 3D graphics. Turn on hardware acceleration in its settings, or open the game in Chrome or Edge.'; throw e; }
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.info.autoReset = false;
const camera = new THREE.PerspectiveCamera(58, 1, .25, 9000);
let composer, finalPass, pxScale = 1;
const FINAL = { uniforms: { tDiffuse: { value: null }, blur: { value: 0 }, time: { value: 0 }, hit: { value: 0 }, sat: { value: 1.03 } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `varying vec2 u;uniform sampler2D tDiffuse;uniform float blur,time,hit,sat;
  float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+time)*43758.5453);}
  void main(){vec2 c=u-vec2(.5,.54);float r=length(c*vec2(1.25,1.));float car=smoothstep(.0,.30,length((u-vec2(.5,.36))*vec2(1.2,1.1))-.10);
    float a=blur*smoothstep(.12,.75,r)*car;vec3 s=vec3(0.);float j=h(gl_FragCoord.xy);
    if(a>.002){for(int i=0;i<10;i++){s+=texture2D(tDiffuse,u-c*a*(float(i)+j)/10.).rgb;}s/=10.;}else s=texture2D(tDiffuse,u).rgb;
    if(hit>.01){s.r=texture2D(tDiffuse,u+c*hit*.03).r;s.b=texture2D(tDiffuse,u-c*hit*.03).b;}
    float l=dot(s,vec3(.2126,.7152,.0722));s=mix(vec3(l),s,sat);s=mix(s,s*s*(3.-2.*s),.22);
    s*=1.-.30*smoothstep(.45,1.05,r);s+=(j-.5)*.014;gl_FragColor=vec4(s,1.);}` };
function setupPost(scene) {
  composer?.dispose(); const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.msaa });
  composer = new EffectComposer(renderer, rt); composer.addPass(new RenderPass(scene, camera));
  if (Q.ao) { const g = new GTAOPass(scene, camera, 4, 4); g.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 12 }); composer.addPass(g);
    // depth is too coarse for contact shading far away, so fade it out
    const gm = g.gtaoMaterial; gm.fragmentShader = gm.fragmentShader.replace('vec3 viewNormal = getViewNormal(vUv);', 'if(viewPos.z<-120.){discard;}vec3 viewNormal = getViewNormal(vUv);').replace('ao = pow(ao, scale);', 'ao = mix(pow(ao, scale), 1., smoothstep(50.,120.,-viewPos.z));');
    // glows, glass decals and cut-out leaves are not solid, so keep them out of the occlusion depth
    g._overrideVisibility = () => scene.traverse(o => { const m = o.material; if (o.visible && (o.isSprite || o.isLine || o.isPoints || m && !Array.isArray(m) && (m.transparent || m.depthWrite === false || m.alphaTest > 0 && o.isInstancedMesh))) { o.visible = false; g._visibilityCache.push(o); } }); }
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), .16, .45, 1.25)); composer.addPass(new OutputPass()); composer.addPass(finalPass = new ShaderPass(FINAL)); resize();
}
function resize() { const w = innerWidth, h = innerHeight, r = Math.min(devicePixelRatio, Q.px) * pxScale; renderer.setPixelRatio(r); renderer.setSize(w, h, false); composer?.setPixelRatio(r); composer?.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

/* ---------- phone link ---------- */
const room = store.get('room') || (() => { const c = Array.from(crypto.getRandomValues(new Uint8Array(5)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join(''); store.set('room', c); return c; })();
const phone = { on: false, s: 0, g: 0, b: 0, c: 0, seen: false }; let ws, pair = [], secure = true;
function link() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=game&room=${room}`);
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'i') { phone.s = clamp(+m.s || 0, -1, 1); phone.g = clamp(+m.g || 0, 0, 1); phone.b = clamp(+m.b || 0, 0, 1); phone.c = clamp(+m.c || 0, 0, 1); phone.seen = true; }
    else if (m.t === 'peer') { const was = phone.on; phone.on = m.on; Object.assign(phone, { s: 0, g: 0, b: 0, c: 0 }); pairUI(); if (was && !m.on && G.state === 'drive') { say('Phone disconnected', 2500); if (!G.over) pause(true); } }
    else if (m.t === 'mode') setTrans(m.trans); else if (m.t === 'gear') gear(m.g); else if (m.t === 'btn') button(m.k); };
  ws.onclose = e => { phone.on = false; pairUI(); if (e.code !== 4000) setTimeout(link, 1200); };
}
const tell = o => ws?.readyState === 1 && phone.on && ws.send(JSON.stringify(o));
function pairUI() { $('#pq').hidden = phone.on; $('#pt').textContent = phone.on ? 'Phone connected' : 'Scan to drive with your phone'; $('#pp').textContent = phone.on ? 'Tap Start on your phone, then press Drive.' : pair[0]?.online ? 'Any network works.' : 'Use the same Wi-Fi as this PC.'; $('#ctl').innerHTML = phone.on ? '' : 'Arrows or WASD drive &nbsp; Space handbrake &nbsp; Q/E shift &nbsp; C camera &nbsp; R reset &nbsp; Esc menu'; }
async function loadPair() { try { pair = await (await fetch('/api/pair?room=' + room)).json(); $('#net').innerHTML = pair.map((p, i) => `<option value="${i}"></option>`).join(''); [...$('#net').options].forEach((o, i) => o.textContent = pair[i].name); $('#net').hidden = pair.length < 2; $('#alt').hidden = $('#cert').hidden = !!pair[0]?.online; pairUI(); showQR(); } catch { $('#url').textContent = 'The game server is not responding. Start it again with Start Game.bat.'; } }
function showQR() { const p = pair[+$('#net').value || 0]; if (!p) { $('#url').textContent = 'No network found. Connect this PC to Wi-Fi, then reload.'; return; } $('#qr').innerHTML = secure ? p.qrSecure : p.qrPlain; $('#url').textContent = secure ? p.secure : p.plain; $('#alt').textContent = secure ? 'Page will not open?' : 'Back to tilt steering'; $('#cert').textContent = secure ? 'Your phone will warn about the connection once. Tap Advanced, then Proceed: the page is served by your own PC.' : 'Simple link: no warning, but touch steering only. Phones allow tilt only on the secure link.'; }
$('#alt').onclick = () => { secure = !secure; showQR(); }; $('#net').onchange = showQR;

/* ---------- input ---------- */
const keys = new Set(); let kSteer = 0, padPrev = [], horn = false;
addEventListener('keydown', e => { if (e.target.matches?.('select')) return; if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (e.repeat) return; keys.add(e.code); const k = { KeyE: 'up', KeyQ: 'down', KeyC: 'camera', KeyR: 'reset', KeyL: 'lights', KeyH: 'horn', KeyI: 'start', Escape: 'pause' }[e.code];
  if (G.state === 'menu') { if (e.code === 'ArrowRight') button('carNext'); if (e.code === 'ArrowLeft') button('carPrev'); if (e.code === 'Enter' && e.target === document.body) button('go'); return; }
  if (k) button(k); if (/^Digit[0-7]$/.test(e.code)) gear(+e.code[5]); if (e.code === 'KeyX') gear(-1); });
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'KeyH') button('hornOff'); }); addEventListener('blur', () => keys.clear());
function readInput(dt) {
  const K = (...c) => c.some(x => keys.has(x)) ? 1 : 0, o = { steer: 0, gas: K('ArrowUp', 'KeyW'), brake: K('ArrowDown', 'KeyS'), clutch: K('ShiftLeft', 'ShiftRight'), hand: K('Space'), tc: 1, arcade: 1 };
  const t = K('ArrowRight', 'KeyD') - K('ArrowLeft', 'KeyA'); kSteer += clamp(t - kSteer, -dt * (t ? 2.6 : 5), dt * (t ? 2.6 : 5)); o.steer = kSteer;
  if (phone.on) { if (Math.abs(phone.s) > Math.abs(o.steer)) o.steer = phone.s; o.gas = Math.max(o.gas, phone.g); o.brake = Math.max(o.brake, phone.b); o.clutch = Math.max(o.clutch, phone.c); }
  const pad = navigator.getGamepads?.().find(p => p?.connected && p.mapping === 'standard');
  if (pad) { const x = pad.axes[0]; if (Math.abs(x) > .08) o.steer = x; o.gas = Math.max(o.gas, pad.buttons[7].value); o.brake = Math.max(o.brake, pad.buttons[6].value); o.hand = Math.max(o.hand, pad.buttons[0].value); o.clutch = Math.max(o.clutch, pad.buttons[4].value); [[5, 'up'], [2, 'down'], [3, 'camera'], [9, 'pause'], [1, 'reset']].forEach(([i, k]) => { const d = pad.buttons[i].pressed; if (d && !padPrev[i]) button(k); padPrev[i] = d; }); G.pad = pad; }
  if (G.bot) bot(o); return o;
}
function bot(o) { const v = G.v, T = G.W.track, a = T.point(G.loc.s + 8 + v.vx * .55, -G.lane * .9 || 0, {}), want = Math.atan2(a.x - v.x, a.z - v.z); let d = want - v.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); o.steer = clamp(-d * 3.2, -1, 1); let lim = G.bot > 1 ? G.bot : 60; for (let q = 0; q < 130; q += 6) { const k = Math.abs(T.at(G.loc.s + q).k); lim = Math.min(lim, Math.sqrt(8 / Math.max(k, 1e-4) + 2 * 7 * q)); } o.gas = v.vx < lim ? 1 : 0; o.brake = v.vx > lim + 2 ? .7 : 0; o.hand = 0; }
function gear(g) { if (G.state !== 'drive' || !G.v) return; shiftFx(G.v.requestGear(clamp(+g || 0, -1, 7), G.inp?.clutch || 0)); }
function shiftFx(r) { if (r === 'shift') { snd.shift(); tell({ t: 'e', k: 'shift' }); G.kick = .5; } if (r === 'grind') { snd.grind(); tell({ t: 'e', k: 'grind' }); say('Use the clutch', 900); } }
function setTrans(t) { if (!['auto', 'seq', 'manual'].includes(t)) return; opt.trans = t; $('#trans').value = t; save(); G.v?.setTrans(t); push(true); }
function button(k) {
  if (G.state === 'menu') { const c = CARS.findIndex(c => c.id === opt.car), t = TRACKS.findIndex(c => c.id === opt.track), w = (i, n) => (i + n) % n; if (k === 'carNext') pickCar(CARS[w(c + 1, CARS.length)].id); if (k === 'carPrev') pickCar(CARS[w(c - 1, CARS.length)].id); if (k === 'trackNext') pickTrack(TRACKS[w(t + 1, TRACKS.length)].id); if (k === 'trackPrev') pickTrack(TRACKS[w(t - 1, TRACKS.length)].id); if (k === 'go') go(); push(true); return; }
  if (G.state !== 'drive') return;
  if (k === 'pause') return G.over ? quit() : pause(!G.paused);
  if (G.paused) return;
  if (k === 'up') shiftFx(G.v.shift(1)); if (k === 'down') shiftFx(G.v.shift(-1)); if (k === 'camera') { opt.cam = (opt.cam + 1) % 4; G.camInit = false; save(); } if (k === 'reset') respawn(); if (k === 'lights') G.lights = !G.lights;
  if (k === 'horn') snd.horn(true); if (k === 'hornOff') snd.horn(false); if (k === 'start' && G.v.ignition()) snd.starter();
}

/* ---------- menu ---------- */
const G = { state: 'boot', bot: +QUERY.get('bot') || 0 }, snd = new Sound(); window.G = G; let show;
const models = {};   // optional real models dropped into public/models
async function modelFor(c) { if (c.id in models) return models[c.id]; models[c.id] = null; try { G.have ||= await (await fetch('/api/models')).json(); if (G.have.includes(c.id)) models[c.id] = (await new GLTFLoader().loadAsync(`/models/${c.id}.glb`)).scene; } catch (e) { console.warn('model', c.id, e); } return models[c.id]; }
async function playerCar(c, col) { const g = buildCar(c, c.colors[col] || c.colors[0]), m = await modelFor(c); if (!m) return g; const o = m.clone(true), b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3()), k = c.Len / Math.max(s.z, s.x), w = new THREE.Group(); if (s.x > s.z) o.rotation.y = Math.PI / 2; o.scale.multiplyScalar(k); const b2 = new THREE.Box3().setFromObject(o), q = b2.getCenter(new THREE.Vector3()); o.position.sub(new THREE.Vector3(q.x, b2.min.y, q.z)); g.children.forEach(x => x.visible = x === g.userData.contact); o.traverse(x => { if (x.isMesh) x.castShadow = true; }); w.add(o); g.add(w); return g; }
function buildMenu() {
  const s = new THREE.Scene(), sky = makeSky({ sun: [-.62, .20, -.55], zenith: '#22406e', horizon: '#f0b892', sunColor: '#ffb070', clouds: .5, ground: '#2a2422' }); s.add(sky.dome); sky.dome.material.uniforms.gain.value = 1;
  const e = new THREE.Scene(); e.add(sky.env); const soft = (w, h, x, y, z, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); e.add(m); }; soft(14, 3, 6, 9, 7, 5); soft(3, 10, -11, 4, 4, 3);
  s.environment = new THREE.PMREMGenerator(renderer).fromScene(e, 0, .1, 6000).texture;
  const l = new THREE.DirectionalLight('#ffc596', 3.2); l.position.set(-9, 4.6, -7); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); Object.assign(l.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 }); l.shadow.normalBias = .03; const k = new THREE.DirectionalLight('#dfe9ff', 1.5); k.position.set(5, 6, 8); s.add(l, k);
  const f = new THREE.Mesh(new THREE.CircleGeometry(2500, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#3b3836', roughness: .42, metalness: .1 })); f.receiveShadow = true; s.add(f); s.fog = null;
  show = { s, sky, car: null, yaw: 0, drag: 0 };
  $('#tod').innerHTML = Object.entries(TOD).map(([k, [n]]) => `<option value="${k}">${n}</option>`).join('');
  $('#tracks').innerHTML = TRACKS.map(t => `<button class="tc" data-id="${t.id}" style="background-image:url(/img/${t.id}.jpg)"><div><b>${t.name}</b><span>${t.place}</span></div></button>`).join(''); $('#tracks').querySelectorAll('button').forEach(b => b.onclick = () => pickTrack(b.dataset.id));
  for (const k of ['mode', 'tod', 'trans', 'traf', 'qual']) { const el = $('#' + k); el.value = opt[k]; if (el.selectedIndex < 0) { el.selectedIndex = 0; opt[k] = el.value; } el.onchange = () => { opt[k] = k === 'traf' ? +el.value : el.value; Q = QUAL[opt.qual]; save(); if (k === 'qual') setupPost(show.s); el.blur(); push(true); }; }
  $('#prev').onclick = () => button('carPrev'); $('#next').onclick = () => button('carNext'); $('#go').onclick = () => go();
  $('#c').onpointerdown = () => show.hold = true; addEventListener('pointerup', () => show.hold = false); addEventListener('pointermove', e => { if (show.hold && G.state === 'menu') { show.yaw += e.movementX * .008; } });
}
let carReq = 0;
async function pickCar(id, col) {
  const c = CARS.find(c => c.id === id) || CARS[0]; if (c.id !== opt.car) opt.color = 0; opt.car = c.id; if (col != null) opt.color = col; save();
  $('#brand').textContent = c.brand; $('#cname').textContent = c.name; const t100 = accel(c); $('#stats').innerHTML = [[Math.round(c.power * 1.341), 'hp'], [c.top, 'km/h top'], [t100.toFixed(1) + 's', '0-100'], [c.mass, 'kg']].map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('');
  $('#cols').innerHTML = c.colors.map((k, i) => `<button style="background:${k}" class="${i === opt.color ? 'sel' : ''}" aria-label="Colour ${i + 1}"></button>`).join(''); $('#cols').querySelectorAll('button').forEach((b, i) => b.onclick = () => pickCar(c.id, i));
  const r = ++carReq, m = await playerCar(c, opt.color); if (r !== carReq) return; if (show.car) show.s.remove(show.car); show.car = m; show.s.add(m); m.userData.wheels.forEach(w => { if (w.front) w.hub.rotation.y = .38; });
}
const accCache = {}; function accel(c) { if (accCache[c.id]) return accCache[c.id]; const v = new Vehicle(c); let t = 0; while (v.kmh < 100 && t < 12) { v.step(1 / 60, { steer: 0, gas: 1, brake: 0, clutch: 0, hand: 0, tc: 1 }, { grip: 1, slope: 0, rough: 0 }, () => { }); t += 1 / 60; } return accCache[c.id] = t; }
function pickTrack(id) { opt.track = trackById(id).id; save(); document.querySelectorAll('.tc').forEach(b => b.classList.toggle('sel', b.dataset.id === opt.track)); }
function menu() { G.state = 'menu'; $('#menu').hidden = false; $('#load').hidden = true; buildMenu(); pickCar(opt.car, opt.color); pickTrack(opt.track); pairUI(); loadPair(); setupPost(show.s); renderer.toneMappingExposure = .95; push(true); }

/* ---------- drive ---------- */
async function go() {
  if (G.state !== 'menu' && G.state !== 'boot') return; G.state = 'loading'; G.race = opt.mode.startsWith('race') ? +opt.mode[4] : 0;
  const T = trackById(opt.track), c = CARS.find(c => c.id === opt.car) || CARS[0]; $('#menu').hidden = true; $('#load').hidden = false; $('#load').style.backgroundImage = `url(/img/${T.id}.jpg)`; $('#lt').textContent = T.name; $('#lp').textContent = T.blurb; push(true);
  if (navigator.userActivation?.hasBeenActive !== false) snd.init(c);
  await new Promise(r => setTimeout(r, 60));
  try {
    const W = G.W = await buildWorld(T, opt.tod, Q, renderer, (p, t) => { $('#bar i').style.width = p * 100 + '%'; $('#lp').textContent = t; });
    G.v = new Vehicle(c); G.v.setTrans(opt.trans); G.car = await playerCar(c, opt.color); W.scene.add(G.car); G.lane = (T.side === 'right' ? 1 : -1) * (T.city ? 2 : T.halfW / 2 - .2);   // own lane = -lane laterally
    G.lights = W.night; G.beam = W.night ? headBeam(G.car, c, Q.shadow > 1024) : null; G.kit = nightKit(G.car, c, true);
    makeFx(W.scene); spawnTraffic(); if (G.race) spawnRivals(); mapBase(); respawn(G.race ? -7 * 6 - 8 : -18);
    $('#bar i').style.width = '96%'; setupPost(W.scene); renderer.toneMappingExposure = W.tod.exposure; renderer.shadowMap.needsUpdate = true;
    frameWorld(0, 1 / 60); await renderer.compileAsync(W.scene, camera); composer.render();
  } catch (e) { console.error(e); $('#err').hidden = false; $('#err').textContent = 'The route could not be loaded. Reload the page and try Graphics: Low. (' + e.message + ')'; return; }
  G.t = 0; G.lapT = 0; G.lap = 0; G.total = 0; G.prog = G.loc.s > W_len() / 2 ? G.loc.s - W_len() : G.loc.s; G.best = store.get('best.' + T.id); G.count = G.race ? 3.99 : 0; G.state = 'drive'; G.paused = false; G.over = false; if (opt.trans === 'manual' && !G.v.ev) setTimeout(() => G.v.gear === 0 && say('Clutch in, then 1st gear', 4000), 3200); $('#load').hidden = true; $('#hud').hidden = false; setTimeout(() => $('#ctl').hidden = true, 12000); if (!G.race) say(T.name, 2600); push(true); last = performance.now();
}
const W_len = () => G.W.track.length;
function respawn(s = G.loc?.s ?? 0) { const p = G.W.track.point(s, -G.lane, {}); G.v.reset(p.x, p.z, p.yaw); G.loc = G.W.track.locate(p.x, p.z); G.camInit = false; G.combo = null; if (G.race && G.count > 0) { const q = G.W.track.point(s, G.lane); Object.assign(G.v, { x: q.x, z: q.z }); } }
const quit = () => { snd.mute(true); location.href = location.pathname; };
function pause(p) { G.paused = p; snd.mute(p); snd.horn(false); $('#over').hidden = !p; if (p) { $('#ot').textContent = G.over ? G.overTitle : 'Paused'; $('#resume').hidden = G.over; if (!G.over) $('#ob').innerHTML = ''; $(G.over ? '#restart' : '#resume').focus(); } last = performance.now(); push(true); }
$('#resume').onclick = () => pause(false); $('#quit').onclick = quit; $('#restart').onclick = () => { save(); location.href = location.pathname + '?go=1'; };
let msgT; function say(m, ms = 1500) { const e = $('#msg'); e.textContent = m; e.classList.add('on'); clearTimeout(msgT); msgT = setTimeout(() => e.classList.remove('on'), ms); }

/* ---------- other cars ---------- */
let cars = [];
const makeTraffic = k => k === 'truck' ? buildTruck() : k === 'india' ? buildTruck('india') : k === 'rick' ? buildRickshaw() : buildCar(TRAFFIC[k], TRAFFIC[k].colors[Math.random() * TRAFFIC[k].colors.length | 0], 1);
function addCar(g, o) { g.userData.tail.emissiveIntensity = G.W.night ? 1.2 : .25; g.userData.head.emissiveIntensity = G.W.night ? 3 : .6; G.W.scene.add(g); const sp = g.userData.spec; if (G.W.night) g.userData.kit = nightKit(g, sp); cars.push({ g, sp, v: 0, vl: 0, yo: 0, yr: 0, s: 0, lat: 0, dir: 1, rot: 0, hw: sp.W / 2, hl: sp.Len / 2, mass: sp.id === 'truck' ? 7500 : sp.mass || 1450, near: 99, ...o }); return cars.at(-1); }
const laneFor = dir => { const T = G.W.T, l = T.city ? (Math.random() < .5 ? 2 : 6) : T.halfW / 2 - .1; return -dir * (T.side === 'right' ? 1 : -1) * l; };
function spawnTraffic() { cars = []; const T = G.W.T, n = G.race ? Math.min(opt.traf, 6) : opt.traf; for (let i = 0; i < n; i++) { const k = T.traffic[i % T.traffic.length], slow = k === 'rick' ? .62 : /truck|india/.test(k) ? .8 : 1; const c = addCar(makeTraffic(k), { slow, kind: 'traffic' }); place(c, 70 + i / n * 560); } }
function place(c, ahead) { c.dir = Math.random() < .5 ? 1 : -1; const b = G.loc ? G.loc.s : 0; c.s = b + ahead; c.lat = c.home = laneFor(c.dir); c.cruise = (14 + Math.random() * 8) * c.slow; c.v = c.cruise; c.vl = c.yo = c.yr = 0; c.hurt = 0; c.near = 99; }
function spawnRivals() { const pool = CARS.filter(c => c.id !== opt.car), me = G.v.spec.power / G.v.spec.mass; pool.sort((a, b) => Math.abs(a.power / a.mass - me) - Math.abs(b.power / b.mass - me)); const N = ['Maya', 'Arjun', 'Luca', 'Keiko', 'Owen', 'Zara']; G.rivals = N.map((name, i) => { const s = pool[i], c = addCar(buildCar(s, s.colors[i % s.colors.length], 1), { kind: 'rival', name, skill: .80 + i * .028, spec: s }); c.s = -8 - i * 6; c.home = c.lat = (i % 2 ? -1 : 1) * Math.abs(G.lane); c.prog = c.s; return c; }); }
const tmp = {}, tmp2 = {};
function stepCars(dt) {
  const T = G.W.track, L = T.length, v = G.v, ps = G.prog ?? 0;
  const gap = (a, b) => { let d = (b - a) % L; if (d > L / 2) d -= L; if (d < -L / 2) d += L; return d; };
  for (const c of cars) {
    if (c.kind === 'traffic') { const d = gap(G.loc.s, c.s); if (Math.abs(d) > 640 || (c.hurt > 6 && Math.abs(d) > 120)) place(c, (Math.random() < .78 ? 1 : -1) * (430 + Math.random() * 190) * (v.vx < -1 ? -1 : 1)); }
    T.at(c.s + c.dir * 14, tmp); let want;
    if (c.kind === 'rival') {
      if (G.count > 0) want = 0; else { const P = c.spec; want = P.top / 3.6; const mu = P.grip * 9.2 * c.skill * c.skill * (G.W.env.grip); for (let q = 0; q < 170; q += 9) { const k = Math.abs(T.at(c.s + q, tmp2).k); want = Math.min(want, Math.sqrt(mu / Math.max(k, 2e-4) + 2 * 7.5 * q)); } const lead = c.prog - G.total; want *= clamp(1 - lead * .0007, .88, 1.10); c.home = clamp(-tmp.k * 260, -1, 1) * (T.halfW - 1.5) * -.75; }
    } else want = c.hurt > 0 ? (c.hurt < 4 ? 0 : c.cruise * .6) : Math.min(c.cruise, Math.sqrt(3.2 / Math.max(Math.abs(tmp.k), 1e-4)));
    // look for anything in the way
    let block = 1e9, bv = 0; const see = (s, lat, sv, hw, hl) => { const d = gap(c.s, s) * c.dir; if (d > 0 && d < 60 && Math.abs(lat - c.lat) < c.hw + hw + .35) { const q = d - c.hl - hl; if (q < block) { block = q; bv = sv; } } };
    for (const o of cars) if (o !== c) see(o.s, o.lat, o.v * o.dir * c.dir, o.hw, o.hl); see(G.loc.s, G.loc.lat, v.vx * Math.cos(v.yaw - G.loc.yaw) * c.dir, v.halfW, v.halfL);
    if (c.kind === 'rival' && block < 45 && c.v > bv + 1) c.dodge = (c.dodge || (c.lat > 0 ? -1 : 1)); else if (block > 55) c.dodge = 0;
    if (block < 50) { const safe = bv + Math.sqrt(Math.max(0, 2 * 6 * (block - 3))); want = Math.min(want, c.dodge ? Math.max(safe, c.v * .93) : Math.max(0, safe)); }
    const acc = c.kind === 'rival' ? Math.min(c.spec.grip * 7, c.spec.power * 800 / (c.spec.mass * Math.max(c.v, 5))) * (1 - .8 * (c.v / (c.spec.top / 3.6)) ** 2) : 2.4;
    c.v += clamp(want - c.v, -(c.kind === 'rival' ? 11 : 8) * dt, acc * dt); c.brk = want < c.v - .8;
    if (c.hurt > 0) c.hurt += dt; if (c.hurt > 9) c.hurt = 0;
    const home = c.dodge ? c.dodge * (T.halfW - 1.3) : c.home, lt = clamp((home - c.lat) * .9, -2.6, 2.6) * clamp(c.v / 8, 0, 1); c.vl += (lt - c.vl) * Math.min(1, dt * (c.hurt ? 1.2 : 3)); c.lat += c.vl * dt; const lm = (c.lat > 0 ? T.limL : T.limR) - c.hw - .1; if (Math.abs(c.lat) > lm) { c.lat = Math.sign(c.lat) * lm; c.vl *= -.3; c.v *= .97; }
    c.yr *= Math.exp(-dt * 2.2); c.yo += c.yr * dt; if (!c.hurt || c.hurt > 3) c.yo *= Math.exp(-dt * 2);
    T.at(c.s, tmp); const ds = c.v * c.dir * dt / Math.max(.6, 1 - tmp.k * c.lat); c.s += ds; if (c.kind === 'rival') c.prog += ds;
    T.point(c.s, c.lat, tmp); const yaw = tmp.yaw + (c.dir < 0 ? Math.PI : 0) + c.yo + Math.atan2(c.vl, Math.max(c.v, 6)) * c.dir; c.x = tmp.x; c.z = tmp.z; c.yaw = yaw;
    c.g.position.set(tmp.x, tmp.y + T.crown(c.lat), tmp.z); c.g.rotation.set(-Math.atan(tmp.slope) * Math.cos(yaw - tmp.yaw), yaw, 0, 'YXZ'); const vis = Math.abs(gap(G.loc.s, c.s)) < 520; c.g.visible = vis; if (vis) { c.rot += c.v * dt / c.sp.tyre; c.g.userData.wheels.forEach(w => w.spin.rotation.x = c.rot); }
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
function collide() {
  const v = G.v, T = G.W.track, me = { x: v.x, z: v.z, yaw: v.yaw, hl: v.halfL * .97, hw: v.halfW * .96 };
  for (const c of cars) { if (c.x == null) continue; const dx = c.x - v.x, dz = c.z - v.z; if (dx * dx + dz * dz > 90) { c.near = 99; continue; }
    const b = { x: c.x, z: c.z, yaw: c.yaw, hl: c.hl * .97, hw: c.hw * .96 }, o = overlap(me, b); if (!o) { if (!c.hurt) nearMiss(c); continue; }
    v.x += o.n[0] * o.d; v.z += o.n[1] * o.d; me.x = v.x; me.z = v.z; const [wx, wz] = worldVel(v), p = T.at(c.s, tmp), sd = c.dir, cx = p.tx * c.v * sd + p.tz * c.vl, cz = p.tz * c.v * sd - p.tx * c.vl, rn = (wx - cx) * o.n[0] + (wz - cz) * o.n[1];
    if (rn >= 0) continue; const m1 = v.s.mass, m2 = c.mass, J = -1.25 * rn / (1 / m1 + 1 / m2), jx = J * o.n[0], jz = J * o.n[1]; setVel(v, wx + jx / m1, wz + jz / m1);
    const rx = (c.x - v.x) * .5, rz = (c.z - v.z) * .5; v.r += clamp((rz * jx - rx * jz) / v.Iz * .55, -2.2, 2.2); c.yr += clamp(-(rz * jx - rx * jz) / (m2 * 3) * .5, -3, 3);
    const nx = cx - jx / m2, nz = cz - jz / m2; c.v = Math.max(0, (nx * p.tx + nz * p.tz) * sd); c.vl = nx * p.tz - nz * p.tx; if (c.kind === 'traffic' && -rn > 2) c.hurt = .01; crash(-rn / 15, v.x - o.n[0] * v.halfW, v.z - o.n[1] * v.halfW);
  }
  // barriers
  T.locate(v.x, v.z, G.loc.i, G.loc); const rel = v.yaw - G.loc.yaw, ext = Math.abs(Math.sin(rel)) * v.halfL + Math.abs(Math.cos(rel)) * v.halfW, side = G.loc.lat > 0 ? 1 : -1, lim = side > 0 ? T.limL : T.limR, over = Math.abs(G.loc.lat) + ext - lim;
  if (over > 0) { const nx = -side * G.loc.tz, nz = side * G.loc.tx; v.x += nx * over; v.z += nz * over; const [wx, wz] = worldVel(v), vn = wx * nx + wz * nz, al = wx * G.loc.tx + wz * G.loc.tz;
    if (vn < 0) { const p = -vn / 13, keep = 1 - Math.min(.45, -vn * .022), bn = -vn * .22; setVel(v, G.loc.tx * al * keep + nx * bn, G.loc.tz * al * keep + nz * bn); const align = Math.atan2(Math.sin(rel), Math.cos(rel)), tgt = Math.abs(align) > Math.PI / 2 ? Math.sign(align) * Math.PI : 0; v.r = v.r * .4 + clamp((tgt - align) * 3, -1.8, 1.8); if (-vn > .8) crash(p, v.x - nx * v.halfW, v.z - nz * v.halfW); else if (Math.abs(al) > 6) { v.vx *= .997; G.scr = (G.scr || 0) + 1; if (G.scr % 7 === 0) { snd.scrape(); spark(v.x - nx * v.halfW, v.z - nz * v.halfW, 3); tell({ t: 'e', k: 'hit', p: .12 }); } } } }
}
function crash(p, x, z) { p = clamp(p, .05, 1); if (G.t - (G.hitT || -9) < .16 && p < (G.hitP || 0) + .1) return; G.hitT = G.t; G.hitP = p; snd.hit(p); tell({ t: 'e', k: 'hit', p: +p.toFixed(2) }); G.shake = Math.max(G.shake || 0, p * 1.3); if (finalPass) finalPass.uniforms.hit.value = p; spark(x, z, 8 + p * 46); G.pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 120 + p * 400, strongMagnitude: p, weakMagnitude: p * .7 }).catch(() => { }); if (p > .16 && G.combo) { G.combo = null; $('#sn').textContent = 'Combo lost'; G.snT = 1.4; } }

/* ---------- skill score ---------- */
function score(name, pts, dt) { const c = G.combo ||= { p: 0, m: 1, n: new Set() }; c.p += pts; c.t = 2.2; c.last = name; if (!dt || !c.n.has(name)) { c.n.add(name); c.m = Math.min(8, c.m + .5); } }
function nearMiss(c) { const v = G.v, lon = (c.x - v.x) * Math.sin(v.yaw) + (c.z - v.z) * Math.cos(v.yaw), lat = Math.abs((c.x - v.x) * Math.cos(v.yaw) - (c.z - v.z) * Math.sin(v.yaw)) - c.hw - v.halfW; if (c.near > 0 && lon <= 0 && c.near < 90 && lat < 1.15 && Math.abs(v.vx - c.v * c.dir * Math.cos(c.yaw - v.yaw)) > 8) { score(lat < .45 ? 'Paint-scraper' : 'Near miss', lat < .45 ? 600 : 300); snd.burst('bandpass', 700, .8, .35, .35, 260); } c.near = lon; }
function stepScore(dt) { const v = G.v, b = Math.abs(Math.atan2(v.vy, Math.abs(v.vx))); if (v.vx > 12 && b > .16 && b < 1.3) score(b > .45 ? 'Big drift' : 'Drift', b * v.vx * 34 * dt, dt); if (v.kmh > 220) score('Flat out', 140 * dt, dt); const c = G.combo; if (c && (c.t -= dt) <= 0) { G.skill = (G.skill || 0) + Math.round(c.p * c.m); $('#sn').textContent = `+${Math.round(c.p * c.m).toLocaleString()}`; G.snT = 1.6; G.combo = null; } else if (c) { $('#sn').textContent = `${c.last}  ${Math.round(c.p).toLocaleString()} x${c.m}`; } else if ((G.snT = (G.snT || 0) - dt) < 0) $('#sn').textContent = ''; $('#sc').textContent = G.skill ? G.skill.toLocaleString() : ''; }

/* ---------- smoke, dust, sparks, skid marks ---------- */
let fx;
function makeFx(scene) {
  const N = 420, pos = new Float32Array(N * 3), col = new Float32Array(N * 4), size = new Float32Array(N), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('col', new THREE.BufferAttribute(col, 4)); g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { h: { value: innerHeight } }, vertexShader: 'attribute vec4 col;attribute float size;varying vec4 c;uniform float h;void main(){c=col;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=size*h*projectionMatrix[1][1]*.5/max(.1,-p.z);}', fragmentShader: 'varying vec4 c;void main(){float r=length(gl_PointCoord-.5)*2.;float a=c.a*(c.r>1.5?step(r,1.)*(1.-r):pow(max(0.,1.-r),1.6));if(a<.004)discard;gl_FragColor=vec4(c.rgb,a);}' });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 5; scene.add(p);
  const S = 900, sp = new Float32Array(S * 12), sa = new Float32Array(S * 4), si = []; for (let i = 0; i < S; i++) si.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3); const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('a', new THREE.BufferAttribute(sa, 1)); sg.setIndex(si);
  const sm = new THREE.Mesh(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: 'attribute float a;varying float v;void main(){v=a;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float v;void main(){gl_FragColor=vec4(.012,.012,.013,v);}' })); sm.frustumCulled = false; sm.renderOrder = 1; scene.add(sm);
  fx = { N, pos, col, size, g, m, P: Array.from({ length: N }, () => ({ l: 0 })), i: 0, S, sp, sa, sg, k: 0, prev: [null, null] };
}
const emit = o => { const p = fx.P[fx.i = (fx.i + 1) % fx.N]; Object.assign(p, o); p.l = p.L = o.life; };
function spark(x, z, n) { for (let i = 0; i < n; i++) emit({ x, y: G.loc.y + .35 + Math.random() * .4, z, vx: (Math.random() - .5) * 9 + worldVel(G.v)[0] * .5, vy: Math.random() * 5, vz: (Math.random() - .5) * 9 + worldVel(G.v)[1] * .5, c: [9, 4.5, 1.2], s: .07, gs: 0, a: 1, g: 9.8, life: .3 + Math.random() * .6 }); }
function stepFx(dt) {
  const v = G.v, T = G.W.track, off = Math.abs(G.loc.lat) > T.halfW + .2 && !G.W.T.city, dust = G.W.T.salt ? [.80, .76, .70] : G.W.T.id === 'arizona' ? [.62, .38, .24] : [.46, .39, .29], br = G.W.night ? .12 : .85;
  v.halfL && [1, -1].forEach((s, i) => { const bx = -v.s.L * (1 - v.s.front) * 1, lx = s * (v.halfW - .16), sn = Math.sin(v.yaw), cs = Math.cos(v.yaw), x = v.x + sn * bx * .9 + cs * lx, z = v.z + cs * bx * .9 - sn * lx, sp = Math.abs(v.vx) + Math.abs(v.vy);
    if (!off && v.skid > .25 && Math.random() < v.skid * .9) emit({ x, y: G.loc.y + .15, z, vx: (Math.random() - .5) * 1.5, vy: .5 + Math.random(), vz: (Math.random() - .5) * 1.5, c: [.78 * br, .79 * br, .82 * br], s: .5, gs: 2.6, a: .20 * v.skid, g: -.15, life: 1.1 + Math.random() * .7 });
    if (off && sp > 5 && Math.random() < .7) emit({ x, y: G.loc.y + .1, z, vx: (Math.random() - .5) * 2, vy: .8 + Math.random() * 1.4, vz: (Math.random() - .5) * 2, c: dust.map(q => q * br), s: .5, gs: 3.0, a: .24 * clamp(sp / 20, .2, 1), g: .2, life: 1.2 + Math.random() });
    if (!off && v.skid > .22 && sp > 3) { const y = G.loc.y + T.crown(G.loc.lat) + .012, a = [x - cs * .12, y, z + sn * .12], b = [x + cs * .12, y, z - sn * .12], pr = fx.prev[i]; if (pr && Math.hypot(pr.a[0] - a[0], pr.a[2] - a[2]) > .35) { if (Math.hypot(pr.a[0] - a[0], pr.a[2] - a[2]) < 4) { const k = fx.k = (fx.k + 1) % fx.S; fx.sp.set([...pr.a, ...pr.b, ...a, ...b], k * 12); const q = clamp(v.skid * .75, 0, .62); fx.sa.set([pr.q, pr.q, q, q], k * 4); fx.sg.attributes.position.needsUpdate = fx.sg.attributes.a.needsUpdate = true; } fx.prev[i] = { a, b, q: clamp(v.skid * .75, 0, .62) }; } else if (!pr) fx.prev[i] = { a, b, q: 0 }; } else fx.prev[i] = null; });
  for (let i = 0; i < fx.N; i++) { const p = fx.P[i]; if (p.l <= 0) { fx.size[i] = 0; continue; } p.l -= dt; p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const t = 1 - p.l / p.L; fx.pos.set([p.x, p.y, p.z], i * 3); fx.col.set([...p.c, p.a * (1 - t)], i * 4); fx.size[i] = p.s + p.gs * t; }
  for (const k of ['position', 'col', 'size']) fx.g.attributes[k].needsUpdate = true; fx.m.uniforms.h.value = renderer.domElement.height;
}

/* ---------- camera and car pose ---------- */
const cp = new THREE.Vector3(), look = new THREE.Vector3(), fwd = new THREE.Vector3(), focus = new THREE.Vector3(), C = { yaw: 0, fov: 60, y: 0, pit: 0, rol: 0, squat: 0 };
function frameWorld(t, dt) {
  const v = G.v, c = v.spec, T = G.W.track, loc = G.loc, rel = v.yaw - loc.yaw, y = loc.y + T.crown(loc.lat), slope = loc.slope * Math.cos(rel), rough = G.env?.rough || 0, sh = v.b - v.s.L / 2;
  if (!G.camInit) { C.yaw = v.yaw; C.y = y; C.slope = slope; C.dist = 0; }
  C.slope = damp(C.slope, slope, 14, dt); C.y = damp(C.y, y, 40, dt);
  C.pit = damp(C.pit, clamp(-v.accX * .0042, -.045, .05), 7, dt); C.rol = damp(C.rol, clamp(v.accY * .0046, -.06, .06), 6, dt);
  const jig = (rough * .035 + .0022) * Math.min(1, v.kmh / 60), px = v.x - Math.sin(v.yaw) * sh, pz = v.z - Math.cos(v.yaw) * sh, car = G.car;
  car.position.set(px, C.y, pz); car.rotation.set(-Math.atan(C.slope), v.yaw, 0, 'YXZ');
  const ud = car.userData, wheelSet = new Set(ud.wheels.map(w => w.hub)); G.rot = (G.rot || 0) + (v.vx + v.spin * 12 * Math.sign(v.ratio() || 1)) * dt / v.s.rw;
  ud.body ||= (() => { const b = new THREE.Group(), keep = [...wheelSet, ud.contact, G.beam?.target, G.kit.red, G.kit.pool]; [...car.children].forEach(o => { if (!keep.includes(o) && !o.isLight) b.add(o); }); car.add(b); return b; })();
  ud.body.rotation.set(C.pit + (Math.random() - .5) * jig * .25, 0, C.rol + (Math.random() - .5) * jig * .25); ud.body.position.y = (Math.random() - .5) * jig - Math.abs(C.pit) * .1;
  ud.wheels.forEach(w => { w.spin.rotation.x = G.rot; if (w.front) w.hub.rotation.y = v.steer * 1.0; });
  ud.tail.emissiveIntensity = damp(ud.tail.emissiveIntensity, (G.lights ? 1.3 : .25) + (v.brakeOn > .05 && v.vx > -.5 ? 3.5 : 0), 25, dt); ud.head.emissiveIntensity = G.lights ? 4 : .9; if (G.beam) G.beam.intensity = G.lights ? 1500 : 0; G.kit.update(camera, G.lights && G.W.night, G.W.night && v.brakeOn > .05 && v.vx > -.5);
  // camera
  const sp = Math.max(0, v.vx), sn = Math.min(1, sp / 80), vy = v.vx > 4 ? v.yaw + Math.atan2(v.vy, v.vx) * .55 : v.yaw; let d = vy - C.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); C.yaw += d * (1 - Math.exp(-dt * (5 + sp * .06)));
  G.kick = damp(G.kick || 0, 0, 9, dt); G.shake = damp(G.shake || 0, 0, 4.5, dt); const S = (G.shake || 0) * .22 + rough * sn * .05 + Math.max(0, sn - .45) * .012 + (v.rpm > v.redline * .97 ? .006 : 0), R = () => (Math.random() - .5) * S, m = opt.cam;
  if (m < 2) { C.dist = damp(C.dist || 0, clamp(v.accX * .05, -.55, .5), 3, dt); const D = (m ? 7.8 : 5.5) + (c.Len - 4.5) * .7 + C.dist + sn * .35, hgt = (m ? 2.35 : 1.42) + (c.H - 1.3) * .8; const sY = Math.sin(C.yaw), cY = Math.cos(C.yaw), g = Math.max(T.at(loc.s - D * Math.cos(rel), tmp).y, y - D * .25); cp.set(px - sY * D + R(), g + hgt + R(), pz - cY * D + R()); look.set(px + sY * 5, y + .92 + (c.H - 1.3) * .5 + C.slope * 5 * .6, pz + cY * 5); ud.body.visible = true; }
  else { const z = m === 2 ? c.wb * .30 : c.Len / 2 + .02, h = m === 2 ? c.H * .99 : .62, s2 = Math.sin(v.yaw), c2 = Math.cos(v.yaw); cp.set(px + s2 * z + R() * .5, C.y + h + C.slope * z + R() * .5, pz + c2 * z + R() * .5); look.set(px + s2 * 30, C.y + h + C.slope * 30 - (m === 2 ? 1.6 : .4) - C.pit * 18, pz + c2 * 30); }
  G.camInit = true; camera.position.copy(cp); camera.lookAt(look); if (m >= 2) camera.rotateZ(-C.rol * .5); C.fov = damp(C.fov, (m ? 62 : 56) + sn * 21 - (G.kick || 0) * 2, 4, dt); if (Math.abs(camera.fov - C.fov) > .01) { camera.fov = C.fov; camera.updateProjectionMatrix(); }
  if (G.shot) G.shot(camera, px, y, pz, v.yaw);
  fwd.set(Math.sin(C.yaw), 0, Math.cos(C.yaw)); focus.set(px, y, pz); G.W.update(t, dt, camera, focus, fwd);
  if (finalPass) { finalPass.uniforms.blur.value = clamp((sp - 12) / 75, 0, 1) * (m >= 2 ? .12 : .16); finalPass.uniforms.time.value = t % 7; finalPass.uniforms.hit.value = damp(finalPass.uniforms.hit.value, 0, 6, dt); }
}

/* ---------- HUD ---------- */
let mapBg, mapF;
function mapBase() { const T = G.W.track, c = mapBg = document.createElement('canvas'); c.width = c.height = 380; const x = c.getContext('2d'); let a = 1e9, b = -1e9, p = 1e9, q = -1e9; for (let i = 0; i < T.n; i++) { a = Math.min(a, T.px[i]); b = Math.max(b, T.px[i]); p = Math.min(p, T.pz[i]); q = Math.max(q, T.pz[i]); } const k = 330 / Math.max(b - a, q - p); mapF = (X, Z) => [190 - (X - (a + b) / 2) * k, 190 - (Z - (p + q) / 2) * k]; const path = () => { x.beginPath(); for (let i = 0; i <= T.n; i += 4) { const r = mapF(T.px[i % T.n], T.pz[i % T.n]); i ? x.lineTo(...r) : x.moveTo(...r); } x.closePath(); x.stroke(); }; x.lineJoin = 'round'; x.strokeStyle = 'rgba(8,11,16,.55)'; x.lineWidth = 15; path(); x.strokeStyle = '#fff'; x.lineWidth = 7; path(); const [sx, sz] = mapF(T.px[0], T.pz[0]); x.fillStyle = '#e8318a'; x.fillRect(sx - 7, sz - 7, 14, 14); }
const fmt = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`, GN = g => g < 0 ? 'R' : g === 0 ? 'N' : g; let hudT = 0;
function hud(dt) {
  if ((hudT -= dt) > 0) return; hudT = 1 / 32; const v = G.v, x = $('#tach').getContext('2d'), cx = 250, cy = 250, r = 205, A = Math.PI * .75, B = Math.PI * 2.25, f = clamp(v.rpm / v.redline, 0, 1.03), mx = v.redline / 1000;
  x.clearRect(0, 0, 500, 500); x.beginPath(); x.arc(cx, cy, 238, 0, 7); x.fillStyle = 'rgba(10,13,19,.50)'; x.fill(); x.lineCap = 'butt'; const arc = (a, b, c, w) => { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.arc(cx, cy, r, mix(A, B, a), mix(A, B, b)); x.stroke(); }; arc(0, 1, 'rgba(255,255,255,.18)', 18); arc(.91, 1, '#d22', 18); arc(0, f, f > .91 ? '#ff3b30' : '#fff', 18);
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#e4e8ee'; x.font = '600 25px BC'; if (!v.ev) for (let i = 0; i <= mx; i++) { const a = mix(A, B, i / mx); x.fillText(i, cx + Math.cos(a) * 170, cy + Math.sin(a) * 170); }
  x.fillStyle = f > .93 && opt.trans !== 'auto' && v.gear < v.n ? '#ff3b30' : '#fff'; x.font = 'italic 700 150px BC'; x.fillText(Math.round(v.kmh), cx, 238); x.font = '600 28px BC'; x.fillStyle = '#c9d0d9'; x.fillText('km/h', cx, 318); x.font = 'italic 700 92px BC'; x.fillStyle = v.stalled ? '#ff8a1e' : '#fff'; x.fillText(v.stalled ? 'STALL' : v.ev && v.gear > 0 ? 'D' : GN(v.gear), cx, 408);
  const bar = (y, k, c) => { x.fillStyle = 'rgba(255,255,255,.16)'; x.fillRect(y, 452, 70, 9); x.fillStyle = c; x.fillRect(y, 452, 70 * k, 9); }; bar(135, G.inp.clutch, '#5aa7ff'); bar(215, G.inp.brake, '#ff5a36'); bar(295, G.inp.gas, '#4fd08a');
  const m = $('#map').getContext('2d'); m.clearRect(0, 0, 380, 380); m.drawImage(mapBg, 0, 0); const dot = (X, Z, c, s) => { const [a, b] = mapF(X, Z); m.beginPath(); m.arc(a, b, s, 0, 7); m.fillStyle = c; m.fill(); m.lineWidth = 3; m.strokeStyle = '#10141b'; m.stroke(); }; (G.rivals || []).forEach(c => dot(c.x, c.z, '#ff8a1e', 8)); dot(v.x, v.z, '#e8318a', 12);
  if (G.race) { $('#pos').innerHTML = `${place_()}<small> / ${G.rivals.length + 1}</small>`; $('#lap').textContent = `Lap ${clamp(G.lap + 1, 1, G.race)} of ${G.race}`; } $('#time').textContent = fmt(G.lapT); $('#best').textContent = G.best ? `Best ${fmt(G.best)}` : '';
}
const place_ = () => 1 + (G.rivals || []).filter(r => (r.fin ?? 1e9) < (G.fin ?? 1e9) || (r.fin == null && G.fin == null && r.prog > G.total)).length;
let pushT = 0; function push(force, dt = 0) { pushT -= dt; if (!force && pushT > 0) return; pushT = .07; const menuOn = G.state !== 'drive' || G.paused, v = G.v, c = CARS.find(c => c.id === opt.car), o = { t: 's', menu: G.state === 'menu', trans: opt.trans, car: c?.name, track: trackById(opt.track).name }; if (v) { const x = v.rpm / v.redline, rough = G.env?.rough || 0; Object.assign(o, { v: Math.round(v.kmh), r: +x.toFixed(2), g: v.gear, st: v.stalled, vib: menuOn ? 0 : +clamp((v.stalled ? 0 : v.load * (.16 + .55 * (v.ev ? Math.min(1, v.kmh / 90) : x)) + (v.ev ? 0 : .03)) + v.skid * .35 + rough * Math.min(1, v.kmh / 40) * .7 + Math.max(0, v.kmh - 150) / 900, 0, 1).toFixed(2) }); } tell(o); }

/* ---------- laps ---------- */
function progress(dt) {
  const L = W_len(); let d = (G.loc.s - G.prog) % L; if (d > L / 2) d -= L; if (d < -L / 2) d += L; G.prog += d; G.total += 0; G.total = G.prog; G.lapT += dt; G.race && G.rivals.forEach(r => { if (r.fin == null && r.prog >= L * G.race) r.fin = G.t; });
  const lap = Math.floor(G.prog / L); if (lap > (G.lapMax ?? -1)) { const first = G.lapMax == null && G.prog < L * .5; G.lapMax = lap; if (!first && lap > 0) { const t = G.lapT; if (!G.best || t < G.best) { G.best = t; store.set('best.' + G.W.T.id, t); say(`Best lap  ${fmt(t)}`, 2600); } else say(`Lap ${fmt(t)}`, 2200); snd.beep(1); } G.lapT = 0; G.lap = Math.max(0, lap);
    if (G.race && lap >= G.race && G.fin == null) { G.fin = G.t; const p = place_(); G.over = true; G.overTitle = p === 1 ? 'You won' : `You finished ${p}${['', 'st', 'nd', 'rd'][p] || 'th'}`; const rows = [{ n: 'You', f: G.fin, me: 1 }, ...G.rivals.map(r => ({ n: r.name, c: r.spec.name, f: r.fin ?? G.t + (L * G.race - r.prog) / 45 }))].sort((a, b) => a.f - b.f); $('#ob').innerHTML = '<table>' + rows.map((r, i) => `<tr style="${r.me ? 'color:#ff8a1e' : ''}"><td>${i + 1}</td><td>${r.n}</td><td>${r.c || G.v.spec.name}</td><td>${fmt(r.f)}</td></tr>`).join('') + '</table>'; setTimeout(() => pause(true), 1800); } }
}

/* ---------- main loop ---------- */
let last = performance.now(), slow = 0, fast = 0, avg = 16, settle = 0;
function loop(now) {
  requestAnimationFrame(loop); tick(now);
}
function tick(now) {
  const raw = now - last, dt = clamp(raw / 1000, .001, .05); last = now; renderer.info.reset();
  if (G.state === 'menu' && show?.car) { if (!show.hold) show.yaw += dt * .16; const a = -.55 + show.yaw, wide = camera.aspect > 1.4; camera.position.set(Math.sin(a) * 6.9, 1.35, Math.cos(a) * 6.9); camera.fov = 40; camera.setViewOffset(innerWidth, innerHeight, wide ? innerWidth * .0 : 0, innerHeight * .12, innerWidth, innerHeight); camera.lookAt(0, .62, 0); show.sky.time(now / 1000); composer.render(); push(false, dt); return; }
  if (G.state !== 'drive') return; if (camera.view) camera.clearViewOffset();
  if (!G.paused) {
    G.t += dt; const inp = G.inp = readInput(dt), v = G.v, T = G.W.track;
    if (G.count > 0) { const a = Math.ceil(G.count - .99); G.count -= dt; const b = Math.ceil(G.count - .99); $('#count').textContent = b > 0 ? b : ''; if (a !== b || G.t < dt * 2) snd.beep(b <= 0); if (G.count <= .99) { G.count = 0; say('GO', 900); } inp.brake = 1; inp.arcade = 0; if (opt.trans !== 'manual') { v.rpm = mix(v.rpm, v.idle + (v.redline * .7 - v.idle) * inp.gas, .1); } const g = inp.gas; inp.gas = 0; inp.hand = 1; v.step(dt, inp, { grip: 1, slope: 0, rough: 0 }, () => { }); if (!v.ev && opt.trans !== 'manual') v.rpm = Math.max(v.rpm, mix(v.idle, v.redline * .8, g)); v.vx = v.vy = 0; }
    else { if (G.over) { inp.gas = 0; inp.brake = .5; inp.arcade = 0; } const off = Math.abs(G.loc.lat) > T.halfW + .25 && !G.W.T.city, wet = G.W.env.grip; const env = G.env = { grip: off ? .66 : wet, rough: off ? .55 : 0, slope: G.loc.slope * Math.cos(v.yaw - G.loc.yaw) }; const pg = G.lastGas || 0; v.step(dt, inp, env, e => { if (e === 'shift' || e === 'down') { snd.shift(); tell({ t: 'e', k: 'shift' }); if (e === 'shift') G.kick = .6; } if (e === 'stall') { tell({ t: 'e', k: 'stall' }); say('Stalled: clutch in, then Engine (I)', 2600); } }); if (pg > .6 && inp.gas < .1 && v.rpm > v.redline * .62 && !v.ev) { snd.pop(); setTimeout(() => snd.pop(), 90); } G.lastGas = inp.gas; T.locate(v.x, v.z, G.loc.i, G.loc); collide(); progress(dt); stepScore(dt); }
    stepCars(dt); stepFx(dt); snd.update(v, G.env || { rough: 0 }); frameWorld(G.t, dt); hud(dt); push(false, dt);
    if (G.pad && v.load > .1 && (G.rumT = (G.rumT || 0) - dt) < 0) { G.rumT = .12; G.pad.vibrationActuator?.playEffect?.('dual-rumble', { duration: 140, weakMagnitude: v.load * .25 * (v.rpm / v.redline), strongMagnitude: (G.env?.rough || 0) * .5 }).catch(() => { }); }
    // hold a smooth frame rate by trading resolution
    if (raw < 200 && !document.hidden && G.t > 3 && !QUERY.has('fixed')) { avg = mix(avg, raw, .04); settle -= dt; if (settle < 0) { if (avg > 23 && pxScale > .55) { pxScale = Math.max(.55, pxScale - .1); settle = 2.5; resize(); } else if (avg < 14.5 && pxScale < 1) { pxScale = Math.min(1, pxScale + .05); settle = 5; resize(); } } }
  }
  if (!G.skip) { G.W.mirror?.render(camera); composer.render(); }
}
G.tick = tick; G.dbg = { renderer, camera, cars: () => cars, get avg() { return avg; }, get px() { return pxScale; }, opt };
document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'drive' && !G.paused && !G.bot) pause(true); });
addEventListener('pointerdown', () => { if (G.state === 'drive' && !snd.ok) snd.init(G.v.spec); }); addEventListener('keydown', () => { if (G.state === 'drive' && !snd.ok) snd.init(G.v.spec); });
link(); await document.fonts.load('700 20px BC').catch(() => { });
if (QUERY.has('go')) { pairUI(); await go(); if (QUERY.get('go') === '1') history.replaceState(0, '', location.pathname); } else menu();
requestAnimationFrame(loop);
