// One jointed pit-crew figure. Hands and feet are given points to reach. Elbows, knees and the bend of the back follow
// from that.
import * as THREE from '../lib/three.js';
import { standardMaterial } from './car.js';

// ---------------------------------------------------------------- small vectors (plain arrays) and rotations (three columns)
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = a => Math.hypot(a[0], a[1], a[2]);
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const normalize = a => {
  const l = length(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
// A rotation R is kept as its three columns.
export const rotate = (R, v) => [
  R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2],
  R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2],
  R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2],
];
// first B, then A
export const compose = (A, B) => B.map(c => rotate(A, c));
// the way back
export const unrotate = (R, v) => [dot(R[0], v), dot(R[1], v), dot(R[2], v)];

export const rotationY = a => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    [c, 0, -s],
    [0, 1, 0],
    [s, 0, c],
  ];
};

export const rotationX = a => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    [1, 0, 0],
    [0, c, s],
    [0, -s, c],
  ];
};

// by the angle a about the unit vector u
export const rotationAbout = (u, a) => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const k = 1 - c;
  const [x, y, z] = u;
  return [
    [c + x * x * k, y * x * k + z * s, z * x * k - y * s],
    [x * y * k - z * s, c + y * y * k, z * y * k + x * s],
    [x * z * k + y * s, y * z * k - x * s, c + z * z * k],
  ];
};

// three axes at right angles: d, as much of b as is square to it, and one square to both
const frame = (d, b) => {
  const e = normalize(sub(b, scale(d, dot(d, b))));
  return [d, e, cross(d, e)];
};

// the rotation that takes d0 to d1 and, as nearly as it can, b0 to b1
const align = (d0, b0, d1, b1) => {
  const A = frame(d0, b0);
  const B = frame(d1, b1);
  return [0, 1, 2].map(j =>
    [0, 1, 2].map(i => B[0][i] * A[0][j] + B[1][i] * A[1][j] + B[2][i] * A[2][j]),
  );
};

// from angle a to angle b, the short way round
export const shortestTurn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
export const UP = [0, 1, 0];

// ---------------------------------------------------------------- clothes: matte black with silver shoulders and leg stripes and
// thin turquoise lines, painted by the position on the figure
const glslVec3 = v => `vec3(${v.map(q => q.toFixed(4)).join(',')})`;

// data: pit.json, for the joints of the figure at rest. Returns one material for each job.
export function crewMaterials(data) {
  const joints = data.joints;
  const dirs = data.dirs;
  const pars = /* glsl */ `
    uniform vec3 uShell, uGlove;
    uniform float uBand;
    // joints, then the directions of upper arm, forearm, thigh and shin
    const vec3 SH = ${glslVec3(joints.shoulder)}, EL = ${glslVec3(joints.elbow)},
               HI = ${glslVec3(joints.hip)}, KN = ${glslVec3(joints.knee)}, AN = ${glslVec3(joints.ankle)},
               dU = ${glslVec3(dirs.uarm)}, dF = ${glslVec3(dirs.farm)},
               dT = ${glslVec3(dirs.thigh)}, dS = ${glslVec3(dirs.shin)};
    const vec3 cSil = vec3(.40, .45, .49), cTur = vec3(.004, .50, .42),
               cBlk = vec3(.0100, .0110, .0125);
    float hs(float d) {
      float w = fwidth(d) * .75 + 1e-5;
      return smoothstep(-w, w, d);
    }
    float bn(float s, float a, float b) {
      return hs(s - a) * hs(b - s);
    }
    vec4 suit(vec3 p, out float me) {
      vec3 q = vec3(abs(p.x), p.yz), c = cBlk;
      float ro = .80, m = 0.;
      me = 0.;
      if (p.y > .575) { // helmet, visor, trim
        vec3 h = p - vec3(0., .688, .008);
        float a = atan(abs(h.x), h.z), v = h.y + .055 * cos(a) * .6;
        c = uShell;
        ro = .20;
        me = .25;
        c = mix(c, uBand > .5 ? cTur : cBlk, bn(h.y - .10 * h.z, .060, .078));
        c = mix(c, cBlk, hs(-.086 - h.y));
        float rim = bn(v, -.048, .066) * hs(1.36 - a), vis = bn(v, -.040, .058) * hs(1.30 - a);
        c = mix(c, cBlk, rim);
        ro = mix(ro, .045, vis);
        me = mix(me, .0, rim);
        c = mix(c, vec3(.0035, .0045, .0055), vis);
        return vec4(c, ro);
      }
      float tu = dot(q - SH, dU) / ${data.len.uarm.toFixed(3)},
            tf = dot(q - EL, dF) / ${data.len.farm.toFixed(3)};
      bool arm = q.x > .225 && q.y > -.12;
      if (arm) {
        if (tf < .12) {
          c = mix(c, cSil, bn(tu, .30, .62));
          c = mix(c, cTur, bn(tu, .66, .72));
          me = .35 * bn(tu, .30, .62);
        } else {
          c = mix(c, cTur, bn(tf, .72, .78));
          float g = hs(tf - .86);
          c = mix(c, uGlove, g);
          ro = mix(ro, .62, g);
        }
      } else if (q.y > .02) {
        float y = q.y - (.275 + .62 * q.x), k = hs(y);
        c = mix(c, cSil, k);
        me = .35 * k;
        c = mix(c, cTur, bn(y, -.013, 0.));
        c = mix(c, cBlk, hs(q.y - .492));
        me *= 1. - hs(q.y - .492);
      } else {
        float lo = hs(KN.y - q.y);
        vec3 o = mix(HI, KN, lo), d = mix(dT, dS, lo), r = q - o;
        r -= d * dot(r, d);
        float side = r.x / max(length(r), 1e-3),
              k = hs(side - .86) * hs(-.05 - q.y) * hs(q.y - AN.y - .115);
        c = mix(c, cSil, k);
        me = .35 * k;
        float e = bn(side, .80, .86) * hs(-.05 - q.y) * hs(q.y - AN.y - .115);
        c = mix(c, cTur, e);
        vec3 kk = q - KN;
        float pad = hs(.074 - length(kk * vec3(1., .80, 1.))) * hs(kk.z - .012);
        c = mix(c, vec3(.030, .032, .036), pad);
        ro = mix(ro, .55, pad);
        me *= 1. - pad;
        float bt = hs(AN.y + .062 - q.y);
        c = mix(c, vec3(.007), bt);
        ro = mix(ro, .46, bt);
        c = mix(c, cSil * .75, hs(${(data.sole + 0.02).toFixed(3)} - q.y));
        me *= 1. - bt;
      }
      return vec4(c, ro);
    }
  `;
  // shell, glove: colors of helmet and gloves. band: 1 for a turquoise stripe on the helmet.
  const make = (shell, glove, band) => {
    const m = standardMaterial('crew', '#ffffff', 0.8, 0, {
      still: 1,
      uniforms: {
        uShell: { value: new THREE.Vector3(...shell) },
        uGlove: { value: new THREE.Vector3(...glove) },
        uBand: { value: band },
      },
      pars,
      color: 'float mm; vec4 su = suit(vObj, mm); diffuseColor.rgb = su.rgb;',
      surf: 'roughnessFactor = su.a; metalnessFactor = mm;',
      end: 'gl_FragColor.rgb += pow(1. - nv, 3.) * vec3(.034, .042, .050) * uLights * (.4 + .6 * occ);',
    });
    return m;
  };
  const SIL = [0.42, 0.47, 0.51];
  const TUR = [0.004, 0.5, 0.42];
  const BLK = [0.012, 0.013, 0.015];
  return {
    gun: make(TUR, SIL, 0),
    off: make(SIL, TUR, 0),
    on: make(SIL, TUR, 1),
    jack: make(BLK, TUR, 1),
  };
}

// ---------------------------------------------------------------- the figure
// Drawn as one mesh that 16 bones bend: 0 hips, 1 spine, 2 chest, 3 head, then upper arm, forearm, hand, thigh, shin
// and foot, first on the left, then on the right.
//
// After pose(), `at` holds where everything ended up: P hips, js jc jh joints of spine, chest and head, sh el wr
// shoulders, elbows and wrists, pa fi palms and finger tips, hi kn an hips, knees and ankles, toes, heels.
export class Figure {
  constructor(geo, mat, data) {
    const joints = (this.joints = data.joints);
    const mirrorX = v => [-v[0], v[1], v[2]];
    this.lengths = data.len;
    this.sole = -(data.sole - joints.ankle[1]);
    this.limbs = [1, -1].map(s => {
      const f = s > 0 ? v => v : mirrorX;
      const dirs = data.dirs;
      return {
        sh: f(joints.shoulder),
        el: f(joints.elbow),
        wr: f(joints.wrist),
        hi: f(joints.hip),
        kn: f(joints.knee),
        an: f(joints.ankle),
        u: f(dirs.uarm),
        f: f(dirs.farm),
        t: f(dirs.thigh),
        s: f(dirs.shin),
        hf: f(data.hand[0]),
        hp: f(data.hand[1]),
      };
    });
    this.bones = Array.from({ length: 16 }, () => {
      const b = new THREE.Object3D();
      b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false;
      return b;
    });
    this.mesh = new THREE.SkinnedMesh(geo, mat);
    this.mesh.bind(
      new THREE.Skeleton(
        this.bones,
        this.bones.map(() => new THREE.Matrix4()),
      ),
      new THREE.Matrix4(),
    );
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.at = {};
    this.gap = [0, 0];
  }

  // Places bone i, turned by R, so that the joint that rests at J0 ends up at J1.
  put(i, R, J1, J0) {
    const o = rotate(R, J0);
    // prettier-ignore
    this.bones[i].matrixWorld.set(
      R[0][0], R[1][0], R[2][0], J1[0] - o[0],
      R[0][1], R[1][1], R[2][1], J1[1] - o[1],
      R[0][2], R[1][2], R[2][2], J1[2] - o[2],
      0, 0, 0, 1,
    );
  }

  // Two bones of length l1 and l2 from A towards B. Returns the middle joint M, the end E, both directions
  // and the hinge. pole: which way the middle joint should point.
  limb(A, B, l1, l2, pole) {
    let d = sub(B, A);
    let L = length(d);
    const far = L;
    L = clamp(L, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.9995);
    d = normalize(d);
    const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const p = normalize(sub(pole, scale(d, dot(pole, d))));
    const M = add(A, add(scale(d, a), scale(p, h)));
    const E = add(A, scale(d, L));
    return {
      M,
      E,
      u: normalize(sub(M, A)),
      v: normalize(sub(E, M)),
      b: cross(p, d),
      miss: Math.max(0, far - L),
    };
  }

  // target: P: hips, yaw: which way they face,
  //   lean: the least bend of the back in radians, or bend: exactly this much,
  //   hands: [left, right], each { c: point to hold, n: palm direction, f: finger direction, gap: palm to point },
  //   feet: [left, right], each { p: [x, z], yaw, pitch, y: height },
  //   poles, knees: which way elbows and knees point, look: the point the eyes are on
  pose(target) {
    const joints = this.joints;
    const lengths = this.lengths;
    const P = [...target.P];
    const up = this.sole;
    // feet first: the hips can only be as high as both legs allow
    const ankles = target.feet.map(f => {
      const a = f.pitch || 0;
      return [
        f.p[0],
        (f.y || 0) + up * Math.cos(a) + (a > 0 ? 0.186 * Math.sin(a) : -0.07 * Math.sin(a)),
        f.p[1],
      ];
    });
    const pelvisYaw = rotationY(target.yaw);
    [0, 1].forEach(i => {
      const h = rotate(pelvisYaw, this.limbs[i].hi);
      const x = P[0] + h[0] - ankles[i][0];
      const z = P[2] + h[2] - ankles[i][2];
      const r = 0.994 * (lengths.thigh + lengths.shin);
      const m = Math.sqrt(Math.max(0.01, r * r - x * x - z * z)) + ankles[i][1] - h[1];
      if (P[1] > m) P[1] = m;
    });
    // wrists from what the palms hold
    const wrists = target.hands.map((h, i) => {
      const n = h.n;
      const side = rotate(pelvisYaw, [i ? -0.19 : 0.19, 0.4, 0.22]);
      let f = h.f;
      if (!f) {
        f = sub(h.c, add(P, side));
        f = normalize(sub(f, scale(n, dot(f, n))));
      }
      return { f, n, w: sub(h.c, add(scale(f, 0.07), scale(n, 0.03 + (h.gap || 0)))) };
    });
    const handsMiddle = lerp(wrists[0].w, wrists[1].w, target.mix ?? 0.5);
    const hx = handsMiddle[0] - P[0];
    const hz = handsMiddle[2] - P[2];
    const hl = Math.hypot(hx, hz);
    const face = [Math.sin(target.yaw), 0, Math.cos(target.yaw)];
    const h = hl > 0.08 ? [hx / hl, 0, hz / hl] : face;
    const ax = normalize(cross(UP, h));
    const cy =
      target.yaw +
      clamp(shortestTurn(target.yaw, Math.atan2(h[0], h[2])), -0.75, 0.75) * (target.twist ?? 0.8);
    // hips, spine and chest for a back bent by the angle a
    const chain = a => {
      const Rp = compose(rotationAbout(ax, a * 0.3), pelvisYaw);
      const Rs = compose(
        rotationAbout(ax, a * 0.72),
        rotationY(target.yaw + shortestTurn(target.yaw, cy) * 0.45),
      );
      const Rc = compose(rotationAbout(ax, a * 1.12), rotationY(cy));
      const js = add(P, rotate(Rp, joints.spine));
      const jc = add(js, rotate(Rs, sub(joints.chest, joints.spine)));
      return { Rp, Rs, Rc, js, jc };
    };
    const reach = target.reach || 0.455;
    const mid = [0, joints.shoulder[1] - joints.chest[1], 0.02];
    // how much too far away the hands still are at that angle
    const miss = a => {
      const c = chain(a);
      return length(sub(add(c.jc, rotate(c.Rc, mid)), handsMiddle)) - reach;
    };
    // bend the back just far enough for the hands to reach: first in coarse steps, then by halving
    let a = target.bend ?? target.lean ?? 0.2;
    let m0 = target.bend === undefined ? miss(a) : 0;
    if (m0 > 0) {
      let lo = a;
      let hi = a;
      let best = a;
      let bm = m0;
      for (let k = 1; k <= 14; k++) {
        const t = a + k * 0.1;
        const m = miss(t);
        if (m < bm) {
          bm = m;
          best = t;
        }
        if (m <= 0) {
          hi = t;
          lo = t - 0.1;
          break;
        }
      }
      if (hi > lo) {
        for (let k = 0; k < 9; k++) {
          const t = (lo + hi) / 2;
          if (miss(t) > 0) {
            lo = t;
          } else {
            hi = t;
          }
        }
      }
      a = hi > lo ? hi : best;
    }
    const c = chain(a);
    const { Rp, Rs, Rc, js, jc } = c;
    const jh = add(jc, rotate(Rc, sub(joints.head, joints.chest)));
    this.put(0, Rp, P, joints.pelvis);
    this.put(1, Rs, js, joints.spine);
    this.put(2, Rc, jc, joints.chest);
    const hd = add(jh, rotate(Rc, [0, 0.14, 0.01]));
    const g = unrotate(Rc, normalize(sub(target.look || add(hd, face), hd)));
    const Rh = compose(
      Rc,
      compose(
        rotationY(clamp(Math.atan2(g[0], g[2]), -1.1, 1.1)),
        rotationX(-clamp(Math.asin(clamp(g[1], -1, 1)), -0.75, 1.05)),
      ),
    );
    this.put(3, Rh, jh, joints.head);
    const out = this.at;
    Object.assign(out, {
      P,
      js,
      jc,
      jh,
      head: add(jh, rotate(Rh, [0, 0.14, 0.008])),
      lean: a,
      sh: [],
      el: [],
      wr: [],
      pa: [],
      fi: [],
      hi: [],
      kn: [],
      an: [],
      toes: [],
      heels: [],
    });
    for (let i = 0; i < 2; i++) {
      const q = this.limbs[i];
      const sg = i ? -1 : 1;
      const b0 = 4 + i * 6;
      let S = add(jc, rotate(Rc, sub(q.sh, joints.chest)));
      const w = wrists[i];
      const dd = sub(w.w, S);
      const ld = length(dd);
      S = add(S, scale(normalize(dd), clamp(ld - 0.5, 0, 0.045))); // the shoulder follows a long reach
      const A = this.limb(
        S,
        w.w,
        lengths.uarm,
        lengths.farm,
        target.poles?.[i] || rotate(Rc, [sg * 0.8, -0.55, -0.3]),
      );
      this.gap[i] = A.miss;
      const bA = normalize(cross(q.u, q.f));
      const hx_ = cross(A.u, A.v);
      const hb = length(hx_) > 0.05 ? normalize(hx_) : A.b;
      const Ru = align(q.u, bA, A.u, hb);
      let Rf = align(q.f, bA, A.v, hb);
      const Rw = align(q.hf, q.hp, w.f, w.n);
      // the forearm takes half of the twist of the hand
      const t0 = rotate(Rf, q.hp);
      const t1 = rotate(Rw, q.hp);
      const pr = v => normalize(sub(v, scale(A.v, dot(v, A.v))));
      const u0 = pr(t0);
      const u1 = pr(t1);
      Rf = compose(rotationAbout(A.v, Math.atan2(dot(cross(u0, u1), A.v), dot(u0, u1)) * 0.5), Rf);
      this.put(b0, Ru, S, q.sh);
      this.put(b0 + 1, Rf, A.M, q.el);
      this.put(b0 + 2, Rw, A.E, q.wr);
      out.sh.push(S);
      out.el.push(A.M);
      out.wr.push(A.E);
      out.pa.push(add(A.E, scale(w.f, 0.055)));
      out.fi.push(add(A.E, add(scale(w.f, 0.115), scale(w.n, 0.02))));
      const ft = target.feet[i];
      const Hp = add(P, rotate(Rp, q.hi));
      const kp = target.knees?.[i] || rotate(rotationY(ft.yaw), [sg * 0.3, 0.1, 1]);
      const B = this.limb(Hp, ankles[i], lengths.thigh, lengths.shin, kp);
      const bL = normalize(cross(q.t, q.s));
      const kx_ = cross(B.u, B.v);
      const hL = length(kx_) > 0.05 ? normalize(kx_) : B.b;
      const Rft = compose(rotationY(ft.yaw), rotationX(ft.pitch || 0));
      this.put(b0 + 3, align(q.t, bL, B.u, hL), Hp, q.hi);
      this.put(b0 + 4, align(q.s, bL, B.v, hL), B.M, q.kn);
      this.put(b0 + 5, Rft, B.E, q.an);
      out.hi.push(Hp);
      out.kn.push(B.M);
      out.an.push(B.E);
      out.toes.push(add(B.E, rotate(Rft, [0, -0.05, 0.13])));
      out.heels.push(add(B.E, rotate(Rft, [0, -0.05, -0.02])));
    }
  }
}
