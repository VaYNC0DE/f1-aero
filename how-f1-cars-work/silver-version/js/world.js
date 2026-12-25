// Two places in one: a dark studio with a polished floor, and a floodlit night circuit that streams past the car.
import * as T from '../lib/three.js';
import { U, LIGHT_GLSL } from './stage.js';

const NOISE = /* glsl */`float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y); }
// Same noise, but repeating exactly every 468 m of track so the distance counter can wrap without a visible jump.
float n2p(vec2 p, float per){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); float a = mod(i.y, per), b = mod(i.y + 1., per); return mix(mix(h1(vec2(i.x, a)), h1(vec2(i.x + 1., a)), f.x), mix(h1(vec2(i.x, b)), h1(vec2(i.x + 1., b)), f.x), f.y); }`;
export const SKY = /* glsl */`
vec3 skyCol(vec3 d, float trk) {
  float y = max(d.y, 0.), h = exp(-y * 7.);
  vec3 a = mix(vec3(.0035, .0042, .0065), vec3(.012, .014, .021), h);
  vec3 b = mix(vec3(.0016, .0026, .0070), vec3(.030, .036, .060), exp(-y * 5.)) + vec3(.050, .032, .018) * exp(-y * 16.) * (.6 + .4 * sin(atan(d.x, d.z) * 3. + 1.));
  return mix(a, b, trk);
}`;

export class World {
  constructor(scene, mirror, aniso, brand) {
    this.g = new T.Group(); scene.add(this.g); const load = new T.TextureLoader();
    const V = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
    // ---- sky
    const uGlass = { value: 0 }; this.sky = new T.Mesh(new T.SphereGeometry(180, 32, 20), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: { ...U, uGlass }, vertexShader: V, fragmentShader: `varying vec3 vW; uniform float uTrack, uLights, uGlass;${SKY} void main(){ vec3 d = normalize(vW - cameraPosition); gl_FragColor = vec4(skyCol(d, uTrack) * mix(.25, 1., uLights) * mix(.10, 1., smoothstep(-.10, .0, d.y)) * mix(1., .35, uGlass), 1.); }` }));
    this.sky.renderOrder = -10; this.sky.frustumCulled = false; this.g.add(this.sky);
    // ---- asphalt grain, tiled every 2 m
    const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), im = x.createImageData(S, S); let sd = 7; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < S * S; i++) { const v = 118 + (R() - .5) * 46; im.data.set([v, v, v, 255], i * 4); } x.putImageData(im, 0, 0);
    for (let i = 0; i < 5200; i++) { const v = R() < .55 ? 40 + R() * 50 : 160 + R() * 80, r = .6 + R() * 1.9; x.fillStyle = `rgba(${v},${v},${v * .97},${.25 + R() * .45})`; const px = R() * S, py = R() * S; for (const ox of [0, -S, S]) for (const oy of [0, -S, S]) { x.beginPath(); x.ellipse(px + ox, py + oy, r, r * (.6 + R() * .5), R() * 3, 0, 7); x.fill(); } }
    const asph = new T.CanvasTexture(c); asph.wrapS = asph.wrapT = T.RepeatWrapping; asph.anisotropy = aniso; asph.colorSpace = T.NoColorSpace;
    const shadow = load.load(new URL('../assets/ground.png', import.meta.url).href); shadow.colorSpace = T.NoColorSpace; this.shadowTex = shadow;
    this.u = { ...U, tRef: { value: mirror.rt.texture }, uMir: { value: mirror.mat }, tShadow: { value: shadow }, tAsph: { value: asph }, uShadowK: { value: 1 }, uRefl: { value: 1 }, uMirror: { value: 1 }, uGlass, uShift: { value: new T.Vector2() } };
    this.ground = new T.Mesh(new T.PlaneGeometry(360, 360).rotateX(-Math.PI / 2), new T.ShaderMaterial({ uniforms: this.u, vertexShader: V, fragmentShader: /* glsl */`
      varying vec3 vW; uniform sampler2D tRef, tShadow, tAsph; uniform mat4 uMir; uniform float uShadowK, uRefl, uGlass, uMirror; ${LIGHT_GLSL} ${NOISE} ${SKY}
      float lampPool(float z) { float a = .5 + .5 * cos(6.2832 * (z + uDist) / 26.); return mix(.42 + .75 * a * a, .70, clamp(uSmear * .35, 0., .8)); }
      void main() {
        vec2 p = vW.xz; vec3 V = normalize(cameraPosition - vW); float d = distance(cameraPosition, vW), nv = max(V.y, 0.); vec3 R = vec3(-V.x, V.y, -V.z);
        vec2 b = max(abs(p) - vec2(1.55, 3.4), 0.); float inside = 1. - smoothstep(0., .55, length(b)); float sh = mix(1., texture2D(tShadow, vec2(p.y / 8. + .5, p.x / 4. + .5)).r, inside * uShadowK);
        float grain = 0., wear = 0.; vec3 alb = vec3(.030, .032, .037); float line = 0.; vec3 paint = vec3(0.);
        if (uTrack > .001) {
          float z = p.y + uDist; vec2 q = vec2(p.x, z) * .5; float sm = uSmear; float acc = 0.; for (int i = 0; i < 5; i++) acc += texture2D(tAsph, q + vec2(0., (float(i) - 2.) * sm * .22)).r; grain = acc / 5.; float fine = texture2D(tAsph, q * 3.7 + vec2(.3, .1)).r; grain = mix(grain, fine, .35 * (1. - smoothstep(0., .5, sm)));
          wear = n2p(vec2(p.x * .9, z * 21. / 468.), 21.) * .6 + n2p(vec2(p.x * 3.1, z * 51. / 468.), 51.) * .4; float rl = exp(-pow((abs(p.x) - .82) / .55, 2.)) * .5 + exp(-pow(p.x / 1.9, 4.)) * .28;
          vec3 asp = vec3(.052, .054, .059) * (.45 + 1.15 * grain) * (.80 + .4 * wear) * (1. - .42 * rl);
          float ax = abs(p.x), aa = fwidth(ax) + .004; line = smoothstep(aa, -aa, abs(ax - 5.95) - .075); paint = vec3(.62) * (.75 + .4 * grain);
          float str = n2p(vec2(p.x * 21., z * 33. / 468.), 33.) * .6 + n2p(vec2(p.x * 57., z * 75. / 468.), 75.) * .4; asp *= .80 + .42 * str; float seam = smoothstep(.02 + sm, 0., abs(mod(z, 13.) - 6.5)) / (1. + sm * 40.); asp *= 1. - .35 * seam;
          float kz = z / 1.625, tri = abs(fract(kz) - .5) * 4. - 1., w = max(fwidth(kz) * 2., .02 + sm * 1.3); float red = smoothstep(-w, w, tri); red = mix(red, .5, clamp(sm * .8, 0., 1.)); vec3 kerb = mix(vec3(.60, .60, .61), vec3(.50, .012, .018), red) * (.7 + .4 * grain);
          float k = smoothstep(-aa, aa, ax - 6.03) * smoothstep(aa, -aa, ax - 6.95); vec3 off = mix(vec3(.015, .019, .021), vec3(.032, .034, .040), smoothstep(7.4, 7.5, ax)) * (.6 + .8 * grain);
          asp = mix(asp, off, smoothstep(-aa, aa, ax - 6.95)); asp = mix(asp, kerb, k); asp = mix(asp, paint, line); alb = mix(alb, asp, uTrack);
        }
        float pool = mix(exp(-dot(p * vec2(.30, .17), p * vec2(.30, .17))) * 1.25 + .05, lampPool(p.y) * 1.5 * (.6 + .4 * exp(-p.x * p.x * .01)), uTrack);
        vec3 c = alb * pool * mix(sh, .25 + .75 * sh, uTrack * .15) * uLights;
        // mirror image: crisp near contact in the studio, a faint sheen on the tarmac
        vec4 m = uMir * vec4(vW, 1.); vec2 r = m.xy / m.w; float rough = mix(.10, .62, uTrack); vec2 j = (vec2(h1(gl_FragCoord.xy), h1(gl_FragCoord.yx + 7.)) - .5);
        float spread = mix(.0035, .020, uTrack); float lod = mix(.6, 3.2, uTrack); vec4 rf = vec4(0.); for (int i = 0; i < 6; i++) { float a = float(i) * 1.047 + j.x * 3.; rf += textureLod(tRef, r + vec2(cos(a), sin(a) * 1.8) * spread * (.35 + .65 * fract(float(i) * .618 + j.y)), lod); } rf /= 6.;
        float F = mix(.10 + .90 * pow(1. - nv, 4.2), .035 + .50 * pow(1. - nv, 5.5), uTrack) * uRefl; vec3 env = skyCol(R, uTrack) * uLights + stageGlow(vW, R, mix(.34, .62, uTrack)) * mix(.55, .22 * (.4 + .8 * grain), uTrack);
        rf *= uMirror; c += F * (rf.rgb + env * (1. - rf.a) * mix(1., sh, .85));
        float fog = 1. - exp(-pow(d * mix(.052, .0105, uTrack), mix(2.4, 1.5, uTrack))); c = mix(c, skyCol(normalize(vec3(-V.x, .0, -V.z)), uTrack) * mix(.25, 1., uLights), fog);
        gl_FragColor = vec4(c, 1. - uGlass);
      }` })); this.ground.renderOrder = -5; this.g.add(this.ground);
    // ---- the road seen from underneath: a sheet of glass with a moving metre grid
    this.glass = new T.Mesh(new T.PlaneGeometry(40, 60).rotateX(Math.PI / 2), new T.ShaderMaterial({ uniforms: this.u, transparent: true, depthWrite: false, side: T.DoubleSide, vertexShader: V, fragmentShader: /* glsl */`varying vec3 vW; uniform float uDist, uGlass, uSmear;
      void main(){ vec2 p = vec2(vW.x, vW.z + uDist); vec2 g = abs(fract(p * vec2(1., .5) + .5) - .5) / fwidth(p * vec2(1., .5)); float lx = 1. - smoothstep(.6, 1.5, g.x), lz = (1. - smoothstep(.6, 1.5, g.y)) / (1. + uSmear * 5.); float f = exp(-dot(vW.xz, vW.xz) * .05); gl_FragColor = vec4(vec3(.34, .48, .85), (max(lx * .16, lz * .26) + .008) * f * uGlass); }` }));
    this.glass.visible = false; this.setGlass = a => { this.u.uGlass.value = a; const t = a > .002, m = this.ground.material; if (m.transparent !== t) { m.transparent = t; m.depthWrite = !t; m.needsUpdate = true; } this.ground.visible = a < .995; this.glass.visible = t; }; this.glass.renderOrder = 20; this.g.add(this.glass);
    this.track = new T.Group(); this.track.visible = false; this.g.add(this.track); this.scenery(aniso, brand);
  }

  scenery(aniso, brand) {
    const tr = this.track, u = this.u, fogG = /* glsl */`vec3 haze(vec3 c, vec3 w){ float d = distance(w, cameraPosition); return mix(c, skyCol(normalize(w - cameraPosition), 1.), 1. - exp(-pow(d * .0105, 1.5))) * uTrack * mix(.25, 1., uLights); }`;
    const sm = (o) => new T.ShaderMaterial({ uniforms: { ...u, ...(o.u || {}) }, side: T.DoubleSide, transparent: !!o.t, depthWrite: !o.t, blending: o.add ? T.AdditiveBlending : T.NormalBlending, vertexShader: o.v || 'varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: `varying vec3 vW; varying vec2 vUv; uniform float uTrack, uLights, uDist, uSmear; ${NOISE}${SKY}${fogG}${o.f}` });
    // trackside boards: the formulas behind the demos
    const W = 4096, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), N = 8, pal = [['#101418', '#f3f5f8'], ['#1fdccb', '#0b0f12'], ['#8f979e', '#0b0f12'], ['#dfe4e8', '#101418']], txt = ['BERNOULLI', 'F = ma', 'VENTURI', 'NEWTON', 'E = ½mv²', 'KELVIN', 'HOOKE', 'JOULE'];
    for (let i = 0; i < N; i++) { const [b, f] = pal[[0, 1, 0, 0, 2, 0, 3, 0][i]], w = W / N; g.fillStyle = b; g.fillRect(i * w, 0, w, H); brand.set(g, 800, 78); g.fillStyle = f; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt[i], i * w + w / 2, H * .54); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(i * w - 2, 0, 4, H); }
    const ads = new T.CanvasTexture(c); ads.wrapS = T.RepeatWrapping; ads.colorSpace = T.SRGBColorSpace; ads.anisotropy = aniso;
    for (const s of [-1, 1]) {
      const wall = new T.Mesh(new T.PlaneGeometry(320, 1.05), sm({ u: { tA: { value: ads }, uS: { value: s } }, f: /* glsl */`uniform sampler2D tA; uniform float uS; void main(){ float z = (vW.z + uDist) / 52. * uS; vec3 a = vec3(0.); for (int i = 0; i < 9; i++) a += texture2D(tA, vec2(z + (float(i) - 4.) / 9. * uSmear * .030, vUv.y)).rgb; a /= 9.; float p = .10 + .26 * pow(.5 + .5 * cos(6.2832 * (vW.z + uDist) / 26.), 2.); p = mix(p, .20, clamp(uSmear * .35, 0., .85)); float cap = smoothstep(.93, .95, vUv.y); gl_FragColor = vec4(haze(mix(a * p * .62 * (.55 + .45 * vUv.y), vec3(.075), cap), vW), 1.); }` }));
      wall.rotation.y = -s * Math.PI / 2; wall.position.set(s * 9.2, .525, 0); tr.add(wall);
      const fence = new T.Mesh(new T.PlaneGeometry(320, 3.0), sm({ t: 1, f: /* glsl */`void main(){ float z = vW.z + uDist, w = .045, e = uSmear * .5 + fwidth(z) * .7; float post = smoothstep(w + e, max(w - e, 0.), abs(mod(z, 3.25) - 1.625)) * w / (w + e * .8) * 1.4; float rail = smoothstep(.035, .02, abs(fract(vUv.y * 3.) - .5) * .33); vec2 q = vec2(z, vW.y) * 11.; vec2 a = abs(fract(q) - .5) / max(fwidth(q), .001); float net = max(1. - smoothstep(.2, 1.2, .5 / max(fwidth(q.x), .02) - a.x), 0.) * 0. + .075; gl_FragColor = vec4(haze(vec3(.055, .060, .072), vW), clamp(max(post * .9, rail * .35) + net, 0., 1.)); }` }));
      fence.rotation.y = -s * Math.PI / 2; fence.position.set(s * 9.45, 2.5, 0); fence.renderOrder = 1; tr.add(fence);
    }
    // looping objects: their z position is wrapped in the vertex shader
    const loop = (geo, items, L, o) => { const m = new T.InstancedMesh(geo, sm({ ...o, v: /* glsl */`attribute float aE; varying vec3 vW; varying vec2 vUv; varying float vE; uniform float uDist, uSmear; void main(){ vUv = uv; vE = aE; vec4 w = instanceMatrix * vec4(position, 1.); float z0 = instanceMatrix[3].z, zc = mod(z0 - uDist + ${(L / 2).toFixed(1)}, ${L.toFixed(1)}) - ${(L / 2).toFixed(1)}; w.z += zc - z0; w.z += sign(w.z - zc) * uSmear * ${(o.sm ?? .5).toFixed(2)}; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`, f: 'varying float vE; ' + o.f }), items.length); const M = new T.Matrix4(); items.forEach((p, i) => m.setMatrixAt(i, M.makeTranslation(p[0], p[1], p[2]))); m.frustumCulled = false; tr.add(m); return m; };
    const tag = (geo, e) => { geo.setAttribute('aE', new T.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(e), 1)); return geo; };
    const join = gs => { const o = new T.BufferGeometry(), P = [], uv = [], E = [], I = []; let b = 0; for (const q of gs) { P.push(...q.attributes.position.array); uv.push(...q.attributes.uv.array); E.push(...q.attributes.aE.array); I.push(...[...q.index.array].map(i => i + b)); b += q.attributes.position.count; } o.setAttribute('position', new T.Float32BufferAttribute(P, 3)); o.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); o.setAttribute('aE', new T.Float32BufferAttribute(E, 1)); o.setIndex(I); return o; };
    const L = 26 * 9, lit = 'void main(){ vec3 c = vE > .5 ? vec3(15., 14.2, 12.6) / (1. + uSmear * .55) : vec3(.022, .024, .030); gl_FragColor = vec4(vE > .5 ? c * uTrack * uLights : haze(c, vW), 1.); }';
    for (const s of [-1, 1]) loop(join([tag(new T.BoxGeometry(.16, 11.2, .16).translate(s * 10.4, 5.6, 0), 0), tag(new T.BoxGeometry(5.2, .12, .12).translate(s * 7.9, 10.55, 0), 0), tag(new T.BoxGeometry(3.4, .22, .95).translate(s * 7.2, 10.35, 0), 0), tag(new T.BoxGeometry(3.2, .03, .80).translate(s * 7.2, 10.22, 0), 1)]), Array.from({ length: 9 }, (_, i) => [0, 0, i * 26]), L, { f: lit, sm: .45 });
    // a bridge over the track now and then
    loop(join([tag(new T.BoxGeometry(23, 1.35, 1.5).translate(0, 7.2, 0), 0), tag(new T.BoxGeometry(.5, 7, 1.2).translate(-11, 3.5, 0), 0), tag(new T.BoxGeometry(.5, 7, 1.2).translate(11, 3.5, 0), 0), tag(new T.BoxGeometry(20, .06, .10).translate(0, 6.50, .55), 2)]), [[0, 0, 13]], 26 * 18, { f: 'void main(){ vec3 c = vE > 1.5 ? vec3(.25, 3.0, 2.6) : vec3(.020, .026, .055); gl_FragColor = vec4(haze(c, vW), 1.); }', sm: .4 });
    // grandstand on one side: rows of spectators under a lit roof
    const st = new T.Mesh(new T.PlaneGeometry(420, 19), sm({ f: /* glsl */`void main(){ float z = mod(vW.z + uDist, 468.), blk = step(fract(z / 78.), .74); if (blk < .5) discard; float row = vUv.y * 24.; vec2 g = vec2(z * 889. / 468. + .5 * mod(floor(row), 2.), row), id = floor(g), f = fract(g) - .5; f += (vec2(h1(id + 1.7), h1(id + 9.1)) - .5) * .30; float h = h1(id), on = step(.16, h1(id + 4.));
      vec3 cloth = h < .30 ? vec3(.030, .050, .16) : h < .45 ? vec3(.20, .016, .022) : h < .55 ? vec3(.22, .13, .012) : vec3(.075, .080, .095) * (.4 + 1.6 * h1(id + 6.)); float body = smoothstep(.40, .16, length((f + vec2(0., .16)) * vec2(1.15, 1.25))), head = smoothstep(.17, .06, length(f - vec2(0., .24))); vec3 p = cloth * body + vec3(.16, .115, .090) * (.5 + .7 * h1(id + 8.)) * head;
      float bl = clamp(uSmear * .6 + fwidth(z) * 1.1, 0., 1.); vec3 c = mix(p * on, vec3(.050, .036, .046) * (.8 + .4 * n2(vec2(z * .35, row))), bl) * (.35 + .65 * vUv.y); float dotm = head; float fl = step(.9992, h1(id + floor(uDist * .5))) * 9.; c += fl * dotm * (1. - bl); gl_FragColor = vec4(haze(c, vW), 1.); }` }));
    st.rotation.set(0, Math.PI / 2, 0); st.geometry.rotateX(-.92); st.position.set(-21, 8.2, 0); tr.add(st);
    const roof = new T.Mesh(new T.PlaneGeometry(420, 11), sm({ f: 'void main(){ float z = vW.z + uDist; if (fract(z / 78.) > .74) discard; float s = smoothstep(.06, .0, abs(vUv.y - .12)); gl_FragColor = vec4(haze(vec3(.014, .017, .026) + s * vec3(1.5, 1.6, 1.8), vW), 1.); }' })); roof.rotation.y = Math.PI / 2; roof.geometry.rotateX(-1.42); roof.position.set(-23, 16.5, 0); tr.add(roof);
    // city beyond the other side, moving slower than the track
    const city = new T.Mesh(new T.PlaneGeometry(520, 46), sm({ f: /* glsl */`uniform float uFar; void main(){ float z = mod(vW.z + uFar, 1800.); float id = floor(z / 9.), h = .16 + .62 * h1(vec2(id, 3.)) * h1(vec2(id, 9.)) + .10 * h1(vec2(floor(z / 3.), 1.)); if (vUv.y > h) discard; vec2 q = vec2(z * .9, vUv.y * 40.); float on = step(.70, h1(floor(q))) * step(abs(fract(q.x) - .5), .30) * step(abs(fract(q.y) - .5), .28); float fw = clamp(fwidth(q.x) * 1.4, 0., 1.); vec3 lamp = mix(vec3(1., .62, .28), vec3(.6, .75, 1.), step(.6, h1(floor(q) + 5.))); vec3 c = vec3(.006, .008, .014) + lamp * mix(on, .06, fw) * .34; gl_FragColor = vec4(haze(c, vW) * .9, 1.); }` })); city.rotation.y = -Math.PI / 2; city.position.set(74, 23, 0); tr.add(city);
  }
}

// Image-based light for both places, prefiltered once.
export function makeEnvs(renderer) {
  const pm = new T.PMREMGenerator(renderer), box = (s, x, y, z, w, h, d, c, i) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i) })); m.position.set(x, y, z); s.add(m); };
  const a = new T.Scene(); a.background = new T.Color(.010, .011, .015); box(a, 0, 7, 0, 5, .1, 13, '#ffffff', 1.5); box(a, 0, 6.8, 9, 9, .1, 1.2, '#dfe8ff', 1.6); box(a, -9.5, 2.6, 0, .1, 1.5, 15, '#e6ecff', 1.1); box(a, 9.5, 2.6, 0, .1, 1.5, 15, '#fff4e4', 1.1); box(a, 0, 2.6, -11, 13, 2.6, .1, '#cfdcff', 1.25); box(a, 0, 1.6, 12, 14, 1.2, .1, '#ffffff', .45); box(a, 0, -4, 0, 40, .1, 40, '#1a1d26', .5);
  const b = new T.Scene(); b.background = new T.Color(.006, .009, .020); for (const s of [-1, 1]) for (let i = -3; i <= 3; i++) box(b, s * 7.2, 9, i * 9, 3.0, .2, 3.4, '#fff3dd', 4.2); box(b, -24, 7, 0, .1, 7, 70, '#5a4a52', .32); box(b, -22, 14, 0, .1, .4, 70, '#dfe8ff', 1.6); box(b, 40, 6, 0, .1, 8, 90, '#2a3048', .30); box(b, 9, .4, 0, .1, 1, 70, '#6a5a50', .5); box(b, -9, .4, 0, .1, 1, 70, '#6a5a50', .5); box(b, 0, -2.0, 0, 60, .1, 90, '#1b1c20', .9);
  const o = { studio: pm.fromScene(a, .008, .1, 200).texture, track: pm.fromScene(b, .012, .1, 200).texture }; pm.dispose(); return o;
}
