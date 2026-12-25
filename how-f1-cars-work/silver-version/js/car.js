// The car: loads the model, paints it, and rigs the parts that move.
import * as T from '../lib/three.js';
import { U, LIGHT_GLSL } from './stage.js';

const C = h => new T.Color(h);
export const COL = { dark: '#0b0d10', red: '#d4101c', accent: '#1fdccb', white: '#f3f5f8' };

// Shared dials that the demos turn.
export const X = {
  uShell: { value: 0 },            // 0 solid, 1 sidepods and engine cover turned to glass
  uNoseX: { value: 0 },            // same for the nose, to show the suspension
  uPress: { value: 0 }, uPressF: { value: 1 }, uPressR: { value: 1 },   // pressure paint on the wings
  uFloorP: { value: 0 }, uRide: { value: .045 }, uFloorLoad: { value: 1 },
  uSpin: { value: 0 },             // 0 sharp wheel graphics, 1 blurred by rotation
  uDiscT: { value: 380 }, uLamp: { value: .4 }, uCoolT: { value: 0 },
  uHit: { value: new T.Vector4(0, 0, 0, 0) }, uStress: { value: 0 },
};

const LIVERY = /* glsl */`
const vec3 SIL = vec3(.455, .515, .580), BLK = vec3(.0075, .0085, .0100), TUR = vec3(.004, .56, .47);
float edge(float d) { float w = fwidth(d) * .75 + 1e-5; return smoothstep(-w, w, d); }
float band(float s, float a, float b) { return edge(s - a) * edge(b - s); }
vec3 livery(vec3 p) {
  vec3 c = SIL; float x = abs(p.x);
  // nose: arrow bands pointing down the road
  float n = p.z + 1.05 * x - .55 * (p.y - .30);
  if (p.z > 1.9) { c = mix(c, BLK, edge(n - 2.715)); c = mix(c, TUR, band(n, 2.655, 2.705)); c = mix(c, BLK, band(n, 2.615, 2.630)); }
  // tail: slashes swept back over the cooling ramp, engine cover and fin
  float s = p.z + .72 * (p.y - .60);
  float low = p.y - (.578 + (p.z + .305) * .149);                          // black lower flank under a turquoise hairline
  if (x > .374 && p.z < .42 && s > -.905) { c = mix(c, TUR, edge(.012 - low)); c = mix(c, BLK, edge(-low)); }
  if (p.z < .2) { c = mix(c, TUR, band(s, -.905, -.880)); c = mix(c, BLK, edge(-.940 - s)); c = mix(c, TUR, band(s, -1.455, -1.335)); }
  // intake lips
  float lip = .372 + clamp(.665 - p.y, -.02, .22) * .72; if (x > .374 && p.y > .44 && p.y < .70 && p.z > .28) c = mix(c, TUR, edge(p.z - lip + .013));
  if (p.y > .80 && p.z > -.25) c = mix(c, TUR, edge(p.z + .108 + (1. - p.y) * .10));
  return c;
}`;

// Silver areas carry metal flake; black and turquoise stay solid paint.
const METAL = 'float flake = smoothstep(.12, .30, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))); metalnessFactor = mix(metalnessFactor, .55, flake); roughnessFactor = mix(roughnessFactor, .36, flake);';

const WEAVE = /* glsl */`
// 2x2 twill: 3.4 mm tows, seen only up close and faded out before it can shimmer.
vec3 weave(vec3 p, vec3 n) {
  vec3 a = abs(n); vec2 q = (a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy) / .0034;
  float f = max(fwidth(q.x), fwidth(q.y)), k = 1. - smoothstep(.22, .75, f); vec2 c = floor(q), r = fract(q) - .5; float over = step(mod(c.x + c.y, 4.), 1.5);
  return vec3(over, mix(r.x, r.y, over) * k, k);
}`;

// Extends a three.js material with baked occlusion, the light panels and per-material extras.
function skin(mat, o = {}) {
  mat.vertexColors = true; mat.userData.o = o;
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, U, X, o.uniforms || {});
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj, vWrl;').replace('#include <project_vertex>', '#include <project_vertex>\nvObj = position; vWrl = (modelMatrix * vec4(transformed, 1.)).xyz;');
    let f = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj, vWrl;\n' + LIGHT_GLSL + (o.pars || '') + (o.weave ? WEAVE : ''));
    f = f.replace('#include <color_fragment>', `vec3 oN = normalize(cross(dFdx(vObj), dFdy(vObj)));\n${o.weave ? 'vec3 wv = weave(vObj, oN); diffuseColor.rgb *= mix(1., mix(.62, 1.5, wv.x), wv.z);' : ''}\n${o.color || ''}`);
    f = f.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.weave ? 'roughnessFactor = mix(roughnessFactor, mix(.52, .30, wv.x), wv.z * .8);' : ''}\n${o.surf || ''}`);
    f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${o.weave ? 'normal = normalize(normal + (dFdx(vViewPosition) * wv.y + dFdy(vViewPosition) * wv.y) / (length(dFdx(vViewPosition)) + length(dFdy(vViewPosition)) + 1e-6) * .35);' : ''}${o.normal || ''}`);
    f = f.replace('#include <emissivemap_fragment>', o.emit || '');
    f = f.replace('#include <aomap_fragment>', /* glsl */`
      float occ = vColor.r; ${o.ground ? 'occ *= mix(.35, 1., smoothstep(0., .30, vWrl.y));' : ''}
      vec3 gN = inverseTransformDirection(normal, viewMatrix), gV = inverseTransformDirection(geometryViewDir, viewMatrix), gR = reflect(-gV, gN); float nv = saturate(dot(normal, geometryViewDir));
      float so = computeSpecularOcclusion(nv, occ, material.roughness), fr = pow(1. - nv, 5.);
      reflectedLight.indirectSpecular += stageGlow(vWrl, gR, material.roughness) * (material.specularColor + (vec3(1.) - material.specularColor) * fr * (1. - material.roughness) * .8) * ${(o.glow ?? 1).toFixed(2)};
      reflectedLight.indirectDiffuse *= occ; reflectedLight.indirectSpecular *= so; reflectedLight.directDiffuse *= mix(.35, 1., occ); reflectedLight.directSpecular *= mix(.2, 1., occ);
      #ifdef USE_CLEARCOAT
        vec3 cN = inverseTransformDirection(geometryClearcoatNormal, viewMatrix); float cv = saturate(dot(geometryClearcoatNormal, geometryViewDir));
        clearcoatSpecularIndirect += stageGlow(vWrl, reflect(-gV, cN), material.clearcoatRoughness) * (.04 + .96 * pow(1. - cv, 5.)); clearcoatSpecularIndirect *= computeSpecularOcclusion(cv, occ, material.clearcoatRoughness);
      #endif`);
    if (o.end) f = f.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${o.end}`);
    s.fragmentShader = f; mat.userData.shader = s;
  };
  mat.customProgramCacheKey = () => o.key || mat.name; return mat;
}
const std = (name, color, rough, metal = 0, o = {}) => { const m = new T.MeshStandardMaterial({ color: C(color), roughness: rough, metalness: metal }); m.name = name; return skin(m, { key: name, ...o }); };
const coat = (name, color, rough, o = {}, cr = .07) => { const m = new T.MeshPhysicalMaterial({ color: C(color), roughness: rough, metalness: o.metal || 0, clearcoat: 1, clearcoatRoughness: cr }); m.name = name; return skin(m, { key: name, ...o }); };

// Pressure paint: warm where air pushes, blue where it pulls.
const PRESS = /* glsl */`uniform float uPress, uPressF, uPressR; uniform float uFloorP, uRide, uFloorLoad;
vec3 cpRamp(float v) { vec3 lo = vec3(.02, .22, 1.), hi = vec3(1., .10, .02); return v < 0. ? lo * min(-v, 1.4) : hi * min(v, 1.2); }`;
const wingPress = (load, z0, z1) => `if (uPress > .001) { vec3 pn = inverseTransformDirection(normal, viewMatrix); float ch = clamp((vObj.z - ${z1.toFixed(3)}) / ${(z0 - z1).toFixed(3)}, 0., 1.); float cp = pn.y > 0. ? pn.y * .75 : pn.y * (1.05 + .5 * ch); totalEmissiveRadiance += cpRamp(cp * ${load}) * uPress * .55; }`;

// Glass shell for the cutaways.
const SHELL = /* glsl */`uniform float uShell, uNoseX;
float shellMask(vec3 p) { float a = uShell * smoothstep(.62, .40, p.z) * smoothstep(-2.3, -1.9, p.z), b = uNoseX * smoothstep(1.02, 1.22, p.z) * smoothstep(2.32, 2.16, p.z); return max(a, b); }`;
const shellEnd = `{ float m = shellMask(vObj); if (m > .001) { float e = pow(1. - nv, 2.2); gl_FragColor.a *= mix(1., clamp(.045 + e * .55, 0., 1.), m); gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * .8 + vec3(.20, .34, .60) * e * .7, m); } }`;

export function makeMaterials(tex) {
  const M = {}; const add = m => { M[m.name] = m; return m; };
  add(coat('paint', '#ffffff', .46, { pars: LIVERY + SHELL, color: 'float inn = vColor.g; diffuseColor.rgb = mix(livery(vObj), vec3(.006), inn);', surf: METAL + 'roughnessFactor = mix(roughnessFactor, .8, inn);', end: 'gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * .35, inn);' + shellEnd }, .09));
  add(coat('paint2', '#ffffff', .46, { pars: LIVERY + PRESS, color: 'float ax = abs(vObj.x); diffuseColor.rgb = BLK; diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(ax, .868, .880)); diffuseColor.rgb = mix(diffuseColor.rgb, SIL, edge(ax - .892));', surf: METAL, emit: wingPress('uPressF', 2.94, 2.60) }, .09));
  add(coat('endplate', '#ffffff', .46, { pars: LIVERY + PRESS, color: 'float s = vObj.z + 1.1 * (vObj.y - .2); diffuseColor.rgb = BLK; diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(s, 2.470, 2.490));' }, .09));
  add(coat('flap', '#ffffff', .46, { pars: LIVERY + PRESS, color: 'diffuseColor.rgb = mix(SIL, TUR, edge(abs(vObj.x) - .892)); diffuseColor.rgb = mix(diffuseColor.rgb, BLK, band(abs(vObj.x), .868, .880));', surf: METAL, emit: wingPress('uPressF', 2.45, 2.25) }, .09));
  add(coat('rwend', '#ffffff', .46, { pars: LIVERY, color: 'float s = vObj.z + .72 * (vObj.y - .60); diffuseColor.rgb = SIL; diffuseColor.rgb = mix(diffuseColor.rgb, BLK, edge(-2.385 - s)); diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(s, -2.385, -2.355));', surf: METAL }, .09));
  add(coat('rwflap', '#ffffff', .46, { pars: LIVERY + PRESS, color: 'diffuseColor.rgb = BLK;', emit: wingPress('uPressR', -2.47, -2.60) }, .09));
  add(std('rwmain', '#0d0e10', .42, 0, { weave: 1, pars: PRESS, emit: wingPress('uPressR', -2.24, -2.49) }));
  add(std('carbon', '#0d0e10', .42, 0, { weave: 1, pars: PRESS, emit: 'if (vObj.z > 2.2 && vObj.y < .4) {' + wingPress('uPressF', 2.72, 2.32) + '}' }));
  add(std('fence', '#121316', .45, 0, { weave: 1 })); add(std('halo', '#0b0c0f', .36, 0, {
    pars: 'uniform vec4 uHit; uniform float uStress;', color: 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.28, .27, .26), smoothstep(0., .25, uStress));', surf: 'metalnessFactor = mix(metalnessFactor, .9, smoothstep(0., .25, uStress));',
    emit: `if (uStress > .001) { float d = distance(vObj, uHit.xyz); float w = exp(-d * 2.6) * 1.15 + .42 * smoothstep(.45, 0., abs(vObj.y - .72)) * smoothstep(0., .2, abs(vObj.x) + step(.6, vObj.z)); w *= uHit.w; vec3 hot = mix(vec3(.03, .22, 1.), mix(vec3(1., .62, .04), vec3(1., .10, .02), smoothstep(.55, 1., w)), smoothstep(.18, .6, w)); totalEmissiveRadiance += hot * uStress * (.10 + w * .85); }` }));
  add(std('tunnel', '#0e0f12', .5, 0, { weave: 1, pars: PRESS + `
    vec3 floorP(vec3 p) { float x = abs(p.x), z = p.z; float roof = mix(.080, .30, pow(clamp((z + .35) / 1.25, 0., 1.), 1.55)); if (z < -.35) roof = mix(.080, .33, pow(clamp((-.55 - z) / 1.55, 0., 1.), 1.35)); float gap = max(roof - .045 + uRide, .02), v = clamp(.125 / gap, .35, 2.4);
      float in_ = smoothstep(.13, .24, x) * smoothstep(.80, .60, x + max(0., (-1.2 - z)) * .9); float cp = (1. - v * v) * .28 * in_ * uFloorLoad; return cpRamp(cp); }`, emit: 'if (uFloorP > .001) totalEmissiveRadiance += floorP(vObj) * uFloorP * .9;' }));
  add(coat('accent', COL.accent, .5)); add(coat('accent2', COL.accent, .5)); add(coat('mirror', '#14171b', .4)); add(coat('cam', '#c3c9ce', .45));
  add(std('metal', '#a8abb0', .32, 1)); add(std('nut', '#12b3a5', .3, .7)); add(std('caliper', '#b48a3a', .34, .9)); add(std('pads', '#1a1a1c', .8)); add(std('drum', '#0d0e10', .5, 0, { weave: 1 }));
  add(std('glass', '#cfd6e4', .03, 1)); add(std('visor', '#0a0d16', .06, .9)); add(coat('helmet', '#ffffff', .4, { pars: LIVERY, color: `vec3 h = vObj - vec3(0., .752, .118); float a = atan(h.x, -h.z), v = h.y + .10 * h.z; diffuseColor.rgb = vec3(.86); diffuseColor.rgb = mix(diffuseColor.rgb, BLK, edge(v - .062)); diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(v, .046, .056)); diffuseColor.rgb = mix(diffuseColor.rgb, BLK, edge(-.045 - v)); diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(v, -.038, -.030));` }, .05));
  add(std('suit', '#16191d', .85)); add(std('glove', '#0fa396', .8)); add(std('belt', '#0fa396', .7)); add(std('pad', '#0c0d10', .9)); add(std('grip', '#111214', .75)); add(std('dark', '#08090b', .6)); add(std('black', '#020203', .95)); add(std('wood', '#5a4630', .75));
  add(std('dash', '#0a1020', .25, 0, { emit: 'vec2 q = vMapUv; float g = step(.5, fract(q.x * 9.)) * step(.82, q.y) * step(q.x, .78); totalEmissiveRadiance += g * vec3(.1, 1., .25) * 1.2 + step(abs(q.y - .45), .12) * step(abs(q.x - .5), .10) * vec3(1., .85, .3) * 1.4 + step(abs(q.y - .45), .07) * step(abs(q.x - .2), .10) * vec3(.3, .6, 1.) + step(abs(q.y - .45), .07) * step(abs(q.x - .8), .10) * vec3(.3, .6, 1.);' })); M.dash.map = tex.white;
  for (const [k, c] of Object.entries({ red: '#e01522', yellow: '#ffc41a', blue: '#1a56d8', green: '#1c9a3e', white: '#e8e8e8' })) add(std('btn_' + k, c, .5));
  add(std('lamp', '#3a0204', .35, 0, { pars: 'uniform float uLamp;', emit: 'totalEmissiveRadiance += vec3(1., .012, .02) * uLamp * 3.2;' }));
  add(std('exhaust', '#8a735c', .32, 1, { color: 'diffuseColor.rgb = mix(vec3(.34, .22, .13), vec3(.12, .16, .30), smoothstep(-1.98, -2.12, vObj.z)) * 1.1;' }));
  // tyres and wheels
  add(std('tread', '#101011', .93, 0, { ground: 1, glow: .35, pars: 'float hs(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }', color: 'diffuseColor.rgb *= .85 + .35 * hs(floor(vec2(vObj.x * 420., atan(vObj.y, vObj.z) * 170.)));' }));
  const blur = (n, a, b, rough) => { const m = std(n, '#ffffff', rough, 0, { ground: n === 'sidewall', glow: n === 'sidewall' ? .45 : 1, uniforms: { tB: { value: b } }, pars: 'uniform sampler2D tB; uniform float uSpin;', color: 'diffuseColor.rgb = mix(diffuseColor.rgb, pow(texture2D(tB, vMapUv).rgb, vec3(1.)), uSpin);' }); m.map = a; return add(m); };
  blur('sidewall', tex.side, tex.sideB, .82); blur('cover', tex.cover, tex.coverB, .38);
  add(std('rim', '#17181b', .34, .85));
  add(std('disc', '#6b645e', .38, .30, { pars: 'uniform float uDiscT;', color: '', surf: '', emit: /* glsl */`
      float edgeF = step(abs(normalize(vObj.yz).x * 0. + vMapUv.y - .5), .497) * step(.13, length(vObj.yz)); float rr = length(vObj.yz);
      vec2 g = vec2(vMapUv.x * 118., vMapUv.y * 3.); g.x += .5 * mod(floor(g.y), 2.); vec2 h = fract(g) - .5; float hole = edgeF * (1. - smoothstep(.26, .34, length(h * vec2(1., .9)))); diffuseColor.rgb *= 1. - hole * .92;
      float tt = uDiscT * (1. - .10 * smoothstep(.135, .098, rr)) + 26. * sin(vMapUv.x * 44.) * smoothstep(500., 900., uDiscT); float k = max(0., (tt - 440.) / 600.); vec3 glow = vec3(pow(k, 1.35) * 3.1, pow(k, 2.6) * .92, pow(k, 5.5) * .15);
      totalEmissiveRadiance += glow * (1. - hole * .55);` })); M.disc.map = tex.white;
  // power unit
  add(std('alloy', '#8e9197', .42, 1)); add(std('alloy2', '#b9bcc2', .3, 1)); add(std('camcover', '#0c9b8e', .45, .25)); add(std('steel', '#7c7f86', .35, 1)); add(std('hose', '#c2121d', .5)); add(std('hosecold', '#1749c8', .5)); add(std('gearcase', '#15161a', .5, .2, { weave: 1 })); add(std('battery', '#121318', .55)); add(std('orange', '#ff6a00', .5)); add(std('bladder', '#0f1013', .85));
  add(std('hotpipe', '#9a6a44', .34, 1, { pars: 'uniform float uShell, uCoolT;', emit: 'totalEmissiveRadiance += vec3(1., .16, .02) * uShell * (.10 + .55 * uCoolT) * smoothstep(-1.75, -1.0, vObj.z);' }));
  add(std('fins', '#9a9da5', .5, .7, { pars: 'uniform float uShell, uCoolT;', color: 'float fl = fract(vMapUv.x * 9.), fy = fract(vMapUv.y * 90.), fw = 1. - smoothstep(.3, .8, fwidth(vMapUv.y * 90.)); diffuseColor.rgb *= mix(.55, mix(.25, 1., step(.35, fy)), fw) * (fl < .12 ? 1.5 : 1.);', emit: 'vec3 hot = mix(vec3(.02, .16, .9), vec3(1., .12, .02), smoothstep(-.1, 1.1, 1. - vMapUv.y + (uCoolT - .5) * .9)); totalEmissiveRadiance += hot * uShell * .42;' })); M.fins.map = tex.white;
  // things lying on the skin
  const gap = std('gap', '#010102', .9, 0, { pars: SHELL, end: 'gl_FragColor.a *= 1. - shellMask(vObj) * .75;' }), stud = std('stud', '#3a3d45', .35, .8, { pars: SHELL, end: 'gl_FragColor.a *= 1. - shellMask(vObj) * .75;' });
  for (const m of [gap, stud]) { m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; add(m); }
  for (const [k, t] of Object.entries(tex.decals)) { const m = coat('decal_' + k, '#ffffff', .46, { key: 'decal', pars: SHELL, end: 'gl_FragColor.a *= 1. - shellMask(vObj) * .8;' }, .09); m.map = t; m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -4; m.polygonOffsetUnits = -4; m.name = 'decal_' + k; add(m); }
  return M;
}

// ------------------------------------------------------------------ painted textures
export function makeTextures(aniso) {
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  const tx = c => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = aniso; return t; };
  const F = '"Saira", "Arial Narrow", sans-serif', set = (g, w, px, st = 'expanded') => { g.font = `${w} ${st} ${px}px ${F}`; };
  const D = {};
  const word = (key, s, w, h, o = {}) => {
    const [c, g] = cv(w, h); set(g, o.weight || 800, h * (o.size || .78)); try { g.letterSpacing = `${h * (o.track ?? .02)}px`; } catch { /* optional */ } g.textBaseline = 'alphabetic'; g.fillStyle = o.color || COL.white;
    const m = g.measureText(s), sx = Math.min(1.35, (w * .96) / m.width); g.save(); g.translate(w / 2 - m.width * sx / 2, h * .5 + m.actualBoundingBoxAscent / 2); g.scale(sx, 1); g.fillText(s, 0, 0); g.restore(); D[key] = tx(c);
  };
  word('kelvin', 'KELVIN', 1024, 192, { weight: 800, size: .92 }); word('carnot', 'CARNOT', 768, 112, { color: COL.dark }); word('hooke', 'HOOKE', 768, 128, { color: COL.dark }); word('bernoulli', 'BERNOULLI', 1024, 124); word('newton', 'NEWTON', 1024, 110); word('venturi', 'VENTURI', 512, 88); word('young', 'YOUNG', 512, 56, { weight: 700 }); word('reynolds', 'REYNOLDS', 768, 88, { weight: 700, color: COL.dark });
  word('seven', '7', 256, 192, { weight: 900, size: 1.15 }); word('sevenTop', '7', 256, 320, { weight: 900, size: 1.02, color: COL.dark });
  const arc = (g, s, r, a0, px, col, w = 800) => { set(g, w, px); g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; const ws = [...s].map(ch => g.measureText(ch).width * 1.06), tot = ws.reduce((a, b) => a + b, 0); let a = a0 - tot / r / 2; [...s].forEach((ch, i) => { a += ws[i] / r / 2; g.save(); g.rotate(a); g.translate(0, -r); g.fillText(ch, 0, 0); g.restore(); a += ws[i] / r / 2; }); };
  const spin = (c, n = 60) => { const [b, g] = cv(c.width, c.height); for (let i = 0; i < n; i++) { g.globalAlpha = 1 / (i + 1); g.setTransform(1, 0, 0, 1, c.width / 2, c.height / 2); g.rotate(i / n * Math.PI * 2 + .013); g.drawImage(c, -c.width / 2, -c.height / 2); } return tx(b); };
  // sidewall: 0.36 m radius fills the canvas
  const S = 1024, k = S / .72; let [c, g] = cv(S, S); g.fillStyle = '#121213'; g.fillRect(0, 0, S, S); g.translate(S / 2, S / 2);
  for (const [r, col, w] of [[.250, '#191a1b', 3], [.262, '#0c0c0d', 2], [.338, '#0b0b0c', 3], [.332, '#1b1c1d', 2]]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r * k, 0, 7); g.stroke(); }
  for (const a of [0, Math.PI]) { arc(g, 'COULOMB', .2935 * k, a, .052 * k, '#e9ebee', 800); g.strokeStyle = COL.red; g.lineWidth = .012 * k; for (const q of [-1, 1]) { g.beginPath(); g.arc(0, 0, .2935 * k, a - Math.PI / 2 + q * .74, a - Math.PI / 2 + q * 1.46, q < 0); g.stroke(); } }
  for (const a of [Math.PI / 2, -Math.PI / 2]) arc(g, 'SOFT  305/720-18', .2675 * k, a, .013 * k, '#8d9096', 600);
  const side = tx(c), sideB = spin(c);
  // cover: 0.24 m radius
  const k2 = S / .48; [c, g] = cv(S, S); g.fillStyle = '#0e0f12'; g.fillRect(0, 0, S, S); g.translate(S / 2, S / 2); g.lineWidth = .0075 * k2; g.strokeStyle = COL.accent; g.beginPath(); g.arc(0, 0, .2130 * k2, 0, 7); g.stroke(); g.lineWidth = .002 * k2; g.strokeStyle = '#c3c9ce'; g.beginPath(); g.arc(0, 0, .2045 * k2, 0, 7); g.stroke();
  for (let i = 0; i < 3; i++) arc(g, 'JOULE', .172 * k2, i * Math.PI * 2 / 3, .021 * k2, '#dfe3ea', 700);
  g.strokeStyle = '#23252b'; g.lineWidth = 3; for (let i = 0; i < 15; i++) { const a = i * Math.PI * 2 / 15; g.beginPath(); g.moveTo(Math.cos(a) * .070 * k2, Math.sin(a) * .070 * k2); g.lineTo(Math.cos(a + .10) * .130 * k2, Math.sin(a + .10) * .130 * k2); g.stroke(); }
  const cover = tx(c), coverB = spin(c); const [w1, wg] = cv(4, 4); wg.fillStyle = '#fff'; wg.fillRect(0, 0, 4, 4);
  return { decals: D, side, sideB, cover, coverB, white: tx(w1), cv, tx, set, arc };
}

// ------------------------------------------------------------------ suspension arm geometry: unit lens section, inboard end at 0, outboard at 1 along z
function armGeo(chord, thick) {
  const n = 12, ring = []; for (let i = 0; i <= n; i++) { const t = (1 - Math.cos(Math.PI * i / n)) / 2, y = 5 * (thick / chord) * (.2969 * Math.sqrt(t) - .126 * t - .3516 * t * t + .2843 * t ** 3 - .1036 * t ** 4); ring.push([y * chord, (.42 - t) * chord]); }
  for (let i = n - 1; i > 0; i--) ring.push([-ring[i][0], ring[i][1]]); const m = ring.length, P = [], N = [], I = [], Cc = [];
  for (const z of [0, 1]) ring.forEach((q, i) => { const a = ring[(i + m - 1) % m], b = ring[(i + 1) % m], nx = -(b[1] - a[1]), ny = b[0] - a[0], l = Math.hypot(nx, ny) || 1; P.push(q[0], q[1], z); N.push(nx / l, ny / l, 0); Cc.push(.9, 0, 0, 1); });
  for (let i = 0; i < m; i++) { const j = (i + 1) % m; I.push(i, i + m, j, j, i + m, j + m); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('color', new T.Float32BufferAttribute(Cc, 4)); g.setIndex(I); return g;
}
const _a = new T.Vector3(), _b = new T.Vector3(), _d = new T.Vector3(), _e = new T.Vector3(), _u = new T.Vector3(), _m = new T.Matrix4();
export function poseArm(mesh, inb, out) { _d.subVectors(out, inb); const L = _d.length(); _d.divideScalar(L); _e.set(0, 0, 1).addScaledVector(_d, -_d.z).normalize(); _u.crossVectors(_e, _d); mesh.matrix.makeBasis(_u, _e, _d.clone().multiplyScalar(L)).setPosition(inb); mesh.matrixAutoUpdate = false; mesh.matrixWorldNeedsUpdate = true; }
export const withColor = (g, ao = 1) => { const n = g.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) { a[i * 4] = ao; a[i * 4 + 3] = 1; } g.setAttribute('color', new T.BufferAttribute(a, 4)); return g; };

export class Car {
  constructor(gltf, rig, M) {
    this.M = M; this.rig = rig; this.root = new T.Group(); this.body = new T.Group(); this.root.add(this.body); this.nodes = {}; this.travel = [0, 0, 0, 0];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o => { if (!o.isMesh) return; const node = o.parent && o.parent !== gltf.scene && o.parent.name ? o.parent.name : o.name, name = (o.userData.node || node).replace(/_\d+$/, ''); (this.nodes[name] ||= []).push(this.unpack(o)); });
    const body = n => { const g = new T.Group(); g.name = n; (this.nodes[n] || []).forEach(m => g.add(m)); this.body.add(g); this[n === 'body' ? 'skinG' : n] = g; return g; };
    ['body', 'fw_fixed', 'fw_end', 'rw_fixed', 'rw_end', 'floor_under', 'floor_top', 'fences', 'plank', 'halo', 'cockpit', 'driver', 'mirrors', 'fin', 'details', 'tail', 'internals', 'radiator', 'decals', 'panels'].forEach(body);
    this.internals.visible = this.radiator.visible = false; this.decals.traverse(o => { o.castShadow = false; o.renderOrder = 8; }); this.panels.traverse(o => { o.castShadow = false; o.renderOrder = 7; });
    const pivot = (n, y, z) => { const g = body(n); g.children.forEach(m => m.position.set(0, -y, -z)); g.position.set(0, y, z); return g; };
    this.fwFlap = pivot('fw_flap', .213, 2.492); this.rwFlap = pivot('rw_flap', rig.hinge[0], rig.hinge[1]); this.rw_flap.traverse(o => { if (o.material?.name?.startsWith('decal')) { o.renderOrder = 8; o.castShadow = false; } });
    // corners: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right
    this.corners = [0, 1, 2, 3].map(i => {
      const k = i < 2 ? 'front' : 'rear', sg = i % 2 ? -1 : 1, [x, y, z] = rig.axle[k], c = { k, sg, hub: new T.Vector3(x * sg, y, z), g: new T.Group(), spin: new T.Group(), stat: new T.Group(), parts: {} };
      for (const p of ['tyre', 'rim', 'nut', 'cover', 'disc']) { const g = c.parts[p] = new T.Group(); (this.nodes[`${k}_${p}`] || []).forEach(m => g.add(m.clone())); c.spin.add(g); }
      for (const p of ['caliper', 'drum', 'duct', 'upright', 'deflector']) { const g = c.parts[p] = new T.Group(); (this.nodes[`${k}_${p}`] || []).forEach(m => g.add(m.clone())); c.stat.add(g); }
      const flip = new T.Group(); flip.add(c.spin); if (sg < 0) { flip.rotation.y = Math.PI; c.stat.scale.x = -1; } c.g.add(flip, c.stat); c.g.position.copy(c.hub); this.root.add(c.g);
      c.arms = rig.arms[k].arms.map(([name, o, n, ch, th]) => { const m = new T.Mesh(armGeo(ch, th), M.carbon); m.castShadow = true; m.name = name; this.root.add(m); return { name, m, o: new T.Vector3(o[0] * sg, o[1], o[2]), i: new T.Vector3(n[0] * sg, n[1], n[2]) }; });
      return c;
    });
    // cooling gills on the sidepod tops
    this.gills = []; const gg = new T.BoxGeometry(1, .0022, .050); gg.translate(0, 0, -.025); withColor(gg, .85);
    for (const [p, n, w] of rig.gills) for (const sg of [1, -1]) { const h = new T.Group(), m = new T.Mesh(gg, M.carbon); m.scale.x = w; m.castShadow = true; const N = new T.Vector3(n[0] * sg, n[1], n[2]).normalize(), z = new T.Vector3(0, 0, 1).addScaledVector(N, -N.z).normalize(), x = new T.Vector3().crossVectors(N, z); h.matrixAutoUpdate = false; h.matrix.makeBasis(x, N, z).setPosition(p[0] * sg + N.x * .0022, p[1] + N.y * .0022, p[2] + N.z * .0022); const u = new T.Mesh(gg, M.black); u.scale.set(w * .97, .3, .92); u.position.set(0, -.0016, -.002); h.add(u, m); this.body.add(h); this.gills.push(m); }
    this.setGills(.12); this.pose();
    // depth-only twin of the bodywork, so the glass shell shows its nearest surface only
    this.bodyMesh = this.skinG.children[0]; const dm = new T.MeshBasicMaterial({ colorWrite: false }); dm.transparent = true; this.shellDepth = new T.Mesh(this.bodyMesh.geometry, dm); this.shellDepth.renderOrder = 5; this.shellDepth.visible = false; this.body.add(this.shellDepth); this.finMesh = this.fin.children[0];
  }
  unpack(o) {                                                   // quantised attributes back to metres in car space
    const g = o.geometry, f = new T.BufferGeometry(), v = new T.Vector3(), nm = new T.Matrix3().getNormalMatrix(o.matrixWorld), P = g.attributes.position, N = g.attributes.normal, n = P.count, p = new Float32Array(n * 3), q = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).toArray(p, i * 3); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(q, i * 3); }
    f.setAttribute('position', new T.BufferAttribute(p, 3)); f.setAttribute('normal', new T.BufferAttribute(q, 3)); f.setAttribute('color', g.attributes.color); if (g.attributes.uv) { const uv = g.attributes.uv, a = new Float32Array(n * 2), t = o.material.map?.matrix; for (let i = 0; i < n; i++) { a[i * 2] = uv.getX(i); a[i * 2 + 1] = uv.getY(i); } f.setAttribute('uv', new T.BufferAttribute(a, 2)); } else f.setAttribute('uv', new T.BufferAttribute(new Float32Array(n * 2), 2));
    f.setIndex(g.index); f.computeBoundingSphere(); const m = new T.Mesh(f, this.M[o.material.name] || this.M.metal); if (!this.M[o.material.name]) console.warn('no material', o.material.name); m.castShadow = m.receiveShadow = true; m.name = o.material.name; return m;
  }
  setGills(a) { this.gills.forEach(m => m.rotation.x = .04 + a * .62); }
  pose() {                                                      // wheel travel (m) moves uprights; arms follow from their fixed inboard pivots
    this.body.updateMatrix();
    this.corners.forEach((c, i) => { const t = this.travel[i]; c.g.position.set(c.hub.x, c.hub.y + t, c.hub.z); for (const a of c.arms) { _a.copy(a.i).applyMatrix4(this.body.matrix); _b.copy(a.o); _b.y += t; poseArm(a.m, _a, _b); } });
  }
  spinWheels(a) { this.corners.forEach(c => c.spin.rotation.x = c.sg > 0 ? a : -a); }
  glass(shell, nose) {
    X.uShell.value = shell; X.uNoseX.value = nose; const on = shell > .001 || nose > .001; this.internals.visible = this.radiator.visible = shell > .001 || nose > .001; const p = this.M.paint;
    if (p.transparent !== on) { p.transparent = on; p.depthWrite = !on; p.needsUpdate = true; this.bodyMesh.renderOrder = on ? 6 : 0; this.finMesh.renderOrder = on ? 6 : 0; this.shellDepth.visible = on; }
  }
}
