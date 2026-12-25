// Two places in one: a dark studio with a polished floor, and a floodlit night track that streams past the car.
import * as THREE from '../lib/three.js';
import { sceneUniforms, LIGHT_GLSL } from './stage.js';

// Random numbers (h1) and smooth noise (n2) for shaders.
const NOISE_GLSL = /* glsl */ `
float h1(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
      mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y);
}
// The same noise, but repeating every 468 m of track, so the distance counter can wrap without a visible jump.
float n2p(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  float a = mod(i.y, per), b = mod(i.y + 1., per);
  return mix(mix(h1(vec2(i.x, a)), h1(vec2(i.x + 1., a)), f.x),
      mix(h1(vec2(i.x, b)), h1(vec2(i.x + 1., b)), f.x), f.y);
}
`;
// The color of the sky in direction d: a black studio, or a hazy night with a glow along the horizon.
export const SKY_GLSL = /* glsl */ `
vec3 skyCol(vec3 d, float trk) {
  float y = max(d.y, 0.), h = exp(-y * 7.);
  vec3 a = mix(vec3(.0035, .0042, .0065), vec3(.012, .014, .021), h);
  vec3 b = mix(vec3(.0016, .0026, .0070), vec3(.030, .036, .060), exp(-y * 5.)) +
      vec3(.050, .032, .018) * exp(-y * 16.) * (.6 + .4 * sin(atan(d.x, d.z) * 3. + 1.));
  return mix(a, b, trk);
}
`;

// Pit-box paint on the studio floor. p.x is across the car (left positive), p.y along it; the car stops at 0, 0.
const PIT_BOX_GLSL = /* glsl */ `
float pe(float d) {
  float w = fwidth(d) * .75 + 1e-4;
  return smoothstep(-w, w, d);
}
float pr(vec2 p, vec2 c, vec2 h) {
  vec2 d = h - abs(p - c);
  return pe(d.x) * pe(d.y);
}
vec4 pitBox(vec2 p) {
  vec2 q = vec2(abs(p.x), p.y);
  float wear = .62 + .38 * smoothstep(.22, .62, n2(p * 7.) * .6 + n2(p * 23.) * .4), w = 0., t = 0.;
  w = max(w, pr(p, vec2(5.35, 0.), vec2(.060, 60.))); // edge of the fast lane
  w = max(w, pr(p, vec2(-4.02, 0.), vec2(.035, 60.)) * .8); // garage side
  float ox = 1.42, z0 = -2.95, z1 = 3.28; // the box itself: corner brackets and sides
  w = max(w,
      pr(q, vec2(ox, (z0 + z1) * .5), vec2(.035, (z1 - z0) * .5)) *
          (1. - pr(q, vec2(ox, 1.8), vec2(.2, .52))) * (1. - pr(q, vec2(ox, -1.8), vec2(.2, .52))));
  w = max(w, pr(q, vec2(ox - .30, z0), vec2(.335, .035)));
  w = max(w, pr(q, vec2(ox - .30, z1), vec2(.335, .035)));
  t = max(t, pr(q, vec2(.86, 2.215), vec2(.28, .030)));
  t = max(t, pr(q, vec2(.86, -1.385), vec2(.28, .030))); // where each tire must stop
  t = max(t, pr(q, vec2(1.155, 1.90), vec2(.026, .345)));
  t = max(t, pr(q, vec2(1.155, -1.70), vec2(.026, .345)));
  float dash = step(fract((p.y + 3.2) / .9), .56) * step(p.y, -3.25);
  w = max(w, pr(p, vec2(0., -8.), vec2(.030, 5.)) * dash); // line that leads the driver in
  w = max(w, pr(p, vec2(0., z1 + .02), vec2(.16, .030)));
  w = max(w, pr(p, vec2(0., z1 + .16), vec2(.030, .15)));
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? 1.8 : -1.8;
    vec2 c = vec2(1.98, s);
    float r = length(q - c), a = smoothstep(.030, .018, abs(r - .40));
    t = max(t, a * step(.10, abs(q.y - s)) * .75);
  }
  float hz = step(fract((p.x + p.y) * 1.25), .5) * pr(p, vec2(-3.42, 0.), vec2(.42, 3.1)) * .55;
  w = max(w, hz); // keep-clear hatching towards the garage
  w *= wear;
  t *= wear;
  vec3 c = mix(vec3(.36, .39, .41), vec3(.004, .40, .34), step(w, t));
  return vec4(c, max(w, t) * .92);
}
`;

// The surroundings, for both places:
//   sky      a large sphere around everything
//   ground   studio floor, race track and pit-box paint in one shader, mixed by uTrack and uPit
//   glass    the see-through road of the floor demo
//   track    boards, fences, lamps, grandstand and city; hidden in the studio
export class World {
  constructor(scene, mirror, anisotropy, textures) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const loader = new THREE.TextureLoader();
    const vertexShader = /* glsl */ `
        varying vec3 vW;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `;
    // ---- sky
    const uGlass = { value: 0 };
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(180, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { ...sceneUniforms, uGlass },
        vertexShader,
        fragmentShader: /* glsl */ `
          varying vec3 vW;
          uniform float uTrack, uLights, uGlass;
          ${SKY_GLSL} void main() {
            vec3 d = normalize(vW - cameraPosition);
            gl_FragColor = vec4(skyCol(d, uTrack) * mix(.25, 1., uLights) *
                    mix(.10, 1., smoothstep(-.10, .0, d.y)) * mix(1., .35, uGlass),
                1.);
          }
        `,
      }),
    );
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.group.add(this.sky);
    // ---- asphalt grain, tiled every 2 m
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const grain = ctx.createImageData(size, size);
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < size * size; i++) {
      const v = 118 + (random() - 0.5) * 46;
      grain.data.set([v, v, v, 255], i * 4);
    }
    ctx.putImageData(grain, 0, 0);
    for (let i = 0; i < 5200; i++) {
      const v = random() < 0.55 ? 40 + random() * 50 : 160 + random() * 80;
      const r = 0.6 + random() * 1.9;
      ctx.fillStyle = `rgba(${v},${v},${v * 0.97},${0.25 + random() * 0.45})`;
      const px = random() * size;
      const py = random() * size;
      for (const ox of [0, -size, size]) {
        for (const oy of [0, -size, size]) {
          ctx.beginPath();
          ctx.ellipse(px + ox, py + oy, r, r * (0.6 + random() * 0.5), random() * 3, 0, 7);
          ctx.fill();
        }
      }
    }
    const asphalt = new THREE.CanvasTexture(canvas);
    asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
    asphalt.anisotropy = anisotropy;
    asphalt.colorSpace = THREE.NoColorSpace;
    const shadow = loader.load(new URL('../assets/ground.png', import.meta.url).href);
    shadow.colorSpace = THREE.NoColorSpace;
    this.shadowTex = shadow;
    this.uniforms = {
      ...sceneUniforms,
      tRef: { value: mirror.target.texture },
      uMir: { value: mirror.matrix },
      tShadow: { value: shadow },
      tAsph: { value: asphalt },
      uShadowK: { value: 1 },
      uRefl: { value: 1 },
      uMirror: { value: 1 },
      uGlass,
      uShift: { value: new THREE.Vector2() },
      uPit: { value: 0 },
    };
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(360, 360).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader,
        fragmentShader: /* glsl */ `
          varying vec3 vW;
          uniform sampler2D tRef, tShadow, tAsph;
          uniform mat4 uMir;
          uniform float uShadowK, uRefl, uGlass, uMirror, uPit;
          uniform vec2 uShift;
          ${LIGHT_GLSL} ${NOISE_GLSL} ${SKY_GLSL} ${PIT_BOX_GLSL} float lampPool(float z) {
            float a = .5 + .5 * cos(6.2832 * (z + uDist) / 26.);
            return mix(.42 + .75 * a * a, .70, clamp(uSmear * .35, 0., .8));
          }
          void main() {
            vec2 p = vW.xz;
            vec3 V = normalize(cameraPosition - vW);
            float d = distance(cameraPosition, vW), nv = max(V.y, 0.);
            vec3 R = vec3(-V.x, V.y, -V.z);
            vec2 ps = p - uShift, b = max(abs(ps) - vec2(1.55, 3.4), 0.);
            float inside = 1. - smoothstep(0., .55, length(b));
            float sh = mix(1., texture2D(tShadow, vec2(ps.y / 8. + .5, ps.x / 4. + .5)).r, inside * uShadowK);
            float grain = 0., wear = 0.;
            vec3 alb = vec3(.030, .032, .037);
            float line = 0.;
            vec3 paint = vec3(0.);
            if (uTrack > .001) {
              float z = p.y + uDist;
              vec2 q = vec2(p.x, z) * .5;
              float sm = uSmear;
              float acc = 0.;
              for (int i = 0; i < 5; i++) acc += texture2D(tAsph, q + vec2(0., (float(i) - 2.) * sm * .22)).r;
              grain = acc / 5.;
              float fine = texture2D(tAsph, q * 3.7 + vec2(.3, .1)).r;
              grain = mix(grain, fine, .35 * (1. - smoothstep(0., .5, sm)));
              wear = n2p(vec2(p.x * .9, z * 21. / 468.), 21.) * .6 +
                  n2p(vec2(p.x * 3.1, z * 51. / 468.), 51.) * .4;
              float rl = exp(-pow((abs(p.x) - .82) / .55, 2.)) * .5 + exp(-pow(p.x / 1.9, 4.)) * .28;
              vec3 asp = vec3(.052, .054, .059) * (.45 + 1.15 * grain) * (.80 + .4 * wear) * (1. - .42 * rl);
              float ax = abs(p.x), aa = fwidth(ax) + .004;
              line = smoothstep(aa, -aa, abs(ax - 5.95) - .075);
              paint = vec3(.62) * (.75 + .4 * grain);
              float str = n2p(vec2(p.x * 21., z * 33. / 468.), 33.) * .6 +
                  n2p(vec2(p.x * 57., z * 75. / 468.), 75.) * .4;
              asp *= .80 + .42 * str;
              float seam = smoothstep(.02 + sm, 0., abs(mod(z, 13.) - 6.5)) / (1. + sm * 40.);
              asp *= 1. - .35 * seam;
              float kz = z / 1.625, tri = abs(fract(kz) - .5) * 4. - 1.,
                    w = max(fwidth(kz) * 2., .02 + sm * 1.3);
              float red = smoothstep(-w, w, tri);
              red = mix(red, .5, clamp(sm * .8, 0., 1.));
              vec3 kerb = mix(vec3(.60, .60, .61), vec3(.50, .012, .018), red) * (.7 + .4 * grain);
              float k = smoothstep(-aa, aa, ax - 6.03) * smoothstep(aa, -aa, ax - 6.95);
              vec3 off = mix(vec3(.015, .019, .021), vec3(.032, .034, .040), smoothstep(7.4, 7.5, ax)) *
                  (.6 + .8 * grain);
              asp = mix(asp, off, smoothstep(-aa, aa, ax - 6.95));
              asp = mix(asp, kerb, k);
              asp = mix(asp, paint, line);
              alb = mix(alb, asp, uTrack);
            }
            float pool = mix(exp(-dot(p * vec2(.30, .17), p * vec2(.30, .17))) * 1.25 + .05,
                lampPool(p.y) * 1.5 * (.6 + .4 * exp(-p.x * p.x * .01)), uTrack);
            float dry = 0.;
            if (uPit > .001) {
              vec4 bx = pitBox(p) * vec4(1., 1., 1., uPit);
              alb = mix(alb, bx.rgb, bx.a);
              dry = bx.a;
              pool = mix(
                  pool, max(pool, .16 + .85 * exp(-dot(p * vec2(.20, .15), p * vec2(.20, .15)))), uPit);
            }
            vec3 c = alb * pool * mix(sh, .25 + .75 * sh, uTrack * .15) * uLights;
            // mirror image: crisp near contact in the studio, a faint sheen on the asphalt
            vec4 m = uMir * vec4(vW, 1.);
            vec2 r = m.xy / m.w;
            float rough = mix(.10, .62, uTrack);
            vec2 j = (vec2(h1(gl_FragCoord.xy), h1(gl_FragCoord.yx + 7.)) - .5);
            float spread = mix(.0035, .020, uTrack);
            float lod = mix(.6, 3.2, uTrack);
            vec4 rf = vec4(0.);
            for (int i = 0; i < 6; i++) {
              float a = float(i) * 1.047 + j.x * 3.;
              rf += textureLod(tRef,
                  r + vec2(cos(a), sin(a) * 1.8) * spread * (.35 + .65 * fract(float(i) * .618 + j.y)), lod);
            }
            rf /= 6.;
            float F = mix(.10 + .90 * pow(1. - nv, 4.2), .035 + .50 * pow(1. - nv, 5.5), uTrack) * uRefl;
            vec3 env = skyCol(R, uTrack) * uLights +
                stageGlow(vW, R, mix(.34, .62, uTrack)) * mix(.55, .22 * (.4 + .8 * grain), uTrack);
            rf *= uMirror;
            F *= 1. - .55 * dry;
            c += F * (rf.rgb + env * (1. - min(rf.a, 1.)) * mix(1., sh, .85));
            float fog = 1. - exp(-pow(d * mix(.052, .0105, uTrack), mix(2.4, 1.5, uTrack)));
            c = mix(c, skyCol(normalize(vec3(-V.x, .0, -V.z)), uTrack) * mix(.25, 1., uLights), fog);
            gl_FragColor = vec4(c, 1. - uGlass);
          }
        `,
      }),
    );
    this.ground.renderOrder = -5;
    this.group.add(this.ground);
    // ---- the road seen from underneath: a sheet of glass with a moving meter grid
    this.glass = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 60).rotateX(Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader,
        fragmentShader: /* glsl */ `
          varying vec3 vW;
          uniform float uDist, uGlass, uSmear;
          void main() {
            vec2 p = vec2(vW.x, vW.z + uDist);
            vec2 g = abs(fract(p * vec2(1., .5) + .5) - .5) / fwidth(p * vec2(1., .5));
            float lx = 1. - smoothstep(.6, 1.5, g.x),
                  lz = (1. - smoothstep(.6, 1.5, g.y)) / (1. + uSmear * 5.);
            float f = exp(-dot(vW.xz, vW.xz) * .05);
            gl_FragColor = vec4(vec3(.34, .48, .85), (max(lx * .16, lz * .26) + .008) * f * uGlass);
          }
        `,
      }),
    );
    this.glass.visible = false;
    this.setGlass = a => {
      this.uniforms.uGlass.value = a;
      const t = a > 0.002;
      const m = this.ground.material;
      if (m.transparent !== t) {
        m.transparent = t;
        m.depthWrite = !t;
        m.needsUpdate = true;
      }
      this.ground.visible = a < 0.995;
      this.glass.visible = t;
    };
    this.glass.renderOrder = 20;
    this.group.add(this.glass);
    this.track = new THREE.Group();
    this.track.visible = false;
    this.group.add(this.track);
    this.scenery(anisotropy, textures);
  }

  // Everything beside the road. Nothing really moves: the shaders add the distance driven to their
  // coordinates, and the pattern slides past.
  scenery(anisotropy, textures) {
    const track = this.track;
    const uniforms = this.uniforms;
    const HAZE_GLSL = /* glsl */ `
      vec3 haze(vec3 c, vec3 w) {
        float d = distance(w, cameraPosition);
        return mix(c, skyCol(normalize(w - cameraPosition), 1.), 1. - exp(-pow(d * .0105, 1.5))) *
            uTrack * mix(.25, 1., uLights);
      }
    `;
    // A shader material with the shared values, noise and haze already in it. o.f: fragment code, o.v:
    // vertex code, o.u: extra uniforms, o.t: see-through.
    const trackMaterial = o =>
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, ...(o.u || {}) },
        side: THREE.DoubleSide,
        transparent: !!o.t,
        depthWrite: !o.t,
        blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending,
        vertexShader:
          o.v ||
          /* glsl */ `
            varying vec3 vW;
            varying vec2 vUv;
            void main() {
              vUv = uv;
              vec4 w = modelMatrix * vec4(position, 1.);
              vW = w.xyz;
              gl_Position = projectionMatrix * viewMatrix * w;
            }
          `,
        fragmentShader: /* glsl */ `
          varying vec3 vW;
          varying vec2 vUv;
          uniform float uTrack, uLights, uDist, uSmear;
          ${NOISE_GLSL}${SKY_GLSL}${HAZE_GLSL}${o.f}
        `,
      });
    // trackside boards: the formulas behind the demos
    const width = 4096;
    const height = 128;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const g = c.getContext('2d');
    const count = 8;
    const palette = [
      ['#101418', '#f3f5f8'],
      ['#1fdccb', '#0b0f12'],
      ['#8f979e', '#0b0f12'],
      ['#dfe4e8', '#101418'],
    ];
    const words = [
      'BERNOULLI',
      'F = ma',
      'VENTURI',
      'NEWTON',
      'E = ½mv²',
      'KELVIN',
      'HOOKE',
      'JOULE',
    ];
    for (let i = 0; i < count; i++) {
      const [b, f] = palette[[0, 1, 0, 0, 2, 0, 3, 0][i]];
      const w = width / count;
      g.fillStyle = b;
      g.fillRect(i * w, 0, w, height);
      textures.set(g, 800, 78);
      g.fillStyle = f;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(words[i], i * w + w / 2, height * 0.54);
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fillRect(i * w - 2, 0, 4, height);
    }
    const boards = new THREE.CanvasTexture(c);
    boards.wrapS = THREE.RepeatWrapping;
    boards.colorSpace = THREE.SRGBColorSpace;
    boards.anisotropy = anisotropy;
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(
        new THREE.PlaneGeometry(320, 1.05),
        trackMaterial({
          u: { tA: { value: boards }, uS: { value: s } },
          f: /* glsl */ `
            uniform sampler2D tA;
            uniform float uS;
            void main() {
              float z = (vW.z + uDist) / 52. * uS;
              vec3 a = vec3(0.);
              for (int i = 0; i < 9; i++)
                a += texture2D(tA, vec2(z + (float(i) - 4.) / 9. * uSmear * .030, vUv.y)).rgb;
              a /= 9.;
              float p = .10 + .26 * pow(.5 + .5 * cos(6.2832 * (vW.z + uDist) / 26.), 2.);
              p = mix(p, .20, clamp(uSmear * .35, 0., .85));
              float cap = smoothstep(.93, .95, vUv.y);
              gl_FragColor = vec4(haze(mix(a * p * .62 * (.55 + .45 * vUv.y), vec3(.075), cap), vW), 1.);
            }
          `,
        }),
      );
      wall.rotation.y = (-s * Math.PI) / 2;
      wall.position.set(s * 9.2, 0.525, 0);
      track.add(wall);
      const fence = new THREE.Mesh(
        new THREE.PlaneGeometry(320, 3.0),
        trackMaterial({
          t: 1,
          f: /* glsl */ `
            void main() {
              float z = vW.z + uDist, w = .045, e = uSmear * .5 + fwidth(z) * .7;
              float post = smoothstep(w + e, max(w - e, 0.), abs(mod(z, 3.25) - 1.625)) * w / (w + e * .8) *
                  1.4;
              float rail = smoothstep(.035, .02, abs(fract(vUv.y * 3.) - .5) * .33);
              float net = .075;
              gl_FragColor = vec4(
                  haze(vec3(.055, .060, .072), vW), clamp(max(post * .9, rail * .35) + net, 0., 1.));
            }
          `,
        }),
      );
      fence.rotation.y = (-s * Math.PI) / 2;
      fence.position.set(s * 9.45, 2.5, 0);
      fence.renderOrder = 1;
      track.add(fence);
    }
    // looping objects: their z position is wrapped in the vertex shader
    const addLooping = (geo, items, L, o) => {
      const m = new THREE.InstancedMesh(
        geo,
        trackMaterial({
          ...o,
          v: /* glsl */ `
            attribute float aE;
            varying vec3 vW;
            varying vec2 vUv;
            varying float vE;
            uniform float uDist, uSmear;
            void main() {
              vUv = uv;
              vE = aE;
              vec4 w = instanceMatrix * vec4(position, 1.);
              float z0 = instanceMatrix[3].z,
                    zc = mod(z0 - uDist + ${(L / 2).toFixed(1)}, ${L.toFixed(1)}) - ${(L / 2).toFixed(1)};
              w.z += zc - z0;
              w.z += sign(w.z - zc) * uSmear * ${(o.sm ?? 0.5).toFixed(2)};
              vW = w.xyz;
              gl_Position = projectionMatrix * viewMatrix * w;
            }
          `,
          f: 'varying float vE; ' + o.f,
        }),
        items.length,
      );
      const M = new THREE.Matrix4();
      items.forEach((p, i) => m.setMatrixAt(i, M.makeTranslation(p[0], p[1], p[2])));
      m.frustumCulled = false;
      track.add(m);
      return m;
    };
    // Marks a shape: 0 painted metal, 1 lamp, 2 strip light.
    const withKind = (geo, e) => {
      geo.setAttribute(
        'aE',
        new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(e), 1),
      );
      return geo;
    };
    // Joins several shapes into one, so that a whole lamp post is a single draw.
    const mergeGeometries = gs => {
      const o = new THREE.BufferGeometry();
      const P = [];
      const uv = [];
      const E = [];
      const I = [];
      let b = 0;
      for (const q of gs) {
        P.push(...q.attributes.position.array);
        uv.push(...q.attributes.uv.array);
        E.push(...q.attributes.aE.array);
        I.push(...[...q.index.array].map(i => i + b));
        b += q.attributes.position.count;
      }
      o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      o.setAttribute('aE', new THREE.Float32BufferAttribute(E, 1));
      o.setIndex(I);
      return o;
    };
    // nine lamp posts, 26 m apart, that jump back to the start when they are out of sight
    const LOOP = 26 * 9;
    const lampShader = /* glsl */ `
        void main() {
          vec3 c = vE > .5 ? vec3(15., 14.2, 12.6) / (1. + uSmear * .55) : vec3(.022, .024, .030);
          gl_FragColor = vec4(vE > .5 ? c * uTrack * uLights : haze(c, vW), 1.);
        }
      `;
    for (const s of [-1, 1]) {
      addLooping(
        mergeGeometries([
          withKind(new THREE.BoxGeometry(0.16, 11.2, 0.16).translate(s * 10.4, 5.6, 0), 0),
          withKind(new THREE.BoxGeometry(5.2, 0.12, 0.12).translate(s * 7.9, 10.55, 0), 0),
          withKind(new THREE.BoxGeometry(3.4, 0.22, 0.95).translate(s * 7.2, 10.35, 0), 0),
          withKind(new THREE.BoxGeometry(3.2, 0.03, 0.8).translate(s * 7.2, 10.22, 0), 1),
        ]),
        Array.from({ length: 9 }, (_, i) => [0, 0, i * 26]),
        LOOP,
        { f: lampShader, sm: 0.45 },
      );
    }
    // a bridge over the track now and then
    addLooping(
      mergeGeometries([
        withKind(new THREE.BoxGeometry(23, 1.35, 1.5).translate(0, 7.2, 0), 0),
        withKind(new THREE.BoxGeometry(0.5, 7, 1.2).translate(-11, 3.5, 0), 0),
        withKind(new THREE.BoxGeometry(0.5, 7, 1.2).translate(11, 3.5, 0), 0),
        withKind(new THREE.BoxGeometry(20, 0.06, 0.1).translate(0, 6.5, 0.55), 2),
      ]),
      [[0, 0, 13]],
      26 * 18,
      {
        f: /* glsl */ `
          void main() {
            vec3 c = vE > 1.5 ? vec3(.25, 3.0, 2.6) : vec3(.020, .026, .055);
            gl_FragColor = vec4(haze(c, vW), 1.);
          }
        `,
        sm: 0.4,
      },
    );
    // grandstand on one side: rows of spectators under a lit roof
    const grandstand = new THREE.Mesh(
      new THREE.PlaneGeometry(420, 19),
      trackMaterial({
        f: /* glsl */ `
          void main() {
            float z = mod(vW.z + uDist, 468.), blk = step(fract(z / 78.), .74);
            if (blk < .5) discard;
            float row = vUv.y * 24.;
            vec2 g = vec2(z * 889. / 468. + .5 * mod(floor(row), 2.), row), id = floor(g), f = fract(g) - .5;
            f += (vec2(h1(id + 1.7), h1(id + 9.1)) - .5) * .30;
            float h = h1(id), on = step(.16, h1(id + 4.));
            vec3 cloth = h < .30 ? vec3(.030, .050, .16)
                : h < .45        ? vec3(.20, .016, .022)
                : h < .55        ? vec3(.22, .13, .012)
                                 : vec3(.075, .080, .095) * (.4 + 1.6 * h1(id + 6.));
            float body = smoothstep(.40, .16, length((f + vec2(0., .16)) * vec2(1.15, 1.25))),
                  head = smoothstep(.17, .06, length(f - vec2(0., .24)));
            vec3 p = cloth * body + vec3(.16, .115, .090) * (.5 + .7 * h1(id + 8.)) * head;
            float bl = clamp(uSmear * .6 + fwidth(z) * 1.1, 0., 1.);
            vec3 c = mix(p * on, vec3(.050, .036, .046) * (.8 + .4 * n2(vec2(z * .35, row))), bl) *
                (.35 + .65 * vUv.y);
            float dotm = head;
            float fl = step(.9992, h1(id + floor(uDist * .5))) * 9.;
            c += fl * dotm * (1. - bl);
            gl_FragColor = vec4(haze(c, vW), 1.);
          }
        `,
      }),
    );
    grandstand.rotation.set(0, Math.PI / 2, 0);
    grandstand.geometry.rotateX(-0.92);
    grandstand.position.set(-21, 8.2, 0);
    track.add(grandstand);
    const roof = new THREE.Mesh(
      new THREE.PlaneGeometry(420, 11),
      trackMaterial({
        f: /* glsl */ `
          void main() {
            float z = vW.z + uDist;
            if (fract(z / 78.) > .74) discard;
            float s = smoothstep(.06, .0, abs(vUv.y - .12));
            gl_FragColor = vec4(haze(vec3(.014, .017, .026) + s * vec3(1.5, 1.6, 1.8), vW), 1.);
          }
        `,
      }),
    );
    roof.rotation.y = Math.PI / 2;
    roof.geometry.rotateX(-1.42);
    roof.position.set(-23, 16.5, 0);
    track.add(roof);
    // city beyond the other side, moving slower than the track
    const city = new THREE.Mesh(
      new THREE.PlaneGeometry(520, 46),
      trackMaterial({
        f: /* glsl */ `
          uniform float uFar;
          void main() {
            float z = mod(vW.z + uFar, 1800.);
            float id = floor(z / 9.),
                  h = .16 + .62 * h1(vec2(id, 3.)) * h1(vec2(id, 9.)) + .10 * h1(vec2(floor(z / 3.), 1.));
            if (vUv.y > h) discard;
            vec2 q = vec2(z * .9, vUv.y * 40.);
            float on = step(.70, h1(floor(q))) * step(abs(fract(q.x) - .5), .30) *
                step(abs(fract(q.y) - .5), .28);
            float fw = clamp(fwidth(q.x) * 1.4, 0., 1.);
            vec3 lamp = mix(vec3(1., .62, .28), vec3(.6, .75, 1.), step(.6, h1(floor(q) + 5.)));
            vec3 c = vec3(.006, .008, .014) + lamp * mix(on, .06, fw) * .34;
            gl_FragColor = vec4(haze(c, vW) * .9, 1.);
          }
        `,
      }),
    );
    city.rotation.y = -Math.PI / 2;
    city.position.set(74, 23, 0);
    track.add(city);
  }
}

// Image-based light for both places, prefiltered once.
export function makeEnvs(renderer) {
  const generator = new THREE.PMREMGenerator(renderer);
  // A glowing box that stands in for a lamp or a lit wall.
  const addPanel = (s, x, y, z, w, h, d, c, i) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) }),
    );
    m.position.set(x, y, z);
    s.add(m);
  };
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0.01, 0.011, 0.015);
  addPanel(studio, 0, 7, 0, 5, 0.1, 13, '#ffffff', 1.5);
  addPanel(studio, 0, 6.8, 9, 9, 0.1, 1.2, '#dfe8ff', 1.6);
  addPanel(studio, -9.5, 2.6, 0, 0.1, 1.5, 15, '#e6ecff', 1.1);
  addPanel(studio, 9.5, 2.6, 0, 0.1, 1.5, 15, '#fff4e4', 1.1);
  addPanel(studio, 0, 2.6, -11, 13, 2.6, 0.1, '#cfdcff', 1.25);
  addPanel(studio, 0, 1.6, 12, 14, 1.2, 0.1, '#ffffff', 0.45);
  addPanel(studio, 0, -4, 0, 40, 0.1, 40, '#1a1d26', 0.5);
  const track = new THREE.Scene();
  track.background = new THREE.Color(0.006, 0.009, 0.02);
  for (const s of [-1, 1]) {
    for (let strength = -3; strength <= 3; strength++) {
      addPanel(track, s * 7.2, 9, strength * 9, 3.0, 0.2, 3.4, '#fff3dd', 4.2);
    }
  }
  addPanel(track, -24, 7, 0, 0.1, 7, 70, '#5a4a52', 0.32);
  addPanel(track, -22, 14, 0, 0.1, 0.4, 70, '#dfe8ff', 1.6);
  addPanel(track, 40, 6, 0, 0.1, 8, 90, '#2a3048', 0.3);
  addPanel(track, 9, 0.4, 0, 0.1, 1, 70, '#6a5a50', 0.5);
  addPanel(track, -9, 0.4, 0, 0.1, 1, 70, '#6a5a50', 0.5);
  addPanel(track, 0, -2.0, 0, 60, 0.1, 90, '#1b1c20', 0.9);
  const result = {
    studio: generator.fromScene(studio, 0.008, 0.1, 200).texture,
    track: generator.fromScene(track, 0.012, 0.1, 200).texture,
  };
  generator.dispose();
  return result;
}
