// The car: loads the model, paints it, and rigs the parts that move.
import * as THREE from '../lib/three.js';
import { sceneUniforms, LIGHT_GLSL } from './stage.js';

const toColor = h => new THREE.Color(h);
export const COLORS = { dark: '#0b0d10', red: '#d4101c', accent: '#1fdccb', white: '#f3f5f8' };

// Shared dials that the demos turn.
export const carUniforms = {
  uShell: { value: 0 }, // 0 solid, 1 sidepods and engine cover turned to glass
  uNoseX: { value: 0 }, // same for the nose, to show the suspension
  uPress: { value: 0 }, // pressure colors on the wings: how visible
  uPressF: { value: 1 }, // load on the front wing, and
  uPressR: { value: 1 }, // on the rear wing
  uFloorP: { value: 0 }, // pressure colors in the floor tunnels: how visible
  uRide: { value: 0.045 }, // gap between floor and road, meters
  uFloorLoad: { value: 1 }, // suction under the floor
  uSpin: { value: 0 }, // 0 sharp wheel graphics, 1 blurred by rotation
  uMove: { value: 0 }, // 1 while the car itself moves through the picture; stored in the image so only the car is blurred
  uDiscT: { value: 380 }, // brake disc temperature, Celsius
  uLamp: { value: 0.4 }, // rear light
  uCoolT: { value: 0 }, // coolant: 0 cool, 1 far too hot
  uHit: { value: new THREE.Vector4(0, 0, 0, 0) }, // where the halo is struck (x, y, z) and how hard
  uStress: { value: 0 }, // stress colors on the halo: how visible
};

// The paint. The color of a point on the car follows from its position alone, so there is no texture to
// stretch.
const LIVERY_GLSL = /* glsl */ `
const vec3 SIL = vec3(.455, .515, .580), BLK = vec3(.0075, .0085, .0100),
           TUR = vec3(.004, .56, .47);
float edge(float d) {
  float w = fwidth(d) * .75 + 1e-5;
  return smoothstep(-w, w, d);
}
float band(float s, float a, float b) {
  return edge(s - a) * edge(b - s);
}
// signed distance to the nearest name on the car, so a pattern can keep clear of it
float box2(vec2 q, vec2 h) {
  vec2 d = abs(q) - h;
  return length(max(d, 0.)) + min(max(d.x, d.y), 0.);
}
float tag(vec3 p) {
  float x = abs(p.x), z = p.z, y = p.y;
  if (x > .36 && z < .6) return box2(vec2(z + .305, y - .455 - (z + .305) * .149), vec2(.43, .080));
  if (z < -1.2) return box2(vec2(z + 1.69, y - .742), vec2(.115, .095));
  if (z < 0.) return box2(vec2(z + .69, y - .742 - (z + .69) * .235), vec2(.215, .036));
  if (z > 2.) return y > .3 ? box2(vec2(z - 2.43, x), vec2(.092, .074)) : 9.;
  return min(box2(vec2(z - 1.14, y - .52), vec2(.24, .046)),
      box2(vec2(z - .93, y - .612), vec2(.165, .024)));
}
// Dazzle: hard stripes that keep changing direction, as painted on First World War ships
vec3 st(vec3 q, vec3 d, float per, float ph, float duty, vec3 a, vec3 b) {
  float v = dot(q, d) / (per * length(d)) + ph, f = fwidth(v) * 1.5 + 1e-5;
  return mix(a, b, smoothstep(duty - f, duty + f, abs(fract(v) - .5) * 2.));
}
vec3 livery(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y - .5, p.z);
  vec3 c = st(q, vec3(1.2, -.2, 1.), .190, .10, .50, BLK, SIL);
  c = mix(c, st(q, vec3(.9, 1., .22), .150, .30, .52, BLK, SIL),
      edge(2.18 - q.z - .5 * q.x + .5 * q.y));
  c = mix(c, st(q, vec3(.35, .8, -.9), .300, .15, .50, TUR, BLK), edge(1.46 - q.z - .9 * q.y));
  c = mix(c, st(q, vec3(.25, .5, 1.), .200, .00, .50, BLK, SIL), edge(.74 - q.z + .7 * q.y));
  c = mix(c, st(q, vec3(.30, 1., -.6), .280, .35, .50, SIL, TUR), edge(.10 - q.z - .8 * q.y));
  c = mix(c, st(q, vec3(.20, -.6, 1.), .170, .20, .52, BLK, SIL), edge(-.62 - q.z + .6 * q.y));
  c = mix(c, st(q, vec3(.20, .9, .8), .300, .55, .50, TUR, BLK), edge(-1.22 - q.z - .7 * q.y));
  return mix(
      BLK, c, edge(tag(vec3(p.x, p.y, p.z + (p.x * p.x > .13 ? .5 * (p.y - .455) : 0.))) - .022));
}
`;

// Silver areas carry metal flake; black and turquoise stay solid paint.
const METAL_FLAKE_GLSL = /* glsl */ `
    float flake = smoothstep(.12, .30, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
    metalnessFactor = mix(metalnessFactor, .55, flake);
    roughnessFactor = mix(roughnessFactor, .36, flake);
  `;

const CARBON_WEAVE_GLSL = /* glsl */ `
// 2x2 twill: 3.4 mm tows, seen only up close and faded out before it can shimmer.
vec3 weave(vec3 p, vec3 n) {
  vec3 a = abs(n);
  vec2 q = (a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy) / .0034;
  float f = max(fwidth(q.x), fwidth(q.y)), k = 1. - smoothstep(.22, .75, f);
  vec2 c = floor(q), r = fract(q) - .5;
  float over = step(mod(c.x + c.y, 4.), 1.5);
  return vec3(over, mix(r.x, r.y, over) * k, k);
}
`;

// The three places where the weave touches a material: its color, its gloss and the tilt of its surface.
const WEAVE_COLOR = /* glsl */ `
  vec3 wv = weave(vObj, oN);
  diffuseColor.rgb *= mix(1., mix(.62, 1.5, wv.x), wv.z);
`;
const WEAVE_GLOSS = /* glsl */ `
  roughnessFactor = mix(roughnessFactor, mix(.52, .30, wv.x), wv.z * .8);
`;
const WEAVE_TILT = /* glsl */ `
  normal = normalize(normal +
      (dFdx(vViewPosition) * wv.y + dFdy(vViewPosition) * wv.y) /
          (length(dFdx(vViewPosition)) + length(dFdy(vViewPosition)) + 1e-6) * .35);
`;

// Extends a three.js material with baked shading, the light panels and extras of its own.
//
// three.js puts its shaders together from named chunks, '#include <...>'. Each extra is spliced in at one of them:
//   pars     helper functions and uniforms          color    changes diffuseColor
//   surf     changes roughness and metalness        normal   changes the direction of the surface
//   emit     adds light of its own                  end      has the last word on the finished color
//   weave    1: carbon fibre                        ground   1: darker close to the floor (tires)
//   glow     strength of the light panels           still    1: never motion-blurred
// In that code, vObj is the point on the car in meters and vWrl the same point in the world.
export function extendMaterial(material, extras = {}) {
  material.vertexColors = true;
  material.userData.o = extras;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, sceneUniforms, carUniforms, extras.uniforms || {});
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj, vWrl;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
          #include <project_vertex>
          vObj = position;
          vec4 wP = vec4(transformed, 1.);
          #ifdef USE_INSTANCING
          wP = instanceMatrix * wP;
          #endif
          vWrl = (modelMatrix * wP).xyz;
        `,
      );
    let fragment = shader.fragmentShader.replace(
      '#include <common>',
      '#include <common>\nvarying vec3 vObj, vWrl; uniform float uMove;\n' +
        LIGHT_GLSL +
        (extras.pars || '') +
        (extras.weave ? CARBON_WEAVE_GLSL : ''),
    );
    fragment = fragment.replace(
      '#include <color_fragment>',
      'vec3 oN = normalize(cross(dFdx(vObj), dFdy(vObj)));\n' +
        (extras.weave ? WEAVE_COLOR : '') +
        (extras.color || ''),
    );
    fragment = fragment.replace(
      '#include <metalnessmap_fragment>',
      '#include <metalnessmap_fragment>\n' +
        (extras.weave ? WEAVE_GLOSS : '') +
        (extras.surf || ''),
    );
    fragment = fragment.replace(
      '#include <normal_fragment_maps>',
      '#include <normal_fragment_maps>\n' +
        (extras.weave ? WEAVE_TILT : '') +
        (extras.normal || ''),
    );
    fragment = fragment.replace('#include <emissivemap_fragment>', extras.emit || '');
    fragment = fragment.replace(
      '#include <aomap_fragment>',
      /* glsl */ `
        float occ = vColor.r;
        ${extras.ground ? 'occ *= mix(.35, 1., smoothstep(0., .30, vWrl.y));' : ''}
        vec3 gN = inverseTransformDirection(normal, viewMatrix),
             gV = inverseTransformDirection(geometryViewDir, viewMatrix), gR = reflect(-gV, gN);
        float nv = saturate(dot(normal, geometryViewDir));
        float so = computeSpecularOcclusion(nv, occ, material.roughness), fr = pow(1. - nv, 5.);
        reflectedLight.indirectSpecular += stageGlow(vWrl, gR, material.roughness) *
            (material.specularColor +
                (vec3(1.) - material.specularColor) * fr * (1. - material.roughness) * .8) *
            ${(extras.glow ?? 1).toFixed(2)};
        reflectedLight.indirectDiffuse *= occ;
        reflectedLight.indirectSpecular *= so;
        reflectedLight.directDiffuse *= mix(.35, 1., occ);
        reflectedLight.directSpecular *= mix(.2, 1., occ);
        #ifdef USE_CLEARCOAT
        vec3 cN = inverseTransformDirection(geometryClearcoatNormal, viewMatrix);
        float cv = saturate(dot(geometryClearcoatNormal, geometryViewDir));
        clearcoatSpecularIndirect += stageGlow(vWrl, reflect(-gV, cN), material.clearcoatRoughness) *
            (.04 + .96 * pow(1. - cv, 5.));
        clearcoatSpecularIndirect *= computeSpecularOcclusion(cv, occ, material.clearcoatRoughness);
        #endif
      `,
    );
    // outside the studio's pool of light everything sinks into the dark; the show car stands well inside it
    fragment = fragment.replace(
      '#include <opaque_fragment>',
      /* glsl */ `
        #include <opaque_fragment>
        ${extras.end || ''}
        gl_FragColor.rgb *= 1. - .992 * smoothstep(6.4, 13.5, length(vWrl.xz)) * (1. - uTrack);
        ${extras.still ? '' : '\n#ifdef OPAQUE\ngl_FragColor.a = 1. + uMove;\n#endif'}
      `,
    );
    shader.fragmentShader = fragment;
    material.userData.shader = shader;
  };
  material.customProgramCacheKey = () => extras.key || material.name;
  return material;
}

// A plain surface: rubber, metal, cloth or bare carbon.
export const standardMaterial = (name, color, roughness, metalness = 0, extras = {}) => {
  const material = new THREE.MeshStandardMaterial({ color: toColor(color), roughness, metalness });
  material.name = name;
  return extendMaterial(material, { key: name, ...extras });
};

// Varnished paint: a second, sharper reflection on top of the first.
export const clearcoatMaterial = (name, color, roughness, extras = {}, coatRoughness = 0.07) => {
  const material = new THREE.MeshPhysicalMaterial({
    color: toColor(color),
    roughness,
    metalness: extras.metal || 0,
    clearcoat: 1,
    clearcoatRoughness: coatRoughness,
  });
  material.name = name;
  return extendMaterial(material, { key: name, ...extras });
};

// Pressure paint: warm where air pushes, blue where it pulls.
const PRESSURE_GLSL = /* glsl */ `
uniform float uPress, uPressF, uPressR;
uniform float uFloorP, uRide, uFloorLoad;
vec3 cpRamp(float v) {
  vec3 lo = vec3(.02, .22, 1.), hi = vec3(1., .10, .02);
  return v < 0. ? lo * min(-v, 1.4) : hi * min(v, 1.2);
}
`;

// The pressure colors of one wing. load: the uniform with its load; z0, z1: its front and rear edge.
const wingPressure = (load, z0, z1) => /* glsl */ `
    if (uPress > .001) {
      vec3 pn = inverseTransformDirection(normal, viewMatrix);
      float ch = clamp((vObj.z - ${z1.toFixed(3)}) / ${(z0 - z1).toFixed(3)}, 0., 1.);
      float cp = pn.y > 0. ? pn.y * .75 : pn.y * (1.05 + .5 * ch);
      totalEmissiveRadiance += cpRamp(cp * ${load}) * uPress * .55;
    }
  `;

// Glass shell for the cutaways.
const SHELL_GLSL = /* glsl */ `
uniform float uShell, uNoseX;
float shellMask(vec3 p) {
  float a = uShell * smoothstep(.62, .40, p.z) * smoothstep(-2.3, -1.9, p.z),
        b = uNoseX * smoothstep(1.02, 1.22, p.z) * smoothstep(2.32, 2.16, p.z);
  return max(a, b);
}
`;
const SHELL_FINISH_GLSL = /* glsl */ `
{
  float m = shellMask(vObj);
  if (m > .001) {
    float e = pow(1. - nv, 2.2);
    gl_FragColor.a *= mix(1., clamp(.045 + e * .55, 0., 1.), m);
    gl_FragColor.rgb = mix(
        gl_FragColor.rgb, gl_FragColor.rgb * .8 + vec3(.20, .34, .60) * e * .7, m);
  }
}
`;

// For decals and panel gaps: painted over the body, leaving the mark for the motion blur in the alpha
// channel alone.
const onSkin = material =>
  Object.assign(material, {
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });

// Every material of the car, by the name it has in the 3D model.
export function makeMaterials(textures) {
  const materials = {};
  const add = m => {
    materials[m.name] = m;
    return m;
  };
  add(
    clearcoatMaterial(
      'paint',
      '#ffffff',
      0.46,
      {
        pars: LIVERY_GLSL + SHELL_GLSL,
        color: 'float inn = vColor.g; diffuseColor.rgb = mix(livery(vObj), vec3(.006), inn);',
        surf: METAL_FLAKE_GLSL + 'roughnessFactor = mix(roughnessFactor, .8, inn);',
        end:
          'gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * .35, inn);' +
          SHELL_FINISH_GLSL,
      },
      0.09,
    ),
  );
  add(
    clearcoatMaterial(
      'paint2',
      '#ffffff',
      0.46,
      {
        pars: LIVERY_GLSL + PRESSURE_GLSL,
        color: /* glsl */ `
            float ax = abs(vObj.x);
            diffuseColor.rgb = BLK;
            diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(ax, .868, .880));
            diffuseColor.rgb = mix(diffuseColor.rgb, SIL, edge(ax - .892));
          `,
        surf: METAL_FLAKE_GLSL,
        emit: wingPressure('uPressF', 2.94, 2.6),
      },
      0.09,
    ),
  );
  add(
    clearcoatMaterial(
      'endplate',
      '#ffffff',
      0.46,
      {
        pars: LIVERY_GLSL + PRESSURE_GLSL,
        color: /* glsl */ `
            float s = vObj.z + 1.1 * (vObj.y - .2);
            diffuseColor.rgb = BLK;
            diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(s, 2.470, 2.490));
          `,
      },
      0.09,
    ),
  );
  add(
    clearcoatMaterial(
      'flap',
      '#ffffff',
      0.46,
      {
        pars: LIVERY_GLSL + PRESSURE_GLSL,
        color: 'diffuseColor.rgb = livery(vObj);',
        surf: METAL_FLAKE_GLSL,
        emit: wingPressure('uPressF', 2.45, 2.25),
      },
      0.09,
    ),
  );
  add(
    clearcoatMaterial(
      'rwend',
      '#ffffff',
      0.46,
      {
        pars: LIVERY_GLSL,
        color: /* glsl */ `
            diffuseColor.rgb = mix(livery(vObj), BLK, edge(.585 - vObj.y));
            diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(vObj.y, .585, .597));
          `,
        surf: METAL_FLAKE_GLSL,
      },
      0.09,
    ),
  );
  add(
    clearcoatMaterial(
      'rwflap',
      '#ffffff',
      0.46,
      {
        pars: LIVERY_GLSL + PRESSURE_GLSL,
        color: 'diffuseColor.rgb = BLK;',
        emit: wingPressure('uPressR', -2.47, -2.6),
      },
      0.09,
    ),
  );
  add(
    standardMaterial('rwmain', '#0d0e10', 0.42, 0, {
      weave: 1,
      pars: PRESSURE_GLSL,
      emit: wingPressure('uPressR', -2.24, -2.49),
    }),
  );
  add(
    standardMaterial('carbon', '#0d0e10', 0.42, 0, {
      weave: 1,
      pars: PRESSURE_GLSL,
      emit: 'if (vObj.z > 2.2 && vObj.y < .4) {' + wingPressure('uPressF', 2.72, 2.32) + '}',
    }),
  );
  add(standardMaterial('fence', '#121316', 0.45, 0, { weave: 1 }));
  add(
    standardMaterial('halo', '#0b0c0f', 0.36, 0, {
      pars: 'uniform vec4 uHit; uniform float uStress;',
      color: /* glsl */ `
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.28, .27, .26), smoothstep(0., .25, uStress));
        `,
      surf: 'metalnessFactor = mix(metalnessFactor, .9, smoothstep(0., .25, uStress));',
      emit: /* glsl */ `
        if (uStress > .001) {
          float d = distance(vObj, uHit.xyz);
          float w = exp(-d * 2.6) * 1.15 +
              .42 * smoothstep(.45, 0., abs(vObj.y - .72)) *
                  smoothstep(0., .2, abs(vObj.x) + step(.6, vObj.z));
          w *= uHit.w;
          vec3 hot = mix(vec3(.03, .22, 1.),
              mix(vec3(1., .62, .04), vec3(1., .10, .02), smoothstep(.55, 1., w)),
              smoothstep(.18, .6, w));
          totalEmissiveRadiance += hot * uStress * (.10 + w * .85);
        }
      `,
    }),
  );
  add(
    standardMaterial('tunnel', '#0e0f12', 0.5, 0, {
      weave: 1,
      pars:
        PRESSURE_GLSL +
        /* glsl */ `
          vec3 floorP(vec3 p) {
            float x = abs(p.x), z = p.z;
            float roof = mix(.080, .30, pow(clamp((z + .35) / 1.25, 0., 1.), 1.55));
            if (z < -.35) roof = mix(.080, .33, pow(clamp((-.55 - z) / 1.55, 0., 1.), 1.35));
            float gap = max(roof - .045 + uRide, .02), v = clamp(.125 / gap, .35, 2.4);
            float in_ = smoothstep(.13, .24, x) * smoothstep(.80, .60, x + max(0., (-1.2 - z)) * .9);
            float cp = (1. - v * v) * .28 * in_ * uFloorLoad;
            return cpRamp(cp);
          }
        `,
      emit: 'if (uFloorP > .001) totalEmissiveRadiance += floorP(vObj) * uFloorP * .9;',
    }),
  );
  add(clearcoatMaterial('accent', COLORS.accent, 0.5));
  add(clearcoatMaterial('accent2', COLORS.accent, 0.5));
  add(clearcoatMaterial('mirror', '#14171b', 0.4));
  add(clearcoatMaterial('cam', '#c3c9ce', 0.45));
  add(standardMaterial('metal', '#a8abb0', 0.32, 1));
  add(standardMaterial('nut', '#12b3a5', 0.3, 0.7));
  add(standardMaterial('caliper', '#b48a3a', 0.34, 0.9));
  add(standardMaterial('pads', '#1a1a1c', 0.8));
  add(standardMaterial('drum', '#0d0e10', 0.5, 0, { weave: 1 }));
  add(standardMaterial('glass', '#cfd6e4', 0.03, 1));
  add(standardMaterial('visor', '#0a0d16', 0.06, 0.9));
  add(
    clearcoatMaterial(
      'helmet',
      '#ffffff',
      0.4,
      {
        pars: LIVERY_GLSL,
        color: /* glsl */ `
          vec3 h = vObj - vec3(0., .752, .118);
          float a = atan(h.x, -h.z), v = h.y + .10 * h.z;
          diffuseColor.rgb = vec3(.86);
          diffuseColor.rgb = mix(diffuseColor.rgb, BLK, edge(v - .062));
          diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(v, .046, .056));
          diffuseColor.rgb = mix(diffuseColor.rgb, BLK, edge(-.045 - v));
          diffuseColor.rgb = mix(diffuseColor.rgb, TUR, band(v, -.038, -.030));
        `,
      },
      0.05,
    ),
  );
  add(standardMaterial('suit', '#16191d', 0.85));
  add(standardMaterial('glove', '#0fa396', 0.8));
  add(standardMaterial('belt', '#0fa396', 0.7));
  add(standardMaterial('pad', '#0c0d10', 0.9));
  add(standardMaterial('grip', '#111214', 0.75));
  add(standardMaterial('dark', '#08090b', 0.6));
  add(standardMaterial('black', '#020203', 0.95));
  add(standardMaterial('wood', '#5a4630', 0.75));
  add(
    standardMaterial('dash', '#0a1020', 0.25, 0, {
      emit: /* glsl */ `
        vec2 q = vMapUv;
        float g = step(.5, fract(q.x * 9.)) * step(.82, q.y) * step(q.x, .78);
        totalEmissiveRadiance += g * vec3(.1, 1., .25) * 1.2 +
            step(abs(q.y - .45), .12) * step(abs(q.x - .5), .10) * vec3(1., .85, .3) * 1.4 +
            step(abs(q.y - .45), .07) * step(abs(q.x - .2), .10) * vec3(.3, .6, 1.) +
            step(abs(q.y - .45), .07) * step(abs(q.x - .8), .10) * vec3(.3, .6, 1.);
      `,
    }),
  );
  materials.dash.map = textures.white;
  for (const [k, c] of Object.entries({
    red: '#e01522',
    yellow: '#ffc41a',
    blue: '#1a56d8',
    green: '#1c9a3e',
    white: '#e8e8e8',
  })) {
    add(standardMaterial('btn_' + k, c, 0.5));
  }
  add(
    standardMaterial('lamp', '#3a0204', 0.35, 0, {
      pars: 'uniform float uLamp;',
      emit: 'totalEmissiveRadiance += vec3(1., .012, .02) * uLamp * 3.2;',
    }),
  );
  add(
    standardMaterial('exhaust', '#8a735c', 0.32, 1, {
      color: /* glsl */ `
          diffuseColor.rgb =
              mix(vec3(.34, .22, .13), vec3(.12, .16, .30), smoothstep(-1.98, -2.12, vObj.z)) * 1.1;
        `,
    }),
  );
  // tires and wheels
  add(
    standardMaterial('tread', '#101011', 0.93, 0, {
      ground: 1,
      glow: 0.35,
      pars: 'float hs(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }',
      color: /* glsl */ `
          diffuseColor.rgb *= .85 + .35 * hs(floor(vec2(vObj.x * 420., atan(vObj.y, vObj.z) * 170.)));
        `,
    }),
  );
  // Wheel graphics that change to a blurred copy as the wheel speeds up.
  const addSpinning = (n, a, b, rough) => {
    const m = standardMaterial(n, '#ffffff', rough, 0, {
      ground: n === 'sidewall',
      glow: n === 'sidewall' ? 0.45 : 1,
      uniforms: { tB: { value: b } },
      pars: 'uniform sampler2D tB; uniform float uSpin;',
      color: 'diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(tB, vMapUv).rgb, uSpin);',
    });
    m.map = a;
    return add(m);
  };
  addSpinning('sidewall', textures.side, textures.sideB, 0.82);
  addSpinning('cover', textures.cover, textures.coverB, 0.38);
  add(standardMaterial('rim', '#17181b', 0.34, 0.85));
  add(
    standardMaterial('disc', '#6b645e', 0.38, 0.3, {
      pars: 'uniform float uDiscT;',
      color: '',
      surf: '',
      emit: /* glsl */ `
        float rr = length(vObj.yz);
        float edgeF = step(abs(vMapUv.y - .5), .497) * step(.13, rr);
        vec2 g = vec2(vMapUv.x * 118., vMapUv.y * 3.);
        g.x += .5 * mod(floor(g.y), 2.);
        vec2 h = fract(g) - .5;
        float hole = edgeF * (1. - smoothstep(.26, .34, length(h * vec2(1., .9))));
        diffuseColor.rgb *= 1. - hole * .92;
        float tt = uDiscT * (1. - .10 * smoothstep(.135, .098, rr)) +
            26. * sin(vMapUv.x * 44.) * smoothstep(500., 900., uDiscT);
        float k = max(0., (tt - 440.) / 600.);
        vec3 glow = vec3(pow(k, 1.35) * 3.1, pow(k, 2.6) * .92, pow(k, 5.5) * .15);
        totalEmissiveRadiance += glow * (1. - hole * .55);
      `,
    }),
  );
  materials.disc.map = textures.white;
  // power unit
  add(standardMaterial('alloy', '#8e9197', 0.42, 1));
  add(standardMaterial('alloy2', '#b9bcc2', 0.3, 1));
  add(standardMaterial('camcover', '#0c9b8e', 0.45, 0.25));
  add(standardMaterial('steel', '#7c7f86', 0.35, 1));
  add(standardMaterial('hose', '#c2121d', 0.5));
  add(standardMaterial('hosecold', '#1749c8', 0.5));
  add(standardMaterial('gearcase', '#15161a', 0.5, 0.2, { weave: 1 }));
  add(standardMaterial('battery', '#121318', 0.55));
  add(standardMaterial('orange', '#ff6a00', 0.5));
  add(standardMaterial('bladder', '#0f1013', 0.85));
  add(
    standardMaterial('hotpipe', '#9a6a44', 0.34, 1, {
      pars: 'uniform float uShell, uCoolT;',
      emit: /* glsl */ `
        totalEmissiveRadiance += vec3(1., .16, .02) * uShell * (.10 + .55 * uCoolT) *
            smoothstep(-1.75, -1.0, vObj.z);
      `,
    }),
  );
  add(
    standardMaterial('fins', '#9a9da5', 0.5, 0.7, {
      pars: 'uniform float uShell, uCoolT;',
      color: /* glsl */ `
          float fl = fract(vMapUv.x * 9.), fy = fract(vMapUv.y * 90.),
                fw = 1. - smoothstep(.3, .8, fwidth(vMapUv.y * 90.));
          diffuseColor.rgb *= mix(.55, mix(.25, 1., step(.35, fy)), fw) * (fl < .12 ? 1.5 : 1.);
        `,
      emit: /* glsl */ `
        vec3 hot = mix(vec3(.02, .16, .9), vec3(1., .12, .02),
            smoothstep(-.1, 1.1, 1. - vMapUv.y + (uCoolT - .5) * .9));
        totalEmissiveRadiance += hot * uShell * .42;
      `,
    }),
  );
  materials.fins.map = textures.white;
  // things lying on the skin
  const gap = standardMaterial('gap', '#010102', 0.9, 0, {
    pars: SHELL_GLSL,
    end: 'gl_FragColor.a *= 1. - shellMask(vObj) * .75;',
  });
  const stud = standardMaterial('stud', '#3a3d45', 0.35, 0.8, {
    pars: SHELL_GLSL,
    end: 'gl_FragColor.a *= 1. - shellMask(vObj) * .75;',
  });
  for (const m of [gap, stud]) {
    onSkin(m);
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
    add(m);
  }
  for (const [k, t] of Object.entries(textures.decals)) {
    const m = clearcoatMaterial(
      'decal_' + k,
      '#ffffff',
      0.46,
      { key: 'decal', pars: SHELL_GLSL, end: 'gl_FragColor.a *= 1. - shellMask(vObj) * .8;' },
      0.09,
    );
    m.map = t;
    onSkin(m);
    m.polygonOffsetFactor = -4;
    m.polygonOffsetUnits = -4;
    m.name = 'decal_' + k;
    add(m);
  }
  return materials;
}

// ------------------------------------------------------------------ painted textures
export function makeTextures(aniso) {
  const newCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d')];
  };
  const toTexture = c => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = aniso;
    return t;
  };
  const FONT = '"Saira", "Arial Narrow", sans-serif';
  const setFont = (g, w, px, st = 'expanded') => {
    g.font = `${w} ${st} ${px}px ${FONT}`;
  };
  const decals = {};
  // One word on a see-through canvas, stretched to fit: a decal.
  const paintWord = (key, s, w, h, o = {}) => {
    const [c, g] = newCanvas(w, h);
    setFont(g, o.weight || 800, h * (o.size || 0.78));
    try {
      g.letterSpacing = `${h * (o.track ?? 0.02)}px`;
    } catch {
      /* optional */
    }
    g.textBaseline = 'alphabetic';
    g.fillStyle = o.color || COLORS.white;
    const m = g.measureText(s);
    const sx = Math.min(1.35, (w * 0.96) / m.width);
    g.save();
    g.translate(w / 2 - (m.width * sx) / 2, h * 0.5 + m.actualBoundingBoxAscent / 2);
    g.scale(sx, 1);
    g.fillText(s, 0, 0);
    g.restore();
    decals[key] = toTexture(c);
  };
  paintWord('kelvin', 'KELVIN', 1024, 192, { weight: 800, size: 0.92 });
  paintWord('carnot', 'CARNOT', 768, 112, {});
  paintWord('hooke', 'HOOKE', 768, 128, {});
  paintWord('bernoulli', 'BERNOULLI', 1024, 124);
  paintWord('newton', 'NEWTON', 1024, 110);
  paintWord('venturi', 'VENTURI', 512, 88);
  paintWord('young', 'YOUNG', 512, 56, { weight: 700 });
  paintWord('reynolds', 'REYNOLDS', 768, 88, { weight: 700 });
  paintWord('seven', '7', 256, 192, { weight: 900, size: 1.15 });
  paintWord('sevenTop', '7', 256, 320, { weight: 900, size: 1.02 });
  // Text around a circle of radius r, centered on the angle a0.
  const textOnArc = (g, s, r, a0, px, col, w = 800) => {
    setFont(g, w, px);
    g.fillStyle = col;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const ws = [...s].map(ch => g.measureText(ch).width * 1.06);
    const tot = ws.reduce((a, b) => a + b, 0);
    let a = a0 - tot / r / 2;
    [...s].forEach((ch, i) => {
      a += ws[i] / r / 2;
      g.save();
      g.rotate(a);
      g.translate(0, -r);
      g.fillText(ch, 0, 0);
      g.restore();
      a += ws[i] / r / 2;
    });
  };
  // The average of a picture over a full turn: what a fast wheel looks like.
  const spinBlur = (c, n = 60) => {
    const [b, g] = newCanvas(c.width, c.height);
    for (let i = 0; i < n; i++) {
      g.globalAlpha = 1 / (i + 1);
      g.setTransform(1, 0, 0, 1, c.width / 2, c.height / 2);
      g.rotate((i / n) * Math.PI * 2 + 0.013);
      g.drawImage(c, -c.width / 2, -c.height / 2);
    }
    return toTexture(b);
  };
  // sidewall: 0.36 m radius fills the canvas
  const paintSidewall = (S, col, name) => {
    const k = S / 0.72;
    const [c, g] = newCanvas(S, S);
    g.fillStyle = '#121213';
    g.fillRect(0, 0, S, S);
    g.translate(S / 2, S / 2);
    const e = S / 1024;
    for (const [r, col, w] of [
      [0.25, '#191a1b', 3],
      [0.262, '#0c0c0d', 2],
      [0.338, '#0b0b0c', 3],
      [0.332, '#1b1c1d', 2],
    ]) {
      g.strokeStyle = col;
      g.lineWidth = w * e;
      g.beginPath();
      g.arc(0, 0, r * k, 0, 7);
      g.stroke();
    }
    for (const a of [0, Math.PI]) {
      textOnArc(g, 'COULOMB', 0.2935 * k, a, 0.052 * k, '#e9ebee', 800);
      g.strokeStyle = col;
      g.lineWidth = 0.012 * k;
      for (const q of [-1, 1]) {
        g.beginPath();
        g.arc(0, 0, 0.2935 * k, a - Math.PI / 2 + q * 0.74, a - Math.PI / 2 + q * 1.46, q < 0);
        g.stroke();
      }
    }
    for (const a of [Math.PI / 2, -Math.PI / 2]) {
      textOnArc(g, name + '  305/720-18', 0.2675 * k, a, 0.013 * k, '#8d9096', 600);
    }
    return { side: toTexture(c), sideB: spinBlur(c) };
  };
  const S = 1024;
  const { side, sideB } = paintSidewall(S, COLORS.red, 'SOFT');
  let c;
  let g;
  // cover: 0.24 m radius
  const coverScale = S / 0.48;
  [c, g] = newCanvas(S, S);
  g.fillStyle = '#0e0f12';
  g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  g.lineWidth = 0.0075 * coverScale;
  g.strokeStyle = COLORS.accent;
  g.beginPath();
  g.arc(0, 0, 0.213 * coverScale, 0, 7);
  g.stroke();
  g.lineWidth = 0.002 * coverScale;
  g.strokeStyle = '#c3c9ce';
  g.beginPath();
  g.arc(0, 0, 0.2045 * coverScale, 0, 7);
  g.stroke();
  for (let i = 0; i < 3; i++) {
    textOnArc(
      g,
      'JOULE',
      0.172 * coverScale,
      (i * Math.PI * 2) / 3,
      0.021 * coverScale,
      '#dfe3ea',
      700,
    );
  }
  g.strokeStyle = '#23252b';
  g.lineWidth = 3;
  for (let i = 0; i < 15; i++) {
    const a = (i * Math.PI * 2) / 15;
    g.beginPath();
    g.moveTo(Math.cos(a) * 0.07 * coverScale, Math.sin(a) * 0.07 * coverScale);
    g.lineTo(Math.cos(a + 0.1) * 0.13 * coverScale, Math.sin(a + 0.1) * 0.13 * coverScale);
    g.stroke();
  }
  const cover = toTexture(c);
  const coverB = spinBlur(c);
  const [w1, wg] = newCanvas(4, 4);
  wg.fillStyle = '#fff';
  wg.fillRect(0, 0, 4, 4);
  return {
    decals,
    side,
    sideB,
    cover,
    coverB,
    white: toTexture(w1),
    cv: newCanvas,
    tx: toTexture,
    set: setFont,
    arc: textOnArc,
    wall: paintSidewall,
  };
}

// ------------------------------------------------------------------ suspension arms
// The shape of an arm: a slim, streamlined section, one unit long, from its inner end at z = 0 to its outer end at z = 1.
function armGeometry(chord, thick) {
  const n = 12;
  const ring = [];
  for (let i = 0; i <= n; i++) {
    const t = (1 - Math.cos((Math.PI * i) / n)) / 2;
    const y =
      5 *
      (thick / chord) *
      (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4);
    ring.push([y * chord, (0.42 - t) * chord]);
  }
  for (let i = n - 1; i > 0; i--) {
    ring.push([-ring[i][0], ring[i][1]]);
  }
  const m = ring.length;
  const positions = [];
  const normals = [];
  const indices = [];
  const colors = [];
  for (const z of [0, 1]) {
    ring.forEach((q, i) => {
      const a = ring[(i + m - 1) % m];
      const b = ring[(i + 1) % m];
      const nx = -(b[1] - a[1]);
      const ny = b[0] - a[0];
      const l = Math.hypot(nx, ny) || 1;
      positions.push(q[0], q[1], z);
      normals.push(nx / l, ny / l, 0);
      colors.push(0.9, 0, 0, 1);
    });
  }
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    indices.push(i, i + m, j, j, i + m, j + m);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  g.setIndex(indices);
  return g;
}
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _u = new THREE.Vector3();

// Stretches and turns one arm so that it runs from inner to outer.
export function poseArm(mesh, inner, outer) {
  _d.subVectors(outer, inner);
  const length = _d.length();
  _d.divideScalar(length);
  _e.set(0, 0, 1).addScaledVector(_d, -_d.z).normalize();
  _u.crossVectors(_e, _d);
  mesh.matrix.makeBasis(_u, _e, _d.clone().multiplyScalar(length)).setPosition(inner);
  mesh.matrixAutoUpdate = false;
  mesh.matrixWorldNeedsUpdate = true;
}

// Adds the vertex color that every material reads: red is the baked shading.
export const withColor = (g, ao = 1) => {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    a[i * 4] = ao;
    a[i * 4 + 3] = 1;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 4));
  return g;
};

// The car.
//   nodes      meshes from the file, by part name
//   corners    front left, front right, rear left, rear right. Each has
//              k: front or rear, sg: 1 left or -1 right, hub: center of the wheel at rest,
//              g: moves with the suspension, spin: turns with the wheel, stat: does not turn, parts: by name,
//              arms: { name, m: mesh, o: outer end, i: inner end }
//   travel     how far each wheel has moved up, meters
//   fwFlap, rwFlap     the parts of the wings that the demos turn
export class Car {
  constructor(gltf, rig, materials) {
    this.materials = materials;
    this.rig = rig;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.nodes = {};
    this.travel = [0, 0, 0, 0];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      const node = o.parent && o.parent !== gltf.scene && o.parent.name ? o.parent.name : o.name;
      const name = (o.userData.node || node).replace(/_\d+$/, '');
      (this.nodes[name] ||= []).push(this.unpack(o));
    });
    // All meshes of one part in a group, kept as this[name] so that demos can hide or turn it.
    const addPart = n => {
      const g = new THREE.Group();
      g.name = n;
      (this.nodes[n] || []).forEach(m => g.add(m));
      this.body.add(g);
      this[n === 'body' ? 'bodywork' : n] = g; // this.body is the group that holds them all
      return g;
    };
    [
      'body',
      'fw_fixed',
      'fw_end',
      'rw_fixed',
      'rw_end',
      'floor_under',
      'floor_top',
      'fences',
      'plank',
      'halo',
      'cockpit',
      'driver',
      'mirrors',
      'fin',
      'details',
      'tail',
      'internals',
      'radiator',
      'decals',
      'panels',
    ].forEach(addPart);
    this.internals.visible = this.radiator.visible = false;
    this.decals.traverse(o => {
      o.castShadow = false;
      o.renderOrder = 8;
    });
    this.panels.traverse(o => {
      o.castShadow = false;
      o.renderOrder = 7;
    });
    // The same for a part that turns about a hinge at height y and position z.
    const addHinged = (n, y, z) => {
      const g = addPart(n);
      g.children.forEach(m => m.position.set(0, -y, -z));
      g.position.set(0, y, z);
      return g;
    };
    this.fwFlap = addHinged('fw_flap', 0.213, 2.492);
    this.rwFlap = addHinged('rw_flap', rig.hinge[0], rig.hinge[1]);
    this.rw_flap.traverse(o => {
      if (o.material?.name?.startsWith('decal')) {
        o.renderOrder = 8;
        o.castShadow = false;
      }
    });
    // corners: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right
    this.corners = [0, 1, 2, 3].map(i => {
      const k = i < 2 ? 'front' : 'rear';
      const sg = i % 2 ? -1 : 1;
      const [x, y, z] = rig.axle[k];
      const c = {
        k,
        sg,
        hub: new THREE.Vector3(x * sg, y, z),
        g: new THREE.Group(),
        spin: new THREE.Group(),
        stat: new THREE.Group(),
        parts: {},
      };
      for (const p of ['tyre', 'rim', 'nut', 'cover', 'disc']) {
        const g = (c.parts[p] = new THREE.Group());
        (this.nodes[`${k}_${p}`] || []).forEach(m => g.add(m.clone()));
        c.spin.add(g);
      }
      for (const p of ['caliper', 'drum', 'duct', 'upright', 'deflector']) {
        const g = (c.parts[p] = new THREE.Group());
        (this.nodes[`${k}_${p}`] || []).forEach(m => g.add(m.clone()));
        c.stat.add(g);
      }
      const flip = new THREE.Group();
      flip.add(c.spin);
      if (sg < 0) {
        flip.rotation.y = Math.PI;
        c.stat.scale.x = -1;
      }
      c.g.add(flip, c.stat);
      c.g.position.copy(c.hub);
      this.root.add(c.g);
      c.arms = rig.arms[k].arms.map(([name, o, n, ch, th]) => {
        const m = new THREE.Mesh(armGeometry(ch, th), materials.carbon);
        m.castShadow = true;
        m.name = name;
        this.root.add(m);
        return {
          name,
          m,
          o: new THREE.Vector3(o[0] * sg, o[1], o[2]),
          i: new THREE.Vector3(n[0] * sg, n[1], n[2]),
        };
      });
      return c;
    });
    // cooling gills on the sidepod tops
    this.gills = [];
    const slatGeometry = new THREE.BoxGeometry(1, 0.0022, 0.05);
    slatGeometry.translate(0, 0, -0.025);
    withColor(slatGeometry, 0.85);
    for (const [p, n, w] of rig.gills) {
      for (const sg of [1, -1]) {
        const h = new THREE.Group();
        const m = new THREE.Mesh(slatGeometry, materials.carbon);
        m.scale.x = w;
        m.castShadow = true;
        const N = new THREE.Vector3(n[0] * sg, n[1], n[2]).normalize();
        const z = new THREE.Vector3(0, 0, 1).addScaledVector(N, -N.z).normalize();
        const x = new THREE.Vector3().crossVectors(N, z);
        h.matrixAutoUpdate = false;
        h.matrix
          .makeBasis(x, N, z)
          .setPosition(p[0] * sg + N.x * 0.0022, p[1] + N.y * 0.0022, p[2] + N.z * 0.0022);
        const u = new THREE.Mesh(slatGeometry, materials.black);
        u.scale.set(w * 0.97, 0.3, 0.92);
        u.position.set(0, -0.0016, -0.002);
        h.add(u, m);
        this.body.add(h);
        this.gills.push(m);
      }
    }
    this.setGills(0.12);
    this.pose();
    // depth-only twin of the bodywork, so the glass shell shows its nearest surface only
    this.bodyMesh = this.bodywork.children[0];
    const dm = new THREE.MeshBasicMaterial({ colorWrite: false });
    dm.transparent = true;
    this.shellDepth = new THREE.Mesh(this.bodyMesh.geometry, dm);
    this.shellDepth.renderOrder = 5;
    this.shellDepth.visible = false;
    this.body.add(this.shellDepth);
    this.finMesh = this.fin.children[0];
  }

  unpack(source) {
    // quantized attributes back to meters in car space
    const packed = source.geometry;
    const geometry = new THREE.BufferGeometry();
    const v = new THREE.Vector3();
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(source.matrixWorld);
    const P = packed.attributes.position;
    const N = packed.attributes.normal;
    const n = P.count;
    const outP = new Float32Array(n * 3);
    const outN = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(P, i)
        .applyMatrix4(source.matrixWorld)
        .toArray(outP, i * 3);
      v.fromBufferAttribute(N, i)
        .applyMatrix3(normalMatrix)
        .normalize()
        .toArray(outN, i * 3);
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(outP, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(outN, 3));
    geometry.setAttribute('color', packed.attributes.color);
    if (packed.attributes.uv) {
      const uv = packed.attributes.uv;
      const a = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        a[i * 2] = uv.getX(i);
        a[i * 2 + 1] = uv.getY(i);
      }
      geometry.setAttribute('uv', new THREE.BufferAttribute(a, 2));
    } else {
      geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    }
    geometry.setIndex(packed.index);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(
      geometry,
      this.materials[source.material.name] || this.materials.metal,
    );
    if (!this.materials[source.material.name]) console.warn('no material', source.material.name);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = source.material.name;
    return mesh;
  }

  // a: 0 shut, 1 fully open.
  setGills(a) {
    this.gills.forEach(m => (m.rotation.x = 0.04 + a * 0.62));
  }

  pose() {
    // wheel travel (m) moves uprights; arms follow from their fixed inboard pivots
    this.body.updateMatrix();
    this.corners.forEach((c, i) => {
      const t = this.travel[i];
      c.g.position.set(c.hub.x, c.hub.y + t, c.hub.z);
      for (const a of c.arms) {
        _a.copy(a.i).applyMatrix4(this.body.matrix);
        _b.copy(a.o);
        _b.y += t;
        poseArm(a.m, _a, _b);
      }
    });
  }

  // true: hubs only, because the pit stop brings its own wheels.
  bare(on) {
    for (const c of this.corners) {
      for (const p of ['tyre', 'rim', 'nut', 'cover']) {
        c.parts[p].visible = !on;
      }
    }
  }

  // a: how far the wheels have turned, radians. The right-hand ones are turned round, so they spin the
  // other way.
  spinWheels(a) {
    this.corners.forEach(c => (c.spin.rotation.x = c.sg > 0 ? a : -a));
  }

  // Turns the engine cover and sidepods (shell) or the nose to glass, 0 to 1, and shows what is inside.
  glass(shell, nose) {
    carUniforms.uShell.value = shell;
    carUniforms.uNoseX.value = nose;
    const on = shell > 0.001 || nose > 0.001;
    this.internals.visible = this.radiator.visible = shell > 0.001 || nose > 0.001;
    const p = this.materials.paint;
    if (p.transparent !== on) {
      p.transparent = on;
      p.depthWrite = !on;
      p.needsUpdate = true;
      this.bodyMesh.renderOrder = on ? 6 : 0;
      this.finMesh.renderOrder = on ? 6 : 0;
      this.shellDepth.visible = on;
    }
  }
}
