// Airflow. The wings use a real (if simplified) solver: every wing element is a chain of vortices whose strengths are
// solved so that no air passes through it, with mirror images below the road. The streamlines are then traced through
// that velocity field, so they respond to flap angle, DRS and ride height because the maths does.
import * as T from '../lib/three.js';
import { U } from './stage.js';

export class WingSection {
  // els: [[z, y], ...] camber lines, leading edge first. ground: include the mirror image under the road.
  constructor(els, hinge, moving, ground) { this.src = els; this.hinge = hinge; this.moving = moving; this.ground = ground; this.n = els.reduce((s, e) => s + e.length - 1, 0); const n = this.n; this.vs = new Float64Array(n); this.vy = new Float64Array(n); this.g = new Float64Array(n); this.eps = new Float64Array(n); this.solve(0); this.g0 = this.total(); }
  total(from = 0) { let s = 0; for (let i = from; i < this.n; i++) s += this.g[i]; return s; }
  solve(angle) {
    const { n, vs, vy, eps } = this, cs = new Float64Array(n), cy = new Float64Array(n), ns = new Float64Array(n), ny = new Float64Array(n), c = Math.cos(angle), s = Math.sin(angle), [hy, hz] = this.hinge; let k = 0;
    this.src.forEach((e, ei) => { const q = e.map(([z, y]) => { if (!this.moving.includes(ei)) return [-z, y]; const dz = z - hz, dy = y - hy; return [-(hz + dy * s + dz * c), hy + dy * c - dz * s]; });
      for (let i = 0; i < q.length - 1; i++, k++) { const [a, b] = [q[i], q[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); vs[k] = a[0] + dx * .25; vy[k] = a[1] + dy * .25; cs[k] = a[0] + dx * .75; cy[k] = a[1] + dy * .75; ns[k] = -dy / l; ny[k] = dx / l; eps[k] = (l * .55) ** 2; } });
    const A = Array.from({ length: n }, () => new Float64Array(n + 1)), t = 1 / (2 * Math.PI);
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { let dx = cs[i] - vs[j], dy = cy[i] - vy[j], r = dx * dx + dy * dy, u = -dy / r, v = dx / r; if (this.ground) { dy = cy[i] + vy[j]; r = dx * dx + dy * dy; u += dy / r; v -= dx / r; } A[i][j] = (u * ns[i] + v * ny[i]) * t; } A[i][n] = -ns[i]; }
    for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; if (f) for (let q = i; q <= n; q++) A[r][q] -= f * A[i][q]; } }
    for (let i = n - 1; i >= 0; i--) { let v = A[i][n]; for (let q = i + 1; q < n; q++) v -= A[i][q] * this.g[q]; this.g[i] = v / A[i][i]; }
    return this;
  }
  vel(s, y, k, o) {
    let u = 1, v = 0; const t = k / (2 * Math.PI), { n, vs, vy, g, eps } = this;
    for (let j = 0; j < n; j++) { const G = g[j] * t, dx = s - vs[j]; let dy = y - vy[j], r = dx * dx + dy * dy + eps[j]; u -= G * dy / r; v += G * dx / r; if (this.ground) { dy = y + vy[j]; r = dx * dx + dy * dy + eps[j]; u += G * dy / r; v -= G * dx / r; } }
    o[0] = u; o[1] = v; return o;
  }
  // trace from (s0, y0): writes s, y, travel time and pressure coefficient
  trace(s0, y0, step, m, k, out, rise) {
    let s = s0, y = y0, t = 0; const a = [0, 0], b = [0, 0];
    for (let i = 0; i < m; i++) { this.vel(s, y, k, a); if (rise) a[1] += rise(s, y); const q = Math.hypot(a[0], a[1]) || 1e-3; out[i * 4] = s; out[i * 4 + 1] = y; out[i * 4 + 2] = t; out[i * 4 + 3] = 1 - q * q; const h = step; this.vel(s + a[0] / q * h * .5, y + a[1] / q * h * .5, k, b); if (rise) b[1] += rise(s, y); const w = Math.hypot(b[0], b[1]) || 1e-3; s += b[0] / w * h; y = Math.max(.012, y + b[1] / w * h); t += h / Math.max(w, .25); }
  }
}

// Many thin camera-facing ribbons with comet-like pulses that travel at the local air speed.
export class Ribbons {
  constructor(lines, pts, o = {}) {
    const n = lines * pts * 2; this.L = lines; this.M = pts; const g = this.geo = new T.BufferGeometry(), at = (k, s) => { const a = new T.BufferAttribute(new Float32Array(n * s), s); a.setUsage(T.DynamicDrawUsage); g.setAttribute(k, a); return a.array; };
    this.P = at('position', 3); this.D = at('aD', 3); this.Q = at('aQ', 4); const S = new Float32Array(n * 2), I = []; let sd = 5; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let l = 0; l < lines; l++) { const r = R(); for (let i = 0; i < pts; i++) { const k = (l * pts + i) * 2; S[k * 2] = -1; S[k * 2 + 1] = r; S[k * 2 + 2] = 1; S[k * 2 + 3] = r; if (i < pts - 1) I.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); } }
    g.setAttribute('aS', new T.BufferAttribute(S, 2)); g.setIndex(I); g.boundingSphere = new T.Sphere(new T.Vector3(), 50);
    this.u = { uTime: U.uTime, uFlow: { value: 2 }, uPhase: { value: 0 }, uW: { value: o.w || .0055 }, uAlpha: { value: 0 }, uPx: { value: .002 }, uHeat: { value: o.heat ? 1 : 0 }, uBase: { value: o.base ?? .16 }, uFreq: { value: o.freq || .85 }, uGain: { value: o.gain || 1 } };
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
      vertexShader: /* glsl */`attribute vec3 aD; attribute vec4 aQ; attribute vec2 aS; uniform float uW, uPx; varying vec4 vQ; varying vec2 vS; varying float vK;
        void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); vec3 d = (modelViewMatrix * vec4(aD, 0.)).xyz; vec3 s = cross(d, v.xyz); s /= max(length(s), 1e-6); float px = -v.z * uPx, w = max(uW, px * .95); vK = min(1., uW / (px * .95) * .8 + .2); v.xyz += s * w * aS.x; vQ = aQ; vS = aS; gl_Position = projectionMatrix * v; }`,
      fragmentShader: /* glsl */`uniform float uPhase, uAlpha, uHeat, uBase, uFreq, uGain; varying vec4 vQ; varying vec2 vS; varying float vK;
        vec3 press(float c){ vec3 lo = vec3(.03, .30, 1.), mid = vec3(.62, .72, .86), hi = vec3(1., .16, .03); return c < 0. ? mix(mid, lo, smoothstep(0., .75, -c)) : mix(mid, hi, smoothstep(0., .55, c)); }
        vec3 heat(float c){ return c < .5 ? mix(vec3(.05, .36, 1.), vec3(.95, .62, .22), smoothstep(.12, .5, c)) : mix(vec3(.95, .62, .22), vec3(1., .10, .02), smoothstep(.5, 1., c)); }
        void main(){ float p = fract(vQ.x * uFreq - uPhase + vS.y); float comet = pow(p, 5.) * (1. - smoothstep(.965, 1., p)) * 1.35, e = 1. - vS.x * vS.x; vec3 c = mix(press(vQ.y), heat(vQ.y), uHeat); float a = (uBase + comet) * vQ.z * uAlpha * e * vK * uGain; gl_FragColor = vec4(c * a * 1.5, a); }` })); this.mesh.frustumCulled = false; this.mesh.renderOrder = o.order ?? 12; this.mesh.visible = false;
  }
  // pts: flat xyz; tau: travel time; val: colour value; alpha per point
  line(l, m, get) {
    const { M, P, D, Q } = this, o = [0, 0, 0, 0, 0, 0]; for (let i = 0; i < M; i++) { const j = Math.min(i, m - 1); get(j, o); const k = (l * M + i) * 2; for (const q of [k, k + 1]) { P[q * 3] = o[0]; P[q * 3 + 1] = o[1]; P[q * 3 + 2] = o[2]; Q[q * 4] = o[3]; Q[q * 4 + 1] = o[4]; Q[q * 4 + 2] = i >= m ? 0 : o[5]; } }
    for (let i = 0; i < M; i++) { const a = (l * M + Math.max(i - 1, 0)) * 6, b = (l * M + Math.min(i + 1, M - 1)) * 6, k = (l * M + i) * 6; for (let c = 0; c < 3; c++) D[k + c] = D[k + 3 + c] = P[b + c] - P[a + c]; }
  }
  commit() { for (const k of ['position', 'aD', 'aQ']) this.geo.attributes[k].needsUpdate = true; }
  tick(dt, flow, alpha) { this.u.uPhase.value += dt * flow * this.u.uFreq.value; this.u.uAlpha.value += (alpha - this.u.uAlpha.value) * Math.min(1, dt * 3.2); this.mesh.visible = this.u.uAlpha.value > .004; }
}

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const chassis = z => z > 2.95 ? 0 : z > 1.9 ? .085 + (2.95 - z) * .085 : z > .5 ? .175 + (1.9 - z) * .125 : .35;

export class FrontWingFlow {
  constructor(rig) {
    const w = rig.wings.fw; this.xs = w.x; this.secs = w.els.map(e => new WingSection(e, w.hinge, [2, 3], true)); this.H = [.030, .062, .088, .112, .142, .175, .215, .262, .315, .375, .45, .56, .70]; this.M = 104; this.r = new Ribbons(w.x.length * 2 * this.H.length, this.M, { w: .0050, freq: .62, base: .13 }); this.buf = new Float64Array(this.M * 4); this.load = 1; this.update(0);
  }
  update(angle) {
    let L = 0, l = 0; const stall = 1 - .55 * ss(.125, .21, angle);
    this.secs.forEach((s, k) => { s.solve(angle); L += s.total() / s.g0; const x0 = this.xs[k];
      const g = (s.total() / s.g0) * stall; this.H.forEach(h => { s.trace(-3.75, h, .041, this.M, .52, this.buf, (q, y) => .13 * g * ss(-2.55, -2.15, q) * ss(-.6, -1.6, q) * Math.exp(-(((y - .30) / .22) ** 2))); const B = this.buf, out = x0 >= .74;
        for (const sg of [1, -1]) this.r.line(l++, this.M, (i, o) => { const z = -B[i * 4]; let y = B[i * 4 + 1], x = x0; const a = .36 * Math.sqrt(Math.max(0, 1 - ((y - .36) / .37) ** 2)) + .05, d = x0 - .8475 + (out ? .06 : -.02), dz = z - 1.8, b = (.183) * (y > .74 ? ss(.95, .74, y) : 1);
          let e = Math.abs(dz) < a ? 1 : Math.exp(-(((Math.abs(dz) - a) / .26) ** 2)); if (dz < 0) e = Math.max(e, out ? 1.0 : .82); const be = b * e; let q = Math.sqrt(d * d + be * be); if (out) q += .16 * ss(1.9, .1, z); x = .8475 + (out ? q : -q) - (out ? .06 : -.02) * (1 - e);
          const c = chassis(z) + .035; if (y > .22 + .10 * ss(2.9, 1.9, z) && x < c + .12) x = c + (x - c > 0 ? (x - c) : 0) * .8 + .02;
          if (z < 1.4 && !out) y += .02 * Math.sin(z * 9 + h * 40) * ss(1.4, .6, z) * .6;
          o[0] = x * sg; o[1] = y; o[2] = z; o[3] = B[i * 4 + 2]; o[4] = Math.max(-1.4, Math.min(1, B[i * 4 + 3] * 1.5)) * (z < 1.9 ? .4 : 1); o[5] = ss(3.75, 3.35, z) * ss(-.42, .35, z) * (h > .5 ? .55 : 1); }); }); });
    this.load = L / this.secs.length * stall; this.r.commit(); return this.load;
  }
}

export class RearWingFlow {
  constructor(rig) {
    const w = rig.wings.rw; this.sec = new WingSection(w.els[0], w.hinge, [1], false); this.X = [-.41, -.31, -.21, -.12, .12, .21, .31, .41]; this.H = [.585, .640, .690, .735, .775, .812, .846, .880, .915, .952, .995, 1.05, 1.13]; this.M = 92; this.buf = new Float64Array(this.M * 4); this.V = 12; this.r = new Ribbons(this.X.length * this.H.length + this.V, this.M, { w: .0052, freq: .62, base: .13 }); this.load = 1; this.update(0);
  }
  update(angle) {
    const s = this.sec; s.solve(angle); this.load = s.total() / s.g0; const M = this.M; let l = 0;
    const k0 = Math.max(0, this.load); for (const h of this.H) { s.trace(1.15, h, .044, M, .66, this.buf, (q, y) => .36 * k0 * ss(2.42, 2.80, q) * Math.exp(-(((y - .93 - .30 * k0 * Math.max(0, q - 2.6)) / .42) ** 2)) * ss(8, 3.4, q)); const B = this.buf.slice();
      for (const x0 of this.X) this.r.line(l++, M, (i, o) => { const z = -B[i * 4], f = ss(-1.95, -1.05, z), ed = 1 - .5 * ss(.30, .46, Math.abs(x0)); const y = h + (B[i * 4 + 1] - h) * ed; o[0] = x0 * (1 - .12 * ss(-2.7, -4.6, z)) + Math.sign(x0) * f * .10; o[1] = y + f * (.13 + .05 * (1.1 - h)); o[2] = z; o[3] = B[i * 4 + 2]; o[4] = Math.max(-1.4, Math.min(1, B[i * 4 + 3] * 1.6)); o[5] = ss(-1.12, -1.5, z) * ss(-5.0, -3.6, z) * (h > 1.02 ? .6 : 1); }); }
    // tip vortices: air leaking from high to low pressure round the ends of the wing, trailing as spirals
    const k = k0; for (let v = 0; v < this.V; v++) { const sg = v < this.V / 2 ? 1 : -1, ph = (v % (this.V / 2)) / (this.V / 2) * Math.PI * 2; this.r.line(l++, M, (i, o) => { const d = i / (M - 1) * 2.7, r = (.012 + .040 * Math.sqrt(d)) * (.35 + .75 * k), a = ph + sg * d * 9.5 * (.25 + .85 * k) / (.35 + d * .32); o[0] = sg * (.498 - .10 * d * .35) + Math.cos(a) * r; o[1] = .915 + .075 * d * k + Math.sin(a) * r; o[2] = -2.60 - d; o[3] = d; o[4] = -.55 * k; o[5] = ss(0, .10, d) * ss(2.7, 1.1, d) * Math.min(1, k * 1.05) * .75; }); }
    this.r.commit(); return this.load;
  }
}

export const roofY = z => { const k = [[.95, .300], [.80, .285], [.60, .238], [.35, .165], [.10, .112], [-.20, .088], [-.55, .080], [-.85, .084], [-1.10, .100], [-1.35, .134], [-1.60, .186], [-1.85, .246], [-2.05, .300], [-2.16, .328]]; if (z >= k[0][0]) return k[0][1]; for (let i = 1; i < k.length; i++) if (z >= k[i][0]) { const [a, b] = [k[i - 1], k[i]], t = (a[0] - z) / (a[0] - b[0]); return a[1] + (b[1] - a[1]) * t; } return .328; };
export class FloorFlow {
  constructor() { this.S = [.10, .24, .38, .52, .66, .80, .93]; this.F = [.22, .52, .82]; this.M = 110; this.r = new Ribbons(this.S.length * this.F.length * 2, this.M, { w: .0060, freq: .55, base: .15 }); this.update(.045, 1, 0); }
  // Venturi: the same air must fit through a smaller gap, so it speeds up; choke = how badly the gap has stalled.
  speed(z, ride, choke) { const gap = r => Math.max(r - .045 + ride, .012), v = (gap(.285) / gap(roofY(z))) ** .56; const cap = 1.0 + 1.45 * Math.min(1, v / 1.9); return z > .95 ? 1 : (v > 1 ? 1 + (Math.min(v, cap + .5) - 1) * (1 - .75 * choke) : .75 + .25 * v); }
  update(ride, load, choke) {
    const M = this.M; let l = 0, vmax = 1; const lift = ride - .045;
    for (const sg of [1, -1]) for (const s of this.S) for (const f of this.F) { let t = 0, pz = 2.3; const Z = [], Tt = [], Vv = []; for (let i = 0; i < M; i++) { const z = 2.3 - i / (M - 1) * 6.1, v = z < -2.16 ? 1 + (this.speed(-2.16, ride, choke) - 1) * ss(-3.6, -2.16, z) : this.speed(z, ride, choke) * ss(1.7, .9, z) + (1 - ss(1.7, .9, z)); t += (pz - z) / v; pz = z; Z.push(z); Tt.push(t); Vv.push(v); vmax = Math.max(vmax, v); }
      this.r.line(l++, M, (i, o) => { const z = Z[i], k = z > -1.2 ? .165 : .165 - (Math.min(z, -1.2) + 1.2) / -.96 * .075, e = z > .45 ? .70 + (.45 - Math.min(z, .95)) * -.0 : z > -.95 ? .755 : z > -1.42 ? .755 - (-.95 - z) / .47 * .235 : .515; const xi = k + .02 + (e - k - .03) * s, xo = .16 + .62 * s; const w = ss(1.35, .80, z); let y = .014 + (roofY(Math.min(z, .95)) + lift - .022) * f * (z > .95 ? 1 : 1); if (z < -2.16) { const d = -2.16 - z; y += d * (.24 + .10 * f) * (1 - choke * .7); } const wob = choke * .018 * Math.sin(z * 21 + s * 17 + f * 9) * ss(.2, -.6, z);
        o[0] = sg * (xo + (xi - xo) * w) + wob; o[1] = Math.max(.008, y + wob * .5); o[2] = z; o[3] = Tt[i]; o[4] = Math.max(-1.4, (1 - Vv[i] * Vv[i]) * .46); o[5] = ss(2.3, 1.7, z) * ss(-3.8, -2.7, z); }); }
    this.vmax = vmax; this.r.commit(); return vmax;
  }
}

const cat = (p, n) => new T.CatmullRomCurve3(p.map(q => new T.Vector3(...q)), false, 'centripetal').getSpacedPoints(n - 1);
export class CoolingFlow {
  constructor(rig) {
    this.M = 84; this.lines = []; const f = [.592, .150], r = [.262, -.430], n = [.869, -.494], core = (s, w, h) => [.545 - .03 * s + w * .13, f[0] + (r[0] - f[0]) * s + n[0] * h, f[1] + (r[1] - f[1]) * s + n[1] * h];
    const add = (p, kind, hot) => this.lines.push({ p: cat(p, this.M), kind, hot });
    for (const sg of [1, -1]) { const m = p => [p[0] * sg, p[1], p[2]];
      for (let i = 0; i < 7; i++) { const s = .10 + i * .13, w = [-.8, .5, -.2, .8, -.5, .2, .6][i], y = .615 - .115 * s, a = core(s, w, -.075), b = core(s, w, .0), c = core(s, w, .075), g = rig.gills[i]; const gp = [g[0][0] + w * .05, g[0][1] + .012, g[0][2] - .035]; add([[.60 + w * .11, y + .01, 1.55], [.57 + w * .12, y, .95], [.555 + w * .115, y - .004, .48], [.55 + w * .11, (y + a[1]) / 2 - .01, (.40 + a[2]) / 2 + .06], a, b, c, [gp[0], gp[1] - .055, gp[2] + .05], gp, [gp[0] - .01, gp[1] + .035, gp[2] - .20], [gp[0] - .10, gp[1] + .02, gp[2] - .75], [gp[0] - .20, gp[1] - .06, gp[2] - 1.5]].map(m), 'gill', 5.0); }
      for (let i = 0; i < 7; i++) { const s = .16 + i * .125, w = [.7, -.6, .1, -.9, .9, -.3, .4][i], y = .600 - .115 * s, a = core(s, w, -.075), b = core(s, w, .0), c = core(s, w, .070); add([[.60 + w * .11, y + .01, 1.55], [.57 + w * .12, y, .95], [.555 + w * .115, y - .004, .48], [.55 + w * .11, (y + a[1]) / 2 - .01, (.40 + a[2]) / 2 + .06], a, b, c, [.34 + w * .03, .455 + .012 * i, -.78], [.20 + w * .02, .470 + .010 * i, -1.25], [.105 + w * .012, .475 + .006 * i, -1.72], [.068 + w * .012, .470 + .007 * i, -2.12], [.10 + w * .03, .50 + .015 * i, -2.75], [.14 + w * .06, .58 + .03 * i, -3.5]].map(m), 'tail', 5.0); } }
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, c = Math.cos(a) * .055, d = Math.sin(a) * .045; add([[c * 1.5, .930 + d * 1.4, 1.3], [c * 1.2, .918 + d * 1.2, .35], [c, .912 + d, -.10], [c * .9, .895 + d * .8, -.36], [c * .8, .80 + d * .3, -.495], [c * .7, .62, -.515 + d * .7], [c * .6, .47, -.498 + d * .6], [c * .3, .40, -.505]], 'engine', 99); }
    this.r = new Ribbons(this.lines.length, this.M, { w: .0060, heat: true, freq: .95, base: .20, order: 3, gain: 1.15 }); this.update(.35, .5);
  }
  update(open, temp) { this.lines.forEach((L, l) => this.r.line(l, this.M, (i, o) => { const p = L.p[i], z = p.z, through = L.kind === 'engine' ? 0 : ss(4.2 / 12, 6.2 / 12, i / (this.M - 1) * (L.kind === 'gill' ? 1.06 : 1.22)); o[0] = p.x; o[1] = p.y; o[2] = p.z; o[3] = i / this.M * (L.kind === 'tail' ? 5.2 : L.kind === 'gill' ? 3.2 : 2.2); o[4] = L.kind === 'engine' ? .05 : .06 + through * (.48 + .50 * temp); const e = i / (this.M - 1); o[5] = ss(0, .10, e) * (L.kind === 'engine' ? ss(1, .90, e) : ss(1, .80, e)) * (L.kind === 'gill' ? .06 + .94 * open : L.kind === 'tail' ? 1 - .35 * open : .8); })); this.r.commit(); }
}

export class BrakeFlow {
  constructor() {
    this.M = 60; this.lines = []; const C = [.8475, .36, 1.8]; let k = 0;
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, u = ((i * 7) % 16) / 16 - .5, v = ((i * 5) % 8) / 8 - .5, sx = C[0] - .150 + u * .045, sy = C[1] + .02 + v * .15; const dir = (r, x) => [C[0] + x, C[1] + Math.sin(a) * r, C[2] + Math.cos(a) * r]; const back = [C[0] + .03 + u * .1, C[1] + Math.sin(a) * .235 + .02, C[2] + Math.cos(a) * .235 - .12]; this.lines.push(cat([[sx - .02, sy + .01, 2.95], [sx - .01, sy, 2.40], [sx, sy, 2.02], [C[0] - .115, C[1] + Math.sin(a) * .06, C[2] + .06 + Math.cos(a) * .04], dir(.088, -.055), dir(.100, -.014), dir(.135, -.012), dir(.172, -.012), dir(.205, .050), [C[0] + .16 + .03 * Math.sin(a), C[1] + Math.sin(a) * .232, C[2] + Math.cos(a) * .232 - .06], [C[0] + .20 + .05 * Math.sin(a), C[1] + Math.sin(a) * .26 + .06, C[2] + Math.cos(a) * .22 - .55], [C[0] + .22 + .08 * u, C[1] + Math.sin(a) * .24 + .16, C[2] - 1.35]], this.M)); }
    this.r = new Ribbons(this.lines.length, this.M, { w: .0046, heat: true, freq: 1.5, base: .20, order: 12, gain: 1.05 }); this.update(.3, .5);
  }
  update(temp, open) { this.lines.forEach((p, l) => this.r.line(l, this.M, (i, o) => { const e = i / (this.M - 1), q = p[i]; o[0] = q.x; o[1] = q.y; o[2] = q.z; o[3] = e * 2.4; o[4] = .06 + ss(.46, .66, e) * (.22 + .78 * temp); o[5] = ss(0, .12, e) * ss(1, .74, e) * (.25 + .75 * open) * (l / this.lines.length < .35 + .65 * open ? 1 : .15); })); this.r.commit(); }
}
