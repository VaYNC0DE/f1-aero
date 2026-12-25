// The seven demonstrations. Each one owns a camera shot, words, controls and a small physical model that drives the scene.
import * as T from '../lib/three.js';
import { COL, withColor, poseArm } from './car.js';

const cl = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), ss = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); }, to = (v, t, k, dt) => v + (t - v) * (1 - Math.exp(-k * dt)), RAD = Math.PI / 180;

// A solid arrow that shows how hard, and which way, a part is being pushed.
class Arrow {
  constructor(scene, color = COL.accent) { const m = new T.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }); this.m = m; this.g = new T.Group(); this.s = new T.Mesh(new T.CylinderGeometry(.0085, .0085, 1, 14).translate(0, .5, 0), m); this.h = new T.Mesh(new T.ConeGeometry(.034, .085, 24).rotateX(Math.PI).translate(0, .0425, 0), m); this.g.add(this.s, this.h); this.g.visible = false; this.g.renderOrder = 14; this.s.renderOrder = this.h.renderOrder = 14; scene.add(this.g); }
  set(x, y, z, len, a) { this.g.visible = a > .01; this.m.opacity = a * .95; this.g.position.set(x, y, z); this.s.position.y = .07; this.s.scale.y = Math.max(.02, len - .07); }
}

export function makeDemos(c) {
  const { scene, car, X, U, sim, air, world, ui, fmt, M } = c, D = [];
  const arrows = Array.from({ length: 4 }, () => new Arrow(scene)), hideArrows = () => arrows.forEach(a => a.g.visible = false);
  const people = kg => { const n = Math.max(1, Math.round(kg / 75)); return n === 1 ? 'one adult' : `${n} adults`; };
  const V = (x, y, z) => new T.Vector3(x, y, z);

  // ---------------------------------------------------------------- front wing
  { let flap = 35, speed = 250, load = 1, cur = 0, fade = 0; const DF = 490;
    D.push({ id: 'front-wing', name: 'Front wing', title: 'Front wing',
      text: 'Think of an airplane wing turned upside down. Air squeezing under it speeds up and its pressure drops, so the wing is pulled toward the track. The outer ends also push air around the front tires, keeping their messy wake away from the car.',
      law: 'The name on this wing is Daniel Bernoulli. In 1738 he showed that fluid loses pressure as it speeds up.',
      spot: [.60, .335, 2.40], see: [0, 122], shot: { t: [.40, .30, 2.02], az: 40, el: 13, hx: 1.42, hy: .86 }, tall: { t: [.38, .30, 1.98], az: 30, el: 18, hx: 1.06, hy: .80 }, pace: 'Air is slowed about 30 times so you can follow it.',
      controls: [{ id: 'flap', type: 'range', label: 'Flap angle', min: 27, max: 45, step: .5, value: 35, show: v => `${(+v).toFixed(v % 1 ? 1 : 0)}°`, lo: 'Flat', hi: 'Steep' }, { id: 'speed', type: 'range', label: 'Speed', min: 80, max: 330, step: 5, value: 250, show: v => fmt.speed(v).join(' ') }],
      stats: [{ id: 'df', label: 'Pressing the front tires down' }],
      labels: [{ text: 'Slow air, high pressure', at: () => V(.52, .40, 2.42), dir: 'up' }, { text: 'Fast air, low pressure', at: () => V(.60, .075, 2.66), dir: 'down' }, { text: 'Steered around the tire', at: () => V(1.10, .40, 1.86), dir: 'up' }],
      enter() { sim.slow = .5; fade = 0; }, leave() { X.uPress.value = 0; },
      set(id, v) { if (id === 'flap') flap = +v; else speed = +v; this.last = id; },
      tick(dt, on) {
        fade = to(fade, on ? 1 : 0, 3, dt); const want = (flap - 35) * RAD; if (Math.abs(want - cur) > 2e-4) { cur = to(cur, want, 14, dt); if (Math.abs(want - cur) < 3e-4) cur = want; load = air.fw.update(cur); car.fwFlap.rotation.x = cur; }
        sim.v = speed; const q = (sim.vis / 300) ** 2, kg = DF * load * q; X.uPress.value = fade; X.uPressF.value = cl(load * q * 1.25, .05, 1.5); X.uPressR.value = 0; air.fw.r.tick(dt, on ? .5 + sim.vis / 105 : 1, on && sim.go ? .80 : 0);
        const L = .10 + kg / 1500; arrows[0].set(.52, .385, 2.40, L, fade * .95); arrows[1].set(-.52, .385, 2.40, L, fade * .95); sim.pitch = .0030 * load * q; sim.heave = -.004 * q;
        const [n, u] = fmt.mass(kg); ui.stat('df', n, u, `Like ${people(kg)} standing on the nose`);
        ui.note(flap > 42 ? 'Too steep. The air can no longer follow the flap, so it breaks away and the wing stops gaining.' : this.last === 'speed' && speed !== 250 ? 'Speed counts twice over: go two times faster and you get four times the downforce.' : flap < 31 ? 'Flatter flaps let air slip past. Quicker on the straights, less grip in the corners.' : flap > 38 ? 'Steeper flaps throw more air upward, which pushes the wing down harder. The price is extra drag.' : 'Drag the flap angle and watch the air bend.');
      } });
  }

  // ---------------------------------------------------------------- rear wing and DRS
  { let gap = 12, cur = 12, v = 84, load = 1, fade = 0, l0 = 1; const DF = 470, ang = g => -28 * RAD * ss(0, 1, (g - 12) / 73);
    D.push({ id: 'rear-wing', name: 'Rear wing', title: 'Rear wing and DRS',
      text: 'This wing throws air upward, which presses the back tires into the road. Great in corners, but it holds the car back on straights. DRS, the drag reduction system, lifts the top flap so air slips through. In races it was allowed only within a second of the car ahead.',
      law: 'The name on this wing is Isaac Newton. Push air up, and the air pushes you down just as hard.',
      spot: [.22, .965, -2.54], see: [0, 180], shot: { t: [0, .72, -2.55], az: 141, el: 13, hx: 1.36, hy: .84 }, tall: { t: [0, .74, -2.45], az: 151, el: 17, hx: 1.02, hy: .80 }, pace: 'Air is slowed about 30 times. The straight is fast-forwarded slightly.',
      controls: [{ id: 'drs', type: 'toggle', label: 'DRS', on: 'Close DRS', off: 'Open DRS', value: false }, { id: 'gap', type: 'range', label: 'Gap in the wing', min: 12, max: 85, step: 1, value: 12, show: g => fmt.small(g).join(' '), lo: 'Closed', hi: 'Open' }],
      stats: [{ id: 'spd', label: 'Speed' }, { id: 'drag', label: 'Wing drag', meter: 1 }, { id: 'df', label: 'Push on tires', meter: 1 }],
      labels: [{ text: 'DRS flap', at: () => V(-.36, .945, -2.57), dir: 'up' }, { text: 'Air thrown upward', at: () => V(.10, 1.42, -3.55), dir: 'up', when: () => cur < 45 }, { text: 'Air slips through', at: () => V(.18, .93, -2.95), dir: 'up', when: () => cur >= 45 }],
      enter() { sim.slow = .8; fade = 0; v = 84; l0 = air.rw.load / Math.max(load, .2); }, leave() { X.uPress.value = 0; },
      set(id, x) { gap = id === 'drs' ? (x ? 85 : 12) : +x; if (id === 'drs') ui.control('gap', gap); else ui.control('drs', gap > 48); },
      tick(dt, on) {
        fade = to(fade, on ? 1 : 0, 3, dt); if (Math.abs(gap - cur) > .05) { cur = to(cur, gap, 13, dt); if (Math.abs(gap - cur) < .1) cur = gap; load = air.rw.update(ang(cur)); car.rwFlap.rotation.x = ang(cur); }
        const wing = .06 + .24 * load ** 2, CdA = 1.15 + wing, a = (683e3 / v - .6 * CdA * v * v - 600) / 880; if (on) v += a * dt * 1.7; sim.v = v * 3.6; const q = (sim.vis / 300) ** 2, kg = DF * load * q;
        X.uPress.value = fade; X.uPressF.value = 0; X.uPressR.value = cl(load * q * 1.1, .03, 1.5); air.rw.r.tick(dt, .5 + sim.vis / 105, on && sim.go ? .80 : 0); const L = .08 + kg / 1500; arrows[0].set(.26, 1.0, -2.44, L, fade * .95); arrows[1].set(-.26, 1.0, -2.44, L, fade * .95);
        sim.pitch = -.0022 * load * q; sim.heave = -.003 * q; const [n, u] = fmt.speed(v * 3.6), [m, w] = fmt.mass(kg); ui.stat('spd', n, u); ui.stat('drag', Math.round(wing / .30 * 100), '%', null, wing / .30); ui.stat('df', m, w, null, load * q / 1.25);
        ui.note(cur > 60 ? 'Open: the wing hardly fights the air, so the car keeps gaining speed. The rear is light, so the flap must close before the corner.' : cur > 25 ? 'Partly open: some air slips through, some is still thrown upward.' : 'Closed: lots of grip, but the wing drags on the car like a parachute. Open DRS and watch the speed.');
      } });
  }

  // ---------------------------------------------------------------- floor
  { let ride = 38, speed = 260, cur = .038, fade = 0, choke = 0, ph = 0, vmax = 2, tmr = 0; const f = h => 1 / (1 + (Math.max(h - .012, .002) / .040) ** 1.35), f0 = f(.030);
    D.push({ id: 'floor', name: 'Floor', title: 'Floor and ground effect', under: true,
      text: 'Two tunnels run beneath the car. The gap narrows in the middle, so air has to speed up to get through and its pressure drops. Higher pressure above then squashes the car onto the track. Most of the downforce on a 2022–25 car is made here.',
      law: 'The name on the floor is Giovanni Venturi, who studied how fluid speeds up through a narrow throat.',
      spot: [.79, .11, -.25], see: [16, 160], shot: { t: [0, .04, -.30], az: 58, el: -36, hx: 2.55, hy: 1.30 }, tall: { t: [0, .02, -.15], az: 24, el: -46, hx: 1.32, hy: 1.75 }, pace: 'You are looking up through a glass track. Air is slowed about 30 times.',
      controls: [{ id: 'ride', type: 'range', label: 'Gap to the track', min: 14, max: 90, step: 1, value: 38, show: v => fmt.small(v).join(' '), lo: 'Low', hi: 'High' }, { id: 'speed', type: 'range', label: 'Speed', min: 80, max: 330, step: 5, value: 260, show: v => fmt.speed(v).join(' ') }],
      stats: [{ id: 'df', label: 'Suction from the floor' }, { id: 'air', label: 'Air speed in the throat' }],
      labels: [{ text: 'Wide inlet', at: () => V(.52, .06, .85), dir: 'down' }, { text: 'Narrow throat: fast air, low pressure', at: () => V(.45, .05, -.40), dir: 'down' }, { text: 'Diffuser slows the air again', at: () => V(.34, .20, -2.05), dir: 'down' }],
      enter() { sim.slow = .4; fade = 0; }, leave() { X.uFloorP.value = 0; },
      set(id, v) { if (id === 'ride') ride = +v; else speed = +v; },
      tick(dt, on) {
        fade = to(fade, on ? 1 : 0, 2.6, dt); sim.v = speed; const fast = ss(170, 250, sim.vis); choke = to(choke, ss(.027, .017, cur) * fast, 5, dt); ph += dt * 9.5; const hop = choke * .012 * (Math.sin(ph) + .35 * Math.sin(ph * 2.1)); cur = to(cur, ride / 1000, 7, dt); const h = cur + Math.max(-.006, hop); tmr += dt;
        if (tmr > .045) { tmr = 0; vmax = air.floor.update(h, 1, choke * (.6 + .4 * Math.sin(ph))); } const q = (sim.vis / 300) ** 2, load = f(h) / f0 * (1 - .62 * choke), kg = 1180 * load * q;
        X.uFloorP.value = fade; X.uRide.value = h; X.uFloorLoad.value = cl(load * (.35 + q), 0, 1.6); air.floor.r.tick(dt, .5 + sim.vis / 95, on && sim.go ? .85 : 0); sim.heave = h - .045; sim.pitch = hop * .25;
        const L = .10 + kg / 3200; arrows[0].set(.50, -.05 - L, -.85, L, fade * .95); arrows[1].set(-.50, -.05 - L, -.85, L, fade * .95);
        const [n, u] = fmt.mass(kg), [a, b] = fmt.speed(sim.vis * vmax); ui.stat('df', n, u, kg > 780 ? 'More than the weight of the car' : `Like ${people(kg)} pulling down`); ui.stat('air', a, b);
        ui.note(choke > .3 ? 'Too low. The gap chokes, the suction vanishes and the car springs up, then gets sucked down again. That bouncing is called porpoising.' : ride < 32 ? 'Close to the ground is the sweet spot: a tight gap means faster air and stronger suction.' : ride > 60 ? 'Too high. Air leaks in from the sides and the tunnels stop working.' : 'Lower the car a little at a time and watch the suction climb.');
      } });
  }

  // ---------------------------------------------------------------- cooling
  { let open = .35, speed = 250, temp = 118, cur = .35, fade = 0, tmr = 0;
    D.push({ id: 'cooling', name: 'Cooling', title: 'Sidepods and cooling',
      text: 'The openings beside the driver swallow cool air and push it through radiators filled with hot coolant. The heated air escapes through slots on top and at the tail. Bigger openings cool better but add drag, so teams open only what they need.',
      law: 'The big name on the side is Lord Kelvin, whose temperature scale starts at absolute zero. Above him, Sadi Carnot worked out why every engine must throw heat away.',
      spot: [.70, .600, .42], see: [0, 118], shot: { t: [.06, .44, -.48], az: 58, el: 27, hx: 1.98, hy: 1.10 }, tall: { t: [.10, .42, -.35], az: 40, el: 40, hx: 1.08, hy: 1.25 }, pace: 'The bodywork is made transparent. Blue air is cool, orange air has picked up heat.',
      controls: [{ id: 'open', type: 'range', label: 'Cooling slots', min: 0, max: 100, step: 1, value: 35, show: v => `${v}% open`, lo: 'Shut', hi: 'Open' }, { id: 'speed', type: 'range', label: 'Speed', min: 80, max: 330, step: 5, value: 250, show: v => fmt.speed(v).join(' ') }],
      stats: [{ id: 'temp', label: 'Coolant' }, { id: 'lost', label: 'Top speed given up' }],
      labels: [{ text: 'Cool air in', at: () => V(.62, .62, .52), dir: 'up' }, { text: 'Radiator', at: () => V(.64, .45, -.10), dir: 'down' }, { text: 'Hot air out', at: () => V(.50, .66, -.55), dir: 'up' }, { text: 'Turbo hybrid V6', at: () => V(0, .55, -.84), dir: 'up' }],
      enter() { sim.slow = .5; fade = 0; }, leave() { car.glass(0, 0); }, after() { car.setGills(.12); },
      set(id, v) { if (id === 'open') open = v / 100; else speed = +v; },
      tick(dt, on) {
        fade = to(fade, on ? 1 : 0, 2.4, dt); car.glass(ss(.08, .95, fade), 0); cur = to(cur, open, 8, dt); car.setGills(cur); sim.v = speed; const kv = Math.sqrt(Math.max(sim.vis, 40) / 250), P = .5 + .5 * Math.min(1.15, sim.vis / 250), eq = 28 + 67.8 * P / ((.62 + .38 * cur) * kv); if (on && sim.go) temp = to(temp, cl(eq, 70, 152), .55, dt); const hot = cl((temp - 92) / 48);
        X.uCoolT.value = hot; tmr += dt; if (tmr > .06) { tmr = 0; air.cool.update(ss(0, 1, cur), hot); } air.cool.r.tick(dt, .7 + sim.vis / 190, on && sim.go ? .95 : 0); sim.heave = 0; sim.pitch = 0;
        const [n, u] = fmt.temp(temp), lost = 7 * cur ** 1.2, [a, b] = fmt.speed(lost, 1); ui.stat('temp', n, u, temp > 136 ? 'Overheating' : temp < 104 ? 'Cooler than it needs to be' : 'In the working range', null, temp > 136 ? 'bad' : ''); ui.stat('lost', a, b);
        ui.note(temp > 136 ? 'Far too hot. A real car would have to cut engine power to save itself. Open the slots or drive faster.' : temp < 104 ? 'Plenty of cooling, but every open slot spills air and slows the car. You could close them a little.' : `Coolant above ${fmt.us ? '212 °F' : '100 °C'} does not boil because the system is pressurized, like a pressure cooker.`);
      } });
  }

  // ---------------------------------------------------------------- brakes
  { let hold = false, duct = .5, v = 320 / 3.6, Td = 390, Tc = 380, g = 0, fade = 0, tmr = 0, auto = 0, moved = false; const k = car.corners[0], solid = ['tyre', 'rim', 'cover', 'nut'], ghosts = [];
    // the near wheel turns to glass so the disc can be seen
    const gm = (a, b) => new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uA: { value: 0 } }, vertexShader: 'varying vec3 vN, vV; void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -v.xyz; gl_Position = projectionMatrix * v; }', fragmentShader: `uniform float uA; varying vec3 vN, vV; void main(){ float f = pow(1. - abs(dot(normalize(vN), normalize(vV))), ${b.toFixed(1)}); gl_FragColor = vec4(vec3(.34, .46, .80) * (f * ${a.toFixed(2)} + ${(a * .012).toFixed(4)}) * uA, 1.); }` });
    const mats = { tyre: gm(.26, 3.2), rim: gm(.20, 1.9), cover: gm(0, 2.0), nut: gm(.2, 1.5) }; for (const p of solid) k.parts[p].children.slice().forEach(m => { const q = new T.Mesh(m.geometry, mats[p]); q.renderOrder = 13; q.visible = false; q.castShadow = false; k.parts[p].add(q); ghosts.push([m, q, p]); });
    const lamp = new T.PointLight('#dfe8ff', 0, 1.6, 1.2); lamp.position.set(1.25, .62, 2.05); scene.add(lamp); const see = a => { lamp.intensity = a * 2.6; ghosts.forEach(([m, q, p]) => { m.visible = a < .5; q.visible = a >= .02; mats[p].uniforms.uA.value = a; }); k.parts.drum.visible = a < .5; k.parts.deflector.visible = true; };
    D.push({ id: 'brakes', name: 'Brakes', title: 'Braking system',
      text: f => `Inside each wheel, pads clamp a carbon disc. Friction turns the car’s motion into heat, taking the disc from about ${f.temp(400).join(' ')} to ${f.temp(1000).join(' ')} or more in a couple of seconds. Air from a duct rushes out through hundreds of drilled holes and carries the heat away.`,
      law: 'The name on the wheels is James Joule, who proved in the 1840s that motion can be turned into heat.',
      spot: [1.0, .36, 1.80], see: [13, 152], shot: { t: [.88, .37, 1.70], az: 61, el: 9, hx: .78, hy: .50 }, tall: { t: [.88, .38, 1.74], az: 56, el: 10, hx: .52, hy: .52 }, pace: 'Braking is shown at half speed.', near: 1,
      controls: [{ id: 'brake', type: 'hold', label: 'Hold to brake' }, { id: 'duct', type: 'range', label: 'Brake duct', min: 0, max: 100, step: 1, value: 50, show: v => v < 34 ? 'Small' : v < 67 ? 'Medium' : 'Large', lo: 'Small', hi: 'Large' }],
      stats: [{ id: 'spd', label: 'Speed' }, { id: 'temp', label: 'Disc' }, { id: 'g', label: 'Braking force' }],
      labels: [{ text: 'Carbon disc', at: () => V(.85, .255, 1.68), dir: 'down' }, { text: 'Caliper', at: () => V(.88, .39, 1.95), dir: 'up' }, { text: 'Cool air in', at: () => V(.70, .42, 2.12), dir: 'up' }],
      enter() { sim.slow = .5; fade = 0; v = 320 / 3.6; Td = 390; Tc = 380; auto = 0; moved = false; hold = false; }, leave() { X.uDiscT.value = 380; hold = false; }, after() { see(0); k.parts.drum.visible = true; },
      set(id, x) { if (id === 'brake') { hold = !!x; moved = true; } else duct = x / 100; },
      tick(dt, on) {
        fade = to(fade, on ? 1 : 0, 2.6, dt); see(ss(.12, .9, fade)); if (on && sim.go) auto += dt; const demo = !moved && auto > .9 && auto < 4.6; const press = (hold || demo) && on && v > 80 / 3.6 ? 1 : 0, s = .5 * dt;
        const kmh = v * 3.6, grip = (1.55 + 3.7 * (kmh / 320) ** 2) * press; g = to(g, grip, 14, dt); const aero = .87 * v * v / 880; if (g > .05) v = Math.max(80 / 3.6, v - g * 9.81 * s); else if (on) v = Math.min(320 / 3.6, v + Math.min(11, Math.max(0, (683e3 / v - .87 * v * v) / 880)) * dt * 1.5);
        const fr = Math.max(0, g * 9.81 - aero); /* the rubbing face heats first, then heat soaks into the core, which the ducted air cools */ const q = .27 * 880 * fr * v / 1750, soak = (Td - Tc) * .9; Td = cl(Td + (q / .27 - soak - (Td - 60) * (.05 + .10 * duct) * (v / 83) ** .8 - 4.2e-11 * (Td + 273) ** 4) * s, 120, 1290); Tc += (soak * .36 - (Tc - 60) * (.055 + .185 * duct) * (v / 83) ** .8) * s;
        sim.v = v * 3.6; X.uDiscT.value = Td; X.uLamp.value = .4 + (press ? .9 : 0); tmr += dt; const h = cl((Td - 250) / 800); if (tmr > .05) { tmr = 0; air.brake.update(h, duct); } air.brake.r.tick(dt, .5 + sim.vis / 170, on && sim.go ? .85 : 0); sim.pitch = .0028 * g; sim.heave = -.0012 * g; car.travel[0] = car.travel[1] = 0;
        const [a, b] = fmt.speed(kmh), [n, u] = fmt.temp(Td); ui.stat('spd', a, b); ui.stat('temp', n, u, null, cl((Td - 100) / 1100), Td > 1080 ? 'bad' : ''); ui.stat('g', g.toFixed(1), 'g');
        ui.note(g > 3 ? `The pads are clamping. The driver is thrown forward with ${Math.round(g)} times their own weight.` : g > .4 ? 'Speed is falling, and most of that energy is going into the discs as heat.' : Td > 1080 ? 'This hot, the carbon itself starts to burn away. A bigger duct would help.' : Td > 620 ? (duct < .34 ? 'A small duct is slippery but sheds heat slowly. Watch how long the glow lasts.' : 'The glow fades as air pulls heat out through the holes.') : moved ? 'Try a stop with a small duct, then a large one, and compare how fast the disc cools.' : 'Press and hold the button to stop from top speed.');
      } });
  }

  // ---------------------------------------------------------------- suspension
  { let stiff = .5, speed = 150, fade = 0, trace = [], air_t = 0, tot = 0, contact = 1; const inner = new T.Group(); car.body.add(inner); inner.visible = false;
    const st = (col, r, m = 0) => { const q = new T.MeshStandardMaterial({ color: col, roughness: r, metalness: m }); return q; }, red = st(COL.accent, .35, .3), steel = st('#c9ccd2', .28, 1), yel = st('#eef1f4', .4, .1), dark = st('#16181d', .5, .4);
    // curb: painted blocks with a saw-tooth top, looping under the left-hand wheels
    const LEN = 15, GAP = 13, LOOP = LEN + GAP, PER = 1.25, prof = z => { const s = ((z % LOOP) + LOOP) % LOOP; if (s > LEN) return 0; const e = ss(0, 1.1, s) * ss(LEN, LEN - 1.1, s), f = (s / PER) % 1; return e * (.018 + .034 * (f < .78 ? f / .78 : (1 - f) / .22)); };
    const kn = 520, kx = [.52, .56, .62, 1.12, 1.20, 1.42], kh = [0, .55, 1, 1, .8, .55]; const kp = [], kc = [], ki = [];
    for (let i = 0; i <= kn; i++) { const z = i / kn * LEN, h = prof(z), blk = Math.floor(z / PER) % 2, col = new T.Color(blk ? COL.red : '#e9ebef'); kx.forEach((x, j) => { kp.push(x, Math.max(.001, h * kh[j]), z); kc.push(col.r, col.g, col.b); if (i < kn && j < kx.length - 1) { const a = i * kx.length + j, b = a + kx.length; ki.push(a, b, a + 1, a + 1, b, b + 1); } }); }
    const kg_ = new T.BufferGeometry(); kg_.setAttribute('position', new T.Float32BufferAttribute(kp, 3)); kg_.setAttribute('color', new T.Float32BufferAttribute(kc, 3)); kg_.setIndex(ki); const kf = kg_.toNonIndexed(); kf.computeVertexNormals(); const km = new T.MeshStandardMaterial({ vertexColors: true, roughness: .72, transparent: true }); const curbs = [0, 1, 2].map(() => { const m = new T.Mesh(kf, km); m.receiveShadow = true; m.visible = false; scene.add(m); return m; });
    // the hidden mechanism: rocker, torsion bar, damper-and-spring link across the nose
    const side = [1, -1].map(sg => { const R = V(.085 * sg, .500, 1.770), a0 = V(.065 * sg, .048, 0), b0 = V(-.036 * sg, .062, 0); const rk = new T.Group(); rk.position.copy(R); const sh = new T.Shape(); sh.moveTo(-.018 * sg, -.018); sh.lineTo(a0.x + .012 * sg, a0.y - .014); sh.lineTo(a0.x + .006 * sg, a0.y + .016); sh.lineTo(b0.x + .010 * sg, b0.y + .012); sh.lineTo(b0.x - .014 * sg, b0.y); sh.closePath(); const eg = new T.ExtrudeGeometry(sh, { depth: .016, bevelEnabled: true, bevelSize: .003, bevelThickness: .003, bevelSegments: 2 }); eg.translate(0, 0, -.008); rk.add(new T.Mesh(eg, red)); for (const q of [[0, 0, .017, .044], [a0.x, a0.y, .010, .034], [b0.x, b0.y, .009, .034]]) { const m = new T.Mesh(new T.CylinderGeometry(q[2], q[2], q[3], 20).rotateX(Math.PI / 2), steel); m.position.set(q[0], q[1], 0); rk.add(m); } inner.add(rk);
      const tg = new T.CylinderGeometry(.0115, .0115, .40, 12, 24, false).rotateX(Math.PI / 2).toNonIndexed(), cc = []; const tp = tg.attributes.position; for (let i = 0; i < tp.count; i += 3) { const x = (tp.getX(i) + tp.getX(i + 1) + tp.getX(i + 2)) / 3, y = (tp.getY(i) + tp.getY(i + 1) + tp.getY(i + 2)) / 3, s = Math.floor((Math.atan2(y, x) / Math.PI / 2 + .5) * 12) % 3 === 0, q = new T.Color(s ? COL.accent : '#b9bdc6'); for (let j = 0; j < 3; j++) cc.push(q.r, q.g, q.b); } tg.setAttribute('color', new T.Float32BufferAttribute(cc, 3)); tg.computeVertexNormals(); const bar = new T.Mesh(tg, new T.MeshStandardMaterial({ vertexColors: true, roughness: .35, metalness: .4 })); bar.position.set(R.x, R.y, R.z - .215); inner.add(bar); const an = new T.Mesh(new T.BoxGeometry(.045, .045, .03), dark); an.position.set(R.x, R.y, R.z - .425); inner.add(an);
      return { sg, R, a0, b0, rk, bar, base: tp.array.slice(), phi: 0 }; });
    const coil = (() => { const n = 260, pts = []; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2 * 6.5; pts.push(V(i / n - .5, Math.cos(a) * .021, Math.sin(a) * .021)); } return new T.TubeGeometry(new T.CatmullRomCurve3(pts), 300, .0042, 8); })(); const spring = new T.Mesh(coil, yel), rod = new T.Mesh(new T.CylinderGeometry(.007, .007, 1, 14).rotateZ(Math.PI / 2), steel), tube = new T.Mesh(new T.CylinderGeometry(.0135, .0135, .062, 20).rotateZ(Math.PI / 2), dark); inner.add(spring, rod, tube); inner.traverse(o => { if (o.isMesh) o.castShadow = false; });
    const rod0 = side.map((s, i) => { const arm = car.corners[i].arms.find(a => a.name === 'push rod'); return { arm, L: arm.o.distanceTo(V(s.R.x + s.a0.x, s.R.y + s.a0.y, 1.770)) }; });
    const solve = () => { side.forEach((s, i) => { const r = rod0[i], o = r.arm.o.clone(); o.y += car.travel[i]; o.applyMatrix4(new T.Matrix4().copy(car.body.matrix).invert()); const f = p => { const c = Math.cos(p), n = Math.sin(p); return Math.hypot(s.R.x + s.a0.x * c - s.a0.y * n - o.x, s.R.y + s.a0.x * n + s.a0.y * c - o.y, 1.770 - o.z) - r.L; }; let p = s.phi; for (let q = 0; q < 6; q++) { const e = f(p), d = (f(p + 1e-4) - e) / 1e-4; if (Math.abs(d) < 1e-6) break; p -= cl(e / d, -.15, .15); } s.phi = cl(p, -.9, .9); s.rk.rotation.z = s.phi; const c = Math.cos(s.phi), n = Math.sin(s.phi); r.arm.i.set(s.R.x + s.a0.x * c - s.a0.y * n, s.R.y + s.a0.x * n + s.a0.y * c, 1.770);
        const P = s.bar.geometry.attributes.position, B = s.base; for (let q = 0; q < P.count; q++) { const x = B[q * 3], y = B[q * 3 + 1], z = B[q * 3 + 2], a = s.phi * 2.2 * (z / .40 + .5), ca = Math.cos(a), sa = Math.sin(a); P.setXY(q, x * ca - y * sa, x * sa + y * ca); } P.needsUpdate = true; s.tip = V(s.R.x + s.b0.x * c - s.b0.y * n, s.R.y + s.b0.x * n + s.b0.y * c, 1.770); });
      const [a, b] = [side[0].tip, side[1].tip], mid = a.clone().add(b).multiplyScalar(.5), L = a.distanceTo(b), an = Math.atan2(a.y - b.y, a.x - b.x); for (const m of [spring, rod, tube]) { m.position.copy(mid); m.rotation.z = an; } spring.scale.x = Math.max(.02, L - .012); rod.scale.x = L; };
    const w = [0, 2].map(() => ({ zu: 0, vu: 0, zs: 0, vs: 0, F: 1 })), Fst = 212 * 9.81 + 1500;
    const step = (q, yr, h) => { const mu = 22, ms = 190, ks = (70 + 430 * stiff ** 1.6) * 1e3, cs = 2 * .55 * Math.sqrt(ks * ms) * .55, kt = 2.6e5, x0 = Fst / kt, pen = yr - q.zu + x0, Ft = Math.max(0, kt * pen - (pen > 0 ? 350 * q.vu : 0)), Fs = ks * (q.zu - q.zs) + cs * (q.vu - q.vs); q.vu += (Ft - Fst - Fs) / mu * h; q.vs += (Fs - 9e4 * q.zs * .35) / ms * h; q.zu += q.vu * h; q.zs += q.vs * h; q.F = Ft / Fst; };
    const env = z => { let m = -1; for (let i = -4; i <= 4; i++) { const s = i * .05; m = Math.max(m, prof(z + s) - (.36 - Math.sqrt(.1296 - s * s))); } return Math.max(0, m); };
    D.push({ id: 'suspension', name: 'Suspension', title: 'Suspension',
      text: 'When a tire hits a curb, the wheel jumps and a push rod turns a small rocker hidden in the nose. The rocker twists a springy steel bar that soaks up the hit, then pushes the tire back onto the road. A tire in the air has no grip.',
      law: 'The name beside the front wheel is Robert Hooke. In 1678 he wrote that a spring pushes back in proportion to how far you bend it.',
      spot: [.43, .555, 1.70], see: [0, 112], shot: { t: [.52, .36, 1.74], az: 37, el: 25, hx: .88, hy: .60 }, tall: { t: [.52, .36, 1.74], az: 33, el: 27, hx: .66, hy: .60 }, pace: 'Slow motion, about eight times slower than real life.', near: 1,
      controls: [{ id: 'stiff', type: 'range', label: 'Springs', min: 0, max: 100, step: 1, value: 45, show: v => v < 25 ? 'Soft' : v < 60 ? 'Medium' : v < 85 ? 'Stiff' : 'Very stiff', lo: 'Soft', hi: 'Stiff' }, { id: 'speed', type: 'range', label: 'Speed over the curb', min: 60, max: 260, step: 5, value: 150, show: v => fmt.speed(v).join(' ') }],
      stats: [{ id: 'grip', label: 'Tire touching the road' }, { id: 'sink', label: 'Car sinks at top speed' }], trace: 'Load on the front left tire',
      labels: [{ text: 'Push rod', at: () => V(.42, .40, 1.79), dir: 'down' }, { text: 'Rocker', at: () => V(.12, .56, 1.78), dir: 'up' }, { text: 'Torsion bar', at: () => V(.085, .505, 1.50), dir: 'up' }],
      enter() { sim.slow = .12; fade = 0; stiff = .45; trace = []; air_t = tot = 0; inner.visible = true; curbs.forEach(m => m.visible = true); car.corners.forEach((k, i) => { if (i < 2) k.arms.find(a => a.name === 'push rod').i.set(side[i].R.x + side[i].a0.x, side[i].R.y + side[i].a0.y, 1.770); }); },
      leave() { car.glass(0, 0); }, after() { inner.visible = false; curbs.forEach(m => m.visible = false); w.forEach(q => { q.zu = q.vu = q.zs = q.vs = 0; }); side.forEach(s => s.phi = 0); car.travel.fill(0); sim.heave = sim.pitch = sim.roll = 0; },
      set(id, v) { if (id === 'stiff') stiff = v / 100; else speed = +v; air_t = tot = 0; },
      tick(dt, on) {
        fade = to(fade, on ? 1 : 0, 2.6, dt); car.glass(0, ss(.08, .95, fade)); km.opacity = ss(.2, .8, fade); sim.v = speed; const d = sim.dist; let k0 = Math.floor((d - 9) / LOOP); curbs.forEach((m, i) => { m.position.z = (k0 + i) * LOOP - d; });
        // The track moves towards -Z, so a point under the front axle reads the profile at (axle + distance).
        const T_ = on ? dt * sim.slow : dt * .12, n = Math.max(1, Math.ceil(T_ / 4e-4)), h = T_ / n, vm = sim.vis / 3.6, amp = ss(.35, .9, fade); for (let i = 0; i < n; i++) { const dd = d - vm * (T_ - i * h); step(w[0], env(1.80 + dd) * amp, h); step(w[1], env(-1.80 + dd) * amp, h); if (on && sim.go) { tot += h; if (w[0].F < .02) air_t += h; if (tot > .55) { tot *= .5; air_t *= .5; } } }
        car.travel[0] = cl(w[0].zu, -.03, .09); car.travel[2] = cl(w[1].zu, -.03, .09); car.travel[1] = w[0].zs * .10; car.travel[3] = w[1].zs * .10; const f = w[0].zs, r = w[1].zs; sim.heave = (f + r) * .27; sim.pitch = -(f - r) / 3.6 * .55; sim.roll = (f + r) * .5 / 1.65 * .55; this.solve = solve;
        contact = 1 - air_t / Math.max(tot, .02); trace.push(cl(w[0].F, 0, 3.2)); if (trace.length > 170) trace.shift(); ui.trace(trace, 3.2); ui.stat('grip', Math.round(contact * 100), '%', contact > .97 ? 'Hardly leaves the ground' : contact > .86 ? 'Brief hops between the ridges' : 'Skipping through the air', null, contact < .80 ? 'bad' : ''); const sink = 4600 / (70 + 430 * stiff ** 1.6), [a, b] = fmt.small(sink); ui.stat('sink', a, b, 'Downforce squashes the springs', null, sink > 45 ? 'bad' : '');
        ui.note(stiff > .84 ? 'Very stiff: the car holds its height, which the floor loves, but the tire skips off each ridge and loses grip.' : stiff < .25 ? 'Soft: the tire follows the curb well, but at top speed downforce would squash the car down and upset the floor.' : 'A compromise. Teams run cars as stiff as the driver and tires can stand, to keep the floor at a steady height.');
      } });
  }

  // ---------------------------------------------------------------- halo
  { let on_ = true, speed = 225, p = 0, play = true, fade = 0, wait = 0, P = null; const Y0 = 1.10, HC = [.875, .672], R = .36 + .024, wheel = new T.Group(); ['tyre', 'rim'].forEach(n => car.corners[0].parts[n].children.forEach(m => { if (m.material.type !== 'ShaderMaterial') { const q = m.clone(); q.visible = true; wheel.add(q); } })); wheel.visible = false; scene.add(wheel);
    const NP = 90, sg = new T.BufferGeometry(), sp = new Float32Array(NP * 3), sv = Array.from({ length: NP }, (_, i) => { const a = i * 2.399, u = (i % 13) / 13; return [Math.sin(a) * (4 + 9 * u), 5 + 17 * ((i * 7) % 11) / 11, -6 + 22 * ((i * 5) % 17) / 17 * Math.cos(a)]; }); sg.setAttribute('position', new T.BufferAttribute(sp, 3)); const sm = new T.PointsMaterial({ color: '#ffb347', size: .016, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }), sparks = new T.Points(sg, sm); sparks.frustumCulled = false; sparks.visible = false; scene.add(sparks);
    const ghost = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ color: COL.red, transparent: true, opacity: 0, depthWrite: false })); ghost.renderOrder = 13; scene.add(ghost);
    // Stiff contact between a 20 kg wheel and the hoop, integrated in 20 microsecond steps.
    const build = () => { const v0 = speed / 3.6, h = 2e-5, m = 20, I = .5 * m * .30 ** 2, k = 2.4e7; let y = Y0, z = 4.6, vy = 0, vz = -v0, w = v0 / .36 * .55, a = 0, t = 0, hit = null; const out = []; for (let i = 0; i < 9000; i++) { if (on_) { const dy = y - HC[0], dz = z - HC[1], d = Math.hypot(dy, dz); if (d < R) { const ny = dy / d, nz = dz / d, vn = vy * ny + vz * nz, F = Math.max(0, k * (R - d) * (vn < 0 ? 1 : .34)), ft = .25 * F, tx = -nz, ty = ny, vt = vy * tx + vz * ty; hit ||= { t, y: HC[0] + ny * .02, z: HC[1] + nz * .02 }; vy += (F * ny - ft * Math.sign(vt) * tx * .4) / m * h; vz += (F * nz - ft * Math.sign(vt) * ty * .4) / m * h; w += ft * .36 / I * h * .5; } } vy -= 9.81 * h; y += vy * h; z += vz * h; a += w * h; t += h; if (i % 10 === 0) out.push([t, y, z, a]); if (y > 4.2 || z < -4 || t > .16) break; if (!on_ && z < .752 && !hit) { hit = { t, stop: 1 }; break; } }
      const tc = hit ? hit.t : t, te = out.at(-1)[0]; P = { out, tc, te, hit }; ghost.geometry.dispose(); const n = 40, z1 = on_ ? .10 : z + .05; ghost.geometry = new T.TubeGeometry(new T.LineCurve3(V(0, Y0 - .14, 4.6), V(0, Y0 - .14 - (on_ ? .10 : .02), z1)), n, .006, 8); };
    // progress 0..1 maps to simulated time, slowing down around the impact
    const time = q => { const { tc, te } = P, a = .56; return q < a ? tc * (1 - (1 - q / a) ** 1.35) : tc + (te - tc) * ((q - a) / (1 - a)) ** 2.1; };
    D.push({ id: 'halo', name: 'Halo', title: 'Halo',
      text: f => `This titanium hoop weighs about ${f.mass(7).join(' ')} and guards the driver’s head. It is fixed to the chassis at three points, so a blow is spread into the strongest part of the car. It must withstand 125 kilonewtons, roughly the weight of 12 tonnes.`,
      law: 'The name on the hoop is Thomas Young, who gave engineers a number for how stiff a material is.',
      spot: [.26, .905, .42], see: [0, 180], shot: { t: [0, .98, .86], az: 58, el: 11, hx: 1.36, hy: .78 }, tall: { t: [0, .98, .74], az: 47, el: 13, hx: .92, hy: .82 }, pace: 'Slow motion, about 60 times slower than real life. The track is frozen.',
      controls: [{ id: 'halo', type: 'toggle', label: 'Halo', on: 'Remove the halo', off: 'Fit the halo', value: true, quiet: true }, { id: 'speed', type: 'range', label: 'Speed of the loose wheel', min: 100, max: 300, step: 5, value: 225, show: v => fmt.speed(v).join(' ') }, { id: 'time', type: 'range', label: 'Moment', min: 0, max: 1000, step: 1, value: 0, show: v => v < 540 ? 'Before' : v < 600 ? 'Impact' : 'After', play: true }],
      stats: [{ id: 'e', label: 'Energy to stop' }, { id: 'gap', label: 'Closest to the helmet' }],
      labels: [{ text: 'Titanium hoop', at: () => V(.30, .89, .30), dir: 'up', when: () => on_ }, { text: 'Load flows into the chassis', at: () => V(.29, .70, -.13), dir: 'down', when: () => on_ && p > .56 }, { text: 'Loose wheel', at: () => wheel.position.clone().add(V(0, .36, 0)), dir: 'up', when: () => p < .54 }],
      enter() { sim.slow = 0; sim.v = 0; fade = 0; p = 0; play = true; wait = 0; wheel.visible = sparks.visible = true; build(); }, leave() { X.uStress.value = 0; car.halo.visible = true; }, after() { wheel.visible = sparks.visible = ghost.visible = false; on_ = true; },
      set(id, v) { if (id === 'halo') { on_ = !!v; build(); p = 0; wait = 0; play = true; ui.control('play', true); } else if (id === 'speed') { speed = +v; build(); p = Math.min(p, .30); play = true; ui.control('play', true); } else if (id === 'time') { p = v / 1000; play = false; ui.control('play', false); } else if (id === 'play') { play = !!v; if (play && p >= .999) p = 0; } },
      tick(dt, on) {
        fade = to(fade, on ? 1 : 0, 2.6, dt); car.halo.visible = !on || on_ || fade < .4; if (on && sim.go && play) { if (p < 1) p = Math.min(1, p + dt / (p > .52 && p < .66 ? 7.5 : 4.4)); else if ((wait += dt) > (on_ ? 1.6 : 3.2)) { p = 0; wait = 0; } ui.control('time', Math.round(p * 1000)); }
        const t = time(p), O = P.out, i = Math.min(O.length - 1, Math.max(0, Math.round(t / (O.at(-1)[0]) * (O.length - 1)))), [, y, z, a] = O[i]; wheel.position.set(0, y, z); wheel.rotation.x = -a; wheel.visible = fade > .25; const after = on_ ? cl((t - P.tc) / .0004) : 0, s = after * Math.exp(-Math.max(0, t - P.tc) / .030); const E = .5 * 20 * (speed / 3.6) ** 2 / 1000;
        X.uStress.value = on ? fade * after * (.42 + .58 * s) : 0; X.uHit.value.set(0, HC[0], HC[1], cl(E / 42, .35, 1.25) * (.35 + .65 * s)); const ts = Math.max(0, t - P.tc); for (let q = 0; q < NP; q++) { sp[q * 3] = sv[q][0] * ts; sp[q * 3 + 1] = HC[0] + .02 + sv[q][1] * ts - 4.9 * ts * ts; sp[q * 3 + 2] = HC[1] + .03 + sv[q][2] * ts; } sg.attributes.position.needsUpdate = true; sm.opacity = on_ ? after * Math.exp(-ts / .018) * fade : 0; ghost.visible = fade > .3; ghost.material.opacity = fade * (on_ ? .22 : .75);
        let near = 9; const n = Math.max(1, i); for (let q = 0; q < n; q += 4) near = Math.min(near, Math.hypot(O[q][1] - .752, O[q][2] - .118) - .36 - .135); sim.heave = -.004 * s; sim.pitch = .0015 * s; ui.stat('e', E.toFixed(0), 'kJ', `Like a one-tonne car at ${fmt.speed(Math.sqrt(2 * E) * 3.6).join(' ')}`); const [g, u] = fmt.small(Math.max(0, near) * 100, 0, 'cm'); ui.stat('gap', on_ || p < .55 ? g : '0', u, null, null, !on_ && p > .55 ? 'bad' : '');
        ui.note(!on_ ? (p > .5 ? 'Paused before contact. Without the halo, nothing stands between the wheel and the driver.' : 'The red line shows where the wheel is heading.') : p > .58 ? 'The hoop takes the hit and flings the wheel up and away. Colors show the load running into the mounts.' : 'The FIA tested the idea by firing a wheel at it at 225 km/h. Drag Moment to move through time.'.replace('225 km/h', fmt.speed(225).join(' ')));
      } });
  }
  return { list: D, hideArrows };
}
