// The pit stop. Everything depends on one clock, t = seconds since the car stopped, so a stop can be replayed or
// looked at in any instant.
import * as THREE from '../lib/three.js';
import { COLORS, carUniforms, standardMaterial } from './car.js';
import {
  Figure,
  crewMaterials,
  add,
  sub,
  scale,
  cross,
  normalize,
  lerp,
  clamp,
  smoothstep,
  shortestTurn,
  rotate,
  rotationY,
  UP,
} from './crew.js';

export const TIRES = {
  soft: { name: 'Soft', col: COLORS.red },
  medium: { name: 'Medium', col: '#ffd60f' },
  hard: { name: 'Hard', col: '#f3f5f8' },
};
const GRAVITY = 9.81;
const LIFT = 0.082; // how far the jacks raise the car, meters
const DROOP = 0.022; // how far the wheels hang down before they leave the ground
const FALL_TIME = Math.sqrt((2 * LIFT) / GRAVITY);
const START_TIME = -2.75; // the scene begins this long before the car stops
const BRAKE = 11.5; // braking, meters per second squared
const ENTRY_SPEED = 19.5; // meters per second
const WHEEL_RADIUS = 0.36;
const FRONT_LIFT_Z = 2.8; // where the front jack meets the car: position and height
const FRONT_LIFT_Y = 0.1215;
const REAR_LIFT_Z = -2.5; // and the rear jack
const REAR_LIFT_Y = 0.337;
const JACK_AXLE_Y = 0.055; // height of the axle of a jack's own little wheels
const PLANNED_END = 1.98; // times at a wheel are written for work that ends here, then stretched by pace()

// Random numbers that come out the same for the same seed, so that a stop can be planned again exactly.
const seededRandom = a => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Smooth path through timed keys: never overshoots, and stands still where two keys agree.
const track = keys => {
  const n = keys.length;
  const m = keys[0].length - 1;
  const slopes = keys.map(() => new Array(m).fill(0));
  for (let c = 1; c <= m; c++) {
    for (let i = 1; i < n - 1; i++) {
      const h0 = keys[i][0] - keys[i - 1][0];
      const h1 = keys[i + 1][0] - keys[i][0];
      const a = (keys[i][c] - keys[i - 1][c]) / h0;
      const b = (keys[i + 1][c] - keys[i][c]) / h1;
      if (a * b > 0) {
        const p = 2 * h1 + h0;
        const q = h1 + 2 * h0;
        slopes[i][c - 1] = (p + q) / (p / a + q / b);
      }
    }
  }
  return t => {
    if (t <= keys[0][0]) return keys[0].slice(1);
    if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
    let i = 0;
    while (t > keys[i + 1][0]) {
      i++;
    }
    const a = keys[i];
    const b = keys[i + 1];
    const h = b[0] - a[0];
    const s = (t - a[0]) / h;
    const s2 = s * s;
    const s3 = s2 * s;
    return slopes[i].map(
      (d, c) =>
        (2 * s3 - 3 * s2 + 1) * a[c + 1] +
        (s3 - 2 * s2 + s) * h * d +
        (3 * s2 - 2 * s3) * b[c + 1] +
        (s3 - s2) * h * slopes[i + 1][c],
    );
  };
};
// Feet: planted until the hips have moved on, then one quick step at a time.
const walk = (hipsAt, yawAt, t0, t1, o = {}) => {
  const halfStance = o.w || 0.155;
  const forward = o.f || [0.1, -0.07];
  const want = (t, i) => {
    const p = hipsAt(t);
    const a = yawAt(t);
    const x = (i ? -1 : 1) * halfStance;
    const z = forward[i];
    return [
      p[0] + Math.cos(a) * x + Math.sin(a) * z,
      p[2] - Math.sin(a) * x + Math.cos(a) * z,
      a + (i ? -1 : 1) * 0.22,
    ];
  };
  const steps = [[], []];
  const at = [want(t0, 0), want(t0, 1)];
  const first = at.map(a => [...a]);
  const end = [-9, -9];
  for (let t = t0; t < t1; t += 0.01) {
    const e = [0, 1].map(i => {
      const q = want(t + 0.06, i);
      return t < end[i]
        ? -1
        : Math.hypot(q[0] - at[i][0], q[1] - at[i][1]) +
            0.12 * Math.abs(shortestTurn(at[i][2], q[2]));
    });
    const i = e[0] > e[1] ? 0 : 1;
    if (e[i] > 0.085 && t > end[1 - i] - 0.035) {
      const dur = clamp(0.26 - 0.2 * e[i], 0.15, 0.23);
      const q = want(t + dur + 0.07, i);
      steps[i].push([t, t + dur, at[i], q]);
      at[i] = q;
      end[i] = t + dur;
    }
  }
  return t =>
    [0, 1].map(i => {
      let q = first[i];
      let y = 0;
      let pitch = 0;
      for (const s of steps[i]) {
        if (t >= s[0]) {
          const k = clamp((t - s[0]) / (s[1] - s[0]));
          const e = k * k * (3 - 2 * k);
          q = [
            s[2][0] + (s[3][0] - s[2][0]) * e,
            s[2][1] + (s[3][1] - s[2][1]) * e,
            s[2][2] + shortestTurn(s[2][2], s[3][2]) * e,
          ];
          y = 0.055 * Math.sin(Math.PI * k);
          pitch = 0.35 * Math.sin(Math.PI * k) * (1 - k);
        }
      }
      return { p: [q[0], q[1]], yaw: q[2], y, pitch };
    });
};

// ---------------------------------------------------------------- the plan of one stop: who is where, when
// Works out everything in advance and returns the stop as an object:
//   tDrop, tFinish, tLaunch    the car leaves the jacks, is back on the ground (the stopwatch stops), drives off
//   slow                       the corner that takes longest and so sets the time
//   corners                    front left, front right, rear left, rear right: positions, own pace and paths
//   car(t)                     position, speed, height and tilt of the car
//   wheel(i, which, t, car)    center c, turn a, and whether it is on the car
//   gun(i, t, car)             origin o, axes X Y Z, and on: 1 undoing the nut, 2 doing it up
//   jackF(t, car), jackR(t, car)     where the front and rear jack are, and how far their handles are down
//   crew                       14 people, each with pose(t, props) for crew.js. props: where the things are they hold
export function plan(seed, axle) {
  const random = seededRandom(seed);
  const tFinish = 2.12 + 0.25 * random();
  const tDrop = tFinish - FALL_TIME;
  const slow = Math.floor(random() * 4) % 4;
  const tLaunch = tFinish + 0.46;
  const stop = { seed, tFinish, tDrop, tLaunch, slow, done: [], corners: [], crew: [] };
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const side = i % 2 ? -1 : 1;
    const inward = front ? -1 : 1;
    const [hubX, , hubZ] = axle[front ? 'front' : 'rear'];
    const halfWidth = front ? 0.1525 : 0.2025;
    const clearX = hubX + (front ? 0.43 : 0.455);
    const d = 0.045 * random();
    const end = tDrop - 0.085 - (i === slow ? 0 : 0.03 + 0.15 * random());
    const k = (end - d) / PLANNED_END;
    // stretches a planned time to the pace of this corner
    const pace = t => (t <= 0 ? t : d * Math.min(1, t / 0.1) + t * k);
    // from the corner's own coordinates to the scene: u outward, v along the car towards its middle, y up
    const place = (u, v, y) => [side * u, y, hubZ + inward * v];
    const direction = (u, v, y) => [side * u, y, inward * v];
    stop.done.push(end);
    stop.corners.push({
      i,
      front,
      side,
      inward,
      hubX,
      hubZ,
      halfWidth,
      clearX,
      pace,
      place,
      direction,
      end,
      phase: random() * 6.28,
      // The paths: time, u, v and turn for the wheels; time, u, height above the hub and turn for the gun.
      old: track([
        [pace(0.47), hubX, 0, 0],
        [pace(0.74), clearX, 0, 0],
        [pace(0.97), clearX + 0.05, 0.62, 0.14],
        [pace(1.24), 1.57, 0.93, 0.3],
      ]),
      fresh: track([
        [-1.05, 2.12, -1.36, -0.42],
        [-0.22, 1.62, -1.03, -0.34],
        [pace(0.6), 1.62, -1.03, -0.34],
        [pace(0.9), clearX + 0.05, -0.6, -0.14],
        [pace(1.15), clearX, 0, 0],
        [pace(1.42), hubX, 0, 0],
      ]),
      gun: track([
        [-0.95, 2.0, 0.34, 0.75],
        [-0.32, 1.62, 0.15, 0.4],
        [-0.03, 1.075, 0, 0],
        [pace(0.05), 0.95, 0, 0],
        [pace(0.37), 0.95, 0, 0],
        [pace(0.47), 1.32, 0.02, 0.06],
        [pace(0.62), 1.68, 0.17, 0.55],
        [pace(1.26), 1.68, 0.17, 0.55],
        [pace(1.41), 1.17, 0.02, 0.06],
        [pace(1.51), 0.952, 0, 0],
        [pace(1.98), 0.95, 0, 0],
        [pace(2.1), 1.32, 0.06, 0.1],
        [pace(2.3), 1.7, 0.31, 0.62],
        [tFinish + 0.66, 2.12, 0.54, 0.9],
      ]),
    });
  }
  // the car: braking to the marks, on the jacks, down, and away
  const falling = t => LIFT - 0.5 * GRAVITY * (t - tDrop) ** 2;
  const liftAt = (t, a, b) =>
    t < a ? 0 : t < tDrop ? LIFT * smoothstep(a, b, t) : Math.max(0, falling(t));
  stop.car = t => {
    let z;
    let v;
    const brakingTime = ENTRY_SPEED / BRAKE;
    if (t < 0) {
      const a = -t;
      if (a < brakingTime) {
        z = -0.5 * BRAKE * a * a;
        v = BRAKE * a;
      } else {
        z = -0.5 * BRAKE * brakingTime * brakingTime - ENTRY_SPEED * (a - brakingTime);
        v = ENTRY_SPEED;
      }
    } else if (t < tLaunch) {
      z = v = 0;
    } else {
      const a = t - tLaunch;
      const A = 14.5;
      const r = 0.16;
      if (a < r) {
        v = (A * a * a) / (2 * r);
        z = (A * a ** 3) / (6 * r);
      } else {
        v = A * (a - r / 2);
        z = (A * r * r) / 6 + A * (r / 2) * (a - r) + 0.5 * A * (a - r) ** 2;
      }
    }
    const liftFront = liftAt(t, 0.06, 0.34);
    const liftRear = liftAt(t, 0.16, 0.45);
    const slope = (liftRear - liftFront) / (FRONT_LIFT_Z - REAR_LIFT_Z);
    const airborne = clamp(Math.max(liftFront, liftRear) / 0.02);
    const brake = t < 0 ? smoothstep(-brakingTime - 0.12, -brakingTime + 0.12, t) : 0;
    const settle = t >= 0 ? Math.exp(-9 * t) * Math.cos(27 * t) : 0;
    const landing = t > tFinish ? Math.exp(-9 * (t - tFinish)) * Math.sin(30 * (t - tFinish)) : 0;
    const squat =
      t > tLaunch
        ? smoothstep(0, 0.22, t - tLaunch) * (1 - 0.6 * smoothstep(0.5, 1.4, t - tLaunch))
        : 0;
    const pitch = Math.asin(slope) + (1 - airborne) * (0.0062 * (brake + settle) - 0.006 * squat);
    const heave =
      liftFront +
      FRONT_LIFT_Z * slope -
      0.0075 * landing * (t > tFinish ? 1 : 0) -
      (1 - airborne) * 0.002 * brake;
    const hub = [1.8, 1.8, -1.8, -1.8].map(
      zz =>
        WHEEL_RADIUS +
        Math.max(0, heave - zz * Math.sin(pitch) - DROOP) * (t > tFinish || t < 0 ? 0 : 1),
    );
    return { z, v, lf: liftFront, lr: liftRear, pitch, heave, hub };
  };
  stop.wheel = (i, which, t, car) => {
    // center, axle direction, and whether it is on the hub
    const c = stop.corners[i];
    const h = car.hub[i];
    if (which === 'old') {
      const t0 = c.pace(0.47);
      const on = t <= t0;
      const [u, v, a] = c.old(t);
      const b = smoothstep(t0, c.pace(1.1), t);
      return {
        c: on
          ? add(c.place(c.hubX, 0, h), [0, 0, car.z])
          : c.place(u, v, h * (1 - b) + (WHEEL_RADIUS + 0.002) * b),
        a,
        on,
        roll: on ? car.z / WHEEL_RADIUS : 0,
      };
    }
    const t1 = c.pace(1.42);
    const on = t >= t1;
    const [u, v, a] = c.fresh(t);
    const b = smoothstep(c.pace(0.62), c.pace(1.12), t);
    return {
      c: on
        ? add(c.place(c.hubX, 0, h), [0, 0, car.z])
        : c.place(u, v, h * b + (0.402 + 0.08 * smoothstep(-0.4, -1.05, t)) * (1 - b)),
      a,
      on,
      roll: on ? 0.7 + car.z / WHEEL_RADIUS : 0.7,
    };
  };
  stop.gun = (i, t, car) => {
    const c = stop.corners[i];
    const [u, dy, b] = c.gun(t);
    const X_ = c.direction(Math.cos(b), 0, -Math.sin(b));
    const Y_ = c.direction(Math.sin(b), 0, Math.cos(b));
    return {
      o: c.place(u, 0, car.hub[i] + dy),
      X: X_,
      Y: Y_,
      Z: cross(X_, Y_),
      u,
      on:
        t > c.pace(0.055) && t < c.pace(0.36) ? 1 : t > c.pace(1.515) && t < c.pace(1.975) ? 2 : 0,
    };
  };

  // ---- crew
  // something to hold: the point c, palm direction n, gap between palm and point, finger direction f
  const hold = (c, n, gap = 0, f) => ({ c, n: normalize(n), gap, f });
  // from one hold to another
  const blend = (a, b, k) =>
    k <= 0
      ? a
      : k >= 1
        ? b
        : {
            c: lerp(a.c, b.c, k),
            n: normalize(lerp(a.n, b.n, k)),
            gap: a.gap + (b.gap - a.gap) * k,
            f: a.f && b.f ? normalize(lerp(a.f, b.f, k)) : undefined,
          };
  // hands held loosely in front of the body
  const free = (P_, yaw, y = 0.2, f = 0.4) =>
    [1, -1].map(g =>
      hold(
        add(P_, rotate(rotationY(yaw), [g * 0.2, y, f])),
        rotate(rotationY(yaw), [-g * 0.55, -0.8, 0.1]),
      ),
    );
  // both hands on a tire, one near and one on top
  const grips = (c, w, side) => {
    const a = normalize(c.direction(Math.cos(w.a), Math.sin(w.a), 0));
    const b = c.direction(-Math.sin(w.a) * side, Math.cos(w.a) * side, 0);
    const at = (th, o) => {
      const r = add(scale(b, Math.cos(th)), [0, Math.sin(th), 0]);
      return hold(add(add(w.c, scale(r, WHEEL_RADIUS)), scale(a, o)), scale(r, -1), 0.07);
    };
    const near = at(0.42, 0.1);
    const top = at(side < 0 ? 1.32 : 1.22, 0.1);
    return c.side * c.inward * side < 0 ? [top, near] : [near, top];
  };
  for (const c of stop.corners) {
    const { pace, place } = c;
    const face = Math.atan2(-c.side, 0);
    const idle = (t, k) => 0.004 * Math.sin(t * 2.3 + c.phase + k);
    // the gun: down on one knee, leaning in to the nut and back again so the wheel can pass
    {
      const kneeU = 1.885;
      const slide = track([
        [-1.05, 0.7],
        [-0.14, 0],
        [tFinish + 0.02, 0],
        [tFinish + 0.55, 0.42],
      ]);
      const rise = track([
        [-0.6, 0.2],
        [-0.14, 0],
        [tFinish + 0.05, 0],
        [tFinish + 0.6, 0.3],
      ]);
      const side = track([
        [-0.4, 0],
        [0, -0.085],
        [pace(0.62), -0.085],
        [pace(1.18), 0.15],
        [tFinish, 0.15],
        [tFinish + 0.5, 0],
      ]);
      const hips = t => {
        const u = c.gun(t)[0];
        const k = clamp((u - 0.95) / 0.68);
        const a = 1.845 + 0.235 * k;
        const x = Math.min(0.4, Math.abs(a - kneeU));
        return place(
          a + slide(t)[0],
          side(t)[0],
          0.13 + Math.sqrt(0.43 * 0.43 - x * x) + rise(t)[0] + idle(t, 0),
        );
      };
      // the hand goes up in front of the body, not through the shoulder
      const arc = (h, k) =>
        k <= 0 || k >= 1
          ? h
          : { ...h, c: add(h.c, scale([-c.side * 0.34, 0, c.side * 0.16], Math.sin(Math.PI * k))) };
      const bend = t => {
        const k = clamp((c.gun(t)[0] - 0.95) / 0.68);
        const b = 1.27 - 1.02 * k * k * (3 - 2 * k);
        const w = 1 - smoothstep(-0.36, -0.02, t);
        const e = smoothstep(tFinish + 0.3, tFinish + 1.0, t);
        return (b + (1.03 - b) * w) * (1 - e) + 0.36 * e;
      };
      const stepping = (t, K) => {
        let q = K[0][1];
        let y = 0;
        for (let j = 1; j < K.length; j++) {
          const [a, b, to] = K[j];
          const e = smoothstep(a, b, t);
          if (t > a) {
            y = 0.05 * Math.sin(Math.PI * clamp((t - a) / (b - a)));
            q = q + (to - q) * e;
          }
        }
        return [q, y];
      };
      stop.crew.push({
        role: 'gun',
        c,
        pose: (t, props) => {
          const g = props.gun[c.i];
          const Q = hips(t);
          const L = (x, y, z) => add(g.o, add(scale(g.X, x), add(scale(g.Y, y), scale(g.Z, z))));
          const r = hold(L(0.183, -0.1, -0.0215), g.Z);
          const l = hold(L(0.15, 0.0765, 0), scale(g.Y, -1), 0, scale(g.X, -1));
          const signal =
            smoothstep(pace(2.03), pace(2.52), t) *
            (1 - smoothstep(tFinish + 0.6, tFinish + 1.15, t));
          const out =
            smoothstep(pace(1.8), pace(2.04), t) *
            (1 - smoothstep(tFinish + 1.15, tFinish + 1.4, t));
          const [fu, fy] = stepping(t, [
            [0, 2.42],
            [-0.72, -0.42, 1.72],
            [tFinish + 0.1, tFinish + 0.34, 2.26],
          ]);
          const [bu, by] = stepping(t, [
            [0, 2.98],
            [-0.98, -0.7, 2.32],
            [tFinish + 0.3, tFinish + 0.56, 2.7],
          ]);
          const pit =
            1.0 * smoothstep(-0.7, -0.2, t) * (1 - smoothstep(tFinish + 0.06, tFinish + 0.34, t));
          const sd = -c.side * c.inward;
          const A = place(fu, sd * -0.115, 0);
          const B = place(bu, sd * 0.115, 0);
          return {
            P: Q,
            yaw: face,
            bend: bend(t),
            poles: [rotate(rotationY(face), lerp([0.8, -0.55, -0.3], [1, 0.12, -0.1], out)), null],
            hands: [
              arc(
                blend(
                  l,
                  hold(
                    add(Q, [-c.side * 0.1, 0.92, c.side * 0.3]),
                    [-c.side, 0.1, 0],
                    0,
                    [0, 1, 0],
                  ),
                  signal,
                ),
                signal,
              ),
              r,
            ],
            feet: [
              { p: [A[0], A[2]], yaw: face + 0.18, y: fy },
              { p: [B[0], B[2]], yaw: face - 0.16, y: by, pitch: pit },
            ],
            knees: [
              null,
              rotate(rotationY(face), [
                -0.1,
                -0.9 * smoothstep(-0.7, -0.2, t) * (1 - smoothstep(tFinish, tFinish + 0.3, t)),
                1,
              ]),
            ],
            look: lerp(
              g.o,
              props.eye,
              Math.max(
                smoothstep(0.25, 0.9, signal),
                1 - smoothstep(-1.0, -0.35, t) * (1 - smoothstep(tFinish + 0.1, tFinish + 0.5, t)),
              ),
            ),
          };
        },
      });
    }
    // old wheel off, new wheel on
    for (const [role, side, K] of [
      [
        'off',
        1,
        [
          [-1.05, 2.55, 1.3, 0.84],
          [-0.12, 1.72, 0.96, 0.7],
          [0.2, 1.45, 0.86, 0.64],
          [pace(0.47), 1.43, 0.85, 0.62],
          [pace(0.74), 1.85, 0.88, 0.64],
          [pace(0.97), 1.98, 1.22, 0.67],
          [pace(1.24), 2.15, 1.36, 0.67],
          [tFinish + 0.2, 2.15, 1.36, 0.67],
          [tFinish + 0.95, 2.13, 1.35, 0.68],
        ],
      ],
      [
        'on',
        -1,
        [
          [-1.05, 2.64, -1.72, 0.8],
          [-0.22, 2.13, -1.42, 0.68],
          [pace(0.58), 2.13, -1.42, 0.67],
          [pace(0.9), 1.92, -1.24, 0.66],
          [pace(1.15), 1.86, -0.8, 0.64],
          [pace(1.42), 1.45, -0.81, 0.62],
          [pace(1.58), 1.47, -0.83, 0.65],
          [pace(2.02), 1.86, -1.08, 0.76],
          [tFinish + 0.5, 2.14, -1.32, 0.84],
        ],
      ],
    ]) {
      const p = track(K);
      const Pw = t => {
        const [u, v, y] = p(t);
        return place(u, v, y + idle(t, side));
      };
      const yaw = t => {
        const [u, v] = p(t);
        const k =
          role === 'off'
            ? smoothstep(pace(0.5), pace(0.95), t)
            : 1 - smoothstep(pace(0.62), pace(1.12), t);
        const w = role === 'off' ? c.old(t) : c.fresh(t);
        const tu = c.hubX + 0.1;
        const tg = [tu + (w[0] - tu) * k, w[1] * k];
        const a = normalize([tg[0] - u, 0, tg[1] - v]);
        return Math.atan2(c.side * (a[0] - 0.75), c.inward * a[2]);
      };
      const feet = walk(Pw, yaw, -1.1, tFinish + 1.3, { w: 0.16, f: [0.06, 0.06] });
      stop.crew.push({
        role,
        c,
        pose: (t, props) => {
          const Q = Pw(t);
          const y = yaw(t);
          const w = props[role === 'off' ? 'old' : 'fresh'][c.i];
          const g = grips(c, w, side);
          const f = free(Q, y, 0.24, 0.38);
          const k =
            role === 'off' ? smoothstep(0.02, 0.28, t) : 1 - smoothstep(pace(1.46), pace(1.66), t);
          return {
            P: Q,
            yaw: y,
            lean: 0.3,
            hands: [0, 1].map(j => blend(f[j], g[j], k)),
            feet: feet(t),
            look: lerp(
              props.eye,
              lerp(w.c, place(c.hubX, 0, 0.4), 0.3),
              role === 'off'
                ? smoothstep(-0.8, -0.2, t) * (1 - smoothstep(tFinish, tFinish + 0.3, t))
                : smoothstep(0.2, 0.6, t) * (1 - smoothstep(pace(1.7), tFinish, t)),
            ),
          };
        },
      });
    }
  }
  // jacks: the pad follows the car, the wheels roll to suit, the lever angle follows from the height
  const leverAngle = (hp, y) => {
    const r = Math.hypot(0.42, hp);
    const a = Math.atan2(hp, 0.42);
    const th = Math.asin(clamp((y - JACK_AXLE_Y) / r, -1, 1)) - a;
    return { th, back: r * Math.cos(th + a) };
  };
  // where the handle bar is when the handle is at the angle th: height, distance
  const grip = th => [
    JACK_AXLE_Y + 0.745 * Math.cos(th) - 0.815 * Math.sin(th),
    0.745 * Math.sin(th) + 0.815 * Math.cos(th),
  ];
  const { th: frontLowAngle, back: frontReach } = leverAngle(0.012, FRONT_LIFT_Y + LIFT);
  const rearReach = leverAngle(0.246, REAR_LIFT_Y + LIFT).back;
  const frontIn = track([
    [-1.25, 0.78],
    [-0.42, 0],
  ]);
  const frontOut = track([
    [tFinish + 0.01, 0, 0, 0],
    [tFinish + 0.4, -0.8, 0.4, -0.52],
    [tFinish + 0.92, -1.72, 0.66, -0.95],
  ]);
  const handleSwing = track([
    [0.56, 0],
    [1.5, -1.16],
    [tFinish + 0.02, -1.16],
    [tFinish + 0.92, -1.3],
  ]);
  stop.jackF = (t, car) => {
    const y =
      t < 0
        ? 0.067
        : t < tDrop
          ? 0.067 +
            (FRONT_LIFT_Y + car.heave - FRONT_LIFT_Z * Math.sin(car.pitch) - 0.067) *
              smoothstep(0, 0.06, t)
          : 0.067 + (FRONT_LIFT_Y + LIFT - 0.067) * (1 - smoothstep(tDrop, tDrop + 0.07, t));
    const L = leverAngle(0.012, y);
    const o = frontOut(t);
    const th = t < 0.4 ? L.th : frontLowAngle;
    return {
      x: o[0],
      z: FRONT_LIFT_Z + (t < tDrop ? L.back : frontReach) + frontIn(t)[0] + o[1],
      yaw: o[2],
      th: L.th,
      hy: handleSwing(t)[0],
      hth: th,
    };
  };
  const rearIn = track([
    [-1.25, -1.68, -1.62, 0.26],
    [-0.74, -1.58, -1.58, 0.3],
    [-0.02, -0.03, -0.5, 0.03],
    [0.11, 0, 0, 0],
  ]);
  const rearOut = track([
    [tFinish + 0.02, 0],
    [tFinish + 0.4, -0.46],
  ]);
  stop.jackR = (t, car) => {
    const y =
      t < 0.1
        ? 0.301
        : t < tDrop
          ? 0.301 +
            (REAR_LIFT_Y + car.heave - REAR_LIFT_Z * Math.sin(car.pitch) - 0.301) *
              smoothstep(0.1, 0.16, t)
          : 0.301 + (REAR_LIFT_Y + LIFT - 0.301) * (1 - smoothstep(tDrop, tDrop + 0.07, t));
    const L = leverAngle(0.246, y);
    const e = rearIn(t);
    return {
      x: e[0],
      z: REAR_LIFT_Z - (t < tDrop ? L.back : rearReach) + e[1] + rearOut(t)[0],
      yaw: Math.PI + e[2],
      th: L.th,
      hy: Math.PI + e[2],
      hth: L.th,
    };
  };
  for (const [key, w] of [
    ['jackF', 1],
    ['jackR', -1],
  ]) {
    const at = t => {
      const j = stop[key](t, stop.car(t));
      const [gy, gz] = grip(j.hth);
      const h = [Math.sin(j.hy), 0, Math.cos(j.hy)];
      return {
        j,
        h,
        b: [j.x + h[0] * gz, gy, j.z + h[2] * gz],
        s: [Math.cos(j.hy), 0, -Math.sin(j.hy)],
      };
    };
    const Pw = t => {
      const a = at(t);
      return [
        a.b[0] + a.h[0] * 0.47,
        0.64 + 0.24 * clamp((a.b[1] - 0.5) / 0.32) + 0.004 * Math.sin(t * 2 + w),
        a.b[2] + a.h[2] * 0.47,
      ];
    };
    const yaw = t => at(t).j.hy + Math.PI;
    const feet = walk(Pw, yaw, -1.3, tFinish + 1.3, { w: 0.15, f: [0.13, -0.1] });
    stop.crew.push({
      role: 'jack',
      key,
      pose: (t, props) => {
        const a = at(t);
        const hd = g => hold(add(add(a.b, scale(a.s, g * 0.125)), [0, 0.0175, 0]), [0, -1, 0]);
        return {
          P: Pw(t),
          yaw: yaw(t),
          lean: 0.22,
          hands: [hd(-1), hd(1)],
          feet: feet(t),
          look: t > tDrop - 0.5 ? props.eye : [0, 0.35, w * 2.2],
        };
      },
    });
  }
  return stop;
}

// ---------------------------------------------------------------- the scene
//   t                 seconds since the car stopped, negative while it rolls in
//   live              is the pit stop on stage?
//   plan, carNow      the stop, and the car at this moment
//   wornTire          what the car arrives on
//   newTire           what this stop fits
//   chosenTire        what is picked in the panel
//   onCue(name, at)   called for 'start', 'stop', 'jack', 'gun0' to 'gun3', 'drop', 'launch' and 'over'
export class PitStop {
  constructor({ scene, car, textures, world, sceneUniforms, sim, keyLight, touchScreen }) {
    Object.assign(this, { scene, car, textures, world, sceneUniforms, sim, keyLight, touchScreen });
    this.group = new THREE.Group();
    this.group.visible = false;
    this.t = START_TIME;
    this.live = false;
    this.chosenTire = this.newTire = 'medium';
    this.wornTire = 'soft';
    this.id = 'pit-stop';
  }

  // Can be called often but loads once. After a failure, the next call tries again.
  load() {
    return (this.ready ||= this.build().catch(e => {
      this.ready = null;
      throw e;
    }));
  }

  // pit.json holds all shapes as 8- and 16-bit numbers in base64.
  async build() {
    const r = await fetch(new URL('../assets/pit.json', import.meta.url).href);
    if (!r.ok) throw new Error('Could not load pit.json');
    const data = (this.data = await r.json());
    const raw = atob(data.data.join(''));
    const buf = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      buf[i] = raw.charCodeAt(i);
    }
    const geo = (this.geo = {});
    for (const m of data.meshes) {
      const g = new THREE.BufferGeometry();
      const p = new Uint16Array(buf.buffer, m.p, m.v * 3);
      const n = new Int8Array(buf.buffer, m.n, m.v * 3);
      const c = new Uint8Array(buf.buffer, m.c, m.v * 2);
      const P = new Float32Array(m.v * 3);
      const N = new Float32Array(m.v * 3);
      const C = new Uint8Array(m.v * 4);
      for (let i = 0; i < m.v; i++) {
        for (let k = 0; k < 3; k++) {
          P[i * 3 + k] = m.lo[k] + (p[i * 3 + k] / 65535) * (m.hi[k] - m.lo[k]);
          N[i * 3 + k] = n[i * 3 + k] / 127;
        }
        C[i * 4] = c[i * 2];
        C[i * 4 + 1] = c[i * 2 + 1];
        C[i * 4 + 3] = 255;
      }
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      g.setAttribute('color', new THREE.BufferAttribute(C, 4, true));
      g.setAttribute(
        'uv',
        m.t === undefined
          ? new THREE.BufferAttribute(new Float32Array(m.v * 2), 2)
          : new THREE.BufferAttribute(new Uint16Array(buf.buffer, m.t, m.v * 2), 2, true),
      );
      if (m.b !== undefined) {
        g.setAttribute(
          'skinIndex',
          new THREE.Uint16BufferAttribute(new Uint8Array(buf.buffer, m.b, m.v * 4), 4),
        );
        g.setAttribute(
          'skinWeight',
          new THREE.BufferAttribute(new Uint8Array(buf.buffer, m.w, m.v * 4), 4, true),
        );
      }
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf.buffer, m.x, m.i), 1));
      g.computeBoundingSphere();
      (geo[m.o] ||= {})[m.m] = g;
    }
    this.buildScenery();
    this.buildWheels();
    this.buildCrew();
    this.buildEffects();
    this.scene.add(this.group);
    this.prepare(1);
    this.pose(this.t);
    return this;
  }

  buildScenery() {
    const unblurred = { still: 1 };
    const materials = (this.materials = {
      gmetal: standardMaterial('gmetal', '#15171b', 0.42, 0.35, unblurred),
      jacc: standardMaterial('jacc', COLORS.accent, 0.45, 0, unblurred),
      jblack: standardMaterial('jblack', '#0e0f12', 0.55, 0, unblurred),
      jmetal: standardMaterial('jmetal', '#a8abb0', 0.32, 1, unblurred),
      jsil: standardMaterial('jsil', '#a9b2ba', 0.34, 0.55, unblurred),
      jpad: standardMaterial('jpad', '#0b0c0e', 0.8, 0, unblurred),
      gbody: standardMaterial('gbody', '#101216', 0.38, 0, unblurred),
      gsock: standardMaterial('gsock', '#b2b7bd', 0.3, 1, unblurred),
    });
    materials.gacc = materials.jacc;
    const glowing = (c, k) => {
      const m = new THREE.MeshBasicMaterial({ toneMapped: false });
      m.color.set(c).multiplyScalar(k);
      return m;
    };
    Object.assign(materials, {
      gled: glowing(COLORS.accent, 0.55),
      gwork: glowing('#eef4ff', 2.2),
      lampR: glowing('#ff1a1a', 1),
      lampG: glowing('#19ff6a', 1),
      gring: glowing('#ffffff', 1),
    });
    const addObject = (o, cast = true) => {
      const g = new THREE.Group();
      for (const [m, q] of Object.entries(this.geo[o])) {
        const a = new THREE.Mesh(q, materials[m]);
        a.castShadow = cast && !/^(gled|gwork|lamp)/.test(m);
        a.receiveShadow = !/^(gled|gwork|lamp)/.test(m);
        g.add(a);
      }
      this.group.add(g);
      return g;
    };
    this.gantry = addObject('gantry', false);
    this.gantry.children.forEach(m => {
      const q = (m.material =
        m.material === materials.gled
          ? materials.gled
          : m.material === materials.gwork
            ? materials.gwork
            : standardMaterial(
                m.material === materials.jacc ? 'greel' : 'gbeam',
                m.material === materials.jacc ? COLORS.accent : '#15171b',
                0.42,
                m.material === materials.jacc ? 0 : 0.35,
                unblurred,
              ));
      q.transparent = true;
      m.renderOrder = 3;
    });
    this.light = addObject('light', false);
    this.light.position.set(0, 2.205, 3.62);
    this.hubs = [0, 1, 2, 3].map(() => addObject('spindle'));
    this.frontJack = { base: addObject('jackF'), bar: addObject('jackH') };
    this.rearJack = { base: addObject('jackR'), bar: addObject('jackH') };
    for (const [J, y] of [
      [this.frontJack, 0.067],
      [this.rearJack, 0.301],
    ]) {
      J.pad = J.base.children.find(m => m.material === materials.jpad);
      J.pad.userData.y = y;
    }
    this.guns = Object.entries(this.geo.gun).map(([m, q]) => {
      const a = new THREE.InstancedMesh(q, materials[m], 4);
      a.frustumCulled = false;
      a.castShadow = m !== 'gring';
      if (m === 'gring') {
        for (let i = 0; i < 4; i++) {
          a.setColorAt(i, new THREE.Color(0.1, 0.1, 0.1));
        }
        this.gunRing = a;
      }
      this.group.add(a);
      return a;
    });
    // air lines from the gantry arms to the guns
    const n = 26;
    const k = 6;
    this.hoses = [0, 1, 2, 3].map(() => {
      const g = new THREE.BufferGeometry();
      const I = [];
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * k * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * k * 3), 3));
      const c = new Uint8Array(n * k * 4).fill(255);
      g.setAttribute('color', new THREE.BufferAttribute(c, 4, true));
      for (let i = 0; i < n - 1; i++) {
        for (let j = 0; j < k; j++) {
          const a = i * k + j;
          const b = i * k + ((j + 1) % k);
          I.push(a, b, a + k, b, b + k, a + k);
        }
      }
      g.setIndex(I);
      const m = new THREE.Mesh(g, materials.jblack);
      m.frustumCulled = false;
      m.castShadow = false;
      this.group.add(m);
      return { m, n, k };
    });
  }

  buildWheels() {
    const t = this.textures;
    const S = this.touchScreen ? 512 : 1024;
    this.sidewalls = { soft: { side: t.side, sideB: t.sideB } };
    const sidewall = k =>
      (this.sidewalls[k] ||= t.wall(S, TIRES[k].col, TIRES[k].name.toUpperCase()));
    this.uSpin = { value: 0 };
    const makeSet = fit => {
      const u = fit ? { uSpin: this.uSpin } : { uSpin: { value: 0 }, uMove: { value: 0 } };
      const blur = (n, a, b, rough) => {
        const m = standardMaterial(n, '#ffffff', rough, 0, {
          ground: n === 'sidewall',
          glow: n === 'sidewall' ? 0.45 : 1,
          uniforms: { tB: { value: b }, ...u },
          pars: 'uniform sampler2D tB; uniform float uSpin;',
          color: 'diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(tB, vMapUv).rgb, uSpin);',
        });
        m.map = a;
        return m;
      };
      return {
        wsolid: standardMaterial('wsolid', '#ffffff', 0.9, 0, {
          ground: 1,
          glow: 0.5,
          uniforms: u,
          pars: 'float hs(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }',
          color: /* glsl */ `
              float kd = vColor.g;
              diffuseColor.rgb = kd < .25
                  ? vec3(.0051) * (.85 + .35 * hs(floor(vec2(vObj.x * 420., atan(vObj.y, vObj.z) * 170.))))
                  : kd < .75 ? vec3(.0086, .0091, .0110)
                             : vec3(.006, .451, .376);
            `,
          surf: /* glsl */ `
            roughnessFactor = kd < .25 ? .93 : kd < .75 ? .34 : .30;
            metalnessFactor = kd < .25 ? 0. : kd < .75 ? .85 : .70;
          `,
        }),
        wcover: blur('cover', t.cover, t.coverB, 0.38),
        side: Object.fromEntries(
          Object.keys(TIRES).map(k => [
            k,
            blur('sidewall', sidewall(k).side, sidewall(k).sideB, 0.82),
          ]),
        ),
      };
    };
    this.wheelMaterials = { fit: makeSet(true), loose: makeSet(false) };
    const newWheel = i => {
      const g = new THREE.Group();
      const q = this.geo[i < 2 ? 'front_wheel' : 'rear_wheel'];
      g.rotation.order = 'YXZ';
      const w = { g };
      for (const m of ['wsolid', 'wside', 'wcover']) {
        const a = (w[m] = new THREE.Mesh(q[m], this.wheelMaterials.loose.wsolid));
        a.castShadow = m !== 'wcover';
        a.receiveShadow = true;
        g.add(a);
      }
      this.group.add(g);
      return w;
    };
    this.oldWheels = [0, 1, 2, 3].map(newWheel);
    this.newWheels = [0, 1, 2, 3].map(newWheel);
  }

  // Gives a wheel its compound. fit: whether it is on the car and so shares its motion blur.
  dress(w, tire, fit) {
    if (w.tire === tire && w.fit === fit) return;
    w.tire = tire;
    w.fit = fit;
    const m = this.wheelMaterials[fit ? 'fit' : 'loose'];
    w.wsolid.material = m.wsolid;
    w.wcover.material = m.wcover;
    w.wside.material = m.side[tire];
  }

  buildCrew() {
    const materials = crewMaterials(this.data);
    const q = this.geo.crew.crew;
    this.figures = [
      'gun',
      'off',
      'on',
      'gun',
      'off',
      'on',
      'gun',
      'off',
      'on',
      'gun',
      'off',
      'on',
      'jack',
      'jack',
    ].map(r => {
      const f = new Figure(q, materials[r], this.data);
      this.group.add(f.mesh);
      return f;
    });
  }

  buildEffects() {
    // sparks and the flash at the nut
    const N = 44;
    const P = [];
    const D = [];
    const B = [];
    const I = [];
    const R = seededRandom(11);
    for (let b = 0; b < 8; b++) {
      for (let i = 0; i < N; i++) {
        const a = R() * 6.283;
        const sp = 1.0 + 4.2 * R() * R();
        const out = 0.4 + 2.6 * R();
        const v = [out, Math.sin(a) * sp * 0.8 + 1.1, Math.cos(a) * sp];
        const l = [b, R() * 0.24, 0.2 + 0.34 * R()];
        const o = P.length / 3;
        for (const [x, y] of [
          [0, -1],
          [1, -1],
          [1, 1],
          [0, 1],
        ]) {
          P.push(x, y, 0);
          D.push(...v);
          B.push(...l);
        }
        I.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aD', new THREE.Float32BufferAttribute(D, 3));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 3));
    g.setIndex(I);
    this.sparkUniforms = {
      t: { value: -9 },
      b: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -9, 0, -9)) },
      s: { value: [1, -1, 1, -1, 1, -1, 1, -1] },
    };
    const additive = {
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    };
    const m = new THREE.ShaderMaterial({
      ...additive,
      uniforms: this.sparkUniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aD, aB;
        uniform float t;
        uniform vec4 b[8];
        uniform float s[8];
        varying float vA;
        vec3 at(vec3 o, vec3 v, float q) {
          float d = (1. - exp(-3.2 * q)) / 3.2;
          vec3 p = o + v * d;
          p.y -= 4.6 * q * q;
          if (p.y < .012) p.y = .012 + (.012 - p.y) * .35;
          return p;
        }
        void main() {
          int i = int(aB.x + .5);
          vec4 o = b[i];
          float q = t - o.w - aB.y;
          vA = q > 0. && q < aB.z ? 1. - q / aB.z : 0.;
          vec3 v = aD * vec3(s[i], 1., 1.);
          vec4 h = viewMatrix * vec4(at(o.xyz, v, max(q, 0.)), 1.),
               e = viewMatrix * vec4(at(o.xyz, v, max(q - .040, 0.)), 1.);
          vec2 d = h.xy - e.xy;
          float l = max(length(d), 1e-4);
          vec2 n = vec2(-d.y, d.x) / l;
          vec4 p = mix(e, h, position.x);
          p.xy += n * position.y * .0027 * step(.001, vA);
          if (vA <= 0.) p = vec4(0., 0., 2., 1.);
          gl_Position = projectionMatrix * p;
        }
      `,
      fragmentShader: /* glsl */ `
          varying float vA;
          void main() {
            gl_FragColor = vec4(mix(vec3(5., 1.2, .16), vec3(16., 9.5, 4.2), vA) * min(1., vA * 1.8), 0.);
          }
        `,
    });
    this.sparks = new THREE.Mesh(g, m);
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 16;
    this.group.add(this.sparks);
    const fg = new THREE.InstancedBufferGeometry();
    fg.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    fg.setIndex([0, 1, 2, 0, 2, 3]);
    fg.instanceCount = 4;
    fg.setAttribute(
      'aO',
      (this.flashData = new THREE.InstancedBufferAttribute(new Float32Array(16), 4)),
    );
    this.flash = new THREE.Mesh(
      fg,
      new THREE.ShaderMaterial({
        ...additive,
        vertexShader: /* glsl */ `
            attribute vec4 aO;
            varying vec2 vQ;
            varying float vK;
            void main() {
              vQ = position.xy;
              vK = aO.w;
              vec4 p = viewMatrix * vec4(aO.xyz, 1.);
              p.xy += position.xy * .17;
              p.z += .10;
              gl_Position = projectionMatrix * p;
            }
          `,
        fragmentShader: /* glsl */ `
            varying vec2 vQ;
            varying float vK;
            void main() {
              float r = length(vQ),
                    a = exp(-r * r * 26.) * 5. + exp(-r * r * 6.) * .45 * (1. - smoothstep(.7, 1., r));
              float ray = max(exp(-abs(vQ.x) * 34.) * exp(-abs(vQ.y) * 4.),
                              exp(-abs(vQ.y) * 34.) * exp(-abs(vQ.x) * 4.)) *
                  (1. - smoothstep(.6, 1., r));
              gl_FragColor = vec4(vec3(1., .80, .55) * (a + ray * 2.2) * vK, 0.);
            }
          `,
      }),
    );
    this.flash.frustumCulled = false;
    this.flash.renderOrder = 17;
    this.group.add(this.flash);
    // soft contact shadows under feet, knees and loose wheels
    const n = 14 * 3 + 8;
    const bg = new THREE.InstancedBufferGeometry();
    bg.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, 0, 1, 1, 0, 1, 1, 0, -1, -1, 0, -1], 3),
    );
    bg.setIndex([0, 1, 2, 0, 2, 3]);
    bg.instanceCount = n;
    bg.setAttribute(
      'aP',
      (this.blobPlaces = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)),
    );
    bg.setAttribute(
      'aS',
      (this.blobSizes = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2)),
    );
    this.blobs = new THREE.Mesh(
      bg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
            attribute vec4 aP;
            attribute vec2 aS;
            varying vec2 vQ;
            varying float vK;
            void main() {
              vQ = position.xz;
              vK = aP.w;
              vec2 q = position.xz * aS;
              float c = cos(aP.z), s = sin(aP.z);
              vec3 p = vec3(aP.x + c * q.x + s * q.y, .003, aP.y - s * q.x + c * q.y);
              gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
            }
          `,
        fragmentShader: /* glsl */ `
            varying vec2 vQ;
            varying float vK;
            void main() {
              float r = length(vQ);
              gl_FragColor = vec4(0., 0., 0., vK * pow(max(0., 1. - r), 1.4));
            }
          `,
      }),
    );
    this.blobs.frustumCulled = false;
    this.blobs.renderOrder = -4;
    this.group.add(this.blobs);
  }

  // Plans a stop.
  prepare(seed) {
    this.plan = plan(seed, this.car.rig.axle);
  }

  // ---- everything at time t
  pose(t) {
    const p = this.plan;
    const c = p.car(t);
    const props = { old: [], fresh: [], gun: [], eye: [0, 0.72, clamp(c.z, -14, 16)] };
    const car = this.car;
    this.carNow = c;
    for (let i = 0; i < 4; i++) {
      props.old.push(p.wheel(i, 'old', t, c));
      props.fresh.push(p.wheel(i, 'fresh', t, c));
      props.gun.push(p.gun(i, t, c));
    }
    // the show car is only touched while the pit stop is on stage
    if (this.live) {
      car.root.position.z = c.z;
      car.spinWheels(c.z / WHEEL_RADIUS);
      for (let i = 0; i < 4; i++) {
        car.travel[i] = c.hub[i] - WHEEL_RADIUS;
      }
    }
    const poseWheel = (w, d, s, q, tire) => {
      this.dress(w, tire, d.on);
      w.g.position.set(...d.c);
      w.g.rotation.set(
        s > 0 ? d.roll : -d.roll,
        Math.atan2(-q * Math.sin(d.a), s * Math.cos(d.a)),
        0,
      );
    };
    for (let i = 0; i < 4; i++) {
      const C = p.corners[i];
      poseWheel(this.oldWheels[i], props.old[i], C.side, C.inward, this.wornTire);
      poseWheel(this.newWheels[i], props.fresh[i], C.side, C.inward, this.newTire);
      const sp = this.hubs[i];
      sp.position.set(C.side * (C.hubX + C.halfWidth), c.hub[i], C.hubZ + c.z);
      sp.rotation.y = C.side > 0 ? 0 : Math.PI;
    }
    this.uSpin.value = smoothstep(8, 30, c.v / WHEEL_RADIUS);
    const poseJack = (J, j) => {
      J.base.position.set(j.x, 0, j.z);
      J.base.rotation.set(0, 0, 0);
      J.bar.position.set(j.x, JACK_AXLE_Y, j.z);
      J.bar.rotation.order = 'YXZ';
      J.bar.rotation.set(j.hth, j.hy, 0);
      J.base.rotation.order = 'YXZ';
      J.base.rotation.set(j.th, j.yaw, 0);
      const q = J.base.quaternion;
      _v.set(0, -JACK_AXLE_Y, 0).applyQuaternion(q);
      J.base.position.set(j.x + _v.x, JACK_AXLE_Y + _v.y, j.z + _v.z);
      _v.set(0, -JACK_AXLE_Y, 0).applyQuaternion(J.bar.quaternion);
      J.bar.position.add(_v);
      const c = J.pad.userData.y;
      const a = -j.th;
      const C = Math.cos(a);
      const N = Math.sin(a);
      J.pad.rotation.x = a;
      J.pad.position.set(0, c - (c * C + 0.42 * N), -0.42 - (c * N - 0.42 * C));
    };
    poseJack(this.frontJack, p.jackF(t, c));
    poseJack(this.rearJack, p.jackR(t, c));
    p.crew.forEach((m, i) => this.figures[i].pose(m.pose(t, props)));
    props.gun.forEach((g, i) => {
      // prettier-ignore
      _m.set(
        g.X[0], g.Y[0], g.Z[0], g.o[0],
        g.X[1], g.Y[1], g.Z[1], g.o[1],
        g.X[2], g.Y[2], g.Z[2], g.o[2],
        0, 0, 0, 1,
      );
      for (const a of this.guns) {
        a.setMatrixAt(i, _m);
        a.instanceMatrix.needsUpdate = true;
      }
      const k = g.on ? 1 : 0;
      const fl = k * (0.55 + 0.45 * Math.sin(t * 190 + i * 2));
      this.gunRing.setColorAt(i, _c.setRGB(0.02 + 0.3 * k, 0.2 + 3.2 * k, 0.17 + 2.8 * k));
      this.flashData.setXYZW(
        i,
        g.o[0] - p.corners[i].side * 0.004,
        g.o[1],
        g.o[2],
        fl *
          (g.on === 1
            ? smoothstep(p.corners[i].pace(0.055), p.corners[i].pace(0.09), t) *
              (1 - 0.7 * smoothstep(p.corners[i].pace(0.1), p.corners[i].pace(0.36), t))
            : smoothstep(p.corners[i].pace(1.515), p.corners[i].pace(1.56), t) *
              (1 - 0.75 * smoothstep(p.corners[i].pace(1.58), p.corners[i].pace(1.75), t))),
      );
    });
    this.gunRing.instanceColor.needsUpdate = true;
    this.flashData.needsUpdate = true;
    this.sparkUniforms.t.value = t;
    for (let i = 0; i < 4; i++) {
      const C = p.corners[i];
      const a = C.place(0.965, 0, WHEEL_RADIUS);
      const h = C.place(0.965, 0, WHEEL_RADIUS + LIFT - DROOP);
      this.sparkUniforms.b.value[i].set(a[0], a[1], a[2], C.pace(0.07));
      this.sparkUniforms.b.value[i + 4].set(h[0], h[1], h[2], C.pace(1.53));
    }
    const go = t > p.tFinish + 0.015;
    this.materials.lampR.color.set('#ff1408').multiplyScalar(go ? 0.035 : 5.2);
    this.materials.lampG.color.set('#12ff62').multiplyScalar(go ? 5.4 : 0.03);
    if (t < 0) {
      this.materials.gled.color.set(COLORS.accent).multiplyScalar(0.55);
    } else {
      this.materials.gled.color.set(go ? '#12ff62' : '#ff1408').multiplyScalar(go ? 1.7 : 1.1);
    }
    let n = 0;
    const blob = (x, z, a, w, l, k) => {
      this.blobPlaces.setXYZW(n, x, z, a, k);
      this.blobSizes.setXY(n++, w, l);
    };
    this.figures.forEach(f => {
      const A = f.at;
      for (let i = 0; i < 2; i++) {
        const x = (A.toes[i][0] + A.heels[i][0]) / 2;
        const z = (A.toes[i][2] + A.heels[i][2]) / 2;
        blob(
          x,
          z,
          Math.atan2(A.toes[i][0] - A.heels[i][0], A.toes[i][2] - A.heels[i][2]),
          0.13,
          0.25,
          0.62 * clamp(1.15 - (A.heels[i][1] - 0.03) * 5),
        );
      }
      blob(A.P[0], A.P[2], 0, 0.46, 0.46, 0.3 * clamp(1.5 - A.P[1]));
    });
    for (const s of ['old', 'fresh']) {
      for (let i = 0; i < 4; i++) {
        const d = props[s][i];
        const k = clamp(1 - (d.c[1] - WHEEL_RADIUS) * 7);
        blob(
          d.c[0],
          d.c[2],
          -Math.atan2(p.corners[i].inward * Math.sin(d.a), p.corners[i].side * Math.cos(d.a)),
          0.3,
          0.24,
          d.on && c.lf < 0.001 ? 0 : 0.58 * k,
        );
      }
    }
    this.blobPlaces.needsUpdate = this.blobSizes.needsUpdate = true;
    for (let i = 0; i < 4; i++) {
      this.poseHose(i, props.gun[i], this.figures[i * 3].at);
    }
  }

  // The air line of one gun: hangs from the gantry, loops behind the gunner and comes up to the handle.
  poseHose(i, g, A) {
    const C = this.plan.corners[i];
    const L = (x, y) => add(g.o, add(scale(g.X, x), scale(g.Y, y)));
    const e = L(0.171, -0.212);
    const d = L(0.162, -0.262);
    const sw = Math.max(0, Math.abs(A.P[0]) - 2.08);
    const W = (u, v, y) => [C.side * (u + sw * clamp(1.4 - y * 0.5)), y, C.hubZ - C.inward * v];
    const gu = Math.abs(d[0]);
    const points = [
      [C.side * 2.02, 2.87, C.hubZ],
      W(2.1, 0.1, 2.28),
      W(2.22, 0.36, 1.45),
      W(2.12, 0.47, 0.68),
      W((gu + 2.05) / 2 + 0.04, 0.43, 0.17),
      W(gu + 0.1 - sw, 0.2, Math.max(0.05, d[1] - 0.1)),
      d,
      e,
    ];
    const { m, n, k } = this.hoses[i];
    const q = points.length - 1;
    const P = m.geometry.attributes.position;
    const N = m.geometry.attributes.normal;
    const pointAt = u => {
      const f = Math.min(q - 1e-6, u * q);
      const j = Math.floor(f);
      const s = f - j;
      const a = points[Math.max(0, j - 1)];
      const b = points[j];
      const c = points[j + 1];
      const w = points[Math.min(q, j + 2)];
      return b.map(
        (v, x) =>
          0.5 *
          (2 * v +
            (c[x] - a[x]) * s +
            (2 * a[x] - 5 * v + 4 * c[x] - w[x]) * s * s +
            (3 * v - a[x] - 3 * c[x] + w[x]) * s ** 3),
      );
    };
    let a = pointAt(0);
    for (let j = 0; j < n; j++) {
      const u = j / (n - 1);
      const c = pointAt(u);
      const b = pointAt(Math.min(1, u + 0.01));
      const dir = normalize(j < n - 1 ? sub(b, c) : sub(c, a));
      const s = normalize(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : UP));
      const w = cross(s, dir);
      for (let v = 0; v < k; v++) {
        const f = (v / k) * 6.283;
        const r = add(scale(s, Math.cos(f)), scale(w, Math.sin(f)));
        const o = j * k + v;
        P.setXYZ(
          o,
          c[0] + r[0] * 0.0085,
          Math.max(0.009, c[1] + r[1] * 0.0085),
          c[2] + r[2] * 0.0085,
        );
        N.setXYZ(o, r[0], r[1], r[2]);
      }
      a = c;
    }
    P.needsUpdate = N.needsUpdate = true;
  }

  // ---- being on stage
  // Enters or leaves the stage: the car's own wheels give way to lighter ones, and the shadow has to cover
  // the crew.
  show(on) {
    if (this.live === on) return;
    this.live = on;
    this.group.visible = on;
    this.car.bare(on);
    const c = this.keyLight.shadow.camera;
    const s = on ? 5.4 : 3.4;
    Object.assign(c, { left: -s, right: s, top: s, bottom: -s });
    c.updateProjectionMatrix();
    this.fade = 0;
    if (!on) {
      this.car.root.position.z = 0;
      this.car.travel.fill(0);
      this.sim.heave = this.sim.pitch = this.sim.roll = 0;
      this.world.uniforms.uPit.value = 0;
      this.world.uniforms.uShift.value.set(0, 0);
      this.world.uniforms.uShadowK.value = 1;
      carUniforms.uMove.value = 0;
      carUniforms.uLamp.value = 0.35;
      this.car.spinWheels(this.sim.spin);
    }
  }

  // Next stop, from the beginning.
  reset() {
    if (this.t > 1.4) this.wornTire = this.newTire;
    this.newTire = this.chosenTire;
    this.prepare(1 + Math.floor(Math.random() * 1e6));
    this.t = START_TIME;
    this.onCue?.('start');
  }

  // Lights down, back to the start, lights up. tick() does the work.
  replay() {
    if (!this.cutTime || this.cutTime > 0.24) this.cutTime = 1e-6;
  }

  // Until the old wheels come off, the crew can still swap what they are holding. After that, it is for the next stop.
  choose(k) {
    this.chosenTire = k;
    if (this.t < 0.4) this.newTire = k;
  }

  enter() {
    this.sim.v = 0;
    this.sim.slow = 1;
    this.cutTime = 0;
    this.reset();
  }

  leave() {}

  // Engine speed, for the sound only.
  rpm() {
    const t = this.t;
    const p = this.plan;
    return t < -ENTRY_SPEED / BRAKE
      ? 9200
      : t < 0
        ? 4600 + 4600 * ((-t * BRAKE) / ENTRY_SPEED)
        : t < p.tFinish - 0.05
          ? 4600
          : t < p.tLaunch
            ? 4600 + 5600 * smoothstep(p.tFinish - 0.05, p.tLaunch, t)
            : t < p.tLaunch + 2.6
              ? 8200 + 3400 * (((t - p.tLaunch) / 0.62) % 1)
              : 0;
  }

  // Seen from high up, the gantry would hide the work, so it fades to a faint outline. el: angle of the camera.
  fadeGantry(el) {
    const a = 1 - 0.9 * smoothstep(0.42, 0.54, el);
    for (const m of this.gantry.children) {
      m.material.opacity = m.material === this.materials.gled ? 0.35 + 0.65 * a : a;
    }
  }

  // the camera's own slow move through the stop: change of angle, height, distance and aim
  reel(t = this.t) {
    return CAMERA_REEL(t);
  }

  get clock() {
    return clamp(this.t, 0, this.plan.tFinish);
  }

  tick(dt, on) {
    if (!this.live) return;
    if (on && this.cutTime) {
      const c0 = this.cutTime;
      const c = (this.cutTime = c0 + dt);
      if (c0 < 0.24 && c >= 0.24) this.reset();
      this.sceneUniforms.uLights.value =
        c < 0.24 ? 1 - 0.96 * smoothstep(0, 0.22, c) : 0.04 + 0.96 * smoothstep(0.24, 0.8, c);
      if (c >= 0.8) {
        this.cutTime = 0;
        this.sceneUniforms.uLights.value = 1;
      }
    }
    const a = this.t;
    if (on) this.t += dt;
    const t = this.t;
    this.fade = Math.min(1, this.fade + dt / 0.9);
    this.pose(t);
    const c = this.carNow;
    const k = this.fade;
    this.sim.heave = c.heave;
    this.sim.pitch = c.pitch;
    this.sim.roll = 0;
    const w = this.world.uniforms;
    w.uPit.value = k * k * (3 - 2 * k);
    w.uShift.value.set(0, c.z);
    w.uShadowK.value = 1 - 0.3 * clamp(c.lf / LIFT);
    carUniforms.uPress.value = carUniforms.uFloorP.value = 0;
    carUniforms.uDiscT.value = 380;
    carUniforms.uMove.value = Math.abs(c.v) > 0.4 ? 1 : 0;
    carUniforms.uLamp.value = t < 0.1 && t > -ENTRY_SPEED / BRAKE ? 1.25 : 0.3;
    if (on) {
      for (const [n, at] of this.cues()) {
        if (a < at && t >= at) this.onCue?.(n, at);
      }
    }
  }

  // What happens when, for stopwatch and sound.
  cues() {
    const p = this.plan;
    if (p.cue) return p.cue;
    const q = [
      ['stop', 0],
      ['jack', 0.08],
      ['drop', p.tFinish],
      ['launch', p.tLaunch - 0.1],
      ['over', p.tLaunch + 1.5],
    ];
    p.corners.forEach(c => q.push(['gun' + c.i, c.pace(0.05)], ['gun' + c.i, c.pace(1.51)]));
    return (p.cue = q);
  }
}

const CAMERA_REEL = track([
  [START_TIME, -17, -5.5, 1.1, 0.55],
  [-0.35, -4, -1, 1.02, 0.2],
  [1.15, 3, 2, 0.96, 0.24],
  [2.3, 1, 0, 0.98, 0.22],
  [3.35, -8, -3.5, 1.05, 0.75],
  [5.4, -4, -1, 1.03, 0.1],
]);
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
