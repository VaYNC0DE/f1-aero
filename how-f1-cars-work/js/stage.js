// Renderer, post-processing, floor mirror and the lighting rig shared by every material.
import * as THREE from '../lib/three.js';

// Values that every shader in the scene can read. main.js updates them once per frame.
export const sceneUniforms = {
  uTime: { value: 0 }, // seconds since the start
  uDist: { value: 0 }, // meters driven, wrapped at 468 m, where the pattern of the track repeats
  uTrack: { value: 0 }, // 0 studio, 1 night track
  uLights: { value: 1 }, // turned down while one place is swapped for another
  uSmear: { value: 0 }, // how far the road moves while the shutter is open
  uFar: { value: 0 }, // the same as uDist for the distant city, which moves more slowly
};

// Real light panels, evaluated analytically in the reflection of every glossy surface.
// Studio: one long softbox overhead and a slim strip each side. Track: lamp heads sweeping past.
export const LIGHT_GLSL = /* glsl */ `
uniform float uTrack, uLights, uDist, uSmear;
float panel(vec2 q, vec2 h, vec2 e) {
  vec2 m = 1. - smoothstep(-e, e, abs(q) - h);
  return m.x * m.y;
}
vec3 stageGlow(vec3 P, vec3 R, float rough) {
  vec3 L = vec3(0.);
  float s = 1. - uTrack, a = .03 + rough * rough * 1.5;
  if (R.y > .015) {
    float t = (4.4 - P.y) / R.y;
    vec2 q = P.xz + R.xz * t;
    float e = min(a * t, 6.);
    if (s > .001)
      L += s *
          (panel(q - vec2(0., .1), vec2(.62, 3.5), vec2(e)) * vec3(3.4, 3.35, 3.3) +
              panel(vec2(abs(q.x) - 2.7, q.y), vec2(.14, 3.9), vec2(e)) * vec3(2.1, 2.2, 2.4));
    if (uTrack > .001) {
      t = (10. - P.y) / R.y;
      q = P.xz + R.xz * t;
      e = min(a * t, 9.);
      q.y = mod(q.y + uDist + 13., 26.) - 13.;
      L += uTrack * panel(vec2(abs(q.x) - 7.2, q.y), vec2(1.7, .45), vec2(e, e + uSmear)) *
          vec3(11., 10.4, 9.4) / (1. + uSmear * .6);
    }
  }
  if (uTrack > .001) { // trackside boards streaming past in the bodywork
    float bs = sign(R.x), bt = (9.2 - P.x * bs) / max(abs(R.x), 1e-3), by = P.y + R.y * bt,
          bz = P.z + R.z * bt + uDist, be = min(a * bt, 3.) + .04;
    float m = smoothstep(-be, be, by) * smoothstep(1.05 + be, 1.05 - be, by);
    float k = floor(mod(bz / 6.5, 8.));
    vec3 bc = k < 1. ? vec3(.06, .07, .08)
        : k < 2.     ? vec3(.02, .60, .52)
        : k < 4.     ? vec3(.06, .07, .08)
        : k < 5.     ? vec3(.32, .34, .36)
        : k < 6.     ? vec3(.06, .07, .08)
        : k < 7.     ? vec3(.75)
                     : vec3(.06, .07, .08);
    L += uTrack * m * mix(bc, vec3(.24, .16, .22), clamp(uSmear * .45 + be * .25, 0., .92)) * .62;
  }
  float sx = sign(R.x), t = (5.6 - P.x * sx) / max(abs(R.x), 1e-3);
  vec2 q = P.yz + R.yz * t;
  float e = min(a * t, 4.);
  if (s > .001)
    L += s *
        (panel(q - vec2(1.95, 0.), vec2(.17, 4.8), vec2(e)) * vec3(2.6, 2.65, 2.8) +
            panel(q - vec2(.62, .3), vec2(.07, 4.0), vec2(e * .6)) * vec3(1.25, 1.35, 1.6));
  return L * uLights;
}
`;

// The scene is drawn into a floating-point picture first. Anti-aliasing and tone mapping happen there and
// in Post, so both are off here.
export function makeRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
    alpha: false,
    stencil: false,
  });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.autoClear = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.info.autoReset = false;
  return renderer;
}

// One triangle that covers the whole screen: the usual way to run a shader once for every pixel.
const fullScreenTriangle = () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  );
  return geometry;
};
const FULL_SCREEN_VERTEX = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = position.xy * .5 + .5;
      gl_Position = vec4(position.xy, 0., 1.);
    }
  `;

const tempMatrix = new THREE.Matrix4();

// Everything that happens to the picture after the 3D scene has been drawn:
//   main        the scene itself
//   blur        motion blur for the car, only while it moves in the pit stop
//   down, up    bloom: the bright parts, shrunk step by step and added back as a soft glow
//   out         glow, dark corners, film-like tone curve and a little grain, then to the screen
export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    this.mesh = new THREE.Mesh(fullScreenTriangle());
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    const newTarget = (o = {}) =>
      new THREE.WebGLRenderTarget(4, 4, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        ...o,
      });
    // half-float pixels keep highlights brighter than white, which the glow and the tone curve need
    this.main = newTarget({ depthBuffer: true, samples: 4 });
    this.mips = Array.from({ length: 6 }, () => newTarget());
    this.bloomOn = true;
    const newPass = (fs, u) =>
      new THREE.ShaderMaterial({
        vertexShader: FULL_SCREEN_VERTEX,
        fragmentShader: fs,
        uniforms: u,
        depthTest: false,
        depthWrite: false,
      });
    this.down = newPass(
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D t;
        uniform vec2 px;
        uniform float first;
        vec3 f(vec2 o) {
          vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(40.));
          if (first > .5) {
            float b = max(c.r, max(c.g, c.b));
            c *= smoothstep(1.3, 3.4, b);
            c /= 1. + b * .06;
          }
          return c;
        }
        void main() {
          vec3 a = f(vec2(0.)) * 4.;
          a += f(vec2(-1., -1.)) + f(vec2(1., -1.)) + f(vec2(-1., 1.)) + f(vec2(1., 1.));
          gl_FragColor = vec4(a / 8., 1.);
        }
      `,
      { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } },
    );
    this.up = newPass(
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D t;
        uniform vec2 px;
        uniform float k;
        void main() {
          vec3 c = texture2D(t, vUv + vec2(-2., 0.) * px).rgb + texture2D(t, vUv + vec2(2., 0.) * px).rgb +
              texture2D(t, vUv + vec2(0., 2.) * px).rgb + texture2D(t, vUv + vec2(0., -2.) * px).rgb;
          c += 2. *
              (texture2D(t, vUv + vec2(-1., 1.) * px).rgb + texture2D(t, vUv + vec2(1., 1.) * px).rgb +
                  texture2D(t, vUv + vec2(1., -1.) * px).rgb + texture2D(t, vUv + vec2(-1., -1.) * px).rgb);
          gl_FragColor = vec4(c / 12. * k, 1.);
        }
      `,
      { t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } },
    );
    this.up.blending = THREE.AdditiveBlending;
    this.up.transparent = true;
    // Motion blur for the car alone: its pixels carry alpha 2, all others 1. dir is the car's step along the road as the
    // camera sees it, so near parts smear further than far ones.
    this.blur = newPass(
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D t;
        uniform vec4 dir;
        uniform float w, seed;
        void main() {
          vec4 b = texture2D(t, vUv);
          vec2 v = (dir.xy - (vUv * 2. - 1.) * dir.w) / w * .5;
          float l = length(v);
          if (l > .30) v *= .30 / l;
          vec3 c = vec3(0.), g = vec3(0.);
          float a = 0., n = 0.,
                j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + seed) * 43758.5453);
          for (int i = 0; i < 16; i++) {
            vec4 s = texture2D(t, clamp(vUv + v * ((float(i) + j) / 16. - .5), .001, .999));
            float k = clamp(s.a - 1., 0., 1.);
            c += min(s.rgb, vec3(24.)) * k;
            a += k;
            g += s.rgb * (1. - k);
            n += 1. - k;
          }
          float k = clamp(b.a - 1., 0., 1.);
          vec3 back = mix(b.rgb, n > .5 ? g / max(n, 1e-3) : b.rgb, k);
          gl_FragColor = vec4(c / 16. + back * (1. - a / 16.), 1.);
        }
      `,
      {
        t: { value: null },
        dir: { value: new THREE.Vector4() },
        w: { value: 1 },
        seed: { value: 0 },
      },
    );
    this.soft = newTarget();
    this.move = 0;
    this.out = newPass(
      /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D t, b;
        uniform float bloom, time, fade, vig, exposure;
        uniform vec2 res;
        vec3 film(vec3 x) {
          return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
        }
        void main() {
          vec3 c = texture2D(t, vUv).rgb + texture2D(b, vUv).rgb * bloom;
          c *= exposure;
          vec2 q = (vUv - .5) * vec2(min(res.x / res.y, 1.35), min(res.y / res.x, 1.35));
          c *= mix(1., smoothstep(1.05, .22, length(q)), vig);
          float l = dot(c, vec3(.2126, .7152, .0722));
          vec3 byLum = c * (film(vec3(l)).r / max(l, 1e-4)), byCh = film(c);
          c = mix(byCh, min(byLum, 1.), .35);
          c = mix(c, c * c * (3. - 2. * c), .18);
          c = mix(12.92 * c, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
          c += (fract(sin(dot(gl_FragCoord.xy + fract(time) * 61., vec2(12.9898, 78.233))) * 43758.5453) -
                   .5) *
              .012;
          gl_FragColor = vec4(c * fade, 1.);
        }
      `,
      {
        t: { value: null },
        b: { value: null },
        bloom: { value: 0.55 },
        time: { value: 0 },
        fade: { value: 1 },
        vig: { value: 0.8 },
        exposure: { value: 1.12 },
        res: { value: new THREE.Vector2(1, 1) },
      },
    );
  }

  // w, h: device pixels. samples: how finely edges are smoothed; slower devices get fewer.
  size(w, h, samples) {
    if (this.main.samples !== samples) {
      this.main.dispose();
      this.main.samples = samples;
    }
    this.main.setSize(w, h);
    this.out.uniforms.res.value.set(w, h);
    let mipWidth = w;
    let mipHeight = h;
    for (const m of this.mips) {
      mipWidth = Math.max(2, mipWidth >> 1);
      mipHeight = Math.max(2, mipHeight >> 1);
      m.setSize(mipWidth, mipHeight);
    }
  }

  // Runs one full-screen shader. target: where the result goes, null for the screen.
  pass(mat, target) {
    this.mesh.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  // step: how far the car moves while the shutter is open (meters along Z); at: its position
  streak(camera, step, at) {
    this.move = step;
    if (Math.abs(step) <= 0.004) return;
    const matrix = tempMatrix.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    ).elements;
    const uniforms = this.blur.uniforms;
    uniforms.dir.value.set(matrix[8] * step, matrix[9] * step, 0, matrix[11] * step);
    uniforms.w.value = Math.max(
      1.6,
      matrix[3] * at.x + matrix[7] * at.y + matrix[11] * at.z + matrix[15],
    );
  }

  // Scene, then motion blur, bloom and the final look.
  render(scene, camera) {
    const renderer = this.renderer;
    renderer.setRenderTarget(this.main);
    renderer.render(scene, camera);
    let image = this.main;
    if (Math.abs(this.move) > 0.004) {
      const s = this.soft;
      if (s.width !== image.width || s.height !== image.height) {
        s.setSize(image.width, image.height);
      }
      this.blur.uniforms.t.value = image.texture;
      this.blur.uniforms.seed.value = (sceneUniforms.uTime.value * 17) % 100;
      this.pass(this.blur, s);
      image = s;
    }
    if (this.bloomOn) {
      let src = image;
      this.mips.forEach((m, i) => {
        this.down.uniforms.t.value = src.texture;
        this.down.uniforms.px.value.set(1 / src.width, 1 / src.height);
        this.down.uniforms.first.value = i ? 0 : 1;
        this.pass(this.down, m);
        src = m;
      });
      renderer.autoClear = false;
      for (let i = this.mips.length - 1; i > 0; i--) {
        const s = this.mips[i];
        this.up.uniforms.t.value = s.texture;
        this.up.uniforms.px.value.set(1 / s.width, 1 / s.height);
        this.up.uniforms.k.value = 0.92;
        this.pass(this.up, this.mips[i - 1]);
      }
      renderer.autoClear = true;
    }
    this.out.uniforms.t.value = image.texture;
    this.out.uniforms.b.value = this.mips[0].texture;
    this.out.uniforms.time.value = sceneUniforms.uTime.value;
    this.pass(this.out, null);
  }
}

// Planar mirror of the scene in the ground plane (y = 0).
export class Mirror {
  constructor() {
    this.target = new THREE.WebGLRenderTarget(256, 256, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      samples: 4,
    });
    this.camera = new THREE.PerspectiveCamera();
    this.matrix = new THREE.Matrix4();
    this.on = true;
  }

  // hide: things that must not show up in the reflection, such as the floor itself.
  render(renderer, scene, camera, hide) {
    if (!this.on || camera.position.y < 0.02) return;
    // the same camera, turned upside down below the floor
    const mirrored = this.camera;
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    mirrored.position.set(camera.position.x, -camera.position.y, camera.position.z);
    mirrored.up.set(camera.up.x, -camera.up.y, camera.up.z);
    mirrored.lookAt(
      mirrored.position.x + forward.x,
      mirrored.position.y - forward.y,
      mirrored.position.z + forward.z,
    );
    mirrored.near = camera.near;
    mirrored.far = camera.far;
    mirrored.projectionMatrix.copy(camera.projectionMatrix);
    mirrored.projectionMatrix.elements[8] *= -1;
    mirrored.projectionMatrixInverse.copy(mirrored.projectionMatrix).invert();
    mirrored.updateMatrixWorld();
    // how a point on the floor finds its reflection in that picture
    this.matrix
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(mirrored.projectionMatrix)
      .multiply(mirrored.matrixWorldInverse);
    const wasVisible = hide.map(o => o.visible);
    hide.forEach(o => (o.visible = false));
    renderer.setRenderTarget(this.target);
    renderer.render(scene, mirrored);
    hide.forEach((o, i) => (o.visible = wasVisible[i]));
  }
}
