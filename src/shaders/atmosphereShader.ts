/**
 * Atmosphere materials: the blazing white backdrop, drifting haze ribbons, and back-lit
 * pollen / ash motes. All of them take their colour from the same skyColor() the surface
 * shaders dissolve into, so the haze and the white behind it are one substance.
 */
import * as THREE from 'three';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import { NOISE_GLSL, SHARED_UNIFORMS_GLSL, SKY_GLSL, TONE_GLSL, CASTER_GLSL, ATMOSPHERE_GLSL } from './common.ts';

const ATMO_COMMON = [SHARED_UNIFORMS_GLSL, NOISE_GLSL, TONE_GLSL, SKY_GLSL, CASTER_GLSL, ATMOSPHERE_GLSL].join('\n');

// ------------------------------------------------------------------ sky
const SKY_VERT = /* glsl */ `
precision highp float;
in vec3 position;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
out vec3 vDir;
void main() {
  vDir = position;
  vec4 clip = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0);
  gl_Position = clip.xyww;            // pinned to the far plane
  gl_Position.z = clip.w * 0.99999;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;
in vec3 vDir;
out vec4 fragColor;
uniform float uAtmoTime;
${ATMO_COMMON}
void main() {
  vec3 dir = normalize(vDir);
  vec3 col = skyColor(dir);
  // shafts of light falling from the right: a few slanted soft bands, brighter toward the key
  vec2 hz = normalize(dir.xz + vec2(1e-5, 0.0));
  float az = atan(hz.y, hz.x);
  float lightAz = atan(KEY_L.z, KEY_L.x);
  float rel = wrapPI(az - lightAz);
  float bands = fbm(vec3(rel * 5.5 + dir.y * 1.6, uAtmoTime * 0.015, 7.0));
  float shafts = smoothstep(0.48, 0.75, bands) * smoothstep(-0.25, 0.25, dir.y) * (0.35 + 0.65 * smoothstep(2.6, 0.0, abs(rel)));
  // between the shafts the air is a touch greyer; in them it blazes
  float lightHalf = smoothstep(-1.6, 0.6, cos(rel));
  col = mix(col, col * vec3(0.950, 0.958, 0.962), (1.0 - shafts) * smoothstep(-0.15, 0.25, dir.y) * 0.8 * lightHalf);
  col = mix(col, toneMap(invTone(vec3(1.0, 0.998, 0.99))), shafts * 0.75);
  col +=(hash31(vec3(gl_FragCoord.xy * 0.7, 1.0)) - 0.5) * 0.007;
  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export function createSkyMaterial(shared: SharedUniforms, time: THREE.IUniform<number>): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: { ...shared, uAtmoTime: time },
    side: THREE.BackSide,
    // Pinned to the far plane and drawn after the solid scene, so only the pixels of sky
    // that are actually visible get shaded.
    depthWrite: false,
    depthTest: true,
  });
  mat.name = 'atmo-sky';
  return mat;
}

// ------------------------------------------------------------------ haze ribbons
const HAZE_VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
out vec3 vWorldPos;
out vec3 vWorldNorm;
out vec2 vUV;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
  vUV = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const HAZE_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;
in vec2 vUV;
out vec4 fragColor;
uniform vec3 cameraPosition;
uniform float uAtmoTime;
uniform float uLayer;      // layer id, decorrelates the noise
uniform float uDensity;    // peak alpha at uFog = 1
uniform float uScale;      // noise feature size (1/m)
uniform vec2  uDrift;      // m/s drift in the layer's plane
uniform float uVertical;   // 1 = curtain standing between columns, 0 = sheet lying flat
uniform vec3  uTint;       // display tint multiplier
uniform vec2  uNear;       // fade in from the camera over this range (m)
${ATMO_COMMON}

void main() {
  vec3 toCam = cameraPosition - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  // plane coordinates in metres
  vec2 q = uVertical > 0.5 ? vec2(dot(vWorldPos.xz, vec2(-vWorldNorm.z, vWorldNorm.x)), vWorldPos.y)
                           : vWorldPos.xz;
  float t = uAtmoTime;
  // curling: domain-warp the drifting field by a slower field
  vec2 p = q * uScale;
  vec2 warp = vec2(fbm2(p * 0.55 + vec2(uLayer * 3.1, t * 0.021)), fbm2(p * 0.55 + vec2(5.2, uLayer * 1.7 - t * 0.017))) - 0.5;
  vec2 pp = p + warp * 1.8 - uDrift * uScale * t;
  float n1 = fbm2(pp + uLayer * 7.3);
  float n2 = fbm2(pp * 2.3 - vec2(t * 0.03, uLayer));
  float wisp = smoothstep(0.30, 0.82, n1 * 0.7 + n2 * 0.3);
  if (uVertical > 0.5) {
    // ribbons: stretch horizontally and let them thin toward the top and bottom
    wisp *= smoothstep(0.30, 0.70, fbm2(vec2(q.x * uScale * 0.35 + t * 0.01, q.y * uScale * 1.6 + uLayer)));
  }

  // no quad edges: everything fades to zero well inside the geometry
  float edge = smoothstep(0.0, 0.28, vUV.x) * smoothstep(1.0, 0.72, vUV.x)
             * smoothstep(0.0, 0.22, vUV.y) * smoothstep(1.0, 0.70, vUV.y);
  // no popping: fade layers that are seen edge-on, or that the camera is passing through
  float facing = abs(dot(V, vWorldNorm));
  float edgeOn = uVertical > 0.5 ? smoothstep(0.08, 0.45, facing) : smoothstep(0.015, 0.12, facing);
  float nearCam = smoothstep(uNear.x, uNear.y, dist);
  // soft intersection with pillars and conduits: thin out within ~1.2 m of the steel
  vec3 cf = casterField(vWorldPos.xz);
  float soft = smoothstep(0.0, 1.2, cf.z);
  // the haze is lit from the right: brighter where the key light comes through between columns
  float lit = clamp(1.0 - cf.x * 0.55, 0.0, 1.0);

  float a = wisp * edge * edgeOn * nearCam * soft * uDensity * uFog;
  // dense far away (longer path through the haze), but never opaque
  a *= mix(0.7, 1.25, smoothstep(8.0, 40.0, dist));
  a = clamp(a, 0.0, 0.6);

  vec3 dir = -V;
  vec3 col = skyColor(dir) * uTint;
  float shaft = smoothstep(0.45, 0.8, fbm2(vec2(dot(vWorldPos.xz, normalize(vec2(-KEY_L.z, KEY_L.x))) * 0.22 + vWorldPos.y * 0.06, t * 0.01)));
  col = mix(col * mix(0.90, 1.0, lit), toneMap(invTone(vec3(1.0, 0.996, 0.985))), shaft * 0.5 * lit);
  fragColor = vec4(col, a);
}
`;

export interface HazeLayerSpec {
  layer: number;
  density: number;
  scale: number;
  drift: [number, number];
  vertical: boolean;
  tint: [number, number, number];
  /** Fade in from the camera over this distance range, metres. Default [1.5, 6]. */
  near?: [number, number];
}

export function createHazeMaterial(
  shared: SharedUniforms,
  time: THREE.IUniform<number>,
  spec: HazeLayerSpec,
): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: HAZE_VERT,
    fragmentShader: HAZE_FRAG,
    uniforms: {
      ...shared,
      uAtmoTime: time,
      uLayer: { value: spec.layer },
      uDensity: { value: spec.density },
      uScale: { value: spec.scale },
      uDrift: { value: new THREE.Vector2(spec.drift[0], spec.drift[1]) },
      uVertical: { value: spec.vertical ? 1 : 0 },
      uTint: { value: new THREE.Vector3(...spec.tint) },
      uNear: { value: new THREE.Vector2(...(spec.near ?? [1.5, 6])) },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
  mat.name = `atmo-haze-${spec.layer}`;
  return mat;
}

// ------------------------------------------------------------------ motes
const MOTE_VERT = /* glsl */ `
precision highp float;
in vec3 position;      // home position in the mote volume
in vec4 aMote;         // x seed, y size 0..1, z speed, w kind (0 pollen, 1 ash)
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
uniform float uAtmoTime;
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
${SHARED_UNIFORMS_GLSL}
out float vAlpha;
out float vBack;
out float vKind;
out float vSeed;
out vec3 vWorldPos;

void main() {
  float t = uAtmoTime * aMote.z;
  float s = aMote.x * 61.0;
  // slow curling drift: rising, sliding toward the open clearing, looping
  vec3 off = vec3(
    sin(t * 0.21 + s) * 0.9 + sin(t * 0.53 + s * 1.7) * 0.35 - t * 0.12,
    sin(t * 0.17 + s * 2.3) * 0.5 + t * 0.05,
    cos(t * 0.19 + s * 0.7) * 0.9 + cos(t * 0.47 + s * 2.9) * 0.3 - t * 0.04);
  vec3 p = position + off;
  p = uBoxMin + mod(p - uBoxMin, uBoxSize);   // wrap inside the volume
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vec4 vp = viewMatrix * wp;
  gl_Position = projectionMatrix * vp;
  float d = max(-vp.z, 0.01);
  // world size 4..12 mm, converted to pixels, kept between 1.2 and 9 px
  float worldSize = mix(0.004, 0.012, aMote.y) * (aMote.w > 0.5 ? 1.4 : 1.0);
  float px = worldSize * projectionMatrix[1][1] * 0.5 * uResolution.y / d;
  gl_PointSize = clamp(px * 3.0, 1.2, 9.0);
  // fade near the camera so none fills the screen, fade the wrap seams at the box faces
  vec3 b = (p - uBoxMin) / uBoxSize;
  float seam = smoothstep(0.0, 0.06, min(min(b.x, b.y), b.z)) * smoothstep(1.0, 0.94, max(max(b.x, b.y), b.z));
  vAlpha = smoothstep(0.8, 2.6, d) * seam * clamp(px * 3.0 / 1.2, 0.0, 1.0);
  vec3 V = normalize(wp.xyz - cameraPosition);
  vBack = pow(clamp(dot(V, KEY_L) * 0.5 + 0.5, 0.0, 1.0), 4.0);
  vKind = aMote.w;
  vSeed = aMote.x;
}
`;

const MOTE_FRAG = /* glsl */ `
precision highp float;
in float vAlpha;
in float vBack;
in float vKind;
in float vSeed;
in vec3 vWorldPos;
out vec4 fragColor;
uniform vec3 cameraPosition;
uniform float uAtmoTime;
${ATMO_COMMON}
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  float disc = exp(-r2 * 3.2);
  float twinkle = 0.75 + 0.25 * sin(uAtmoTime * (1.3 + vSeed * 2.0) + vSeed * 40.0);
  vec3 col;
  float a;
  if (vKind < 0.5) {
    // pollen: back-lit warm-white glints, nearly invisible when the light is behind you
    col = toneMap(invTone(vec3(1.0, 0.95, 0.82))) * (1.0 + vBack * 0.2);
    a = disc * (0.18 + 0.82 * vBack) * twinkle;
  } else {
    // ash: soft grey flecks that read against the white
    col = toneMap(invTone(vec3(0.42, 0.40, 0.41)));
    a = disc * 0.45 * (1.0 - vBack * 0.5);
  }
  a *= vAlpha * (1.0 - hazeDissolve(vWorldPos, cameraPosition) * 0.85);
  fragColor = vec4(col, clamp(a, 0.0, 1.0));
}
`;

export function createMoteMaterial(
  shared: SharedUniforms,
  time: THREE.IUniform<number>,
  box: THREE.Box3,
): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: MOTE_VERT,
    fragmentShader: MOTE_FRAG,
    uniforms: {
      ...shared,
      uAtmoTime: time,
      uBoxMin: { value: box.min.clone() },
      uBoxSize: { value: box.getSize(new THREE.Vector3()) },
    },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });
  mat.name = 'atmo-motes';
  return mat;
}
