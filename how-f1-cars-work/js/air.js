// Airflow. The wings use a real (if simplified) solver: every wing element is a chain of vortices whose strengths are
// solved so that no air passes through it, with mirror images below the road. The streamlines are then traced through
// that velocity field, so they respond to flap angle, DRS and ride height because the math does.
import * as THREE from '../lib/three.js';
import { sceneUniforms } from './stage.js';

// A slice through a wing, seen from the side. s runs along the car towards the back, y is height, both in meters.
//   vortexS, vortexY     where each vortex sits
//   strengths            how strongly each one turns the air
//   coreSize             keeps the air speed finite close to a vortex
//   baseline             total strength at the standard flap angle
export class WingSection {
  // elements: one [[z, y], ...] line per wing element, front edge first. hinge: [y, z]. moving: which elements the
  // flap angle turns. ground: whether the road is near enough to matter.
  constructor(elements, hinge, moving, ground) {
    this.elements = elements;
    this.hinge = hinge;
    this.moving = moving;
    this.ground = ground;
    this.count = elements.reduce((s, e) => s + e.length - 1, 0);
    const n = this.count;
    this.vortexS = new Float64Array(n);
    this.vortexY = new Float64Array(n);
    this.strengths = new Float64Array(n);
    this.coreSize = new Float64Array(n);
    this.solve(0);
    this.baseline = this.total();
  }

  // All strengths together. Downforce grows in step with this.
  total(from = 0) {
    let s = 0;
    for (let i = from; i < this.count; i++) {
      s += this.strengths[i];
    }
    return s;
  }

  // Finds the strengths for a flap angle (radians, 0 is standard).
  solve(angle) {
    const { count: n, vortexS: vs, vortexY: vy, coreSize: eps } = this;
    // for each panel: its check point (cs, cy) and the direction square to it (ns, ny)
    const cs = new Float64Array(n);
    const cy = new Float64Array(n);
    const ns = new Float64Array(n);
    const ny = new Float64Array(n);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const [hy, hz] = this.hinge;
    let k = 0;
    this.elements.forEach((e, ei) => {
      const q = e.map(([z, y]) => {
        if (!this.moving.includes(ei)) return [-z, y];
        const dz = z - hz;
        const dy = y - hy;
        return [-(hz + dy * s + dz * c), hy + dy * c - dz * s];
      });
      for (let i = 0; i < q.length - 1; i++, k++) {
        const [a, b] = [q[i], q[i + 1]];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const l = Math.hypot(dx, dy);
        // the classic choice for thin wings: vortex at a quarter of the panel, check point at three quarters
        vs[k] = a[0] + dx * 0.25;
        vy[k] = a[1] + dy * 0.25;
        cs[k] = a[0] + dx * 0.75;
        cy[k] = a[1] + dy * 0.75;
        ns[k] = -dy / l;
        ny[k] = dx / l;
        eps[k] = (l * 0.55) ** 2;
      }
    });
    // one row per panel: the push of every vortex on the air at this panel must cancel the oncoming wind
    const matrix = Array.from({ length: n }, () => new Float64Array(n + 1));
    const t = 1 / (2 * Math.PI);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        let dx = cs[i] - vs[j];
        let dy = cy[i] - vy[j];
        let r = dx * dx + dy * dy;
        let u = -dy / r;
        let v = dx / r;
        if (this.ground) {
          // the mirror image below the road, turning the other way
          dy = cy[i] + vy[j];
          r = dx * dx + dy * dy;
          u += dy / r;
          v -= dx / r;
        }
        matrix[i][j] = (u * ns[i] + v * ny[i]) * t;
      }
      matrix[i][n] = -ns[i];
    }
    // Gaussian elimination, swapping rows to keep the numbers well-behaved
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let r = i + 1; r < n; r++) {
        if (Math.abs(matrix[r][i]) > Math.abs(matrix[p][i])) p = r;
      }
      [matrix[i], matrix[p]] = [matrix[p], matrix[i]];
      for (let r = i + 1; r < n; r++) {
        const f = matrix[r][i] / matrix[i][i];
        for (let q = i; q <= n; q++) {
          matrix[r][q] -= f * matrix[i][q];
        }
      }
    }
    // back-substitution
    for (let i = n - 1; i >= 0; i--) {
      let v = matrix[i][n];
      for (let q = i + 1; q < n; q++) {
        v -= matrix[i][q] * this.strengths[q];
      }
      this.strengths[i] = v / matrix[i][i];
    }
    return this;
  }

  // Speed of the air at a point, along and up, with the speed of the car as 1.
  vel(s, y, strength, out) {
    let u = 1;
    let v = 0;
    const t = strength / (2 * Math.PI);
    const { count: n, vortexS: vs, vortexY: vy, strengths: g, coreSize: eps } = this;
    for (let j = 0; j < n; j++) {
      const G = g[j] * t;
      const dx = s - vs[j];
      let dy = y - vy[j];
      let r = dx * dx + dy * dy + eps[j];
      u -= (G * dy) / r;
      v += (G * dx) / r;
      if (this.ground) {
        dy = y + vy[j];
        r = dx * dx + dy * dy + eps[j];
        u += (G * dy) / r;
        v -= (G * dx) / r;
      }
    }
    out[0] = u;
    out[1] = v;
    return out;
  }

  // Follows the air from (s0, y0), step meters at a time (midpoint method). For each point, out receives s, y, travel
  // time and pressure (0: undisturbed, below 0: suction). rise(s, y): extra upward push to add by hand.
  trace(s0, y0, step, steps, strength, out, rise) {
    let s = s0;
    let y = y0;
    let t = 0;
    const a = [0, 0];
    const b = [0, 0];
    for (let i = 0; i < steps; i++) {
      this.vel(s, y, strength, a);
      if (rise) a[1] += rise(s, y);
      const q = Math.hypot(a[0], a[1]) || 1e-3;
      out[i * 4] = s;
      out[i * 4 + 1] = y;
      out[i * 4 + 2] = t;
      out[i * 4 + 3] = 1 - q * q;
      const h = step;
      this.vel(s + (a[0] / q) * h * 0.5, y + (a[1] / q) * h * 0.5, strength, b);
      if (rise) b[1] += rise(s, y);
      const w = Math.hypot(b[0], b[1]) || 1e-3;
      s += (b[0] / w) * h;
      y = Math.max(0.012, y + (b[1] / w) * h);
      t += h / Math.max(w, 0.25);
    }
  }
}

// Many thin camera-facing ribbons with comet-like pulses that travel at the local air speed.
export class Ribbons {
  constructor(lines, points, look = {}) {
    const n = lines * points * 2;
    this.lineCount = lines;
    this.pointCount = points;
    const geometry = (this.geo = new THREE.BufferGeometry());
    const attribute = (k, s) => {
      const a = new THREE.BufferAttribute(new Float32Array(n * s), s);
      a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(k, a);
      return a.array;
    };
    this.positions = attribute('position', 3);
    this.directions = attribute('aD', 3);
    this.details = attribute('aQ', 4);
    const sideAndSeed = new Float32Array(n * 2);
    const indices = [];
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let l = 0; l < lines; l++) {
      const r = random();
      for (let i = 0; i < points; i++) {
        const k = (l * points + i) * 2;
        sideAndSeed[k * 2] = -1;
        sideAndSeed[k * 2 + 1] = r;
        sideAndSeed[k * 2 + 2] = 1;
        sideAndSeed[k * 2 + 3] = r;
        if (i < points - 1) indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    }
    geometry.setAttribute('aS', new THREE.BufferAttribute(sideAndSeed, 2));
    geometry.setIndex(indices);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
    this.uniforms = {
      uTime: sceneUniforms.uTime,
      uFlow: { value: 2 },
      uPhase: { value: 0 },
      uW: { value: look.w || 0.0055 },
      uAlpha: { value: 0 },
      uPx: { value: 0.002 },
      uHeat: { value: look.heat ? 1 : 0 },
      uBase: { value: look.base ?? 0.16 },
      uFreq: { value: look.freq || 0.85 },
      uGain: { value: look.gain || 1 },
    };
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec3 aD;
          attribute vec4 aQ;
          attribute vec2 aS;
          uniform float uW, uPx;
          varying vec4 vQ;
          varying vec2 vS;
          varying float vK;
          void main() {
            vec4 v = modelViewMatrix * vec4(position, 1.);
            vec3 d = (modelViewMatrix * vec4(aD, 0.)).xyz;
            vec3 s = cross(d, v.xyz);
            s /= max(length(s), 1e-6);
            float px = -v.z * uPx, w = max(uW, px * .95);
            vK = min(1., uW / (px * .95) * .8 + .2);
            v.xyz += s * w * aS.x;
            vQ = aQ;
            vS = aS;
            gl_Position = projectionMatrix * v;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uPhase, uAlpha, uHeat, uBase, uFreq, uGain;
          varying vec4 vQ;
          varying vec2 vS;
          varying float vK;
          vec3 press(float c) {
            vec3 lo = vec3(.03, .30, 1.), mid = vec3(.62, .72, .86), hi = vec3(1., .16, .03);
            return c < 0. ? mix(mid, lo, smoothstep(0., .75, -c)) : mix(mid, hi, smoothstep(0., .55, c));
          }
          vec3 heat(float c) {
            return c < .5 ? mix(vec3(.05, .36, 1.), vec3(.95, .62, .22), smoothstep(.12, .5, c))
                          : mix(vec3(.95, .62, .22), vec3(1., .10, .02), smoothstep(.5, 1., c));
          }
          void main() {
            float p = fract(vQ.x * uFreq - uPhase + vS.y);
            float comet = pow(p, 5.) * (1. - smoothstep(.965, 1., p)) * 1.35, e = 1. - vS.x * vS.x;
            vec3 c = mix(press(vQ.y), heat(vQ.y), uHeat);
            float a = (uBase + comet) * vQ.z * uAlpha * e * vK * uGain;
            gl_FragColor = vec4(c * a * 1.5, a);
          }
        `,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = look.order ?? 12;
    this.mesh.visible = false;
  }

  // Fills ribbon l. get(j, o) writes point j into o: x, y, z, travel time, color value, opacity.
  line(l, count, get) {
    const { pointCount: M, positions: P, directions: D, details: Q } = this;
    const o = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < M; i++) {
      const j = Math.min(i, count - 1);
      get(j, o);
      const k = (l * M + i) * 2;
      for (const q of [k, k + 1]) {
        P[q * 3] = o[0];
        P[q * 3 + 1] = o[1];
        P[q * 3 + 2] = o[2];
        Q[q * 4] = o[3];
        Q[q * 4 + 1] = o[4];
        Q[q * 4 + 2] = i >= count ? 0 : o[5];
      }
    }
    for (let i = 0; i < M; i++) {
      const a = (l * M + Math.max(i - 1, 0)) * 6;
      const b = (l * M + Math.min(i + 1, M - 1)) * 6;
      const k = (l * M + i) * 6;
      for (let c = 0; c < 3; c++) {
        D[k + c] = D[k + 3 + c] = P[b + c] - P[a + c];
      }
    }
  }

  // Tells the graphics card that the numbers have changed.
  commit() {
    for (const k of ['position', 'aD', 'aQ']) {
      this.geo.attributes[k].needsUpdate = true;
    }
  }

  // flow: speed of the pulses. alpha: how visible the ribbons should become.
  tick(dt, flow, alpha) {
    this.uniforms.uPhase.value += dt * flow * this.uniforms.uFreq.value;
    this.uniforms.uAlpha.value += (alpha - this.uniforms.uAlpha.value) * Math.min(1, dt * 3.2);
    this.mesh.visible = this.uniforms.uAlpha.value > 0.004;
  }
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Half the width of the nose and cockpit at z, so that the air can go around it.
const chassisHalfWidth = z =>
  z > 2.95 ? 0 : z > 1.9 ? 0.085 + (2.95 - z) * 0.085 : z > 0.5 ? 0.175 + (1.9 - z) * 0.125 : 0.35;

// Over the front wing the air is solved. Around the front tire, its path is shaped by hand.
export class FrontWingFlow {
  constructor(rig) {
    const w = rig.wings.fw;
    this.xs = w.x;
    this.sections = w.els.map(e => new WingSection(e, w.hinge, [2, 3], true));
    this.heights = [
      0.03, 0.062, 0.088, 0.112, 0.142, 0.175, 0.215, 0.262, 0.315, 0.375, 0.45, 0.56, 0.7,
    ];
    this.pointCount = 104;
    this.ribbons = new Ribbons(w.x.length * 2 * this.heights.length, this.pointCount, {
      w: 0.005,
      freq: 0.62,
      base: 0.13,
    });
    this.traced = new Float64Array(this.pointCount * 4);
    this.load = 1;
    this.update(0);
  }

  // Returns the load of the wing, with 1 for the standard angle.
  update(angle) {
    let L = 0;
    let l = 0;
    const stall = 1 - 0.55 * smoothstep(0.125, 0.21, angle);
    this.sections.forEach((s, k) => {
      s.solve(angle);
      L += s.total() / s.baseline;
      const x0 = this.xs[k];
      const g = (s.total() / s.baseline) * stall;
      this.heights.forEach(h => {
        s.trace(
          -3.75,
          h,
          0.041,
          this.pointCount,
          0.52,
          this.traced,
          (q, y) =>
            0.13 *
            g *
            smoothstep(-2.55, -2.15, q) *
            smoothstep(-0.6, -1.6, q) *
            Math.exp(-(((y - 0.3) / 0.22) ** 2)),
        );
        const B = this.traced;
        const out = x0 >= 0.74;
        for (const sg of [1, -1]) {
          this.ribbons.line(l++, this.pointCount, (i, o) => {
            const z = -B[i * 4];
            let y = B[i * 4 + 1];
            let x = x0;
            const a = 0.36 * Math.sqrt(Math.max(0, 1 - ((y - 0.36) / 0.37) ** 2)) + 0.05;
            const d = x0 - 0.8475 + (out ? 0.06 : -0.02);
            const dz = z - 1.8;
            const b = 0.183 * (y > 0.74 ? smoothstep(0.95, 0.74, y) : 1);
            let e = Math.abs(dz) < a ? 1 : Math.exp(-(((Math.abs(dz) - a) / 0.26) ** 2));
            if (dz < 0) e = Math.max(e, out ? 1.0 : 0.82);
            const be = b * e;
            let q = Math.sqrt(d * d + be * be);
            if (out) q += 0.16 * smoothstep(1.9, 0.1, z);
            x = 0.8475 + (out ? q : -q) - (out ? 0.06 : -0.02) * (1 - e);
            const c = chassisHalfWidth(z) + 0.035;
            if (y > 0.22 + 0.1 * smoothstep(2.9, 1.9, z) && x < c + 0.12) {
              x = c + (x - c > 0 ? x - c : 0) * 0.8 + 0.02;
            }
            if (z < 1.4 && !out)
              y += 0.02 * Math.sin(z * 9 + h * 40) * smoothstep(1.4, 0.6, z) * 0.6;
            o[0] = x * sg;
            o[1] = y;
            o[2] = z;
            o[3] = B[i * 4 + 2];
            o[4] = Math.max(-1.4, Math.min(1, B[i * 4 + 3] * 1.5)) * (z < 1.9 ? 0.4 : 1);
            o[5] = smoothstep(3.75, 3.35, z) * smoothstep(-0.42, 0.35, z) * (h > 0.5 ? 0.55 : 1);
          });
        }
      });
    });
    this.load = (L / this.sections.length) * stall;
    this.ribbons.commit();
    return this.load;
  }
}

// The rear wing is far from the road, so it needs no mirror image. Two spirals trail from its ends.
export class RearWingFlow {
  constructor(rig) {
    const w = rig.wings.rw;
    this.section = new WingSection(w.els[0], w.hinge, [1], false);
    this.X = [-0.41, -0.31, -0.21, -0.12, 0.12, 0.21, 0.31, 0.41];
    this.heights = [
      0.585, 0.64, 0.69, 0.735, 0.775, 0.812, 0.846, 0.88, 0.915, 0.952, 0.995, 1.05, 1.13,
    ];
    this.pointCount = 92;
    this.traced = new Float64Array(this.pointCount * 4);
    this.tipLines = 12;
    this.ribbons = new Ribbons(
      this.X.length * this.heights.length + this.tipLines,
      this.pointCount,
      {
        w: 0.0052,
        freq: 0.62,
        base: 0.13,
      },
    );
    this.load = 1;
    this.update(0);
  }

  // Returns the load of the wing, with 1 for DRS closed.
  update(angle) {
    const s = this.section;
    s.solve(angle);
    this.load = s.total() / s.baseline;
    const M = this.pointCount;
    let l = 0;
    const k0 = Math.max(0, this.load);
    for (const h of this.heights) {
      s.trace(
        1.15,
        h,
        0.044,
        M,
        0.66,
        this.traced,
        (q, y) =>
          0.36 *
          k0 *
          smoothstep(2.42, 2.8, q) *
          Math.exp(-(((y - 0.93 - 0.3 * k0 * Math.max(0, q - 2.6)) / 0.42) ** 2)) *
          smoothstep(8, 3.4, q),
      );
      const B = this.traced.slice();
      for (const x0 of this.X) {
        this.ribbons.line(l++, M, (i, o) => {
          const z = -B[i * 4];
          const f = smoothstep(-1.95, -1.05, z);
          const ed = 1 - 0.5 * smoothstep(0.3, 0.46, Math.abs(x0));
          const y = h + (B[i * 4 + 1] - h) * ed;
          o[0] = x0 * (1 - 0.12 * smoothstep(-2.7, -4.6, z)) + Math.sign(x0) * f * 0.1;
          o[1] = y + f * (0.13 + 0.05 * (1.1 - h));
          o[2] = z;
          o[3] = B[i * 4 + 2];
          o[4] = Math.max(-1.4, Math.min(1, B[i * 4 + 3] * 1.6));
          o[5] = smoothstep(-1.12, -1.5, z) * smoothstep(-5.0, -3.6, z) * (h > 1.02 ? 0.6 : 1);
        });
      }
    }
    // tip vortices: air leaking from high to low pressure round the ends of the wing, trailing as spirals
    const k = k0;
    for (let v = 0; v < this.tipLines; v++) {
      const sg = v < this.tipLines / 2 ? 1 : -1;
      const ph = ((v % (this.tipLines / 2)) / (this.tipLines / 2)) * Math.PI * 2;
      this.ribbons.line(l++, M, (i, o) => {
        const d = (i / (M - 1)) * 2.7;
        const r = (0.012 + 0.04 * Math.sqrt(d)) * (0.35 + 0.75 * k);
        const a = ph + (sg * d * 9.5 * (0.25 + 0.85 * k)) / (0.35 + d * 0.32);
        o[0] = sg * (0.498 - 0.1 * d * 0.35) + Math.cos(a) * r;
        o[1] = 0.915 + 0.075 * d * k + Math.sin(a) * r;
        o[2] = -2.6 - d;
        o[3] = d;
        o[4] = -0.55 * k;
        o[5] = smoothstep(0, 0.1, d) * smoothstep(2.7, 1.1, d) * Math.min(1, k * 1.05) * 0.75;
      });
    }
    this.ribbons.commit();
    return this.load;
  }
}

// Height of the tunnel roof at z, the same as in the 3D model.
export const roofY = z => {
  const k = [
    [0.95, 0.3],
    [0.8, 0.285],
    [0.6, 0.238],
    [0.35, 0.165],
    [0.1, 0.112],
    [-0.2, 0.088],
    [-0.55, 0.08],
    [-0.85, 0.084],
    [-1.1, 0.1],
    [-1.35, 0.134],
    [-1.6, 0.186],
    [-1.85, 0.246],
    [-2.05, 0.3],
    [-2.16, 0.328],
  ];
  if (z >= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (z >= k[i][0]) {
      const [a, b] = [k[i - 1], k[i]];
      const t = (a[0] - z) / (a[0] - b[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return 0.328;
};

// The air in the two tunnels under the car.
export class FloorFlow {
  constructor() {
    // where the ribbons run: S from the inner to the outer wall, F from the road to the roof
    this.S = [0.1, 0.24, 0.38, 0.52, 0.66, 0.8, 0.93];
    this.F = [0.22, 0.52, 0.82];
    this.pointCount = 110;
    this.ribbons = new Ribbons(this.S.length * this.F.length * 2, this.pointCount, {
      w: 0.006,
      freq: 0.55,
      base: 0.15,
    });
    this.update(0.045, 1, 0);
  }

  // Venturi: the same air must fit through a smaller gap, so it speeds up. choke: 1 when the gap is so small that the
  // flow breaks down.
  speed(z, ride, choke) {
    const gap = r => Math.max(r - 0.045 + ride, 0.012);
    const v = (gap(0.285) / gap(roofY(z))) ** 0.56;
    const cap = 1.0 + 1.45 * Math.min(1, v / 1.9);
    return z > 0.95
      ? 1
      : v > 1
        ? 1 + (Math.min(v, cap + 0.5) - 1) * (1 - 0.75 * choke)
        : 0.75 + 0.25 * v;
  }

  // ride: gap to the road in meters. Returns the highest air speed, with the speed of the car as 1.
  update(ride, load, choke) {
    const M = this.pointCount;
    let l = 0;
    let vmax = 1;
    const lift = ride - 0.045;
    for (const sg of [1, -1]) {
      for (const s of this.S) {
        for (const f of this.F) {
          let t = 0;
          let pz = 2.3;
          // position, travel time and speed at each point
          const Z = [];
          const Tt = [];
          const Vv = [];
          for (let i = 0; i < M; i++) {
            const z = 2.3 - (i / (M - 1)) * 6.1;
            const v =
              z < -2.16
                ? 1 + (this.speed(-2.16, ride, choke) - 1) * smoothstep(-3.6, -2.16, z)
                : this.speed(z, ride, choke) * smoothstep(1.7, 0.9, z) +
                  (1 - smoothstep(1.7, 0.9, z));
            t += (pz - z) / v;
            pz = z;
            Z.push(z);
            Tt.push(t);
            Vv.push(v);
            vmax = Math.max(vmax, v);
          }
          this.ribbons.line(l++, M, (i, o) => {
            const z = Z[i];
            const k = z > -1.2 ? 0.165 : 0.165 - ((Math.min(z, -1.2) + 1.2) / -0.96) * 0.075;
            const e =
              z > 0.45
                ? 0.7
                : z > -0.95
                  ? 0.755
                  : z > -1.42
                    ? 0.755 - ((-0.95 - z) / 0.47) * 0.235
                    : 0.515;
            const xi = k + 0.02 + (e - k - 0.03) * s;
            const xo = 0.16 + 0.62 * s;
            const w = smoothstep(1.35, 0.8, z);
            let y = 0.014 + (roofY(Math.min(z, 0.95)) + lift - 0.022) * f;
            if (z < -2.16) {
              const d = -2.16 - z;
              y += d * (0.24 + 0.1 * f) * (1 - choke * 0.7);
            }
            const wob =
              choke * 0.018 * Math.sin(z * 21 + s * 17 + f * 9) * smoothstep(0.2, -0.6, z);
            o[0] = sg * (xo + (xi - xo) * w) + wob;
            o[1] = Math.max(0.008, y + wob * 0.5);
            o[2] = z;
            o[3] = Tt[i];
            o[4] = Math.max(-1.4, (1 - Vv[i] * Vv[i]) * 0.46);
            o[5] = smoothstep(2.3, 1.7, z) * smoothstep(-3.8, -2.7, z);
          });
        }
      }
    }
    this.vmax = vmax;
    this.ribbons.commit();
    return vmax;
  }
}

// n evenly spaced points on a smooth curve through the points p.
const smoothPath = (p, n) =>
  new THREE.CatmullRomCurve3(
    p.map(q => new THREE.Vector3(...q)),
    false,
    'centripetal',
  ).getSpacedPoints(n - 1);

// Air that enters the sidepods, passes through the radiators and leaves by the slots or the tail, and the
// air for the engine that enters above the driver.
export class CoolingFlow {
  constructor(rig) {
    this.pointCount = 84;
    this.lines = [];
    const f = [0.592, 0.15];
    const r = [0.262, -0.43];
    const n = [0.869, -0.494];
    // a point inside the radiator: s from its top to its bottom, w across, h through it
    const core = (s, w, h) => [
      0.545 - 0.03 * s + w * 0.13,
      f[0] + (r[0] - f[0]) * s + n[0] * h,
      f[1] + (r[1] - f[1]) * s + n[1] * h,
    ];
    const add = (p, kind, hot) => this.lines.push({ p: smoothPath(p, this.pointCount), kind, hot });
    for (const sg of [1, -1]) {
      const m = p => [p[0] * sg, p[1], p[2]];
      for (let i = 0; i < 7; i++) {
        const s = 0.1 + i * 0.13;
        const w = [-0.8, 0.5, -0.2, 0.8, -0.5, 0.2, 0.6][i];
        const y = 0.615 - 0.115 * s;
        const a = core(s, w, -0.075);
        const b = core(s, w, 0.0);
        const c = core(s, w, 0.075);
        const g = rig.gills[i];
        const gp = [g[0][0] + w * 0.05, g[0][1] + 0.012, g[0][2] - 0.035];
        add(
          [
            [0.6 + w * 0.11, y + 0.01, 1.55],
            [0.57 + w * 0.12, y, 0.95],
            [0.555 + w * 0.115, y - 0.004, 0.48],
            [0.55 + w * 0.11, (y + a[1]) / 2 - 0.01, (0.4 + a[2]) / 2 + 0.06],
            a,
            b,
            c,
            [gp[0], gp[1] - 0.055, gp[2] + 0.05],
            gp,
            [gp[0] - 0.01, gp[1] + 0.035, gp[2] - 0.2],
            [gp[0] - 0.1, gp[1] + 0.02, gp[2] - 0.75],
            [gp[0] - 0.2, gp[1] - 0.06, gp[2] - 1.5],
          ].map(m),
          'gill',
          5.0,
        );
      }
      for (let i = 0; i < 7; i++) {
        const s = 0.16 + i * 0.125;
        const w = [0.7, -0.6, 0.1, -0.9, 0.9, -0.3, 0.4][i];
        const y = 0.6 - 0.115 * s;
        const a = core(s, w, -0.075);
        const b = core(s, w, 0.0);
        const c = core(s, w, 0.07);
        add(
          [
            [0.6 + w * 0.11, y + 0.01, 1.55],
            [0.57 + w * 0.12, y, 0.95],
            [0.555 + w * 0.115, y - 0.004, 0.48],
            [0.55 + w * 0.11, (y + a[1]) / 2 - 0.01, (0.4 + a[2]) / 2 + 0.06],
            a,
            b,
            c,
            [0.34 + w * 0.03, 0.455 + 0.012 * i, -0.78],
            [0.2 + w * 0.02, 0.47 + 0.01 * i, -1.25],
            [0.105 + w * 0.012, 0.475 + 0.006 * i, -1.72],
            [0.068 + w * 0.012, 0.47 + 0.007 * i, -2.12],
            [0.1 + w * 0.03, 0.5 + 0.015 * i, -2.75],
            [0.14 + w * 0.06, 0.58 + 0.03 * i, -3.5],
          ].map(m),
          'tail',
          5.0,
        );
      }
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const c = Math.cos(a) * 0.055;
      const d = Math.sin(a) * 0.045;
      add(
        [
          [c * 1.5, 0.93 + d * 1.4, 1.3],
          [c * 1.2, 0.918 + d * 1.2, 0.35],
          [c, 0.912 + d, -0.1],
          [c * 0.9, 0.895 + d * 0.8, -0.36],
          [c * 0.8, 0.8 + d * 0.3, -0.495],
          [c * 0.7, 0.62, -0.515 + d * 0.7],
          [c * 0.6, 0.47, -0.498 + d * 0.6],
          [c * 0.3, 0.4, -0.505],
        ],
        'engine',
        99,
      );
    }
    this.ribbons = new Ribbons(this.lines.length, this.pointCount, {
      w: 0.006,
      heat: true,
      freq: 0.95,
      base: 0.2,
      order: 3,
      gain: 1.15,
    });
    this.update(0.35, 0.5);
  }

  update(open, temp) {
    this.lines.forEach((L, l) =>
      this.ribbons.line(l, this.pointCount, (i, o) => {
        const p = L.p[i];
        const through =
          L.kind === 'engine'
            ? 0
            : smoothstep(
                4.2 / 12,
                6.2 / 12,
                (i / (this.pointCount - 1)) * (L.kind === 'gill' ? 1.06 : 1.22),
              );
        o[0] = p.x;
        o[1] = p.y;
        o[2] = p.z;
        o[3] = (i / this.pointCount) * (L.kind === 'tail' ? 5.2 : L.kind === 'gill' ? 3.2 : 2.2);
        o[4] = L.kind === 'engine' ? 0.05 : 0.06 + through * (0.48 + 0.5 * temp);
        const e = i / (this.pointCount - 1);
        o[5] =
          smoothstep(0, 0.1, e) *
          (L.kind === 'engine' ? smoothstep(1, 0.9, e) : smoothstep(1, 0.8, e)) *
          (L.kind === 'gill' ? 0.06 + 0.94 * open : L.kind === 'tail' ? 1 - 0.35 * open : 0.8);
      }),
    );
    this.ribbons.commit();
  }
}

// Air from the duct, through the holes in the disc and out of the wheel.
export class BrakeFlow {
  constructor() {
    this.pointCount = 60;
    this.lines = [];
    const C = [0.8475, 0.36, 1.8]; // center of the wheel
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const u = ((i * 7) % 16) / 16 - 0.5;
      const v = ((i * 5) % 8) / 8 - 0.5;
      const sx = C[0] - 0.15 + u * 0.045;
      const sy = C[1] + 0.02 + v * 0.15;
      const dir = (r, x) => [C[0] + x, C[1] + Math.sin(a) * r, C[2] + Math.cos(a) * r];
      this.lines.push(
        smoothPath(
          [
            [sx - 0.02, sy + 0.01, 2.95],
            [sx - 0.01, sy, 2.4],
            [sx, sy, 2.02],
            [C[0] - 0.115, C[1] + Math.sin(a) * 0.06, C[2] + 0.06 + Math.cos(a) * 0.04],
            dir(0.088, -0.055),
            dir(0.1, -0.014),
            dir(0.135, -0.012),
            dir(0.172, -0.012),
            dir(0.205, 0.05),
            [
              C[0] + 0.16 + 0.03 * Math.sin(a),
              C[1] + Math.sin(a) * 0.232,
              C[2] + Math.cos(a) * 0.232 - 0.06,
            ],
            [
              C[0] + 0.2 + 0.05 * Math.sin(a),
              C[1] + Math.sin(a) * 0.26 + 0.06,
              C[2] + Math.cos(a) * 0.22 - 0.55,
            ],
            [C[0] + 0.22 + 0.08 * u, C[1] + Math.sin(a) * 0.24 + 0.16, C[2] - 1.35],
          ],
          this.pointCount,
        ),
      );
    }
    this.ribbons = new Ribbons(this.lines.length, this.pointCount, {
      w: 0.0046,
      heat: true,
      freq: 1.5,
      base: 0.2,
      order: 12,
      gain: 1.05,
    });
    this.update(0.3, 0.5);
  }

  update(temp, open) {
    this.lines.forEach((p, l) =>
      this.ribbons.line(l, this.pointCount, (i, o) => {
        const e = i / (this.pointCount - 1);
        const q = p[i];
        o[0] = q.x;
        o[1] = q.y;
        o[2] = q.z;
        o[3] = e * 2.4;
        o[4] = 0.06 + smoothstep(0.46, 0.66, e) * (0.22 + 0.78 * temp);
        o[5] =
          smoothstep(0, 0.12, e) *
          smoothstep(1, 0.74, e) *
          (0.25 + 0.75 * open) *
          (l / this.lines.length < 0.35 + 0.65 * open ? 1 : 0.15);
      }),
    );
    this.ribbons.commit();
  }
}
