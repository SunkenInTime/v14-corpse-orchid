/**
 * Painted metallic shader for Kishou Arima's Koukaku Quinque **IXA** (lance-sword mode).
 * Shares the V14 clearing's paintStep value planes, overhead god ray gleam, scarlet lily
 * under-bounce near the tip, and finishColor fog so IXA sits natively in Arima's hand.
 */
import * as THREE from 'three';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import { SURFACE_COMMON_GLSL, paint } from './common.ts';

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in float aAO;
in float aEdge;
in float aPart;

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;

out vec3 vWorldPos;
out vec3 vWorldNorm;
out vec3 vLocal;
out float vAO;
out float vEdge;
out float vPart;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(mat3(modelMatrix) * normal);
  vLocal = position;
  vAO = aAO;
  vEdge = aEdge;
  vPart = aPart;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;
in vec3 vLocal;
in float vAO;
in float vEdge;
in float vPart;
out vec4 fragColor;

uniform vec3 cameraPosition;
uniform vec3 uBeamDir;

${SURFACE_COMMON_GLSL}

// Bare gleaming silver-steel lance blade (part 0)
const vec3 B_DEEP   = ${paint('#18202B')};
const vec3 B_SHADOW = ${paint('#324154')};
const vec3 B_MID    = ${paint('#8091A3')};
const vec3 B_LIGHT  = ${paint('#DCE4EC')};
const vec3 B_PEAK   = ${paint('#FAFDFE')};

// Dark mechanical gun-sword guard/shroud (part 1)
const vec3 H_DEEP   = ${paint('#11161E')};
const vec3 H_SHADOW = ${paint('#222B38')};
const vec3 H_MID    = ${paint('#465466')};
const vec3 H_LIGHT  = ${paint('#94A3B3')};

// Wrapped dark tactical hilt grip (part 2)
const vec3 G_SHADOW = ${paint('#0D1015')};
const vec3 G_LIGHT  = ${paint('#262E3A')};

const vec3 RED_BOUNCE = ${paint('#C81E28')};
const vec3 RIM_IVORY  = ${paint('#FFF9EE')};

void main() {
  vec3 N = normalize(vWorldNorm);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  vec3 G = normalize(uBeamDir);
  float ray = clamp(uGodRay, 0.0, 2.0) * uFigure.w;

  int part = int(vPart + 0.5);

  float key = dot(N, KEY_L) * 0.5 + 0.5;
  float shaft = max(dot(N, G), 0.0) * ray;
  float occl = mix(0.4, 1.0, vAO);
  float signal = key * 0.58 * occl + shaft * 0.45 * occl + vEdge * 0.10;

  float eT, eH, eP;
  float tTerm = paintStep(signal, 0.42, 0.04, 0.0, 0.35, 0.0, eT);
  float tHalf = paintStep(signal, 0.64, 0.04, 0.0, 0.35, 0.0, eH);
  float tPeak = paintStep(signal, 0.82, 0.03, 0.0, 0.35, 0.0, eP);

  vec3 col;
  if (part == 0) {
    col = mix(B_DEEP, B_SHADOW, clamp(vAO, 0.0, 1.0));
    col = mix(col, B_MID, tTerm);
    col = mix(col, B_LIGHT, tHalf);
    col = mix(col, B_PEAK, tPeak);
    // Razor steel specular gleam from the overhead god ray + clearing key
    vec3 H1 = normalize(V + normalize(G + KEY_L * 0.6));
    float spec = pow(max(dot(N, H1), 0.0), 42.0);
    col += vec3(0.98, 0.99, 1.0) * spec * (0.45 + 0.65 * ray);
  } else if (part == 1) {
    col = mix(H_DEEP, H_SHADOW, clamp(vAO, 0.0, 1.0));
    col = mix(col, H_MID, tTerm);
    col = mix(col, H_LIGHT, tHalf * 0.85);
    vec3 H2 = normalize(V + G);
    col += vec3(0.85, 0.90, 0.95) * pow(max(dot(N, H2), 0.0), 28.0) * (0.25 + 0.35 * ray);
  } else {
    col = mix(G_SHADOW, G_LIGHT, clamp(tTerm * 0.7 + tHalf * 0.3, 0.0, 1.0));
  }

  // Subtle crimson spider-lily reflection along the lower blade dipping into the flowers
  float redTip = crimsonLocal(vWorldPos.xz) * (1.0 - smoothstep(0.05, 0.95, vWorldPos.y));
  col = mix(col, col * vec3(1.15, 0.82, 0.85) + RED_BOUNCE * 0.14, redTip * 0.45 * (1.0 - tPeak));

  // Crisp metallic edge catch along the lance ridge & guard corners
  float fres = pow(1.0 - NdotV, 2.4);
  float rimAmt = part == 2 ? 0.20 : (0.55 + 0.45 * vEdge);
  col = mix(col, RIM_IVORY, clamp(fres * (0.35 + 0.65 * ray) * rimAmt, 0.0, 0.85));

  col = mix(B_DEEP * 0.8, col, mix(1.0, vAO, 0.55));
  fragColor = vec4(finishColor(col, vWorldPos, cameraPosition), 1.0);
}
`;

export function createIxaMaterial(shared: SharedUniforms, beamDir: THREE.Vector3): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { ...shared, uBeamDir: { value: beamDir.clone() } },
    side: THREE.DoubleSide,
  });
  mat.name = 'ixa-quinque';
  return mat;
}
