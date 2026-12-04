/**
 * Kishou Arima, painted into the same world as the steel and the lilies: the v7 paintStep
 * value planes and stroke field, the same tone curve and haze.
 *
 * He wears his pale white CCG Investigator long trench coat over a dark charcoal suit,
 * crisp white dress shirt, dark tie, slim dark trousers and Oxford shoes, with his signature
 * white-silver windswept hair and thin silver-rimmed glasses. Backlit by the clearing and
 * overhead shaft of light, his camera-facing side falls into serene cool slate shadow so he
 * reads as the quiet Reaper silhouette against the white mist, while his white-silver hair,
 * glasses rim, upturned collar, shoulders and fold crests catch luminous ivory light and
 * Ishida's feathered white halo.
 *
 * Wind: the skirt and loose hair (aWind) move with the lily field's own wind field, slowed
 * and weighted for heavy cloth: broad gust swells plus a slow billow travelling down and
 * around the hem. Everything above the waist stays eerily still.
 */
import * as THREE from 'three';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import { NOISE_GLSL, SHARED_UNIFORMS_GLSL, SURFACE_COMMON_GLSL, paint } from './common.ts';
import { WIND_GLSL } from './spiderLilyShader.ts';

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in float aPart;
in float aWind;
in float aAO;
in float aEdge;
in float aIris;

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
uniform float uShell;     // > 0: the halo shell, inflated along the normal by this many metres

${SHARED_UNIFORMS_GLSL}
${NOISE_GLSL}
${WIND_GLSL}

out vec3 vWorldPos;
out vec3 vWorldNorm;
out vec3 vLocal;
out float vPart;
out float vAO;
out float vEdge;
out float vWind;
out float vIris;

void main() {
  vec3 p = position;
  vec3 n = normal;
  vec3 root = modelMatrix[3].xyz;
  mat3 toWorld = mat3(modelMatrix);
  mat3 toLocal = transpose(toWorld);     // rotation only: the figure is never scaled

  // Heavy cloth: no flutter, only the gust swell and the slow ripple of the field's wind.
  bool hair = aPart > 3.5 && aPart < 4.5;
  float w = hair ? aWind : pow(aWind, 1.5);
  vec2 gust = windField(root.xz, uTime * (hair ? 1.0 : 0.8), 0.37, hair ? aWind * 0.6 : 0.0) * uWind;
  vec3 dW = vec3(gust.x, 0.0, gust.y) * (hair ? 0.10 : 0.34) * w;
  // a slow billow rolling down and around the skirt; the cloth swells out along its normal
  float ang = atan(p.x, p.z);
  float roll = sin(ang * 2.0 - p.y * 3.2 - uTime * 0.95) * 0.6 + sin(ang * 3.0 + p.y * 1.7 - uTime * 0.6 + 1.3) * 0.4;
  float swell = roll * 0.028 * w * (hair ? 0.3 : 1.0) * clamp(uWind, 0.0, 2.0);
  // the hem lifts a little as the gust takes it
  dW.y += length(gust) * 0.05 * w * w;
  vec3 localMove = toLocal * dW;
  if (!hair) {
    // Rear coat panels rest against his calves: keep forward (+Z) gust push from clipping into his legs.
    float frontFree = smoothstep(-0.04, 0.18, p.z);
    if (localMove.z > 0.0) localMove.z *= mix(0.06, 1.0, frontFree);
    localMove.x *= mix(0.35, 1.0, frontFree);
    swell = mix(max(swell, 0.0), swell, frontFree);
  }
  p += localMove + n * swell;
  // lean the normal with the billow, so the folds' light moves with the cloth
  vec3 dRoll = vec3(cos(ang), 0.0, -sin(ang)) * cos(ang * 2.0 - p.y * 3.2 - uTime * 0.95);
  n = normalize(n - dRoll * 0.35 * w * clamp(uWind, 0.0, 2.0));

  // halo shell: hair, upturned collar, shoulders and coat edge only (skip skin/ear, eyes, glasses)
  float isFaceOrGlasses = (step(2.5, aPart) * step(aPart, 3.5)) + step(4.5, aPart);
  float shellMask = clamp(smoothstep(1.32, 1.5, p.y) + aEdge * 0.6, 0.0, 1.0) * (1.0 - clamp(isFaceOrGlasses, 0.0, 1.0));
  p += n * uShell * shellMask;

  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(toWorld * n);
  vLocal = p;
  vPart = aPart;
  vAO = aAO;
  vEdge = aEdge;
  vWind = aWind;
  vIris = aIris;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;
in vec3 vLocal;
in float vPart;
in float vAO;
in float vEdge;
in float vWind;
in float vIris;
out vec4 fragColor;
uniform vec3 cameraPosition;
uniform vec3 uBeamDir;       // world direction from his feet up toward the shaft's source

${SURFACE_COMMON_GLSL}

// white CCG trench coat: pale ivory light on lit crests, deep backlit Reaper slate on the shadow side
const vec3 C_PEAK      = ${paint('#F7F5EE')};
const vec3 C_LIGHT     = ${paint('#DDE2E7')};
const vec3 C_MID       = ${paint('#8694A4')};
const vec3 C_SHADOW    = ${paint('#313E50')};
const vec3 C_SHADOW_HI = ${paint('#4C5C72')};
const vec3 RED_BOUNCE  = ${paint('#B0343A')};
const vec3 C_DEEP      = ${paint('#1A222E')};
const vec3 C_COOL      = ${paint('#3B4C66')};
// coat lining
const vec3 L_SHADOW = ${paint('#1D2430')};
const vec3 L_LIGHT  = ${paint('#4D5A6C')};
// dark CCG suit jacket, tie, trousers and Oxford shoes
const vec3 S_SHADOW = ${paint('#0E1218')};
const vec3 S_MID    = ${paint('#1B222C')};
const vec3 S_LIGHT  = ${paint('#3C4756')};
// pale cool aristocratic skin, kept serenely shadowed in half-profile
const vec3 K_SHADOW = ${paint('#5C565E')};
const vec3 K_MID    = ${paint('#948A8C')};
const vec3 K_LIGHT  = ${paint('#D9CEC8')};
// Arima's white-silver hair: cool moonlit silver-slate in backlit shadow, luminous platinum-white in light
const vec3 H_DEEP      = ${paint('#323E4F')};
const vec3 H_SHADOW    = ${paint('#58697F')};
const vec3 H_SHADOW_HI = ${paint('#8294AA')};
const vec3 H_MID       = ${paint('#B8C4D4')};
const vec3 H_LIGHT     = ${paint('#EBF0F6')};
const vec3 H_PEAK      = ${paint('#FAFCFE')};
// eyes: serene slate-charcoal iris & cool shadowed sclera
const vec3 E_SCLERA_S  = ${paint('#828C98')};
const vec3 E_SCLERA_L  = ${paint('#DCE2E8')};
const vec3 E_IRIS_S    = ${paint('#181E27')};
const vec3 E_IRIS_L    = ${paint('#445163')};
// thin silver-rimmed glasses
const vec3 G_SHADOW    = ${paint('#252F3D')};
const vec3 G_MID       = ${paint('#A9B7C7')};
const vec3 G_LIGHT     = ${paint('#F6FAFF')};
// crisp white dress shirt collar beneath the coat
const vec3 W_SHADOW    = ${paint('#5A6678')};
const vec3 W_MID       = ${paint('#B4BFC9')};
const vec3 W_LIGHT     = ${paint('#F0F3F6')};
// rim: silver-white from the clearing, ivory where the shaft from above lands
const vec3 RIM_SILVER = ${paint('#EEF1F4')};
const vec3 RIM_IVORY  = ${paint('#FFF9EC')};

void main() {
  vec3 N = normalize(vWorldNorm);
  vec3 V = normalize(cameraPosition - vWorldPos);
  bool inside = dot(N, V) < 0.0;
  if (inside) N = -N;
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  vec3 G = normalize(uBeamDir);
  float ray = clamp(uGodRay, 0.0, 2.0) * uFigure.w;

  int part = int(vPart + 0.5);
  if (inside && part == 0) part = 1;   // the reverse of the coat is lining

  // ---------------- brush field, wrapped around the body ----------------
  // u runs around him in 28 stroke cells; strokes hang near vertical like the drape.
  float ang = atan(vLocal.x, vLocal.z);
  vec2 pS = vec2(ang / 6.28318531 * 28.0 * 0.055, vLocal.y);
  vec4 sA = strokeLayer(pS, vec2(0.055, 0.20), 0.08, 0.5, 41.0, 28.0);
  vec4 sB = strokeLayer(pS * 1.9 + vec2(0.0, 0.37), vec2(0.055, 0.20), 0.5, 0.9, 57.0, 28.0);
  float gesture = fbm(vLocal * vec3(3.0, 1.6, 3.0) + 5.1) - 0.5;
  float lostFound = smoothstep(0.36, 0.64, fbm(vLocal * vec3(4.0, 2.2, 4.0) + 17.0));
  float strokeOff = sA.x * 0.8 + sB.x * 0.45;

  // ---------------- light ----------------
  float key = (dot(N, KEY_L) * 0.5 + 0.5);
  float shaft = max(dot(N, G), 0.0) * ray;
  float occl = mix(0.35, 1.0, vAO);
  float signal = key * 0.62 * occl + shaft * 0.42 * occl + vEdge * shaft * 0.12;
  // the cloth hangs in front of the light: the camera side sinks a little
  signal -= (1.0 - smoothstep(-0.2, 0.6, dot(N, KEY_L))) * 0.06;

  float eT, eH, eP;
  float tTerm = paintStep(signal, 0.46, 0.05, strokeOff,        lostFound, gesture, eT);
  float tHalf = paintStep(signal, 0.62, 0.05, strokeOff * 0.85, lostFound, gesture, eH);
  float tPeak = paintStep(signal, 0.80, 0.04, strokeOff * 0.65, lostFound, gesture, eP);
  float fold = clamp(1.0 - vAO, 0.0, 1.0);
  float hueK = clamp(uHue, 0.0, 1.6);

  // ---------------- the shadow side has its own planes ----------------
  // Most of him faces away from the light, so the folds must read inside the shadow: the
  // white canopy above fills every upward-facing plane, the deep pleats stay deep.
  float sky = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  float fill = (sky * 0.78 + (1.0 - abs(N.y)) * 0.12) * mix(0.15, 1.0, vAO * vAO);
  float eS1, eS2;
  float tS1 = paintStep(fill, 0.36, 0.05, strokeOff,        lostFound, gesture, eS1);
  float tS2 = paintStep(fill, 0.58, 0.05, strokeOff * 0.8,  lostFound, gesture, eS2);
  // scarlet light thrown up from the drift he stands in, on the undersides of the hem
  float redUnder = crimsonLocal(vWorldPos.xz) * (1.0 - smoothstep(0.1, 1.1, vWorldPos.y)) * clamp(-N.y * 0.6 + 0.5, 0.0, 1.0);

  vec3 col;
  if (part == 0) {
    col = mix(C_DEEP, C_SHADOW, tS1);
    col = mix(col, C_SHADOW_HI, tS2 * 0.85);
    col = mix(col, C_DEEP * 0.85, fold * fold * 0.7);
    col = mix(col, C_MID, tTerm);
    col = mix(col, C_LIGHT, tHalf);
    col = mix(col, C_PEAK, tPeak * 0.9);
    // the core shadow leans cool at the terminator, like the steel
    float tCool = (1.0 - tTerm) * smoothstep(0.30, 0.45, signal);
    col = mix(col, C_COOL, tCool * 0.45 * hueK);
  } else if (part == 1) {
    col = mix(L_SHADOW * mix(1.0, 0.7, fold), mix(L_SHADOW, L_LIGHT, 0.45), tS1 * 0.8);
    col = mix(col, L_LIGHT, tTerm * 0.7 + tHalf * 0.3);
  } else if (part == 2) {
    col = mix(S_SHADOW, mix(S_SHADOW, S_MID, 0.6), tS1);
    col = mix(col, S_MID, tTerm);
    col = mix(col, S_LIGHT, tHalf * 0.8);
  } else if (part == 3) {
    col = mix(K_SHADOW * 0.85, K_SHADOW, tS1);
    col = mix(col, K_MID, tTerm * 0.8);
    col = mix(col, K_LIGHT, tHalf * 0.6);
  } else if (part == 4) {
    // Arima's white-silver hair: reads crisp cool-silver on the backlit side, bright platinum in light
    col = mix(H_DEEP, H_SHADOW, tS1);
    col = mix(col, H_SHADOW_HI, tS2 * 0.85);
    col = mix(col, H_MID, tTerm);
    col = mix(col, H_LIGHT, tHalf);
    col = mix(col, H_PEAK, tPeak * 0.92);
  } else if (part == 5) {
    vec3 sclera = mix(E_SCLERA_S, E_SCLERA_L, tTerm * 0.6 + tHalf * 0.4);
    vec3 irisCol = mix(E_IRIS_S, E_IRIS_L, tTerm * 0.5 + tHalf * 0.5);
    col = mix(sclera, irisCol, smoothstep(0.15, 0.85, vIris));
    vec3 H = normalize(V + G);
    col += vec3(0.95, 0.97, 1.0) * pow(max(dot(N, H), 0.0), 48.0) * (0.28 + 0.35 * ray);
  } else if (part == 6) {
    // Arima's thin silver-rimmed glasses: crisp brushed metal catching a fine glint
    col = mix(G_SHADOW, G_MID, clamp(tS1 * 0.6 + tTerm * 0.7, 0.0, 1.0));
    col = mix(col, G_LIGHT, tHalf);
    vec3 H = normalize(V + normalize(G + KEY_L * 0.5));
    float spec = pow(max(dot(N, H), 0.0), 36.0);
    col += vec3(0.98, 0.99, 1.0) * spec * (0.55 + 0.45 * ray);
  } else {
    // Crisp white dress shirt collar peeking at the throat
    col = mix(W_SHADOW, W_MID, clamp(tS1 * 0.5 + tTerm * 0.8, 0.0, 1.0));
    col = mix(col, W_LIGHT, tHalf);
  }

  col = mix(col, col * vec3(1.18, 0.86, 0.88) + RED_BOUNCE * 0.12, redUnder * 0.6 * (1.0 - tTerm));

  // ---------------- feathered rim ----------------
  // Back light wraps every silhouette edge; the shaft from above makes the top of him glow
  // ivory, the clearing's key the side away from Kaneki. Stroke offsets feather its inner edge.
  float fres = pow(1.0 - NdotV, 2.2);
  float rimLight = 0.28 + 0.75 * clamp(dot(N, G) * 0.8 + 0.25, 0.0, 1.0) * ray + 0.55 * clamp(dot(N, KEY_L) + 0.25, 0.0, 1.0);
  float rimRaw = fres * rimLight * (0.75 + 0.5 * vEdge) * mix(0.55, 1.0, vAO);
  float eR;
  float tRim = paintStep(rimRaw, 0.30, 0.05, strokeOff * 0.9, lostFound, 0.0, eR);
  vec3 rimCol = mix(RIM_SILVER, RIM_IVORY, clamp(dot(N, G) * ray, 0.0, 1.0));
  float rimAmt = part == 2 ? 0.45 : (part == 4 ? 0.95 : (part == 6 ? 1.0 : (part == 3 ? 0.55 : (part == 5 ? 0.15 : 0.9))));
  if (part == 1) rimAmt = 0.35;
  col = mix(col, rimCol, tRim * rimAmt);

  // texture only at the transitions (keep glasses and eyes clean)
  float painterly = (part == 5 || part == 6) ? 0.15 : 1.0;
  float edgeZone = clamp(eT + eH * 0.7 + eP * 0.5 + eR * 0.6 + (eS1 + eS2) * 0.5, 0.0, 1.0);
  col += (sA.x * 0.05 + sB.x * 0.03) * edgeZone * uBristle * painterly * vec3(0.85, 0.9, 1.0);
  col *= 1.0 + gesture * 0.05 * painterly;
  // occlusion into deep slate, never black or brown
  col = mix(C_DEEP * 0.8, col, mix(1.0, vAO, part == 6 ? 0.25 : 0.55));

  fragColor = vec4(finishColor(col, vWorldPos, cameraPosition), 1.0);
}
`;

/**
 * The halo: a thin shell inflated around his head, shoulders and crest lines, drawn from
 * behind, so a soft feathered glow hugs the outside of his silhouette (brightest against
 * the steel; against the white it is a lift toward pure ivory).
 */
const HALO_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;
in vec3 vLocal;
in float vPart;
in float vAO;
in float vEdge;
in float vWind;
out vec4 fragColor;
uniform vec3 cameraPosition;
uniform vec3 uBeamDir;
${SHARED_UNIFORMS_GLSL}
${NOISE_GLSL}
void main() {
  vec3 N = normalize(vWorldNorm);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float nv = abs(dot(N, V));
  // strongest hugging the body, gone at the shell's own outline
  float a = smoothstep(0.02, 0.55, nv);
  float top = smoothstep(1.3, 1.75, vLocal.y);
  float feather = 0.65 + 0.35 * vnoise(vec3(vLocal * 22.0 + uTime * 0.3));
  float lit = 0.45 + 0.55 * max(dot(N, normalize(uBeamDir)), 0.0);
  a *= (0.35 + 0.65 * top) * feather * lit * clamp(uGodRay, 0.0, 2.0) * uFigure.w * 0.6;
  // lift toward ivory: out = ivory * a + dst * (1 - a)
  fragColor = vec4(vec3(1.0, 0.99, 0.965) * a, 1.0 - a);
}
`;

export function createFigureMaterial(shared: SharedUniforms, beamDir: THREE.Vector3): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { ...shared, uShell: { value: 0 }, uBeamDir: { value: beamDir.clone() } },
    side: THREE.DoubleSide,
  });
  mat.name = 'figure';
  return mat;
}

export function createFigureHaloMaterial(shared: SharedUniforms, beamDir: THREE.Vector3): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: HALO_FRAG,
    uniforms: { ...shared, uShell: { value: 0.022 }, uBeamDir: { value: beamDir.clone() } },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.SrcAlphaFactor,
  });
  mat.name = 'figure-halo';
  return mat;
}
