// Renderer, post-processing, floor mirror and the lighting rig shared by every material.
import * as T from '../lib/three.js';

export const U = {
  uTime: { value: 0 }, uDist: { value: 0 }, uTrack: { value: 0 }, uLights: { value: 1 }, uSmear: { value: 0 }, uFar: { value: 0 },
};

// Real light panels, evaluated analytically in the reflection of every glossy surface.
// Studio: one long softbox overhead and a slim strip each side. Track: lamp heads sweeping past.
export const LIGHT_GLSL = /* glsl */`
uniform float uTrack, uLights, uDist, uSmear;
float panel(vec2 q, vec2 h, vec2 e) { vec2 m = 1. - smoothstep(-e, e, abs(q) - h); return m.x * m.y; }
vec3 stageGlow(vec3 P, vec3 R, float rough) {
  vec3 L = vec3(0.); float s = 1. - uTrack, a = .03 + rough * rough * 1.5;
  if (R.y > .015) {
    float t = (4.4 - P.y) / R.y; vec2 q = P.xz + R.xz * t; float e = min(a * t, 6.);
    if (s > .001) L += s * (panel(q - vec2(0., .1), vec2(.62, 3.5), vec2(e)) * vec3(3.4, 3.35, 3.3) + panel(vec2(abs(q.x) - 2.7, q.y), vec2(.14, 3.9), vec2(e)) * vec3(2.1, 2.2, 2.4));
    if (uTrack > .001) {
      t = (10. - P.y) / R.y; q = P.xz + R.xz * t; e = min(a * t, 9.); q.y = mod(q.y + uDist + 13., 26.) - 13.;
      L += uTrack * panel(vec2(abs(q.x) - 7.2, q.y), vec2(1.7, .45), vec2(e, e + uSmear)) * vec3(11., 10.4, 9.4) / (1. + uSmear * .6);
    }
  }
  if (uTrack > .001) {                                                       // trackside boards streaming past in the bodywork
    float bs = sign(R.x), bt = (9.2 - P.x * bs) / max(abs(R.x), 1e-3), by = P.y + R.y * bt, bz = P.z + R.z * bt + uDist, be = min(a * bt, 3.) + .04; float m = smoothstep(-be, be, by) * smoothstep(1.05 + be, 1.05 - be, by); float k = floor(mod(bz / 6.5, 8.));
    vec3 bc = k < 1. ? vec3(.06, .07, .08) : k < 2. ? vec3(.02, .60, .52) : k < 4. ? vec3(.06, .07, .08) : k < 5. ? vec3(.32, .34, .36) : k < 6. ? vec3(.06, .07, .08) : k < 7. ? vec3(.75) : vec3(.06, .07, .08);
    L += uTrack * m * mix(bc, vec3(.24, .16, .22), clamp(uSmear * .45 + be * .25, 0., .92)) * .62;
  }
  float sx = sign(R.x), t = (5.6 - P.x * sx) / max(abs(R.x), 1e-3); vec2 q = P.yz + R.yz * t; float e = min(a * t, 4.);
  if (s > .001) L += s * (panel(q - vec2(1.95, 0.), vec2(.17, 4.8), vec2(e)) * vec3(2.6, 2.65, 2.8) + panel(q - vec2(.62, .3), vec2(.07, 4.0), vec2(e * .6)) * vec3(1.25, 1.35, 1.6));
  return L * uLights;
}`;

export function makeRenderer(canvas) {
  const r = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
  r.outputColorSpace = T.LinearSRGBColorSpace; r.toneMapping = T.NoToneMapping; r.autoClear = true;
  r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.shadowMap.autoUpdate = false; r.info.autoReset = false;
  return r;
}

const quad = () => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); return g; };
const VS = 'varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';

export class Post {
  constructor(renderer) {
    this.r = renderer; this.scene = new T.Scene(); this.cam = new T.Camera(); this.mesh = new T.Mesh(quad()); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
    const rt = (o = {}) => new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false, ...o });
    this.main = rt({ depthBuffer: true, samples: 4 }); this.mips = Array.from({ length: 6 }, () => rt()); this.bloomOn = true;
    const m = (fs, u) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false });
    this.down = m(/* glsl */`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;
      vec3 f(vec2 o){ vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(40.)); if (first > .5) { float b = max(c.r, max(c.g, c.b)); c *= smoothstep(1.3, 3.4, b); c /= 1. + b * .06; } return c; }
      void main(){ vec3 a = f(vec2(0.)) * 4.; a += f(vec2(-1., -1.)) + f(vec2(1., -1.)) + f(vec2(-1., 1.)) + f(vec2(1., 1.)); gl_FragColor = vec4(a / 8., 1.); }`, { t: { value: null }, px: { value: new T.Vector2() }, first: { value: 0 } });
    this.up = m(/* glsl */`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float k;
      void main(){ vec3 c = texture2D(t, vUv + vec2(-2., 0.) * px).rgb + texture2D(t, vUv + vec2(2., 0.) * px).rgb + texture2D(t, vUv + vec2(0., 2.) * px).rgb + texture2D(t, vUv + vec2(0., -2.) * px).rgb;
        c += 2. * (texture2D(t, vUv + vec2(-1., 1.) * px).rgb + texture2D(t, vUv + vec2(1., 1.) * px).rgb + texture2D(t, vUv + vec2(1., -1.) * px).rgb + texture2D(t, vUv + vec2(-1., -1.) * px).rgb); gl_FragColor = vec4(c / 12. * k, 1.); }`, { t: { value: null }, px: { value: new T.Vector2() }, k: { value: 1 } });
    this.up.blending = T.AdditiveBlending; this.up.transparent = true;
    this.out = m(/* glsl */`varying vec2 vUv; uniform sampler2D t, b; uniform float bloom, time, fade, vig, exposure; uniform vec2 res;
      vec3 film(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
      void main(){
        vec3 c = texture2D(t, vUv).rgb + texture2D(b, vUv).rgb * bloom; c *= exposure;
        vec2 q = (vUv - .5) * vec2(min(res.x / res.y, 1.35), min(res.y / res.x, 1.35)); c *= mix(1., smoothstep(1.05, .22, length(q)), vig);
        float l = dot(c, vec3(.2126, .7152, .0722)); vec3 byLum = c * (film(vec3(l)).r / max(l, 1e-4)), byCh = film(c); c = mix(byCh, min(byLum, 1.), .35);
        c = mix(c, c * c * (3. - 2. * c), .18); c = mix(12.92 * c, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
        c += (fract(sin(dot(gl_FragCoord.xy + fract(time) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .012; gl_FragColor = vec4(c * fade, 1.); }`,
      { t: { value: null }, b: { value: null }, bloom: { value: .55 }, time: { value: 0 }, fade: { value: 1 }, vig: { value: .8 }, exposure: { value: 1.12 }, res: { value: new T.Vector2(1, 1) } });
  }
  size(w, h, samples) {
    if (this.main.samples !== samples) { this.main.dispose(); this.main.samples = samples; }
    this.main.setSize(w, h); this.out.uniforms.res.value.set(w, h); let a = w, b = h; for (const m of this.mips) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); m.setSize(a, b); }
  }
  pass(mat, target) { this.mesh.material = mat; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  render(scene, camera) {
    const r = this.r; r.setRenderTarget(this.main); r.render(scene, camera);
    if (this.bloomOn) {
      let src = this.main; this.mips.forEach((m, i) => { this.down.uniforms.t.value = src.texture; this.down.uniforms.px.value.set(1 / src.width, 1 / src.height); this.down.uniforms.first.value = i ? 0 : 1; this.pass(this.down, m); src = m; });
      r.autoClear = false; for (let i = this.mips.length - 1; i > 0; i--) { const s = this.mips[i]; this.up.uniforms.t.value = s.texture; this.up.uniforms.px.value.set(1 / s.width, 1 / s.height); this.up.uniforms.k.value = .92; this.pass(this.up, this.mips[i - 1]); } r.autoClear = true;
    }
    this.out.uniforms.t.value = this.main.texture; this.out.uniforms.b.value = this.mips[0].texture; this.out.uniforms.time.value = U.uTime.value; this.pass(this.out, null);
  }
}

// Planar mirror of the scene in the ground plane (y = 0).
export class Mirror {
  constructor() { this.rt = new T.WebGLRenderTarget(256, 256, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, samples: 4 }); this.cam = new T.PerspectiveCamera(); this.mat = new T.Matrix4(); this.on = true; }
  render(renderer, scene, camera, hide) {
    if (!this.on || camera.position.y < .02) return; const c = this.cam, f = new T.Vector3(); camera.getWorldDirection(f);
    c.position.set(camera.position.x, -camera.position.y, camera.position.z); c.up.set(0, -1, 0).applyAxisAngle(f, 0); c.up.set(camera.up.x, -camera.up.y, camera.up.z); c.lookAt(c.position.x + f.x, c.position.y - f.y, c.position.z + f.z);
    c.near = camera.near; c.far = camera.far; c.projectionMatrix.copy(camera.projectionMatrix); c.projectionMatrix.elements[8] *= -1; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c.updateMatrixWorld();
    this.mat.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const v = hide.map(o => o.visible); hide.forEach(o => o.visible = false); renderer.setRenderTarget(this.rt); renderer.render(scene, c); hide.forEach((o, i) => o.visible = v[i]);
  }
}
