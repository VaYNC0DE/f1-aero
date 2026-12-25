// Start-up, camera moves between demonstrations, and the frame loop.
import * as THREE from '../lib/three.js';
import { makeRenderer, Post, Mirror, sceneUniforms } from './stage.js';
import { Car, makeMaterials, makeTextures, carUniforms } from './car.js';
import { World, makeEnvs } from './world.js';
import { FrontWingFlow, RearWingFlow, FloorFlow, CoolingFlow, BrakeFlow } from './air.js';
import { makeDemos } from './demos.js';
import { UI, makeFormatter } from './ui.js';
import { Sound } from './audio.js';
import { PitStop } from './pit.js';

const $ = id => document.getElementById(id);
const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Moves v towards t. k: how eagerly. The result is the same at any frame rate.
const approach = (v, t, k, dt) => v + (t - v) * (1 - Math.exp(-k * dt));

// 0 up to a, 1 from b, and smooth in between
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// from 0 to 1 with a gentle start and end
const ease = k => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;
const touchScreen = matchMedia('(pointer:coarse)').matches;
const body = document.body;
const bar = $('bar').firstElementChild;
const say = t => ($('msg').textContent = t);
const asset = f => new URL('../assets/' + f, import.meta.url).href;

// Loads a file and moves the progress bar. guess: its size in bytes, as servers do not always say.
async function download(url, guess) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url.split('/').pop()}`);
  if (!r.body) return r.arrayBuffer();
  const total = guess;
  const rd = r.body.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    bar.style.width = Math.min(92, (n / total) * 92) + '%';
  }
  const o = new Uint8Array(n);
  let k = 0;
  for (const p of parts) {
    o.set(p, k);
    k += p.length;
  }
  return o.buffer;
}

// Loads everything, builds the scene and starts the frame loop. The rest of this file is inside this
// function.
async function boot() {
  const canvas = $('view');
  let renderer;
  try {
    renderer = makeRenderer(canvas);
  } catch {
    say(
      'This page needs WebGL 2, which this browser has switched off. Try another browser or device.',
    );
    $('bar').hidden = true;
    return;
  }
  const fonts = Promise.race([
    Promise.all(
      [
        '800 expanded 78px Saira',
        '700 expanded 40px Saira',
        '900 expanded 90px Saira',
        '600 expanded 20px Saira',
      ].map(f => document.fonts.load(f, 'KELVIN 7 ½²')),
    ),
    new Promise(r => setTimeout(r, 3000)),
  ]).catch(() => {});
  const [pack, rig] = await Promise.all([
    download(asset('car.json'), 2577643),
    fetch(asset('rig.json')).then(r => r.json()),
    fonts,
  ]);
  say('Fitting the bodywork');
  // car.json holds a standard GLB (meshopt-compressed) as base64 lines
  const raw = atob(JSON.parse(new TextDecoder().decode(pack)).join(''));
  const glb = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    glb[i] = raw.charCodeAt(i);
  }
  const loader = new THREE.GLTFLoader();
  loader.setMeshoptDecoder(THREE.MeshoptDecoder);
  const gltf = await loader.parseAsync(glb.buffer, '');

  const post = new Post(renderer);
  const mirror = new Mirror();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 420);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textures = makeTextures(anisotropy);
  const materials = makeMaterials(textures);
  const environments = makeEnvs(renderer);
  const world = new World(scene, mirror, anisotropy, textures);
  const car = new Car(gltf, rig, materials);
  scene.add(car.root);
  scene.environment = environments.studio;
  const keyLight = new THREE.DirectionalLight('#fff4e4', 1.5);
  keyLight.position.set(3.4, 7, 3.6);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.setScalar(touchScreen ? 1024 : 2048);
  Object.assign(keyLight.shadow.camera, {
    left: -3.4,
    right: 3.4,
    top: 3.4,
    bottom: -3.4,
    near: 1,
    far: 16,
  });
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.012;
  keyLight.shadow.radius = 3;
  const underLight = new THREE.DirectionalLight('#9fb8ff', 0);
  underLight.position.set(1.5, -4, 2);
  scene.add(keyLight, underLight);
  // the moving air of each demo
  const air = {
    fw: new FrontWingFlow(rig),
    rw: new RearWingFlow(rig),
    floor: new FloorFlow(),
    cool: new CoolingFlow(rig),
    brake: new BrakeFlow(),
  };
  const flows = Object.values(air).map(a => a.ribbons);
  flows.forEach(r => scene.add(r.mesh));
  // The drive that all demos share. A demo asks for a speed and a pace; step() moves towards them.
  const sim = {
    v: 0, // speed asked for, km/h
    vis: 0, // speed shown
    slow: 1, // pace asked for: 1 real time, 0.1 ten times slower
    now: 1, // pace shown
    dist: 0, // meters driven
    go: false, // is the road moving at all?
    heave: 0, // how far the body is above its normal height, meters
    pitch: 0, // nose down, radians
    roll: 0, // leaning to one side, radians
    spin: 0, // how far the wheels have turned, radians
  };
  const format = makeFormatter();
  const ui = new UI(format);
  const sound = new Sound();
  const demos = makeDemos({
    scene,
    car,
    carUniforms,
    sim,
    air,
    ui,
    format,
  });
  const list = demos.list;
  ui.build(list);
  // The pit stop is a place of its own beside the seven demos: same studio, own controls.
  const PIT = list.length;
  const pit = new PitStop({
    scene,
    car,
    textures,
    world,
    sceneUniforms,
    sim,
    keyLight,
    touchScreen,
  });
  const sceneAt = i => (i === PIT ? pit : list[i]);
  const onTrack = i => i >= 0 && i !== PIT;
  const indexOf = h => (h === pit.id ? PIT : list.findIndex(d => d.id === h));
  Object.assign(pit, {
    shot: { t: [0.05, 0.78, 0.22], az: 57, el: 20, hx: 4.02, hy: 2.05 },
    tall: { t: [-0.12, 0.5, 0.32], az: 34, el: 32.5, hx: 3.52, hy: 3.1 },
  });

  // ---------------------------------------------------------------- camera
  const orbit = new THREE.OrbitControls(camera, canvas);
  Object.assign(orbit, {
    enablePan: false,
    enableDamping: true,
    dampingFactor: 0.07,
    rotateSpeed: touchScreen ? 0.75 : 0.55,
    zoomSpeed: 0.8,
  });
  const HOME = { t: [-0.33, 0.4, 0.38], az: 39, el: 9.5, hx: 3.12, hy: 1.28 };
  const HOME_TALL = { t: [-0.15, 0.3, 0.24], az: 24, el: 32, hx: 2.1, hy: 2.2 };
  let width = 1; // of the window
  let height = 1;
  let current = -1; // what is open: 0 to 6 a demo, PIT the pit stop, -1 the whole car
  let leaving = null; // the demo that is still fading out
  let flight = null; // the camera move in progress
  let touchedAt = 0; // when someone last turned the car, 0 for not yet
  let view = { ox: 0, oy: 0 }; // how far the picture is shifted to make room for the panel
  let free = { x: 0, y: 0, w: 1, h: 1 }; // the part of the window that is not under a panel
  let glass = 0; // 1 when the road is see-through, for the floor demo
  let dirty = 3; // for how many more frames the shadows must be redrawn
  let tourT = 0; // the points on the car light up in turn: time since the last one,
  let tourI = -1; // and which one is lit

  // The part of the window that the car can use when i is open.
  const freeArea = i => {
    const nav = $('parts').getBoundingClientRect();
    const land = width >= 560 && height <= 520 && width / height >= 1.3;
    const side = land || (width >= 860 && width / height >= 1.1);
    const small = land;
    if (i === PIT) {
      const b = $('box').getBoundingClientRect();
      const k = $('clock').getBoundingClientRect();
      const y = side ? 40 : k.bottom - 8;
      return { x: 0, y, w: width, h: Math.max(120, b.top - y - (side ? 0 : 4)) };
    }
    if (i < 0) {
      const h = $('title').getBoundingClientRect();
      return side
        ? { x: 0, y: height * 0.1, w: width, h: height * 0.9 - nav.height - 8 }
        : { x: 0, y: h.bottom + 6, w: width, h: Math.max(120, nav.top - h.bottom - 14) };
    }
    const p = ui.panel.getBoundingClientRect();
    return side
      ? { x: p.right - 12, y: 48, w: width - p.right, h: height - 56 - (small ? 8 : nav.height) }
      : { x: 0, y: 52, w: width, h: Math.max(120, p.top - 58) };
  };

  // Turns the shot of a demo into a camera position that fits that part of the window.
  const shotFor = i => {
    const f = freeArea(i);
    const tall = f.w / f.h < 1.18;
    const d = i < 0 ? (tall ? HOME_TALL : HOME) : (tall && sceneAt(i).tall) || sceneAt(i).shot;
    const wpp = Math.max((2 * d.hx) / f.w, (2 * d.hy) / f.h);
    return {
      t: new THREE.Vector3(...d.t),
      az: d.az * RAD,
      el: d.el * RAD,
      d: (wpp * height) / (2 * Math.tan((camera.fov * RAD) / 2)),
      ox: width / 2 - f.x - f.w / 2,
      oy: height / 2 - f.y - f.h / 2,
      f,
    };
  };

  // Adds the slow drift of the camera during a pit stop.
  const withReel = s => {
    if (reducedMotion) return s;
    const [az, el, k, z] = pit.reel();
    const q = s.f.w / s.f.h < 1.18 ? 0.6 : 1;
    return {
      ...s,
      az: s.az + az * RAD * q,
      el: s.el + el * RAD * q,
      d: s.d * (1 + (k - 1) * q),
      t: s.t.clone().setZ(s.t.z + z * q),
    };
  };

  // Where the camera is now, in the same form.
  const currentShot = () => {
    const p = camera.position.clone().sub(orbit.target);
    const d = p.length();
    return {
      t: orbit.target.clone(),
      az: Math.atan2(p.x, p.z),
      el: Math.asin(clamp(p.y / d, -1, 1)),
      d,
      ox: view.ox,
      oy: view.oy,
    };
  };

  const placeCamera = s => {
    orbit.target.copy(s.t);
    camera.position.set(
      s.t.x + s.d * Math.sin(s.az) * Math.cos(s.el),
      s.t.y + s.d * Math.sin(s.el),
      s.t.z + s.d * Math.cos(s.az) * Math.cos(s.el),
    );
    camera.lookAt(orbit.target);
    view.ox = s.ox;
    view.oy = s.oy;
    camera.setViewOffset(width, height, view.ox, view.oy, width, height);
  };

  // How far people can turn and zoom from here.
  const setLimits = s => {
    const u = current >= 0 && sceneAt(current).under;
    orbit.minDistance = s.d * 0.42;
    orbit.maxDistance = current < 0 ? s.d * 1.7 : s.d * 1.8;
    orbit.minPolarAngle = u ? 95 * RAD : 12 * RAD;
    orbit.maxPolarAngle = u ? 168 * RAD : 89.2 * RAD;
  };

  // The styles in index.html follow data-mode on the body: load, overview, moving, demo or pit.
  const setMode = (m, t) => {
    body.dataset.mode = m;
    if (t) {
      body.dataset.to = t;
    } else {
      delete body.dataset.to;
    }
  };

  // Someone takes over: the tour and the automatic turning stop.
  const noteTouch = () => {
    touchedAt = sceneUniforms.uTime.value;
    tourT = 0;
    spotTour(-1);
  };
  orbit.addEventListener('start', noteTouch);
  ui.on.touch = () => {
    tourT = -6;
  };

  // Opens a demo, the pit stop or the whole car. instant: without the camera move.
  function go(i, instant) {
    if (i === current && !flight) return;
    if (i === PIT && !pit.data?.ok) {
      waitFor(instant);
      return;
    }
    if (leaving && leaving !== sceneAt(current)) finish(leaving);
    const old = current >= 0 ? sceneAt(current) : null;
    if (old) {
      old.leave();
      leaving = old;
    }
    current = i;
    touchedAt = 0;
    spotTour(-1);
    list.forEach((d, k) => d.tab.setAttribute('aria-current', k === i));
    $('pit').setAttribute('aria-pressed', i === PIT);
    $('back').textContent = i === PIT ? 'Back to car' : i < 0 ? $('back').textContent : 'Whole car';
    if (i === PIT) {
      ui.demo = null;
      ui.labels.replaceChildren();
      resetClock();
    } else if (i >= 0) {
      ui.open(list[i]);
      list[i].controls.forEach(c => {
        if (c.type !== 'hold') list[i].set(c.id, c.value);
      });
      list[i].tab.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }
    setMode('moving', i < 0 ? 'overview' : i === PIT ? 'pit' : 'demo');
    orbit.enabled = false;
    const a = currentShot();
    const b = shotFor(i);
    free = b.f;
    let da = b.az - a.az;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    flight = {
      a,
      b,
      da,
      k: 0,
      dur: instant || reducedMotion ? 0.02 : 2.1 + Math.min(1.1, Math.abs(da) * 0.35),
      entered: false,
      swap: onTrack(i) !== sceneUniforms.uTrack.value > 0.5 || i === PIT || old === pit,
      i,
    };
    if (!onTrack(i)) sim.go = false;
    const h = i < 0 ? 'whole-car' : sceneAt(i).id;
    if (location.hash.slice(1) !== h && !(i < 0 && !location.hash)) {
      skipHash = 1;
      try {
        location.hash = h;
      } catch {
        /* some viewers lock the address */
      }
      setTimeout(() => (skipHash = 0), 60);
    }
  }

  // The last step of leaving a demo.
  const finish = d => {
    d.after?.();
    if (leaving === d) leaving = null;
    dirty = 3;
  };

  let skipHash = 0;
  addEventListener('hashchange', () => {
    if (skipHash) return;
    go(indexOf(location.hash.slice(1)));
  });

  // One step of the camera move. When the place changes, the lights go down, everything is swapped in the
  // dark, and the lights come up again.
  function fly(dt) {
    flight.k = Math.min(1, flight.k + dt / flight.dur);
    if (flight.i === PIT) flight.b = withReel(shotFor(PIT));
    const e = ease(flight.k);
    const { a, b } = flight;
    const arc = Math.sin(Math.PI * e);
    placeCamera({
      t: a.t.clone().lerp(b.t, e),
      az: a.az + flight.da * e,
      el:
        a.el +
        (b.el - a.el) * e +
        arc * 0.035 * (flight.i >= 0 && !sceneAt(flight.i).under ? 1 : 0),
      d:
        Math.exp(Math.log(a.d) + (Math.log(b.d) - Math.log(a.d)) * e) *
        (1 + arc * 0.1 * Math.min(1, Math.abs(flight.da))),
      ox: a.ox + (b.ox - a.ox) * e,
      oy: a.oy + (b.oy - a.oy) * e,
    });
    if (flight.swap) {
      const k = flight.k;
      sceneUniforms.uLights.value =
        k < 0.42 ? 1 - 0.94 * smoothstep(0.05, 0.4, k) : 0.06 + 0.94 * smoothstep(0.44, 0.8, k);
      if (k > 0.42) {
        flight.swap = false;
        flight.lift = 1;
        const t = onTrack(flight.i) ? 1 : 0;
        pit.show(flight.i === PIT);
        sceneUniforms.uTrack.value = t;
        world.track.visible = !!t;
        scene.environment = t ? environments.track : environments.studio;
        dirty = 3;
      }
    } else if (flight.lift)
      sceneUniforms.uLights.value = 0.06 + 0.94 * smoothstep(0.44, 0.8, flight.k);
    if (!flight.entered && flight.i >= 0 && flight.k > 0.42) {
      flight.entered = true;
      sceneAt(flight.i).enter();
      sim.go = onTrack(flight.i);
    }
    if (flight.k >= 1) {
      const i = flight.i;
      flight = null;
      sceneUniforms.uLights.value = 1;
      if (leaving) finish(leaving);
      setLimits(b);
      orbit.enabled = true;
      orbit.update();
      setMode(i < 0 ? 'overview' : i === PIT ? 'pit' : 'demo');
      if (i >= 0) {
        (i === PIT ? $('box') : ui.panel).querySelector('h2').focus({ preventScroll: true });
      }
    }
  }

  // ---------------------------------------------------------------- points on the car, with a gentle tour until someone takes over
  const tempVector = new THREE.Vector3();
  // Where a point of the scene is in the window.
  const project = p => {
    tempVector.copy(p).project(camera);
    return {
      x: (tempVector.x * 0.5 + 0.5) * width,
      y: (-tempVector.y * 0.5 + 0.5) * height,
      f: tempVector.z < 1,
    };
  };

  const spotTour = i => {
    if (tourI === i) return;
    if (tourI >= 0) list[tourI].spotEl.classList.remove('lit');
    tourI = i;
    if (i >= 0) list[i].spotEl.classList.add('lit');
  };
  // Points sit on the side of the car you can see; each fades while it is round the back.
  let face = 1;
  let flip = 0;
  function spots(dt) {
    const want = Math.sign(camera.position.x) || 1;
    if (want !== face) {
      flip += dt;
      if (flip > 0.3) {
        face = want;
        flip = 0;
      }
    } else {
      flip = 0;
    }
    const az = Math.abs(Math.atan2(camera.position.x, camera.position.z)) / RAD;
    const hi = camera.position.y > 3.2;
    for (const d of list) {
      const q = project(tempVector.set(d.spot[0] * face, d.spot[1], d.spot[2]).clone());
      d.spotEl.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)`;
      d.spotEl.classList.toggle('away', flip > 0 || (!hi && (az < d.see[0] || az > d.see[1])));
    }
    if (!reducedMotion && !touchedAt) {
      tourT += dt;
      if (tourT > 1.8) {
        tourT = 0;
        let n = tourI;
        for (let k = 0; k < 7; k++) {
          n = (n + 1) % list.length;
          if (!list[n].spotEl.classList.contains('away')) break;
        }
        spotTour(n);
      }
    }
  }

  // ---------------------------------------------------------------- the pit stop's stopwatch and controls
  const clockNumber = $('clock').firstElementChild;
  const clockCaption = $('clock').lastElementChild;
  const SIDE = ['Front left', 'Front right', 'Rear left', 'Rear right'];
  const replayButton = $('again');
  let shown = '';

  const resetClock = () => {
    $('clock').classList.remove('done', 'flash');
    clockNumber.textContent = shown = '0.00';
    clockCaption.textContent = 'seconds stopped';
  };
  const showTime = () => {
    const s = pit.clock.toFixed(2);
    if (s !== shown) clockNumber.textContent = shown = s;
  };

  // Stopwatch and sounds follow the cues of the pit stop. at: the planned time of the cue.
  pit.onCue = (n, at) => {
    if (n === 'start') {
      resetClock();
    } else if (n === 'jack') {
      sound.clank(0.22);
    } else if (n === 'launch') {
      sound.launch();
    } else if (n.startsWith('gun')) {
      const c = pit.plan.corners[+n[3]];
      sound.gun(c.side * 0.55, at < 1 ? c.pace(0.37) - at : c.pace(1.98) - at, at > 1);
    } else if (n === 'drop') {
      showTime();
      $('clock').classList.add('done', 'flash');
      clockCaption.textContent = `${SIDE[pit.plan.slow]} was slowest`;
      sound.clank(0.5);
      $('said').textContent =
        `Pit stop done in ${shown} seconds. ${SIDE[pit.plan.slow]} was the slowest corner.`;
    }
  };

  // Loads the pit stop and prepares its shaders, so that opening it does not stutter.
  const fitPit = async () => {
    await pit.load();
    const g = pit.group;
    const v = g.visible;
    if (pit.data.ok) return;
    notMirrored.push(pit.blobs, pit.flash);
    if (pit.sidewalls) {
      Object.values(pit.sidewalls).forEach(w => {
        renderer.initTexture(w.side);
        renderer.initTexture(w.sideB);
      });
    }
    g.visible = true;
    let p;
    try {
      p = renderer.compileAsync(g, camera, scene);
    } catch {
      /* compiled on first use instead */
    }
    g.visible = v;
    post.mesh.material = post.blur;
    renderer.compile(post.scene, post.camera);
    await p;
    pit.data.ok = true;
  };

  let waiting = false;
  // The button was pressed before the pit stop was ready.
  const waitFor = async instant => {
    if (waiting) return;
    waiting = true;
    $('pit').setAttribute('aria-busy', 'true');
    try {
      await fitPit();
      waiting = false;
      go(PIT, instant);
    } catch (e) {
      console.error(e);
      waiting = false;
      $('said').textContent = 'The pit stop could not load. Check your connection and try again.';
      $('pit').title = $('said').textContent;
    }
    $('pit').removeAttribute('aria-busy');
  };

  $('pit').onclick = () => go(PIT);
  replayButton.onclick = () => pit.replay();
  $('tires').onchange = e => {
    pit.choose(e.target.value);
  };

  // ---------------------------------------------------------------- one step of the world
  let intro = reducedMotion ? 1 : 0;
  // The opening move, when the page has just loaded.
  const playIntro = dt => {
    intro = Math.min(1, intro + dt / 2.3);
    const e = 1 - (1 - intro) ** 3;
    const s = shotFor(-1);
    s.d *= 1.2 - 0.2 * e;
    s.az += 0.2 * (1 - e);
    placeCamera(s);
    sceneUniforms.uLights.value = 0.3 + 0.7 * smoothstep(0, 0.75, intro);
    if (intro >= 1) {
      sceneUniforms.uLights.value = 1;
      orbit.update();
    }
  };

  // Moves the whole scene on by dt seconds.
  function step(dt) {
    sceneUniforms.uTime.value += dt;
    if (intro < 1) {
      if (flight || touchedAt || current >= 0) {
        intro = 1;
        if (!flight) sceneUniforms.uLights.value = 1;
      } else {
        playIntro(dt);
      }
    }
    if (flight) fly(dt);
    const d = current >= 0 ? sceneAt(current) : null;
    const on = !!d && (!flight || flight.entered);
    sim.vis = approach(sim.vis, sim.go ? sim.v : 0, sim.go ? 2.6 : 3.4, dt);
    if (d && !flight && Math.abs(sim.vis - sim.v) < 60) sim.vis = approach(sim.vis, sim.v, 9, dt);
    sim.now = approach(sim.now, sim.slow, 4, dt);
    const metresPerSecond = (sim.vis / 3.6) * sim.now;
    sim.dist += metresPerSecond * dt;
    sceneUniforms.uDist.value = sim.dist % 468;
    sceneUniforms.uFar.value = (sim.dist * 0.16) % 1800;
    sceneUniforms.uSmear.value = Math.max(0, metresPerSecond * 0.0085 - 0.012);
    const wheelSpeed = metresPerSecond / 0.36;
    sim.spin += Math.min(wheelSpeed, 24) * dt;
    car.spinWheels(sim.spin);
    carUniforms.uSpin.value = smoothstep(8, 30, wheelSpeed);
    carUniforms.uLamp.value = approach(carUniforms.uLamp.value, sim.go ? 0.55 : 0.35, 2, dt);
    if (current < 0) {
      sim.heave = approach(sim.heave, 0, 4, dt);
      sim.pitch = approach(sim.pitch, 0, 4, dt);
    }
    sim.roll = d?.id === 'suspension' ? sim.roll : approach(sim.roll, 0, 5, dt);
    ui.clock = sceneUniforms.uTime.value;
    if (leaving) {
      ui.mute = true;
      leaving.tick(dt, false);
      ui.mute = false;
    }
    if (d && on) d.tick(dt, true);
    if (!d || d === pit) demos.hideArrows();
    const activeFlows = new Set(
      d
        ? {
            'front-wing': [air.fw.ribbons],
            'rear-wing': [air.rw.ribbons],
            floor: [air.floor.ribbons],
            cooling: [air.cool.ribbons],
            brakes: [air.brake.ribbons],
          }[d.id]
        : [],
    );
    for (const r of flows) {
      if (!activeFlows.has(r) && r.mesh.visible) r.tick(dt, 1, 0);
    }
    car.body.position.y = sim.heave;
    car.body.rotation.x = sim.pitch;
    car.body.rotation.z = sim.roll;
    car.body.updateMatrix();
    if (d?.solve && on) d.solve();
    car.pose();
    glass = approach(
      glass,
      d?.under && flight?.k !== undefined ? smoothstep(0.1, 0.45, flight.k) : d?.under ? 1 : 0,
      9,
      dt,
    );
    if (glass < 0.003) glass = 0;
    world.setGlass(glass);
    world.track.visible = sceneUniforms.uTrack.value > 0.5 && glass < 0.5;
    underLight.intensity = glass * 2.6;
    keyLight.intensity =
      sceneUniforms.uTrack.value > 0.5
        ? 1.25 * sceneUniforms.uLights.value
        : 1.5 * sceneUniforms.uLights.value;
    scene.environmentIntensity =
      (sceneUniforms.uTrack.value > 0.5 ? 0.95 : 1) * (0.1 + 0.9 * sceneUniforms.uLights.value);
    if (current === PIT && !flight && !touchedAt && !reducedMotion) {
      placeCamera(withReel(shotFor(PIT)));
    } else if (!flight) {
      const idle = sceneUniforms.uTime.value - touchedAt;
      if (current < 0) {
        orbit.autoRotate = !reducedMotion && intro >= 1 && (!touchedAt || idle > 14);
        orbit.autoRotateSpeed = -0.42;
      } else {
        orbit.autoRotate = !reducedMotion && !touchedAt;
        orbit.autoRotateSpeed = 0.34 * Math.cos(sceneUniforms.uTime.value * 0.32);
      }
      if (intro >= 1) orbit.update(dt);
    }
    if (d === pit && on) {
      sound.engine(pit.rpm(), pit.carNow.v);
      showTime();
    } else {
      sound.tick(sim.vis, sim.now, d?.id === 'brakes' && carUniforms.uLamp.value > 1);
    }
    if (body.dataset.mode === 'overview') spots(dt);
    ui.pin(project, width, height, free, !!d && !flight, dt);
  }

  const notMirrored = [
    world.ground,
    world.sky,
    world.track,
    world.glass,
    ...flows.map(r => r.mesh),
  ];

  let odd = 0;
  // Draws one picture.
  function draw() {
    renderer.info.reset();
    const id = current >= 0 ? sceneAt(current).id : '';
    if (pit.live) {
      pit.fadeGantry(
        Math.asin(
          clamp(
            (camera.position.y - orbit.target.y) / camera.position.distanceTo(orbit.target),
            -1,
            1,
          ),
        ),
      );
      dirty = Math.max(dirty, pit.t < pit.plan.tLaunch + 2 ? 2 : 1);
      post.streak(camera, reducedMotion ? 0 : clamp(pit.carNow.v / 24, 0, 0.85), {
        x: 0,
        y: 0.5,
        z: pit.carNow.z,
      });
    } else {
      post.move = 0;
    }
    // where parts of the car move, the shadows are redrawn in every other frame
    if (
      flight ||
      id === 'suspension' ||
      id === 'halo' ||
      id === 'rear-wing' ||
      id === 'front-wing' ||
      id === 'brakes' ||
      id === 'cooling'
    ) {
      dirty = Math.max(dirty, 1);
    }
    if (dirty > 0 && (++odd % 2 === 0 || dirty > 1)) {
      renderer.shadowMap.needsUpdate = true;
      dirty--;
    }
    for (const r of flows) {
      r.uniforms.uPx.value = ((2 * Math.tan((camera.fov * RAD) / 2)) / height) * 1.15;
    }
    camera.updateMatrixWorld();
    // slow devices do without the reflection where it is hardly seen
    const lite = (scale < 0.72 && sceneUniforms.uTrack.value > 0.5) || (pit.live && scale < 0.58);
    world.uniforms.uMirror.value = lite || glass >= 0.9 ? 0 : 1;
    if (!lite && glass < 0.9) mirror.render(renderer, scene, camera, notMirrored);
    post.render(scene, camera);
  }

  // ---------------------------------------------------------------- size, and resolution that follows the frame rate
  let scale = 1;
  let slowFrames = 0;
  let fastFrames = 0;
  let averageMs = 16;

  // Sharper than this costs time and is hardly visible.
  const maxPixelRatio = () =>
    Math.min(
      devicePixelRatio || 1,
      2,
      Math.sqrt((touchScreen ? 1.7e6 : 3.4e6) / Math.max(1, innerWidth * innerHeight)),
    );

  // keep: only the resolution has changed, so the camera stays where it is.
  function resize(keep) {
    width = innerWidth;
    height = innerHeight;
    const pr = Math.max(0.6, maxPixelRatio() * scale);
    renderer.setPixelRatio(pr);
    renderer.setSize(width, height, false);
    const w = renderer.domElement.width;
    const h = renderer.domElement.height;
    post.size(w, h, scale > 0.62 ? 4 : 2);
    const m = scale > 0.8 ? 0.55 : 0.4;
    mirror.target.setSize(Math.round(w * m), Math.round(h * m));
    camera.aspect = width / height;
    camera.fov = width / height < 1 ? 34 : 30;
    camera.updateProjectionMatrix();
    if (keep) {
      camera.setViewOffset(width, height, view.ox, view.oy, width, height);
      return;
    }
    list.forEach(d => d.labs?.forEach(l => (l.sw = 0)));
    const s = shotFor(current);
    free = s.f;
    if (flight) {
      flight.b = s;
    } else {
      placeCamera(s);
      setLimits(s);
      orbit.update();
    }
    dirty = 3;
  }

  let was = 0;
  let stuck = 0;
  // Lowers the resolution when frames take too long and raises it when there is time to spare. If that does
  // not help, the resolution is not the problem, and it goes back up.
  const followFrameRate = ms => {
    averageMs += (ms - averageMs) * 0.08;
    if (averageMs > 27) {
      if ((slowFrames += ms / 22) > 45 && scale > 0.5 && stuck < 2) {
        stuck = was && averageMs > was * 0.93 ? stuck + 1 : 0;
        was = averageMs;
        scale = stuck < 2 ? scale * 0.84 : Math.min(1, scale / 0.84);
        slowFrames = fastFrames = 0;
        resize(true);
      }
    } else {
      slowFrames = Math.max(0, slowFrames - 1);
    }
    if (averageMs < 13.5 && scale < 1) {
      if (++fastFrames > 600) {
        scale = Math.min(1, scale * 1.12);
        fastFrames = 0;
        resize(true);
      }
    }
  };

  let rs = 0;
  addEventListener('resize', () => {
    clearTimeout(rs);
    rs = setTimeout(() => resize(), 60);
  });

  // ---------------------------------------------------------------- wiring
  ui.on.go = i => go(i);
  ui.on.change = (id, v) => {
    if (onTrack(current)) {
      list[current].set(id, v);
      if (id === 'halo' && v) sound.thud();
    }
  };
  $('back').onclick = () => go(-1);
  const showUnits = () => {
    $('units').textContent = format.us ? 'mph' : 'km/h';
    $('units').setAttribute(
      'aria-label',
      `Units: ${format.us ? 'miles, pounds, Fahrenheit' : 'kilometers, kilograms, Celsius'}. Tap to change.`,
    );
  };
  showUnits();
  $('units').onclick = () => {
    format.flip();
    showUnits();
    if (onTrack(current)) {
      const d = list[current];
      const keep = Object.fromEntries(
        d.controls.filter(c => c.type === 'range').map(c => [c.id, +$('c-' + c.id).value]),
      );
      const tog = d.controls
        .filter(c => c.type === 'toggle')
        .map(c => [c.id, $('c-' + c.id).getAttribute('aria-pressed') === 'true']);
      ui.open(d);
      for (const [k, v] of tog) {
        ui.control(k, v);
      }
      for (const [k, v] of Object.entries(keep)) {
        ui.control(k, v);
      }
    }
  };
  $('sound').onclick = () => {
    const v = sound.toggle();
    $('sound').setAttribute('aria-pressed', v);
  };
  $('more').onclick = () => $('info').showModal();
  $('info').onclick = e => {
    if (e.target === $('info')) $('info').close();
  };
  addEventListener('keydown', e => {
    if ($('info').open || e.target.matches?.('input')) return;
    if (e.key === 'Escape' && current >= 0) go(-1);
    const ar = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.key
    ];
    if (ar && document.activeElement === canvas && !flight) {
      e.preventDefault();
      noteTouch();
      const s = currentShot();
      s.az += ar[0] * 0.12;
      s.el = clamp(
        s.el - ar[1] * 0.08,
        Math.PI / 2 - orbit.maxPolarAngle,
        Math.PI / 2 - orbit.minPolarAngle,
      );
      placeCamera(s);
    }
  });
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    setMode('load');
    $('load').style.opacity = 1;
    say('The graphics were interrupted. Reload the page to continue.');
  });

  // ---------------------------------------------------------------- warm up every shader, then lift the curtain
  resize();
  say('Switching on the lights');
  bar.style.width = '96%';

  // Shaders are translated when first used, which would make the first demo stutter. This gets it over
  // with.
  const warmUp = async () => {
    flows.forEach(r => (r.mesh.visible = true));
    world.track.visible = true;
    for (const g of [0, 1]) {
      car.glass(g, g);
      world.setGlass(g * 0.5);
      scene.environment = g ? environments.track : environments.studio;
      try {
        await renderer.compileAsync(scene, camera);
      } catch {
        renderer.compile(scene, camera);
      }
    }
    car.glass(0, 0);
    world.setGlass(0);
    world.track.visible = false;
    flows.forEach(r => (r.mesh.visible = false));
    scene.environment = environments.studio;
  };
  await warmUp();
  bar.style.width = '100%';

  const start = indexOf(location.hash.slice(1));
  step(0.016);
  draw();
  setMode('overview');
  resize();
  if (start >= 0) go(start, true);

  let last = performance.now();
  let running = true;
  const frame = t => {
    if (running) requestAnimationFrame(frame);
    if (document.hidden) {
      last = t;
      return;
    }
    const ms = t - last;
    last = t;
    step(Math.min(current === PIT ? 0.2 : 0.05, Math.max(0.001, ms / 1000)));
    draw();
    if (ms < 1500 && !(pit.live && pit.t > -0.4 && pit.t < pit.plan.tLaunch + 0.8)) {
      followFrameRate(Math.min(ms, 150));
    }
  };

  // A handle for the browser's console. Try exhibit.go(2), exhibit.go(-1), exhibit.pit.plan or exhibit.pause().
  window.exhibit = {
    step,
    draw,
    go,
    list,
    pit,
    PIT,
    sim,
    sceneUniforms,
    carUniforms,
    camera,
    orbit,
    car,
    world,
    ui,
    renderer,
    post,
    pause() {
      running = false;
    },
    get current() {
      return current;
    },
    get busy() {
      return !!flight;
    },
    set quality(s) {
      scale = s;
      resize(true);
    },
    get scale() {
      return scale;
    },
  };
  requestAnimationFrame(frame);
  setTimeout(() => fitPit().catch(() => {}), 2600); // get the pit stop ready in the background
}

boot().catch(e => {
  console.error(e);
  say('Something stopped the car from loading. Check your connection and reload the page.');
  $('bar').hidden = true;
});
