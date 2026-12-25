// The seven demonstrations. Each one owns a camera shot, words, controls and a small physical model that drives the scene.
import * as THREE from '../lib/three.js';
import { COLORS } from './car.js';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// Moves v towards t. k: how eagerly. The result is the same at any frame rate.
const approach = (v, t, k, dt) => v + (t - v) * (1 - Math.exp(-k * dt));
const RAD = Math.PI / 180;

// A solid arrow that shows how hard, and which way, a part is being pushed.
class Arrow {
  constructor(scene, color = COLORS.accent) {
    const m = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    this.material = m;
    this.group = new THREE.Group();
    this.shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0085, 0.0085, 1, 14).translate(0, 0.5, 0),
      m,
    );
    this.head = new THREE.Mesh(
      new THREE.ConeGeometry(0.034, 0.085, 24).rotateX(Math.PI).translate(0, 0.0425, 0),
      m,
    );
    this.group.add(this.shaft, this.head);
    this.group.visible = false;
    this.group.renderOrder = 14;
    this.shaft.renderOrder = this.head.renderOrder = 14;
    scene.add(this.group);
  }

  set(x, y, z, len, a) {
    this.group.visible = a > 0.01;
    this.material.opacity = a * 0.95;
    this.group.position.set(x, y, z);
    this.shaft.position.y = 0.07;
    this.shaft.scale.y = Math.max(0.02, len - 0.07);
  }
}

// Each demo is an object:
//   id, name, title, text, law, pace     the words on the page
//   spot, see         its point on the car, and the camera angles from which that point is in view
//   shot, tall        the camera for wide and for tall screens: target t, angle az and height el in degrees, and how much
//                     must fit in the picture, hx by hy meters either side of the target
//   controls, stats, labels, trace       what the panel shows
//   set(id, value)    a control has been moved
//   tick(dt, on)      one step of dt seconds; on is false while the demo fades out
//   enter, leave, after                  on opening, when closing starts, and when it is done
export function makeDemos({ scene, car, carUniforms, sim, air, ui, format }) {
  const list = [];
  const arrows = Array.from({ length: 4 }, () => new Arrow(scene));
  const hideArrows = () => arrows.forEach(a => (a.group.visible = false));

  // a weight, told in people
  const people = kg => {
    const n = Math.max(1, Math.round(kg / 75));
    return n === 1 ? 'one adult' : `${n} adults`;
  };
  const vec = (x, y, z) => new THREE.Vector3(x, y, z);

  // ---------------------------------------------------------------- front wing
  {
    let flap = 35;
    let speed = 250;
    let load = 1;
    let cur = 0;
    let fade = 0;
    const DF = 490; // kg of downforce at 300 km/h with the standard flap
    list.push({
      id: 'front-wing',
      name: 'Front wing',
      title: 'Front wing',
      text: 'Think of an airplane wing turned upside down. Air squeezing under it speeds up and its pressure drops, so the wing is pulled toward the track. The outer ends also push air around the front tires, keeping their messy wake away from the car.',
      law: 'The name on this wing is Daniel Bernoulli. In 1738 he showed that fluid loses pressure as it speeds up.',
      spot: [0.6, 0.335, 2.4],
      see: [0, 122],
      shot: { t: [0.4, 0.3, 2.02], az: 40, el: 13, hx: 1.42, hy: 0.86 },
      tall: { t: [0.38, 0.3, 1.98], az: 30, el: 18, hx: 1.06, hy: 0.8 },
      pace: 'Air is slowed about 30 times so you can follow it.',
      controls: [
        {
          id: 'flap',
          type: 'range',
          label: 'Flap angle',
          min: 27,
          max: 45,
          step: 0.5,
          value: 35,
          show: v => `${(+v).toFixed(v % 1 ? 1 : 0)}°`,
          lo: 'Flat',
          hi: 'Steep',
        },
        {
          id: 'speed',
          type: 'range',
          label: 'Speed',
          min: 80,
          max: 330,
          step: 5,
          value: 250,
          show: v => format.speed(v).join(' '),
        },
      ],
      stats: [{ id: 'df', label: 'Pressing the front tires down' }],
      labels: [
        { text: 'Slow air, high pressure', at: () => vec(0.52, 0.4, 2.42), dir: 'up' },
        { text: 'Fast air, low pressure', at: () => vec(0.6, 0.075, 2.66), dir: 'down' },
        { text: 'Steered around the tire', at: () => vec(1.1, 0.4, 1.86), dir: 'up' },
      ],
      enter() {
        sim.slow = 0.5;
        fade = 0;
      },
      leave() {
        carUniforms.uPress.value = 0;
      },
      set(id, v) {
        if (id === 'flap') {
          flap = +v;
        } else {
          speed = +v;
        }
        this.last = id;
      },
      tick(dt, on) {
        fade = approach(fade, on ? 1 : 0, 3, dt);
        const want = (flap - 35) * RAD;
        if (Math.abs(want - cur) > 2e-4) {
          cur = approach(cur, want, 14, dt);
          if (Math.abs(want - cur) < 3e-4) cur = want;
          load = air.fw.update(cur);
          car.fwFlap.rotation.x = cur;
        }
        sim.v = speed;
        const q = (sim.vis / 300) ** 2;
        const kg = DF * load * q;
        carUniforms.uPress.value = fade;
        carUniforms.uPressF.value = clamp(load * q * 1.25, 0.05, 1.5);
        carUniforms.uPressR.value = 0;
        air.fw.ribbons.tick(dt, on ? 0.5 + sim.vis / 105 : 1, on && sim.go ? 0.8 : 0);
        const L = 0.1 + kg / 1500;
        arrows[0].set(0.52, 0.385, 2.4, L, fade * 0.95);
        arrows[1].set(-0.52, 0.385, 2.4, L, fade * 0.95);
        sim.pitch = 0.003 * load * q;
        sim.heave = -0.004 * q;
        const [n, u] = format.mass(kg);
        ui.stat('df', n, u, `Like ${people(kg)} standing on the nose`);
        ui.note(
          flap > 42
            ? 'Too steep. The air can no longer follow the flap, so it breaks away and the wing stops gaining.'
            : this.last === 'speed' && speed !== 250
              ? 'Speed counts twice over: go two times faster and you get four times the downforce.'
              : flap < 31
                ? 'Flatter flaps let air slip past. Quicker on the straights, less grip in the corners.'
                : flap > 38
                  ? 'Steeper flaps throw more air upward, which pushes the wing down harder. The price is extra drag.'
                  : 'Drag the flap angle and watch the air bend.',
        );
      },
    });
  }

  // ---------------------------------------------------------------- rear wing and DRS
  {
    let gap = 12;
    let cur = 12;
    let v = 84;
    let load = 1;
    let fade = 0;
    const DF = 470; // kg of downforce at 300 km/h with DRS closed
    // from the gap in mm to the angle of the flap
    const ang = g => -28 * RAD * smoothstep(0, 1, (g - 12) / 73);
    list.push({
      id: 'rear-wing',
      name: 'Rear wing',
      title: 'Rear wing and DRS',
      text: 'This wing throws air upward, which presses the back tires into the road. Great in corners, but it holds the car back on straights. DRS, the drag reduction system, lifts the top flap so air slips through. In races it was allowed only within a second of the car ahead.',
      law: 'The name on this wing is Isaac Newton. Push air up, and the air pushes you down just as hard.',
      spot: [0.22, 0.965, -2.54],
      see: [0, 180],
      shot: { t: [0, 0.72, -2.55], az: 141, el: 13, hx: 1.36, hy: 0.84 },
      tall: { t: [0, 0.74, -2.45], az: 151, el: 17, hx: 1.02, hy: 0.8 },
      pace: 'Air is slowed about 30 times. The straight is fast-forwarded slightly.',
      controls: [
        { id: 'drs', type: 'toggle', label: 'DRS', on: 'Close DRS', off: 'Open DRS', value: false },
        {
          id: 'gap',
          type: 'range',
          label: 'Gap in the wing',
          min: 12,
          max: 85,
          step: 1,
          value: 12,
          show: g => format.small(g).join(' '),
          lo: 'Closed',
          hi: 'Open',
        },
      ],
      stats: [
        { id: 'spd', label: 'Speed' },
        { id: 'drag', label: 'Wing drag', meter: 1 },
        { id: 'df', label: 'Push on tires', meter: 1 },
      ],
      labels: [
        { text: 'DRS flap', at: () => vec(-0.36, 0.945, -2.57), dir: 'up' },
        {
          text: 'Air thrown upward',
          at: () => vec(0.1, 1.42, -3.55),
          dir: 'up',
          when: () => cur < 45,
        },
        {
          text: 'Air slips through',
          at: () => vec(0.18, 0.93, -2.95),
          dir: 'up',
          when: () => cur >= 45,
        },
      ],
      enter() {
        sim.slow = 0.8;
        fade = 0;
        v = 84;
      },
      leave() {
        carUniforms.uPress.value = 0;
      },
      set(id, x) {
        gap = id === 'drs' ? (x ? 85 : 12) : +x;
        if (id === 'drs') {
          ui.control('gap', gap);
        } else {
          ui.control('drs', gap > 48);
        }
      },
      tick(dt, on) {
        fade = approach(fade, on ? 1 : 0, 3, dt);
        if (Math.abs(gap - cur) > 0.05) {
          cur = approach(cur, gap, 13, dt);
          if (Math.abs(gap - cur) < 0.1) cur = gap;
          load = air.rw.update(ang(cur));
          car.rwFlap.rotation.x = ang(cur);
        }
        const wing = 0.06 + 0.24 * load ** 2;
        const CdA = 1.15 + wing;
        // (engine push - air drag - rolling drag) / mass, for 683 kW and 880 kg
        const a = (683e3 / v - 0.6 * CdA * v * v - 600) / 880;
        if (on) v += a * dt * 1.7;
        sim.v = v * 3.6;
        const q = (sim.vis / 300) ** 2;
        const kg = DF * load * q;
        carUniforms.uPress.value = fade;
        carUniforms.uPressF.value = 0;
        carUniforms.uPressR.value = clamp(load * q * 1.1, 0.03, 1.5);
        air.rw.ribbons.tick(dt, 0.5 + sim.vis / 105, on && sim.go ? 0.8 : 0);
        const L = 0.08 + kg / 1500;
        arrows[0].set(0.26, 1.0, -2.44, L, fade * 0.95);
        arrows[1].set(-0.26, 1.0, -2.44, L, fade * 0.95);
        sim.pitch = -0.0022 * load * q;
        sim.heave = -0.003 * q;
        const [n, u] = format.speed(v * 3.6);
        const [m, w] = format.mass(kg);
        ui.stat('spd', n, u);
        ui.stat('drag', Math.round((wing / 0.3) * 100), '%', null, wing / 0.3);
        ui.stat('df', m, w, null, (load * q) / 1.25);
        ui.note(
          cur > 60
            ? 'Open: the wing hardly fights the air, so the car keeps gaining speed. The rear is light, so the flap must close before the corner.'
            : cur > 25
              ? 'Partly open: some air slips through, some is still thrown upward.'
              : 'Closed: lots of grip, but the wing drags on the car like a parachute. Open DRS and watch the speed.',
        );
      },
    });
  }

  // ---------------------------------------------------------------- floor
  {
    let ride = 38;
    let speed = 260;
    let cur = 0.038;
    let fade = 0;
    let choke = 0;
    let ph = 0;
    let vmax = 2;
    let tmr = 0;
    // how well the floor works at height h: strong close to the road, fading as the gap grows
    const f = h => 1 / (1 + (Math.max(h - 0.012, 0.002) / 0.04) ** 1.35);
    const f0 = f(0.03);
    list.push({
      id: 'floor',
      name: 'Floor',
      title: 'Floor and ground effect',
      under: true,
      text: 'Two tunnels run beneath the car. The gap narrows in the middle, so air has to speed up to get through and its pressure drops. Higher pressure above then squashes the car onto the track. Most of the downforce on a 2022–25 car is made here.',
      law: 'The name on the floor is Giovanni Venturi, who studied how fluid speeds up through a narrow throat.',
      spot: [0.79, 0.11, -0.25],
      see: [16, 160],
      shot: { t: [0, 0.04, -0.3], az: 58, el: -36, hx: 2.55, hy: 1.3 },
      tall: { t: [0, 0.02, -0.15], az: 24, el: -46, hx: 1.32, hy: 1.75 },
      pace: 'You are looking up through a glass track. Air is slowed about 30 times.',
      controls: [
        {
          id: 'ride',
          type: 'range',
          label: 'Gap to the track',
          min: 14,
          max: 90,
          step: 1,
          value: 38,
          show: v => format.small(v).join(' '),
          lo: 'Low',
          hi: 'High',
        },
        {
          id: 'speed',
          type: 'range',
          label: 'Speed',
          min: 80,
          max: 330,
          step: 5,
          value: 260,
          show: v => format.speed(v).join(' '),
        },
      ],
      stats: [
        { id: 'df', label: 'Suction from the floor' },
        { id: 'air', label: 'Air speed in the throat' },
      ],
      labels: [
        { text: 'Wide inlet', at: () => vec(0.52, 0.06, 0.85), dir: 'down' },
        {
          text: 'Narrow throat: fast air, low pressure',
          at: () => vec(0.45, 0.05, -0.4),
          dir: 'down',
        },
        { text: 'Diffuser slows the air again', at: () => vec(0.34, 0.2, -2.05), dir: 'down' },
      ],
      enter() {
        sim.slow = 0.4;
        fade = 0;
      },
      leave() {
        carUniforms.uFloorP.value = 0;
      },
      set(id, v) {
        if (id === 'ride') {
          ride = +v;
        } else {
          speed = +v;
        }
      },
      tick(dt, on) {
        fade = approach(fade, on ? 1 : 0, 2.6, dt);
        sim.v = speed;
        const fast = smoothstep(170, 250, sim.vis);
        choke = approach(choke, smoothstep(0.027, 0.017, cur) * fast, 5, dt);
        ph += dt * 9.5;
        // porpoising: the flow breaks down, the car springs up, the suction returns
        const hop = choke * 0.012 * (Math.sin(ph) + 0.35 * Math.sin(ph * 2.1));
        cur = approach(cur, ride / 1000, 7, dt);
        const h = cur + Math.max(-0.006, hop);
        tmr += dt;
        if (tmr > 0.045) {
          tmr = 0;
          vmax = air.floor.update(h, 1, choke * (0.6 + 0.4 * Math.sin(ph)));
        }
        const q = (sim.vis / 300) ** 2;
        const load = (f(h) / f0) * (1 - 0.62 * choke);
        const kg = 1180 * load * q;
        carUniforms.uFloorP.value = fade;
        carUniforms.uRide.value = h;
        carUniforms.uFloorLoad.value = clamp(load * (0.35 + q), 0, 1.6);
        air.floor.ribbons.tick(dt, 0.5 + sim.vis / 95, on && sim.go ? 0.85 : 0);
        sim.heave = h - 0.045;
        sim.pitch = hop * 0.25;
        const L = 0.1 + kg / 3200;
        arrows[0].set(0.5, -0.05 - L, -0.85, L, fade * 0.95);
        arrows[1].set(-0.5, -0.05 - L, -0.85, L, fade * 0.95);
        const [n, u] = format.mass(kg);
        const [a, b] = format.speed(sim.vis * vmax);
        ui.stat(
          'df',
          n,
          u,
          kg > 780 ? 'More than the weight of the car' : `Like ${people(kg)} pulling down`,
        );
        ui.stat('air', a, b);
        ui.note(
          choke > 0.3
            ? 'Too low. The gap chokes, the suction vanishes and the car springs up, then gets sucked down again. That bouncing is called porpoising.'
            : ride < 32
              ? 'Close to the ground is the sweet spot: a tight gap means faster air and stronger suction.'
              : ride > 60
                ? 'Too high. Air leaks in from the sides and the tunnels stop working.'
                : 'Lower the car a little at a time and watch the suction climb.',
        );
      },
    });
  }

  // ---------------------------------------------------------------- cooling
  {
    let open = 0.35;
    let speed = 250;
    let temp = 118;
    let cur = 0.35;
    let fade = 0;
    let tmr = 0;
    list.push({
      id: 'cooling',
      name: 'Cooling',
      title: 'Sidepods and cooling',
      text: 'The openings beside the driver swallow cool air and push it through radiators filled with hot coolant. The heated air escapes through slots on top and at the tail. Bigger openings cool better but add drag, so teams open only what they need.',
      law: 'The big name on the side is Lord Kelvin, whose temperature scale starts at absolute zero. Above him, Sadi Carnot worked out why every engine must throw heat away.',
      spot: [0.7, 0.6, 0.42],
      see: [0, 118],
      shot: { t: [0.06, 0.44, -0.48], az: 58, el: 27, hx: 1.98, hy: 1.1 },
      tall: { t: [0.1, 0.42, -0.35], az: 40, el: 40, hx: 1.08, hy: 1.25 },
      pace: 'The bodywork is made transparent. Blue air is cool, orange air has picked up heat.',
      controls: [
        {
          id: 'open',
          type: 'range',
          label: 'Cooling slots',
          min: 0,
          max: 100,
          step: 1,
          value: 35,
          show: v => `${v}% open`,
          lo: 'Shut',
          hi: 'Open',
        },
        {
          id: 'speed',
          type: 'range',
          label: 'Speed',
          min: 80,
          max: 330,
          step: 5,
          value: 250,
          show: v => format.speed(v).join(' '),
        },
      ],
      stats: [
        { id: 'temp', label: 'Coolant' },
        { id: 'lost', label: 'Top speed given up' },
      ],
      labels: [
        { text: 'Cool air in', at: () => vec(0.62, 0.62, 0.52), dir: 'up' },
        { text: 'Radiator', at: () => vec(0.64, 0.45, -0.1), dir: 'down' },
        { text: 'Hot air out', at: () => vec(0.5, 0.66, -0.55), dir: 'up' },
        { text: 'Turbo hybrid V6', at: () => vec(0, 0.55, -0.84), dir: 'up' },
      ],
      enter() {
        sim.slow = 0.5;
        fade = 0;
      },
      leave() {
        car.glass(0, 0);
      },
      after() {
        car.setGills(0.12);
      },
      set(id, v) {
        if (id === 'open') {
          open = v / 100;
        } else {
          speed = +v;
        }
      },
      tick(dt, on) {
        fade = approach(fade, on ? 1 : 0, 2.4, dt);
        car.glass(smoothstep(0.08, 0.95, fade), 0);
        cur = approach(cur, open, 8, dt);
        car.setGills(cur);
        sim.v = speed;
        const kv = Math.sqrt(Math.max(sim.vis, 40) / 250);
        const P = 0.5 + 0.5 * Math.min(1.15, sim.vis / 250);
        // the temperature at which the heat carried off equals the heat from the engine
        const eq = 28 + (67.8 * P) / ((0.62 + 0.38 * cur) * kv);
        if (on && sim.go) temp = approach(temp, clamp(eq, 70, 152), 0.55, dt);
        const hot = clamp((temp - 92) / 48);
        carUniforms.uCoolT.value = hot;
        tmr += dt;
        if (tmr > 0.06) {
          tmr = 0;
          air.cool.update(smoothstep(0, 1, cur), hot);
        }
        air.cool.ribbons.tick(dt, 0.7 + sim.vis / 190, on && sim.go ? 0.95 : 0);
        sim.heave = 0;
        sim.pitch = 0;
        const [n, u] = format.temp(temp);
        const lost = 7 * cur ** 1.2;
        const [a, b] = format.speed(lost, 1);
        ui.stat(
          'temp',
          n,
          u,
          temp > 136
            ? 'Overheating'
            : temp < 104
              ? 'Cooler than it needs to be'
              : 'In the working range',
          null,
          temp > 136 ? 'bad' : '',
        );
        ui.stat('lost', a, b);
        ui.note(
          temp > 136
            ? 'Far too hot. A real car would have to cut engine power to save itself. Open the slots or drive faster.'
            : temp < 104
              ? 'Plenty of cooling, but every open slot spills air and slows the car. You could close them a little.'
              : `Coolant above ${format.us ? '212 °F' : '100 °C'} does not boil because the system is pressurized, like a pressure cooker.`,
        );
      },
    });
  }

  // ---------------------------------------------------------------- brakes
  {
    let hold = false;
    let duct = 0.5;
    let v = 320 / 3.6;
    let Td = 390;
    let Tc = 380;
    let g = 0;
    let fade = 0;
    let tmr = 0;
    let auto = 0;
    let moved = false;
    const k = car.corners[0];
    const solid = ['tyre', 'rim', 'cover', 'nut'];
    const ghosts = [];
    // the near wheel turns to glass so the disc can be seen
    // a: brightness, b: how strongly it is gathered at the edges
    const gm = (a, b) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uA: { value: 0 } },
        vertexShader: /* glsl */ `
            varying vec3 vN, vV;
            void main() {
              vec4 v = modelViewMatrix * vec4(position, 1.);
              vN = normalMatrix * normal;
              vV = -v.xyz;
              gl_Position = projectionMatrix * v;
            }
          `,
        fragmentShader: /* glsl */ `
          uniform float uA;
          varying vec3 vN, vV;
          void main() {
            float f = pow(1. - abs(dot(normalize(vN), normalize(vV))), ${b.toFixed(1)});
            gl_FragColor = vec4(vec3(.34, .46, .80) * (f * ${a.toFixed(2)} + ${(a * 0.012).toFixed(4)}) * uA, 1.);
          }
        `,
      });
    const mats = { tyre: gm(0.26, 3.2), rim: gm(0.2, 1.9), cover: gm(0, 2.0), nut: gm(0.2, 1.5) };
    for (const p of solid) {
      k.parts[p].children.slice().forEach(m => {
        const q = new THREE.Mesh(m.geometry, mats[p]);
        q.renderOrder = 13;
        q.visible = false;
        q.castShadow = false;
        k.parts[p].add(q);
        ghosts.push([m, q, p]);
      });
    }
    const lamp = new THREE.PointLight('#dfe8ff', 0, 1.6, 1.2);
    lamp.position.set(1.25, 0.62, 2.05);
    scene.add(lamp);
    // 0: the real wheel, 1: glass
    const see = a => {
      lamp.intensity = a * 2.6;
      ghosts.forEach(([m, q, p]) => {
        m.visible = a < 0.5;
        q.visible = a >= 0.02;
        mats[p].uniforms.uA.value = a;
      });
      k.parts.drum.visible = a < 0.5;
      k.parts.deflector.visible = true;
    };
    list.push({
      id: 'brakes',
      name: 'Brakes',
      title: 'Braking system',
      text: f =>
        `Inside each wheel, pads clamp a carbon disc. Friction turns the car’s motion into heat, taking the disc from about ${f.temp(400).join(' ')} to ${f.temp(1000).join(' ')} or more in a couple of seconds. Air from a duct rushes out through hundreds of drilled holes and carries the heat away.`,
      law: 'The name on the wheels is James Joule, who proved in the 1840s that motion can be turned into heat.',
      spot: [1.0, 0.36, 1.8],
      see: [13, 152],
      shot: { t: [0.88, 0.37, 1.7], az: 61, el: 9, hx: 0.78, hy: 0.5 },
      tall: { t: [0.88, 0.38, 1.74], az: 56, el: 10, hx: 0.52, hy: 0.52 },
      pace: 'Braking is shown at half speed.',
      controls: [
        { id: 'brake', type: 'hold', label: 'Hold to brake' },
        {
          id: 'duct',
          type: 'range',
          label: 'Brake duct',
          min: 0,
          max: 100,
          step: 1,
          value: 50,
          show: v => (v < 34 ? 'Small' : v < 67 ? 'Medium' : 'Large'),
          lo: 'Small',
          hi: 'Large',
        },
      ],
      stats: [
        { id: 'spd', label: 'Speed' },
        { id: 'temp', label: 'Disc' },
        { id: 'g', label: 'Braking force' },
      ],
      labels: [
        { text: 'Carbon disc', at: () => vec(0.85, 0.255, 1.68), dir: 'down' },
        { text: 'Caliper', at: () => vec(0.88, 0.39, 1.95), dir: 'up' },
        { text: 'Cool air in', at: () => vec(0.7, 0.42, 2.12), dir: 'up' },
      ],
      enter() {
        sim.slow = 0.5;
        fade = 0;
        v = 320 / 3.6;
        Td = 390;
        Tc = 380;
        auto = 0;
        moved = false;
        hold = false;
      },
      leave() {
        carUniforms.uDiscT.value = 380;
        hold = false;
      },
      after() {
        see(0);
        k.parts.drum.visible = true;
      },
      set(id, x) {
        if (id === 'brake') {
          hold = !!x;
          moved = true;
        } else {
          duct = x / 100;
        }
      },
      tick(dt, on) {
        fade = approach(fade, on ? 1 : 0, 2.6, dt);
        see(smoothstep(0.12, 0.9, fade));
        if (on && sim.go) auto += dt;
        const demo = !moved && auto > 0.9 && auto < 4.6;
        const press = (hold || demo) && on && v > 80 / 3.6 ? 1 : 0;
        const s = 0.5 * dt;
        const kmh = v * 3.6;
        const grip = (1.55 + 3.7 * (kmh / 320) ** 2) * press;
        g = approach(g, grip, 14, dt);
        const aero = (0.87 * v * v) / 880;
        if (g > 0.05) {
          v = Math.max(80 / 3.6, v - g * 9.81 * s);
        } else if (on) {
          v = Math.min(
            320 / 3.6,
            v + Math.min(11, Math.max(0, (683e3 / v - 0.87 * v * v) / 880)) * dt * 1.5,
          );
        }
        const fr = Math.max(0, g * 9.81 - aero);
        // the rubbing face heats first, then heat soaks into the core, which the ducted air cools
        const q = (0.27 * 880 * fr * v) / 1750;
        const soak = (Td - Tc) * 0.9;
        Td = clamp(
          Td +
            (q / 0.27 -
              soak -
              (Td - 60) * (0.05 + 0.1 * duct) * (v / 83) ** 0.8 -
              4.2e-11 * (Td + 273) ** 4) *
              s,
          120,
          1290,
        );
        Tc += (soak * 0.36 - (Tc - 60) * (0.055 + 0.185 * duct) * (v / 83) ** 0.8) * s;
        sim.v = v * 3.6;
        carUniforms.uDiscT.value = Td;
        carUniforms.uLamp.value = 0.4 + (press ? 0.9 : 0);
        tmr += dt;
        const h = clamp((Td - 250) / 800);
        if (tmr > 0.05) {
          tmr = 0;
          air.brake.update(h, duct);
        }
        air.brake.ribbons.tick(dt, 0.5 + sim.vis / 170, on && sim.go ? 0.85 : 0);
        sim.pitch = 0.0028 * g;
        sim.heave = -0.0012 * g;
        car.travel[0] = car.travel[1] = 0;
        const [a, b] = format.speed(kmh);
        const [n, u] = format.temp(Td);
        ui.stat('spd', a, b);
        ui.stat('temp', n, u, null, clamp((Td - 100) / 1100), Td > 1080 ? 'bad' : '');
        ui.stat('g', g.toFixed(1), 'g');
        ui.note(
          g > 3
            ? `The pads are clamping. The driver is thrown forward with ${Math.round(g)} times their own weight.`
            : g > 0.4
              ? 'Speed is falling, and most of that energy is going into the discs as heat.'
              : Td > 1080
                ? 'This hot, the carbon itself starts to burn away. A bigger duct would help.'
                : Td > 620
                  ? duct < 0.34
                    ? 'A small duct is slippery but sheds heat slowly. Watch how long the glow lasts.'
                    : 'The glow fades as air pulls heat out through the holes.'
                  : moved
                    ? 'Try a stop with a small duct, then a large one, and compare how fast the disc cools.'
                    : 'Press and hold the button to stop from top speed.',
        );
      },
    });
  }

  // ---------------------------------------------------------------- suspension
  {
    let stiff = 0.5;
    let speed = 150;
    let fade = 0;
    let trace = [];
    let air_t = 0;
    let tot = 0;
    let contact = 1;
    const inner = new THREE.Group();
    car.body.add(inner);
    inner.visible = false;
    const st = (col, r, m = 0) => {
      const q = new THREE.MeshStandardMaterial({ color: col, roughness: r, metalness: m });
      return q;
    };
    const red = st(COLORS.accent, 0.35, 0.3);
    const steel = st('#c9ccd2', 0.28, 1);
    const yel = st('#eef1f4', 0.4, 0.1);
    const dark = st('#16181d', 0.5, 0.4);
    // curb: painted blocks with a saw-tooth top, looping under the left-hand wheels
    const LEN = 15;
    const GAP = 13;
    const LOOP = LEN + GAP;
    const PER = 1.25;
    // height of the curb at z: ridges 1.25 m apart, up to 52 mm high
    const prof = z => {
      const s = ((z % LOOP) + LOOP) % LOOP;
      if (s > LEN) return 0;
      const e = smoothstep(0, 1.1, s) * smoothstep(LEN, LEN - 1.1, s);
      const f = (s / PER) % 1;
      return e * (0.018 + 0.034 * (f < 0.78 ? f / 0.78 : (1 - f) / 0.22));
    };
    const kn = 520;
    const kx = [0.52, 0.56, 0.62, 1.12, 1.2, 1.42];
    const kh = [0, 0.55, 1, 1, 0.8, 0.55];
    const kp = [];
    const kc = [];
    const ki = [];
    for (let i = 0; i <= kn; i++) {
      const z = (i / kn) * LEN;
      const h = prof(z);
      const blk = Math.floor(z / PER) % 2;
      const col = new THREE.Color(blk ? COLORS.red : '#e9ebef');
      kx.forEach((x, j) => {
        kp.push(x, Math.max(0.001, h * kh[j]), z);
        kc.push(col.r, col.g, col.b);
        if (i < kn && j < kx.length - 1) {
          const a = i * kx.length + j;
          const b = a + kx.length;
          ki.push(a, b, a + 1, a + 1, b, b + 1);
        }
      });
    }
    const kg_ = new THREE.BufferGeometry();
    kg_.setAttribute('position', new THREE.Float32BufferAttribute(kp, 3));
    kg_.setAttribute('color', new THREE.Float32BufferAttribute(kc, 3));
    kg_.setIndex(ki);
    const kf = kg_.toNonIndexed();
    kf.computeVertexNormals();
    const km = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      transparent: true,
    });
    const curbs = [0, 1, 2].map(() => {
      const m = new THREE.Mesh(kf, km);
      m.receiveShadow = true;
      m.visible = false;
      scene.add(m);
      return m;
    });
    // the hidden mechanism: rocker, torsion bar, damper-and-spring link across the nose
    const side = [1, -1].map(sg => {
      const R = vec(0.085 * sg, 0.5, 1.77);
      const a0 = vec(0.065 * sg, 0.048, 0);
      const b0 = vec(-0.036 * sg, 0.062, 0);
      const rk = new THREE.Group();
      rk.position.copy(R);
      const sh = new THREE.Shape();
      sh.moveTo(-0.018 * sg, -0.018);
      sh.lineTo(a0.x + 0.012 * sg, a0.y - 0.014);
      sh.lineTo(a0.x + 0.006 * sg, a0.y + 0.016);
      sh.lineTo(b0.x + 0.01 * sg, b0.y + 0.012);
      sh.lineTo(b0.x - 0.014 * sg, b0.y);
      sh.closePath();
      const eg = new THREE.ExtrudeGeometry(sh, {
        depth: 0.016,
        bevelEnabled: true,
        bevelSize: 0.003,
        bevelThickness: 0.003,
        bevelSegments: 2,
      });
      eg.translate(0, 0, -0.008);
      rk.add(new THREE.Mesh(eg, red));
      for (const q of [
        [0, 0, 0.017, 0.044],
        [a0.x, a0.y, 0.01, 0.034],
        [b0.x, b0.y, 0.009, 0.034],
      ]) {
        const m = new THREE.Mesh(
          new THREE.CylinderGeometry(q[2], q[2], q[3], 20).rotateX(Math.PI / 2),
          steel,
        );
        m.position.set(q[0], q[1], 0);
        rk.add(m);
      }
      inner.add(rk);
      const tg = new THREE.CylinderGeometry(0.0115, 0.0115, 0.4, 12, 24, false)
        .rotateX(Math.PI / 2)
        .toNonIndexed();
      const cc = [];
      const tp = tg.attributes.position;
      for (let i = 0; i < tp.count; i += 3) {
        const x = (tp.getX(i) + tp.getX(i + 1) + tp.getX(i + 2)) / 3;
        const y = (tp.getY(i) + tp.getY(i + 1) + tp.getY(i + 2)) / 3;
        const s = Math.floor((Math.atan2(y, x) / Math.PI / 2 + 0.5) * 12) % 3 === 0;
        const q = new THREE.Color(s ? COLORS.accent : '#b9bdc6');
        for (let j = 0; j < 3; j++) {
          cc.push(q.r, q.g, q.b);
        }
      }
      tg.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
      tg.computeVertexNormals();
      const bar = new THREE.Mesh(
        tg,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.4 }),
      );
      bar.position.set(R.x, R.y, R.z - 0.215);
      inner.add(bar);
      const an = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.03), dark);
      an.position.set(R.x, R.y, R.z - 0.425);
      inner.add(an);
      return { sg, R, a0, b0, rk, bar, base: tp.array.slice(), phi: 0 };
    });
    const coil = (() => {
      const n = 260;
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2 * 6.5;
        pts.push(vec(i / n - 0.5, Math.cos(a) * 0.021, Math.sin(a) * 0.021));
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 300, 0.0042, 8);
    })();
    const spring = new THREE.Mesh(coil, yel);
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.007, 1, 14).rotateZ(Math.PI / 2),
      steel,
    );
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0135, 0.0135, 0.062, 20).rotateZ(Math.PI / 2),
      dark,
    );
    inner.add(spring, rod, tube);
    inner.traverse(o => {
      if (o.isMesh) o.castShadow = false;
    });
    const rod0 = side.map((s, i) => {
      const arm = car.corners[i].arms.find(a => a.name === 'push rod');
      return { arm, L: arm.o.distanceTo(vec(s.R.x + s.a0.x, s.R.y + s.a0.y, 1.77)) };
    });
    // The push rod cannot change its length, so the wheel turns the rocker. Newton's method finds the angle, which then
    // twists the torsion bar and moves the link across the nose.
    const solve = () => {
      side.forEach((s, i) => {
        const r = rod0[i];
        const o = r.arm.o.clone();
        o.y += car.travel[i];
        o.applyMatrix4(new THREE.Matrix4().copy(car.body.matrix).invert());
        const f = p => {
          const c = Math.cos(p);
          const n = Math.sin(p);
          return (
            Math.hypot(
              s.R.x + s.a0.x * c - s.a0.y * n - o.x,
              s.R.y + s.a0.x * n + s.a0.y * c - o.y,
              1.77 - o.z,
            ) - r.L
          );
        };
        let p = s.phi;
        for (let q = 0; q < 6; q++) {
          const e = f(p);
          const d = (f(p + 1e-4) - e) / 1e-4;
          if (Math.abs(d) < 1e-6) break;
          p -= clamp(e / d, -0.15, 0.15);
        }
        s.phi = clamp(p, -0.9, 0.9);
        s.rk.rotation.z = s.phi;
        const c = Math.cos(s.phi);
        const n = Math.sin(s.phi);
        r.arm.i.set(s.R.x + s.a0.x * c - s.a0.y * n, s.R.y + s.a0.x * n + s.a0.y * c, 1.77);
        const P = s.bar.geometry.attributes.position;
        const B = s.base;
        for (let q = 0; q < P.count; q++) {
          const x = B[q * 3];
          const y = B[q * 3 + 1];
          const z = B[q * 3 + 2];
          const a = s.phi * 2.2 * (z / 0.4 + 0.5);
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          P.setXY(q, x * ca - y * sa, x * sa + y * ca);
        }
        P.needsUpdate = true;
        s.tip = vec(s.R.x + s.b0.x * c - s.b0.y * n, s.R.y + s.b0.x * n + s.b0.y * c, 1.77);
      });
      const [a, b] = [side[0].tip, side[1].tip];
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const L = a.distanceTo(b);
      const an = Math.atan2(a.y - b.y, a.x - b.x);
      for (const m of [spring, rod, tube]) {
        m.position.copy(mid);
        m.rotation.z = an;
      }
      spring.scale.x = Math.max(0.02, L - 0.012);
      rod.scale.x = L;
    };
    const w = [0, 2].map(() => ({ zu: 0, vu: 0, zs: 0, vs: 0, F: 1 }));
    const Fst = 212 * 9.81 + 1500;
    // One step of h seconds for one corner of the car: the wheel (zu) and its share of the car (zs) are two masses, with
    // the suspension between them and the springy tire below. yr: height of the road.
    const step = (q, yr, h) => {
      const mu = 22;
      const ms = 190;
      const ks = (70 + 430 * stiff ** 1.6) * 1e3;
      const cs = 2 * 0.55 * Math.sqrt(ks * ms) * 0.55;
      const kt = 2.6e5;
      const x0 = Fst / kt;
      const pen = yr - q.zu + x0;
      const Ft = Math.max(0, kt * pen - (pen > 0 ? 350 * q.vu : 0));
      const Fs = ks * (q.zu - q.zs) + cs * (q.vu - q.vs);
      q.vu += ((Ft - Fst - Fs) / mu) * h;
      q.vs += ((Fs - 9e4 * q.zs * 0.35) / ms) * h;
      q.zu += q.vu * h;
      q.zs += q.vs * h;
      q.F = Ft / Fst;
    };
    // how high the round tire is lifted by the curb below it
    const env = z => {
      let m = -1;
      for (let i = -4; i <= 4; i++) {
        const s = i * 0.05;
        m = Math.max(m, prof(z + s) - (0.36 - Math.sqrt(0.1296 - s * s)));
      }
      return Math.max(0, m);
    };
    list.push({
      id: 'suspension',
      name: 'Suspension',
      title: 'Suspension',
      text: 'When a tire hits a curb, the wheel jumps and a push rod turns a small rocker hidden in the nose. The rocker twists a springy steel bar that soaks up the hit, then pushes the tire back onto the road. A tire in the air has no grip.',
      law: 'The name beside the front wheel is Robert Hooke. In 1678 he wrote that a spring pushes back in proportion to how far you bend it.',
      spot: [0.43, 0.555, 1.7],
      see: [0, 112],
      shot: { t: [0.52, 0.36, 1.74], az: 37, el: 25, hx: 0.88, hy: 0.6 },
      tall: { t: [0.52, 0.36, 1.74], az: 33, el: 27, hx: 0.66, hy: 0.6 },
      pace: 'Slow motion, about eight times slower than real life.',
      controls: [
        {
          id: 'stiff',
          type: 'range',
          label: 'Springs',
          min: 0,
          max: 100,
          step: 1,
          value: 45,
          show: v => (v < 25 ? 'Soft' : v < 60 ? 'Medium' : v < 85 ? 'Stiff' : 'Very stiff'),
          lo: 'Soft',
          hi: 'Stiff',
        },
        {
          id: 'speed',
          type: 'range',
          label: 'Speed over the curb',
          min: 60,
          max: 260,
          step: 5,
          value: 150,
          show: v => format.speed(v).join(' '),
        },
      ],
      stats: [
        { id: 'grip', label: 'Tire touching the road' },
        { id: 'sink', label: 'Car sinks at top speed' },
      ],
      trace: 'Load on the front left tire',
      labels: [
        { text: 'Push rod', at: () => vec(0.42, 0.4, 1.79), dir: 'down' },
        { text: 'Rocker', at: () => vec(0.12, 0.56, 1.78), dir: 'up' },
        { text: 'Torsion bar', at: () => vec(0.085, 0.505, 1.5), dir: 'up' },
      ],
      enter() {
        sim.slow = 0.12;
        fade = 0;
        stiff = 0.45;
        trace = [];
        air_t = tot = 0;
        inner.visible = true;
        curbs.forEach(m => (m.visible = true));
        car.corners.forEach((k, i) => {
          if (i < 2) {
            k.arms
              .find(a => a.name === 'push rod')
              .i.set(side[i].R.x + side[i].a0.x, side[i].R.y + side[i].a0.y, 1.77);
          }
        });
      },
      leave() {
        car.glass(0, 0);
      },
      after() {
        inner.visible = false;
        curbs.forEach(m => (m.visible = false));
        w.forEach(q => {
          q.zu = q.vu = q.zs = q.vs = 0;
        });
        side.forEach(s => (s.phi = 0));
        car.travel.fill(0);
        sim.heave = sim.pitch = sim.roll = 0;
      },
      set(id, v) {
        if (id === 'stiff') {
          stiff = v / 100;
        } else {
          speed = +v;
        }
        air_t = tot = 0;
      },
      tick(dt, on) {
        fade = approach(fade, on ? 1 : 0, 2.6, dt);
        car.glass(0, smoothstep(0.08, 0.95, fade));
        km.opacity = smoothstep(0.2, 0.8, fade);
        sim.v = speed;
        const d = sim.dist;
        let k0 = Math.floor((d - 9) / LOOP);
        curbs.forEach((m, i) => {
          m.position.z = (k0 + i) * LOOP - d;
        });
        // The track moves towards -Z, so a point under the front axle reads the profile at (axle + distance).
        const T_ = on ? dt * sim.slow : dt * 0.12;
        const n = Math.max(1, Math.ceil(T_ / 4e-4));
        const h = T_ / n;
        const vm = sim.vis / 3.6;
        const amp = smoothstep(0.35, 0.9, fade);
        for (let i = 0; i < n; i++) {
          const dd = d - vm * (T_ - i * h);
          step(w[0], env(1.8 + dd) * amp, h);
          step(w[1], env(-1.8 + dd) * amp, h);
          if (on && sim.go) {
            tot += h;
            if (w[0].F < 0.02) air_t += h;
            if (tot > 0.55) {
              tot *= 0.5;
              air_t *= 0.5;
            }
          }
        }
        car.travel[0] = clamp(w[0].zu, -0.03, 0.09);
        car.travel[2] = clamp(w[1].zu, -0.03, 0.09);
        car.travel[1] = w[0].zs * 0.1;
        car.travel[3] = w[1].zs * 0.1;
        const f = w[0].zs;
        const r = w[1].zs;
        sim.heave = (f + r) * 0.27;
        sim.pitch = (-(f - r) / 3.6) * 0.55;
        sim.roll = (((f + r) * 0.5) / 1.65) * 0.55;
        this.solve = solve;
        contact = 1 - air_t / Math.max(tot, 0.02);
        trace.push(clamp(w[0].F, 0, 3.2));
        if (trace.length > 170) trace.shift();
        ui.trace(trace, 3.2);
        ui.stat(
          'grip',
          Math.round(contact * 100),
          '%',
          contact > 0.97
            ? 'Hardly leaves the ground'
            : contact > 0.86
              ? 'Brief hops between the ridges'
              : 'Skipping through the air',
          null,
          contact < 0.8 ? 'bad' : '',
        );
        const sink = 4600 / (70 + 430 * stiff ** 1.6);
        const [a, b] = format.small(sink);
        ui.stat('sink', a, b, 'Downforce squashes the springs', null, sink > 45 ? 'bad' : '');
        ui.note(
          stiff > 0.84
            ? 'Very stiff: the car holds its height, which the floor loves, but the tire skips off each ridge and loses grip.'
            : stiff < 0.25
              ? 'Soft: the tire follows the curb well, but at top speed downforce would squash the car down and upset the floor.'
              : 'A compromise. Teams run cars as stiff as the driver and tires can stand, to keep the floor at a steady height.',
        );
      },
    });
  }

  // ---------------------------------------------------------------- halo
  {
    let on_ = true;
    let speed = 225;
    let p = 0;
    let play = true;
    let fade = 0;
    let wait = 0;
    let P = null; // the simulated flight
    const Y0 = 1.1; // height of the loose wheel as it arrives
    const HC = [0.875, 0.672]; // the front of the hoop: height, position
    const R = 0.36 + 0.024; // wheel and hoop touch at this distance
    const wheel = new THREE.Group();
    ['tyre', 'rim'].forEach(n =>
      car.corners[0].parts[n].children.forEach(m => {
        if (m.material.type !== 'ShaderMaterial') {
          const q = m.clone();
          q.visible = true;
          wheel.add(q);
        }
      }),
    );
    wheel.visible = false;
    scene.add(wheel);
    const NP = 90;
    const sg = new THREE.BufferGeometry();
    const sp = new Float32Array(NP * 3);
    const sv = Array.from({ length: NP }, (_, i) => {
      const a = i * 2.399;
      const u = (i % 13) / 13;
      return [
        Math.sin(a) * (4 + 9 * u),
        5 + (17 * ((i * 7) % 11)) / 11,
        -6 + ((22 * ((i * 5) % 17)) / 17) * Math.cos(a),
      ];
    });
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    const sm = new THREE.PointsMaterial({
      color: '#ffb347',
      size: 0.016,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sparks = new THREE.Points(sg, sm);
    sparks.frustumCulled = false;
    sparks.visible = false;
    scene.add(sparks);
    const ghost = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: COLORS.red,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    ghost.renderOrder = 13;
    scene.add(ghost);
    // Stiff contact between a 20 kg wheel and the hoop, integrated in 20 microsecond steps.
    const build = () => {
      const v0 = speed / 3.6;
      const h = 2e-5;
      const m = 20;
      const I = 0.5 * m * 0.3 ** 2;
      const k = 2.4e7;
      let y = Y0;
      let z = 4.6;
      let vy = 0;
      let vz = -v0;
      let w = (v0 / 0.36) * 0.55;
      let a = 0;
      let t = 0;
      let hit = null;
      const out = [];
      for (let i = 0; i < 9000; i++) {
        if (on_) {
          const dy = y - HC[0];
          const dz = z - HC[1];
          const d = Math.hypot(dy, dz);
          if (d < R) {
            const ny = dy / d;
            const nz = dz / d;
            const vn = vy * ny + vz * nz;
            const F = Math.max(0, k * (R - d) * (vn < 0 ? 1 : 0.34));
            const ft = 0.25 * F;
            const tx = -nz;
            const ty = ny;
            const vt = vy * tx + vz * ty;
            hit ||= { t, y: HC[0] + ny * 0.02, z: HC[1] + nz * 0.02 };
            vy += ((F * ny - ft * Math.sign(vt) * tx * 0.4) / m) * h;
            vz += ((F * nz - ft * Math.sign(vt) * ty * 0.4) / m) * h;
            w += ((ft * 0.36) / I) * h * 0.5;
          }
        }
        vy -= 9.81 * h;
        y += vy * h;
        z += vz * h;
        a += w * h;
        t += h;
        if (i % 10 === 0) out.push([t, y, z, a]);
        if (y > 4.2 || z < -4 || t > 0.16) break;
        if (!on_ && z < 0.752 && !hit) {
          hit = { t, stop: 1 };
          break;
        }
      }
      const tc = hit ? hit.t : t;
      const te = out.at(-1)[0];
      P = { out, tc, te, hit };
      ghost.geometry.dispose();
      const n = 40;
      const z1 = on_ ? 0.1 : z + 0.05;
      ghost.geometry = new THREE.TubeGeometry(
        new THREE.LineCurve3(vec(0, Y0 - 0.14, 4.6), vec(0, Y0 - 0.14 - (on_ ? 0.1 : 0.02), z1)),
        n,
        0.006,
        8,
      );
    };
    // progress 0..1 maps to simulated time, slowing down around the impact
    const time = q => {
      const { tc, te } = P;
      const a = 0.56;
      return q < a ? tc * (1 - (1 - q / a) ** 1.35) : tc + (te - tc) * ((q - a) / (1 - a)) ** 2.1;
    };
    list.push({
      id: 'halo',
      name: 'Halo',
      title: 'Halo',
      text: f =>
        `This titanium hoop weighs about ${f.mass(7).join(' ')} and guards the driver’s head. It is fixed to the chassis at three points, so a blow is spread into the strongest part of the car. It must withstand 125 kilonewtons, roughly the weight of 12 tonnes.`,
      law: 'The name on the hoop is Thomas Young, who gave engineers a number for how stiff a material is.',
      spot: [0.26, 0.905, 0.42],
      see: [0, 180],
      shot: { t: [0, 0.98, 0.86], az: 58, el: 11, hx: 1.36, hy: 0.78 },
      tall: { t: [0, 0.98, 0.74], az: 47, el: 13, hx: 0.92, hy: 0.82 },
      pace: 'Slow motion, about 60 times slower than real life. The track is frozen.',
      controls: [
        {
          id: 'halo',
          type: 'toggle',
          label: 'Halo',
          on: 'Remove the halo',
          off: 'Fit the halo',
          value: true,
          quiet: true,
        },
        {
          id: 'speed',
          type: 'range',
          label: 'Speed of the loose wheel',
          min: 100,
          max: 300,
          step: 5,
          value: 225,
          show: v => format.speed(v).join(' '),
        },
        {
          id: 'time',
          type: 'range',
          label: 'Moment',
          min: 0,
          max: 1000,
          step: 1,
          value: 0,
          show: v => (v < 540 ? 'Before' : v < 600 ? 'Impact' : 'After'),
          play: true,
        },
      ],
      stats: [
        { id: 'e', label: 'Energy to stop' },
        { id: 'gap', label: 'Closest to the helmet' },
      ],
      labels: [
        { text: 'Titanium hoop', at: () => vec(0.3, 0.89, 0.3), dir: 'up', when: () => on_ },
        {
          text: 'Load flows into the chassis',
          at: () => vec(0.29, 0.7, -0.13),
          dir: 'down',
          when: () => on_ && p > 0.56,
        },
        {
          text: 'Loose wheel',
          at: () => wheel.position.clone().add(vec(0, 0.36, 0)),
          dir: 'up',
          when: () => p < 0.54,
        },
      ],
      enter() {
        sim.slow = 0;
        sim.v = 0;
        fade = 0;
        p = 0;
        play = true;
        wait = 0;
        wheel.visible = sparks.visible = true;
        build();
      },
      leave() {
        carUniforms.uStress.value = 0;
        car.halo.visible = true;
      },
      after() {
        wheel.visible = sparks.visible = ghost.visible = false;
        on_ = true;
      },
      set(id, v) {
        if (id === 'halo') {
          on_ = !!v;
          build();
          p = 0;
          wait = 0;
          play = true;
          ui.control('play', true);
        } else if (id === 'speed') {
          speed = +v;
          build();
          p = Math.min(p, 0.3);
          play = true;
          ui.control('play', true);
        } else if (id === 'time') {
          p = v / 1000;
          play = false;
          ui.control('play', false);
        } else if (id === 'play') {
          play = !!v;
          if (play && p >= 0.999) p = 0;
        }
      },
      tick(dt, on) {
        fade = approach(fade, on ? 1 : 0, 2.6, dt);
        car.halo.visible = !on || on_ || fade < 0.4;
        if (on && sim.go && play) {
          if (p < 1) {
            p = Math.min(1, p + dt / (p > 0.52 && p < 0.66 ? 7.5 : 4.4));
          } else if ((wait += dt) > (on_ ? 1.6 : 3.2)) {
            p = 0;
            wait = 0;
          }
          ui.control('time', Math.round(p * 1000));
        }
        const t = time(p);
        const O = P.out;
        const i = Math.min(
          O.length - 1,
          Math.max(0, Math.round((t / O.at(-1)[0]) * (O.length - 1))),
        );
        const [, y, z, a] = O[i];
        wheel.position.set(0, y, z);
        wheel.rotation.x = -a;
        wheel.visible = fade > 0.25;
        const after = on_ ? clamp((t - P.tc) / 0.0004) : 0;
        const s = after * Math.exp(-Math.max(0, t - P.tc) / 0.03);
        const E = (0.5 * 20 * (speed / 3.6) ** 2) / 1000;
        carUniforms.uStress.value = on ? fade * after * (0.42 + 0.58 * s) : 0;
        carUniforms.uHit.value.set(0, HC[0], HC[1], clamp(E / 42, 0.35, 1.25) * (0.35 + 0.65 * s));
        const ts = Math.max(0, t - P.tc);
        for (let q = 0; q < NP; q++) {
          sp[q * 3] = sv[q][0] * ts;
          sp[q * 3 + 1] = HC[0] + 0.02 + sv[q][1] * ts - 4.9 * ts * ts;
          sp[q * 3 + 2] = HC[1] + 0.03 + sv[q][2] * ts;
        }
        sg.attributes.position.needsUpdate = true;
        sm.opacity = on_ ? after * Math.exp(-ts / 0.018) * fade : 0;
        ghost.visible = fade > 0.3;
        ghost.material.opacity = fade * (on_ ? 0.22 : 0.75);
        let near = 9;
        const n = Math.max(1, i);
        for (let q = 0; q < n; q += 4) {
          near = Math.min(near, Math.hypot(O[q][1] - 0.752, O[q][2] - 0.118) - 0.36 - 0.135);
        }
        sim.heave = -0.004 * s;
        sim.pitch = 0.0015 * s;
        ui.stat(
          'e',
          E.toFixed(0),
          'kJ',
          `Like a one-tonne car at ${format.speed(Math.sqrt(2 * E) * 3.6).join(' ')}`,
        );
        const [g, u] = format.small(Math.max(0, near) * 100, 0, 'cm');
        ui.stat('gap', on_ || p < 0.55 ? g : '0', u, null, null, !on_ && p > 0.55 ? 'bad' : '');
        ui.note(
          !on_
            ? p > 0.5
              ? 'Paused before contact. Without the halo, nothing stands between the wheel and the driver.'
              : 'The red line shows where the wheel is heading.'
            : p > 0.58
              ? 'The hoop takes the hit and flings the wheel up and away. Colors show the load running into the mounts.'
              : 'The FIA tested the idea by firing a wheel at it at 225 km/h. Drag Moment to move through time.'.replace(
                  '225 km/h',
                  format.speed(225).join(' '),
                ),
        );
      },
    });
  }
  return { list, hideArrows };
}
