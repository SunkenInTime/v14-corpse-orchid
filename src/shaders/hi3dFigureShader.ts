/**
 * Painterly V14 shader for Hi3D v3.0 GLB character meshes (`arima-hi3d.glb`).
 * Preserves the GLB's high-resolution albedo texture (white CCG trench coat, dark trousers/tie,
 * silver-white hair, thin glasses) while running it through the clearing's exact paintStep
 * lighting planes, backlit Reaper slate shadow grading, overhead god-ray highlights,
 * scarlet spider-lily bounce, subtle live coat-hem wind sway, and feathered white halo.
 */
import * as THREE from 'three';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import { NOISE_GLSL, SHARED_UNIFORMS_GLSL, SURFACE_COMMON_GLSL, paint } from './common.ts';
import { WIND_GLSL } from './spiderLilyShader.ts';

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uv;

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uShell;
uniform float uMinY;
uniform float uHeight;

${SHARED_UNIFORMS_GLSL}
${NOISE_GLSL}
${WIND_GLSL}

out vec3 vWorldPos;
out vec3 vWorldNorm;
out vec3 vLocal;
out vec2 vUv;
out float vNormY;

void main() {
  vec3 p = position;
  vec3 n = normal;
  // Normalized vertical height [0..1] from soles (0) to crown of head (1)
  float ny = clamp((p.y - uMinY) / max(0.001, uHeight), 0.0, 1.0);

  // Subtle heavy-gabardine coat hem billow synced to the lily field wind:
  // Acts ONLY on the lower flared coat skirt extending outward from the central leg axis (r > 0.14)
  // so legs, feet, torso, arms, and head remain hauntingly motionless!
  float rHoriz = length(p.xz);
  float skirtMask = smoothstep(0.56, 0.22, ny) * smoothstep(0.05, 0.14, ny) * smoothstep(0.14, 0.34, rHoriz);
  float hairMask  = smoothstep(0.89, 0.98, ny) * smoothstep(0.07, 0.14, rHoriz);
  float w = clamp(skirtMask + hairMask * 0.35, 0.0, 1.0);

  vec3 root = modelMatrix[3].xyz;
  mat3 toWorld = mat3(modelMatrix);
  mat3 toLocal = transpose(toWorld);

  if (w > 0.001) {
    vec2 gust = windField(root.xz, uTime * 0.8, 0.37, 0.0) * uWind;
    vec3 dW = vec3(gust.x, 0.0, gust.y) * 0.18 * w;
    float ang = atan(p.x, p.z);
    float roll = sin(ang * 2.0 - ny * 5.2 - uTime * 0.95) * 0.65
               + sin(ang * 3.0 + ny * 3.1 - uTime * 0.62 + 1.1) * 0.35;
    float swell = roll * 0.018 * skirtMask * clamp(uWind, 0.0, 2.0);
    dW.y += length(gust) * 0.03 * skirtMask;
    p += (toLocal * dW) + n * swell;
  }

  // Halo inflation shell strictly on upper silhouette (collar, shoulders, hair)
  float shellMask = smoothstep(0.68, 0.86, ny);
  p += n * uShell * shellMask;

  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(toWorld * n);
  vLocal = p;
  vUv = uv;
  vNormY = ny;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;
in vec3 vLocal;
in vec2 vUv;
in float vNormY;
out vec4 fragColor;

uniform vec3 cameraPosition;
uniform vec3 uBeamDir;
uniform sampler2D uMap;
uniform float uHasMap;

${SURFACE_COMMON_GLSL}

const vec3 C_DEEP      = ${paint('#1A222E')};
const vec3 C_SHADOW    = ${paint('#313E50')};
const vec3 C_COOL      = ${paint('#3B4C66')};
const vec3 RED_BOUNCE  = ${paint('#B82832')};
const vec3 RIM_SILVER  = ${paint('#EEF2F6')};
const vec3 RIM_IVORY   = ${paint('#FFF9EC')};

void main() {
  vec3 N = normalize(vWorldNorm);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  vec3 G = normalize(uBeamDir);
  float ray = clamp(uGodRay, 0.0, 2.0) * uFigure.w;

  // Sample Hi3D base color texture (convert sRGB -> linear)
  vec3 texSrgb = uHasMap > 0.5 ? texture(uMap, vUv).rgb : vec3(0.84, 0.86, 0.88);
  vec3 albedo = pow(max(texSrgb, vec3(0.0)), vec3(2.2));
  float albedoLum = dot(albedo, vec3(0.2126, 0.7152, 0.0722));

  // Cylindrical painterly brush field matching the pillars & clearing
  float ang = atan(vLocal.x, vLocal.z);
  vec2 pS = vec2(ang / 6.28318531 * 28.0 * 0.055, vNormY * 1.85);
  vec4 sA = strokeLayer(pS, vec2(0.055, 0.20), 0.08, 0.5, 41.0, 28.0);
  vec4 sB = strokeLayer(pS * 1.9 + vec2(0.0, 0.37), vec2(0.055, 0.20), 0.5, 0.9, 57.0, 28.0);
  float gesture = fbm(vWorldPos * vec3(2.8, 1.6, 2.8) + 5.1) - 0.5;
  float lostFound = smoothstep(0.36, 0.64, fbm(vWorldPos * vec3(3.8, 2.2, 3.8) + 17.0));
  float strokeOff = sA.x * 0.75 + sB.x * 0.40;

  // Directional clearing key + cathedral overhead god ray (HEAVILY BACKLIT REAPER SILHOUETTE!)
  // Because the blazing white void is behind Arima, his body facing Kaneki stays in deep, serene,
  // dark slate-ink shadow (matching 20261203_133701 (2).jpg) rather than turning pale white —
  // only tight fold crests and the razor-crisp outer silhouette rim catch bright white light!
  float key = dot(N, KEY_L) * 0.5 + 0.5;
  float shaft = max(dot(N, G), 0.0) * ray;
  float grazingBack = pow(1.0 - NdotV, 2.0);
  float signal = key * 0.34 + shaft * 0.24 + grazingBack * 0.32;

  float eT, eH, eP;
  float tTerm = paintStep(signal, 0.58, 0.05, strokeOff,        lostFound, gesture, eT);
  float tHalf = paintStep(signal, 0.74, 0.05, strokeOff * 0.85, lostFound, gesture, eH);
  float tPeak = paintStep(signal, 0.88, 0.04, strokeOff * 0.65, lostFound, gesture, eP);

  // Subtle top-down shadow fold definition so drapery pleats stay crisp inside the dark silhouette
  float skyFill = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  float eS1;
  float tS1 = paintStep(skyFill, 0.50, 0.06, strokeOff, lostFound, gesture, eS1);

  // Deep backlit Reaper shadow palette:
  // Preserves subtle material distinction (white coat vs darker trousers/tie vs silver hair)
  // while keeping the entire camera-facing figure unmistakably dark & shadowed!
  float matTone = mix(0.28, 1.0, sqrt(clamp(albedoLum, 0.0, 1.0)));
  vec3 shadowCol = mix(vec3(0.06, 0.08, 0.11), C_DEEP * 1.15, matTone);
  vec3 shadowHi  = mix(vec3(0.11, 0.14, 0.19), C_SHADOW * 1.05, matTone);
  vec3 midCol    = mix(vec3(0.18, 0.23, 0.30), albedo * vec3(0.42, 0.48, 0.56), 0.65);
  vec3 litCol    = mix(vec3(0.32, 0.38, 0.46), albedo * vec3(0.76, 0.80, 0.85), 0.72);
  vec3 peakCol   = mix(albedo * 1.05, vec3(0.96, 0.97, 0.96), 0.45);

  vec3 col = mix(shadowCol, shadowHi, tS1 * 0.72);
  col = mix(col, midCol, tTerm * 0.85);
  col = mix(col, litCol, tHalf * 0.82);
  col = mix(col, peakCol, tPeak * 0.75);

  // Cool terminator hue shift matching the steel pillars
  float hueK = clamp(uHue, 0.0, 1.6);
  float tCool = (1.0 - tTerm) * smoothstep(0.36, 0.56, signal);
  col = mix(col, mix(col, C_COOL * 0.78, 0.52), tCool * 0.40 * hueK);

  // Subtle scarlet bounce thrown upward from the red spider lilies onto the shadowed lower coat hem
  float redUnder = crimsonLocal(vWorldPos.xz) * (1.0 - smoothstep(0.08, 1.05, vWorldPos.y)) * clamp(-N.y * 0.55 + 0.5, 0.0, 1.0);
  col = mix(col, col * vec3(1.18, 0.82, 0.86) + RED_BOUNCE * 0.10, redUnder * 0.50 * (1.0 - tTerm));

  // Crisp feathered white backlit rim halo tracing ONLY the very outer silhouette edge (head, hair, shoulders, coat)
  float fres = pow(1.0 - NdotV, 3.1);
  float rimLight = 0.32 + 0.82 * clamp(dot(N, G) * 0.75 + 0.28, 0.0, 1.0) * ray
                 + 0.55 * clamp(dot(N, KEY_L) + 0.22, 0.0, 1.0);
  float upperBoost = 0.68 + 0.52 * smoothstep(0.55, 0.92, vNormY);
  float eR;
  float tRim = paintStep(fres * rimLight * upperBoost, 0.28, 0.045, strokeOff * 0.85, lostFound, 0.0, eR);
  vec3 rimCol = mix(RIM_SILVER, RIM_IVORY, clamp(dot(N, G) * ray, 0.0, 1.0));
  col = mix(col, rimCol, tRim * mix(0.45, 0.92, smoothstep(0.06, 0.55, albedoLum)));

  // Tactile brush texture strictly in the transition lines
  float edgeZone = clamp(eT + eH * 0.7 + eP * 0.5 + eR * 0.6 + eS1 * 0.45, 0.0, 1.0);
  col += (sA.x * 0.04 + sB.x * 0.02) * edgeZone * uBristle * vec3(0.84, 0.90, 1.0);
  col *= 1.0 + gesture * 0.04;

  // Keep silhouette dark & crisp even at distance (cut through white fog slightly slower so he anchors Kaneki POV!)
  vec3 fogged = finishColor(col, vWorldPos, cameraPosition);
  vec3 unFogged = finishColor(col, cameraPosition + normalize(vWorldPos - cameraPosition) * min(length(vWorldPos - cameraPosition), 6.0), cameraPosition);
  fragColor = vec4(mix(fogged, unFogged, 0.42), 1.0);
}
`;

const HALO_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;
in vec3 vLocal;
in float vNormY;
out vec4 fragColor;
uniform vec3 cameraPosition;
uniform vec3 uBeamDir;
${SHARED_UNIFORMS_GLSL}
${NOISE_GLSL}
void main() {
  vec3 N = normalize(vWorldNorm);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float nv = abs(dot(N, V));
  float a = smoothstep(0.02, 0.55, nv);
  float top = smoothstep(0.70, 0.94, vNormY);
  float feather = 0.65 + 0.35 * vnoise(vec3(vWorldPos * 20.0 + uTime * 0.3));
  float lit = 0.45 + 0.55 * max(dot(N, normalize(uBeamDir)), 0.0);
  a *= (0.30 + 0.70 * top) * feather * lit * clamp(uGodRay, 0.0, 2.0) * uFigure.w * 0.58;
  fragColor = vec4(vec3(1.0, 0.99, 0.965) * a, 1.0 - a);
}
`;

export function createHi3dFigureMaterial(
  shared: SharedUniforms,
  beamDir: THREE.Vector3,
  map: THREE.Texture | null,
  minY: number,
  height: number,
): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      ...shared,
      uShell: { value: 0 },
      uBeamDir: { value: beamDir.clone() },
      uMap: { value: map },
      uHasMap: { value: map ? 1 : 0 },
      uMinY: { value: minY },
      uHeight: { value: height },
    },
    side: THREE.DoubleSide,
  });
  mat.name = 'arima-hi3d';
  return mat;
}

export function createHi3dHaloMaterial(
  shared: SharedUniforms,
  beamDir: THREE.Vector3,
  minY: number,
  height: number,
): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: HALO_FRAG,
    uniforms: {
      ...shared,
      uShell: { value: 0.020 },
      uBeamDir: { value: beamDir.clone() },
      uMinY: { value: minY },
      uHeight: { value: height },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.SrcAlphaFactor,
  });
  mat.name = 'arima-hi3d-halo';
  return mat;
}
