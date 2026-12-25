// Start-up, camera moves between demonstrations, and the frame loop.
import * as T from '../lib/three.js';
import { makeRenderer, Post, Mirror, U } from './stage.js';
import { Car, makeMaterials, makeTextures, X } from './car.js';
import { World, makeEnvs } from './world.js';
import { FrontWingFlow, RearWingFlow, FloorFlow, CoolingFlow, BrakeFlow } from './air.js';
import { makeDemos } from './demos.js';
import { UI, makeFmt } from './ui.js';
import { Sound } from './audio.js';

const $ = id => document.getElementById(id), RAD = Math.PI / 180, cl = (v, a, b) => Math.min(b, Math.max(a, v)), to = (v, t, k, dt) => v + (t - v) * (1 - Math.exp(-k * dt)), ss = (a, b, x) => { const t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, ease = k => k < .5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, coarse = matchMedia('(pointer:coarse)').matches, body = document.body, bar = $('bar').firstChild, msg = t => $('msg').textContent = t;
const asset = f => new URL('../assets/' + f, import.meta.url).href;

async function bytes(url, guess) { const r = await fetch(url); if (!r.ok) throw new Error(`Could not load ${url.split('/').pop()}`); if (!r.body) return r.arrayBuffer(); const total = guess, rd = r.body.getReader(), parts = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; bar.style.width = Math.min(92, n / total * 92) + '%'; } const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o.buffer; }

async function boot() {
  const canvas = $('view'); let renderer; try { renderer = makeRenderer(canvas); } catch { msg('This page needs WebGL 2, which this browser has switched off. Try another browser or device.'); $('bar').hidden = true; return; }
  const fonts = Promise.race([Promise.all(['800 expanded 78px Saira', '700 expanded 40px Saira', '900 expanded 90px Saira', '600 expanded 20px Saira'].map(f => document.fonts.load(f, 'KELVIN 7 ½²'))), new Promise(r => setTimeout(r, 3000))]).catch(() => {});
  const [pack, rig] = await Promise.all([bytes(asset('car.json'), 2577643), fetch(asset('rig.json')).then(r => r.json()), fonts]); msg('Fitting the bodywork');
  // car.json holds a standard GLB (meshopt-compressed) as base64 lines
  const raw = atob(JSON.parse(new TextDecoder().decode(pack)).join('')), glb = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) glb[i] = raw.charCodeAt(i);
  const loader = new T.GLTFLoader(); loader.setMeshoptDecoder(T.MeshoptDecoder); const gltf = await loader.parseAsync(glb.buffer, '');

  const post = new Post(renderer), mirror = new Mirror(), scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .05, 420), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const tex = makeTextures(aniso), M = makeMaterials(tex), env = makeEnvs(renderer), world = new World(scene, mirror, aniso, tex), car = new Car(gltf, rig, M); scene.add(car.root); scene.environment = env.studio;
  const key = new T.DirectionalLight('#fff4e4', 1.5); key.position.set(3.4, 7, 3.6); key.castShadow = true; key.shadow.mapSize.setScalar(coarse ? 1024 : 2048); Object.assign(key.shadow.camera, { left: -3.4, right: 3.4, top: 3.4, bottom: -3.4, near: 1, far: 16 }); key.shadow.bias = -.0004; key.shadow.normalBias = .012; key.shadow.radius = 3; const under = new T.DirectionalLight('#9fb8ff', 0); under.position.set(1.5, -4, 2); scene.add(key, under);
  const air = { fw: new FrontWingFlow(rig), rw: new RearWingFlow(rig), floor: new FloorFlow(), cool: new CoolingFlow(rig), brake: new BrakeFlow() }, flows = Object.values(air).map(a => a.r); flows.forEach(r => scene.add(r.mesh));
  const sim = { v: 0, vis: 0, slow: 1, now: 1, dist: 0, go: false, heave: 0, pitch: 0, roll: 0, spin: 0 }, fmt = makeFmt(), ui = new UI(fmt), sound = new Sound();
  const demos = makeDemos({ scene, car, X, U, sim, air, world, ui, fmt, M }), list = demos.list; ui.build(list);

  // ---------------------------------------------------------------- camera
  const ctl = new T.OrbitControls(cam, canvas); Object.assign(ctl, { enablePan: false, enableDamping: true, dampingFactor: .07, rotateSpeed: coarse ? .75 : .55, zoomSpeed: .8 }); const HOME = { t: [-.33, .40, .38], az: 39, el: 9.5, hx: 3.12, hy: 1.28 }, HOMET = { t: [-.15, .30, .24], az: 24, el: 32, hx: 2.10, hy: 2.2 };
  let W = 1, H = 1, cur = -1, prev = null, tr = null, touched = 0, view = { ox: 0, oy: 0 }, free = { x: 0, y: 0, w: 1, h: 1 }, glass = 0, dirty = 3, tq = 0, tourT = 0, tourI = -1;
  const rect = i => { const nav = $('parts').getBoundingClientRect(), land = W >= 560 && H <= 520 && W / H >= 1.3, side = land || (W >= 860 && W / H >= 1.1), small = land; if (i < 0) { const h = $('title').getBoundingClientRect(); return side ? { x: 0, y: H * .10, w: W, h: H * .90 - nav.height - 8 } : { x: 0, y: h.bottom + 6, w: W, h: Math.max(120, nav.top - h.bottom - 14) }; } const p = ui.panel.getBoundingClientRect(); return side ? { x: p.right - 12, y: 48, w: W - p.right, h: H - 56 - (small ? 8 : nav.height) } : { x: 0, y: 52, w: W, h: Math.max(120, p.top - 58) }; };
  const shot = i => { const f = rect(i), tall = f.w / f.h < 1.18, d = i < 0 ? (tall ? HOMET : HOME) : (tall && list[i].tall) || list[i].shot, wpp = Math.max(2 * d.hx / f.w, 2 * d.hy / f.h); return { t: new T.Vector3(...d.t), az: d.az * RAD, el: d.el * RAD, d: wpp * H / (2 * Math.tan(cam.fov * RAD / 2)), ox: W / 2 - f.x - f.w / 2, oy: H / 2 - f.y - f.h / 2, f }; };
  const now_ = () => { const p = cam.position.clone().sub(ctl.target), d = p.length(); return { t: ctl.target.clone(), az: Math.atan2(p.x, p.z), el: Math.asin(cl(p.y / d, -1, 1)), d, ox: view.ox, oy: view.oy }; };
  const place = s => { ctl.target.copy(s.t); cam.position.set(s.t.x + s.d * Math.sin(s.az) * Math.cos(s.el), s.t.y + s.d * Math.sin(s.el), s.t.z + s.d * Math.cos(s.az) * Math.cos(s.el)); cam.lookAt(ctl.target); view.ox = s.ox; view.oy = s.oy; cam.setViewOffset(W, H, view.ox, view.oy, W, H); };
  const limits = s => { const u = cur >= 0 && list[cur].under; ctl.minDistance = s.d * .42; ctl.maxDistance = cur < 0 ? s.d * 1.7 : s.d * 1.8; ctl.minPolarAngle = u ? 95 * RAD : 12 * RAD; ctl.maxPolarAngle = u ? 168 * RAD : 89.2 * RAD; };
  const mode = (m, t) => { body.dataset.mode = m; if (t) body.dataset.to = t; else delete body.dataset.to; };
  const wake = () => { touched = U.uTime.value; tourT = 0; spotTour(-1); }; ctl.addEventListener('start', wake); ui.on.touch = () => { tourT = -6; };

  function go(i, instant) {
    if (i === cur && !tr) return; if (prev && prev !== list[cur]) finish(prev); const old = cur >= 0 ? list[cur] : null; if (old) { old.leave(); prev = old; } cur = i; touched = 0; spotTour(-1);
    list.forEach((d, k) => d.tab.setAttribute('aria-current', k === i)); if (i >= 0) { ui.open(list[i]); list[i].controls.forEach(c => { if (c.type !== 'hold') list[i].set(c.id, c.value); }); list[i].tab.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }
    mode('moving', i < 0 ? 'overview' : 'demo'); ctl.enabled = false; const a = now_(), b = shot(i); free = b.f; let da = b.az - a.az; da = Math.atan2(Math.sin(da), Math.cos(da)); tr = { a, b, da, k: 0, dur: instant || calm ? .02 : 2.1 + Math.min(1.1, Math.abs(da) * .35), entered: false, swap: (i >= 0) !== (U.uTrack.value > .5), i }; if (i < 0) sim.go = false;
    const h = i < 0 ? 'whole-car' : list[i].id; if (location.hash.slice(1) !== h && !(i < 0 && !location.hash)) { skipHash = 1; try { location.hash = h; } catch { /* some viewers lock the address */ } setTimeout(() => skipHash = 0, 60); }
  }
  const finish = d => { d.after?.(); if (prev === d) prev = null; dirty = 3; }; let skipHash = 0;
  addEventListener('hashchange', () => { if (skipHash) return; go(list.findIndex(d => d.id === location.hash.slice(1))); });
  function fly(dt) {
    tr.k = Math.min(1, tr.k + dt / tr.dur); const e = ease(tr.k), { a, b } = tr; b.f = null; const arc = Math.sin(Math.PI * e);
    place({ t: a.t.clone().lerp(b.t, e), az: a.az + tr.da * e, el: a.el + (b.el - a.el) * e + arc * .035 * (tr.i >= 0 && !list[tr.i].under ? 1 : 0), d: Math.exp(Math.log(a.d) + (Math.log(b.d) - Math.log(a.d)) * e) * (1 + arc * .10 * Math.min(1, Math.abs(tr.da))), ox: a.ox + (b.ox - a.ox) * e, oy: a.oy + (b.oy - a.oy) * e });
    if (tr.swap) { const k = tr.k; U.uLights.value = k < .42 ? 1 - .94 * ss(.05, .40, k) : .06 + .94 * ss(.44, .80, k); if (k > .42) { tr.swap = false; tr.lift = 1; const t = tr.i >= 0 ? 1 : 0; U.uTrack.value = t; world.track.visible = !!t; scene.environment = t ? env.track : env.studio; dirty = 3; } } else if (tr.lift) U.uLights.value = .06 + .94 * ss(.44, .80, tr.k);
    if (!tr.entered && tr.i >= 0 && tr.k > .42) { tr.entered = true; list[tr.i].enter(); sim.go = true; }
    if (tr.k >= 1) { const i = tr.i; tr = null; U.uLights.value = 1; if (prev) finish(prev); limits(b); ctl.enabled = true; ctl.update(); mode(i < 0 ? 'overview' : 'demo'); if (i >= 0) ui.panel.querySelector('h2').focus({ preventScroll: true }); }
  }

  // ---------------------------------------------------------------- points on the car, with a gentle tour until someone takes over
  const v3 = new T.Vector3(), project = p => { v3.copy(p).project(cam); return { x: (v3.x * .5 + .5) * W, y: (-v3.y * .5 + .5) * H, f: v3.z < 1 }; }, spotTour = i => { if (tourI === i) return; if (tourI >= 0) list[tourI].spotEl.classList.remove('lit'); tourI = i; if (i >= 0) list[i].spotEl.classList.add('lit'); };
  // Points sit on the side of the car you can see; each fades while it is round the back.
  let face = 1, flip = 0; function spots(dt) {
    const want = Math.sign(cam.position.x) || 1; if (want !== face) { flip += dt; if (flip > .30) { face = want; flip = 0; } } else flip = 0; const az = Math.abs(Math.atan2(cam.position.x, cam.position.z)) / RAD, hi = cam.position.y > 3.2;
    for (const d of list) { const q = project(v3.set(d.spot[0] * face, d.spot[1], d.spot[2]).clone()); d.spotEl.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`; d.spotEl.classList.toggle('away', flip > 0 || (!hi && (az < d.see[0] || az > d.see[1]))); }
    if (!calm && !touched) { tourT += dt; if (tourT > 1.8) { tourT = 0; let n = tourI; for (let k = 0; k < 7; k++) { n = (n + 1) % list.length; if (!list[n].spotEl.classList.contains('away')) break; } spotTour(n); } }
  }

  // ---------------------------------------------------------------- one step of the world
  let intro = calm ? 1 : 0; const open_ = dt => { intro = Math.min(1, intro + dt / 2.3); const e = 1 - (1 - intro) ** 3, s = shot(-1); s.d *= 1.20 - .20 * e; s.az += .20 * (1 - e); place(s); U.uLights.value = .30 + .70 * ss(0, .75, intro); if (intro >= 1) { U.uLights.value = 1; ctl.update(); } };
  function step(dt) {
    U.uTime.value += dt; if (intro < 1) { if (tr || touched || cur >= 0) { intro = 1; if (!tr) U.uLights.value = 1; } else open_(dt); } if (tr) fly(dt); const d = cur >= 0 ? list[cur] : null, on = !!d && (!tr || tr.entered); sim.vis = to(sim.vis, sim.go ? sim.v : 0, sim.go ? 2.6 : 3.4, dt); if (d && !tr && Math.abs(sim.vis - sim.v) < 60) sim.vis = to(sim.vis, sim.v, 9, dt); sim.now = to(sim.now, sim.slow, 4, dt);
    const ms = sim.vis / 3.6 * sim.now; sim.dist += ms * dt; U.uDist.value = sim.dist % 468; U.uFar.value = sim.dist * .16 % 1800; U.uSmear.value = Math.max(0, ms * .0085 - .012); const om = ms / .36; sim.spin += Math.min(om, 24) * dt; car.spinWheels(sim.spin); X.uSpin.value = ss(8, 30, om); X.uLamp.value = to(X.uLamp.value, sim.go ? .55 : .35, 2, dt);
    if (cur < 0) { sim.heave = to(sim.heave, 0, 4, dt); sim.pitch = to(sim.pitch, 0, 4, dt); } sim.roll = cur >= 0 && list[cur].id === 'suspension' ? sim.roll : to(sim.roll, 0, 5, dt);
    ui.clock = U.uTime.value; if (prev) { ui.mute = true; prev.tick(dt, false); ui.mute = false; } if (d && on) d.tick(dt, true); else if (!d) demos.hideArrows(); const act = new Set(d ? { 'front-wing': [air.fw.r], 'rear-wing': [air.rw.r], floor: [air.floor.r], cooling: [air.cool.r], brakes: [air.brake.r] }[d.id] : []); for (const r of flows) if (!act.has(r) && r.mesh.visible) r.tick(dt, 1, 0);
    car.body.position.y = sim.heave; car.body.rotation.x = sim.pitch; car.body.rotation.z = sim.roll; car.body.updateMatrix(); if (d?.solve && on) d.solve(); car.pose();
    glass = to(glass, d?.under && tr?.k !== undefined ? ss(.10, .45, tr.k) : d?.under ? 1 : 0, 9, dt); if (glass < .003) glass = 0; world.setGlass(glass); world.track.visible = U.uTrack.value > .5 && glass < .5; under.intensity = glass * 2.6; key.intensity = U.uTrack.value > .5 ? 1.25 * U.uLights.value : 1.5 * U.uLights.value; scene.environmentIntensity = (U.uTrack.value > .5 ? .95 : 1) * (.10 + .90 * U.uLights.value);
    if (!tr) { const idle = U.uTime.value - touched; if (cur < 0) { ctl.autoRotate = !calm && intro >= 1 && (!touched || idle > 14); ctl.autoRotateSpeed = -.42; } else { ctl.autoRotate = !calm && !touched; ctl.autoRotateSpeed = .34 * Math.cos(U.uTime.value * .32); } if (intro >= 1) ctl.update(dt); }
    sound.tick(sim.vis, sim.now, d?.id === 'brakes' && X.uLamp.value > 1); if (body.dataset.mode === 'overview') spots(dt); ui.pin(project, W, H, free, !!d && !tr, dt);
  }
  const hide = [world.ground, world.sky, world.track, world.glass, ...flows.map(r => r.mesh)]; let odd = 0;
  function draw() {
    renderer.info.reset(); const id = cur >= 0 ? list[cur].id : ''; if (tr || id === 'suspension' || id === 'halo' || id === 'rear-wing' || id === 'front-wing' || id === 'brakes' || id === 'cooling') dirty = Math.max(dirty, 1); if (dirty > 0 && (++odd % 2 === 0 || dirty > 1)) { renderer.shadowMap.needsUpdate = true; dirty--; }
    for (const r of flows) r.u.uPx.value = 2 * Math.tan(cam.fov * RAD / 2) / H * 1.15; cam.updateMatrixWorld(); const lite = scale < .72 && U.uTrack.value > .5; world.u.uMirror.value = lite || glass >= .9 ? 0 : 1; if (!lite && glass < .9) mirror.render(renderer, scene, cam, hide); post.render(scene, cam);
  }

  // ---------------------------------------------------------------- size, and resolution that follows the frame rate
  let scale = 1, slowN = 0, fastN = 0, avg = 16; const cap = () => Math.min(devicePixelRatio || 1, 2, Math.sqrt((coarse ? 1.7e6 : 3.4e6) / Math.max(1, innerWidth * innerHeight)));
  function size(keep) { W = innerWidth; H = innerHeight; const pr = Math.max(.6, cap() * scale); renderer.setPixelRatio(pr); renderer.setSize(W, H, false); const w = renderer.domElement.width, h = renderer.domElement.height; post.size(w, h, scale > .62 ? 4 : 2); const m = scale > .8 ? .55 : .4; mirror.rt.setSize(Math.round(w * m), Math.round(h * m)); cam.aspect = W / H; cam.fov = W / H < 1 ? 34 : 30; cam.updateProjectionMatrix(); if (keep) { cam.setViewOffset(W, H, view.ox, view.oy, W, H); return; } list.forEach(d => d.labs?.forEach(l => l.sw = 0)); const s = shot(cur); free = s.f; if (tr) tr.b = s; else { place(s); limits(s); ctl.update(); } dirty = 3; }
  let was = 0, stuck = 0; const pace = ms => { avg += (ms - avg) * .08; if (avg > 27) { if ((slowN += ms / 22) > 45 && scale > .5 && stuck < 2) { stuck = was && avg > was * .93 ? stuck + 1 : 0; was = avg; scale = stuck < 2 ? scale * .84 : Math.min(1, scale / .84); slowN = fastN = 0; size(true); } } else slowN = Math.max(0, slowN - 1); if (avg < 13.5 && scale < 1) { if (++fastN > 600) { scale = Math.min(1, scale * 1.12); fastN = 0; size(true); } } };
  let rs = 0; addEventListener('resize', () => { clearTimeout(rs); rs = setTimeout(() => size(), 60); });

  // ---------------------------------------------------------------- wiring
  ui.on.go = i => go(i); ui.on.change = (id, v) => { if (cur >= 0) { list[cur].set(id, v); const c = list[cur].controls.find(q => q.id === id); if (id === 'halo' && v) sound.thud(); } }; $('back').onclick = () => go(-1);
  const lab = () => { $('units').textContent = fmt.us ? 'mph' : 'km/h'; $('units').setAttribute('aria-label', `Units: ${fmt.us ? 'miles, pounds, Fahrenheit' : 'kilometers, kilograms, Celsius'}. Tap to change.`); }; lab(); $('units').onclick = () => { fmt.flip(); lab(); if (cur >= 0) { const d = list[cur], keep = Object.fromEntries(d.controls.filter(c => c.type === 'range').map(c => [c.id, +$('c-' + c.id).value])), tog = d.controls.filter(c => c.type === 'toggle').map(c => [c.id, $('c-' + c.id).getAttribute('aria-pressed') === 'true']); ui.open(d); for (const [k, v] of tog) ui.control(k, v); for (const [k, v] of Object.entries(keep)) ui.control(k, v); } };
  $('sound').onclick = () => { const v = sound.toggle(); $('sound').setAttribute('aria-pressed', v); }; $('more').onclick = () => $('info').showModal(); $('info').onclick = e => { if (e.target === $('info')) $('info').close(); };
  addEventListener('keydown', e => { if ($('info').open || e.target.matches?.('input')) return; if (e.key === 'Escape' && cur >= 0) go(-1); const ar = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (ar && document.activeElement === canvas && !tr) { e.preventDefault(); wake(); const s = now_(); s.az += ar[0] * .12; s.el = cl(s.el - ar[1] * .08, Math.PI / 2 - ctl.maxPolarAngle, Math.PI / 2 - ctl.minPolarAngle); place(s); } });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); mode('load'); $('load').style.opacity = 1; msg('The graphics were interrupted. Reload the page to continue.'); });

  // ---------------------------------------------------------------- warm up every shader, then lift the curtain
  size(); msg('Switching on the lights'); bar.style.width = '96%'; const warm = async () => { flows.forEach(r => r.mesh.visible = true); world.track.visible = true; for (const g of [0, 1]) { car.glass(g, g); world.setGlass(g * .5); scene.environment = g ? env.track : env.studio; try { await renderer.compileAsync(scene, cam); } catch { renderer.compile(scene, cam); } } car.glass(0, 0); world.setGlass(0); world.track.visible = false; flows.forEach(r => r.mesh.visible = false); scene.environment = env.studio; }; await warm(); bar.style.width = '100%';
  const start = list.findIndex(d => d.id === location.hash.slice(1)); step(.016); draw(); mode('overview'); size(); if (start >= 0) go(start, true);
  let last = performance.now(), run = true; const frame = t => { if (run) requestAnimationFrame(frame); if (document.hidden) { last = t; return; } const ms = t - last; last = t; step(Math.min(.05, Math.max(.001, ms / 1000))); draw(); if (ms < 1500) pace(Math.min(ms, 150)); }; window.exhibit = { step, draw, go, list, sim, U, X, cam, ctl, car, world, ui, renderer, post, pause() { run = false; }, get cur() { return cur; }, get busy() { return !!tr; }, set quality(s) { scale = s; size(true); }, get scale() { return scale; } }; requestAnimationFrame(frame);
}
boot().catch(e => { console.error(e); msg('Something stopped the car from loading. Check your connection and reload the page.'); $('bar').hidden = true; });
