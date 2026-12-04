/**
 * The shaft of light falling on Kishou Arima, and the motes drifting in it.
 *
 * The beam has no visible geometry. A cone-shaped proxy is drawn from behind (back faces)
 * only to touch the pixels the beam could cover. For each pixel, the view ray's closest
 * approach to the beam's axis gives how deep into the light it passes: density is a soft
 * gaussian of that distance against the local radius, faded in from high up, thickened
 * where the ray runs along the beam, and streaked by slow drifting ribbons. It is zero
 * long before the proxy's surface, so from any orbit there is no cone edge.
 *
 * Blending lifts toward ivory and greys the air right around the beam a touch, so a white
 * light still reads against white haze: out = ivory * lift + dst * (1 - lift - shade).
 */
import * as THREE from 'three';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import { NOISE_GLSL, SHARED_UNIFORMS_GLSL, TONE_GLSL } from './common.ts';

export interface BeamSpec {
  /** Top of the axis (high in the haze) and its foot (just below the ground). */
  top: THREE.Vector3;
  foot: THREE.Vector3;
  rTop: number;
  rBottom: number;
}

/** The proxy reaches this many core radii out: density there is ~e^-11, invisible. */
export const BEAM_PROXY_SPREAD = 2.6;

const BEAM_UNIFORMS_GLSL = /* glsl */ `
uniform vec3 uBeamTop;
uniform vec3 uBeamFoot;
uniform vec2 uBeamR;      // core radius at the top, at the foot
`;

const BEAM_VERT = /* glsl */ `
precision highp float;
in vec3 position;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
out vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const BEAM_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
out vec4 fragColor;
uniform vec3 cameraPosition;
${SHARED_UNIFORMS_GLSL}
${NOISE_GLSL}
${TONE_GLSL}
${BEAM_UNIFORMS_GLSL}

void main() {
  vec3 ro = cameraPosition;
  vec3 toFrag = vWorldPos - ro;
  float fragDist = length(toFrag);
  vec3 rd = toFrag / fragDist;
  vec3 axV = uBeamFoot - uBeamTop;
  float axL = length(axV);
  vec3 ax = axV / axL;

  // closest approach of the view ray to the beam's axis, kept in front of the camera and
  // in front of the proxy's far wall (which is in front of anything opaque behind it)
  vec3 w0 = ro - uBeamTop;
  float b = dot(rd, ax);
  float den = max(1.0 - b * b, 1e-4);
  float s = clamp((b * dot(ax, w0) - dot(rd, w0)) / den, 0.0, fragDist);
  vec3 P = ro + rd * s;
  float u = dot(P - uBeamTop, ax);
  float t = clamp(u / axL, 0.0, 1.0);
  vec3 rel = (P - uBeamTop) - ax * u;
  float d = length(rel);
  float r = mix(uBeamR.x, uBeamR.y, t);

  // across: a soft core inside a wider faint glow
  float x = d / r;
  float core = exp(-x * x * 1.7);
  float glow = exp(-x * x * 0.45);
  // path length through the tube: longer when looking along the beam
  float path = clamp(inversesqrt(den) * 0.55, 0.55, 2.4);

  // ribbons: signed position across the beam as seen from here, so they never tear at the axis
  vec3 side = normalize(cross(ax, rd) + vec3(1e-5, 0.0, 0.0));
  float across = dot(rel, side) / r;
  float rib = fbm(vec3(across * 1.6 + uTime * 0.035, t * 3.2 - uTime * 0.05, 3.7));
  float rib2 = vnoise(vec3(across * 4.2 - uTime * 0.05, t * 9.0 + uTime * 0.02, 9.1));
  float streak = 0.55 + 0.75 * smoothstep(0.25, 0.75, rib) + 0.25 * (rib2 - 0.5);
  // slow breathing of the whole shaft, and drifting dust density along it
  float breathe = 0.85 + 0.15 * sin(uTime * 0.21) * sin(uTime * 0.13 + 1.7);
  float dust = 0.8 + 0.4 * vnoise(vec3(P * 0.9 + vec3(0.0, uTime * 0.12, 0.0)));

  // along: born out of the haze high up, fullest from head height to the canopy, and
  // softly landing at the flowers (the pool on the lilies carries it down to the ground)
  float y = P.y;
  float along = smoothstep(0.0, 0.85, y) * (1.0 - smoothstep(9.0, 17.5, y));
  along *= 0.8 + 0.35 * exp(-pow((y - 1.4) / 1.6, 2.0));

  // never fill the lens when the camera stands in the light
  float nearCam = smoothstep(0.4, 2.8, s);

  float k = clamp(uGodRay, 0.0, 2.0) * uFigure.w * along * nearCam * breathe;
  float lift = clamp((core * streak * dust * 0.21 + glow * 0.06) * path * k, 0.0, 0.62);
  float shade = clamp((glow - core) * 0.045 * k, 0.0, 0.06);
  vec3 ivory = toneMap(invTone(vec3(1.0, 0.988, 0.952)));
  fragColor = vec4(ivory * lift, clamp(1.0 - lift - shade, 0.0, 1.0));
}
`;

// ------------------------------------------------------------------ motes in the beam
const MOTE_VERT = /* glsl */ `
precision highp float;
in vec3 position;    // x: 0..1 along the lit stretch, y: radius 0..1 (core radii), z: angle
in vec4 aMote;       // x seed, y size 0..1, z speed, w kind (0 sunlit pollen, 1 ash)
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
${SHARED_UNIFORMS_GLSL}
${BEAM_UNIFORMS_GLSL}
out float vAlpha;
out float vKind;
out float vSeed;
out float vCore;

void main() {
  float t = uTime * aMote.z;
  vec3 axV = uBeamFoot - uBeamTop;
  vec3 ax = normalize(axV);
  vec3 e1 = normalize(cross(ax, vec3(0.0, 0.0, 1.0)));
  vec3 e2 = cross(ax, e1);
  // slow fall down the shaft (looping), a lazy orbit about the axis, and a wander
  float along = fract(position.x - t * 0.006);
  float ang = position.z + t * 0.05 + sin(t * 0.13 + aMote.x * 40.0) * 0.6;
  float rad = position.y * (1.0 + 0.15 * sin(t * 0.21 + aMote.x * 17.0));
  // the motes live in the lower stretch: from the flower heads to about 6 m
  float u = mix(0.62, 0.985, along);
  float r = mix(uBeamR.x, uBeamR.y, u) * rad;
  vec3 p = uBeamTop + axV * u + (e1 * cos(ang) + e2 * sin(ang)) * r;
  p += vec3(sin(t * 0.37 + aMote.x * 9.0), sin(t * 0.29 + aMote.x * 5.0) * 0.5, cos(t * 0.31 + aMote.x * 7.0)) * 0.06;
  vec4 vp = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * vp;
  float dz = max(-vp.z, 0.01);
  float worldSize = mix(0.004, 0.011, aMote.y) * (aMote.w > 0.5 ? 1.3 : 1.0);
  float px = worldSize * projectionMatrix[1][1] * 0.5 * uResolution.y / dz;
  gl_PointSize = clamp(px * 3.0, 1.3, 8.0);
  // fade the loop's seam, the camera's lens, and motes too small to see
  vAlpha = smoothstep(0.0, 0.12, along) * smoothstep(1.0, 0.85, along) * smoothstep(0.6, 2.2, dz)
         * clamp(px * 3.0 / 1.3, 0.0, 1.0) * clamp(uGodRay, 0.0, 2.0) * uFigure.w;
  vCore = exp(-rad * rad * 1.2);
  vKind = aMote.w;
  vSeed = aMote.x;
}
`;

const MOTE_FRAG = /* glsl */ `
precision highp float;
in float vAlpha;
in float vKind;
in float vSeed;
in float vCore;
out vec4 fragColor;
${SHARED_UNIFORMS_GLSL}
${TONE_GLSL}
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  float disc = exp(-r2 * 3.0);
  float sparkle = 0.55 + 0.45 * pow(0.5 + 0.5 * sin(uTime * (1.1 + vSeed * 2.3) + vSeed * 50.0), 3.0);
  vec3 col;
  float a;
  if (vKind < 0.5) {
    // sunlit pollen: warm-white glints, brightest in the core of the shaft
    col = toneMap(invTone(vec3(1.0, 0.975, 0.9)));
    a = disc * sparkle * (0.45 + 0.55 * vCore);
  } else {
    // ash: soft grey flecks, so the dust reads against the white haze too
    col = toneMap(invTone(vec3(0.5, 0.49, 0.5)));
    a = disc * 0.42;
  }
  fragColor = vec4(col, clamp(a * vAlpha, 0.0, 1.0));
}
`;

function beamUniforms(spec: BeamSpec): Record<string, THREE.IUniform> {
  return {
    uBeamTop: { value: spec.top.clone() },
    uBeamFoot: { value: spec.foot.clone() },
    uBeamR: { value: new THREE.Vector2(spec.rTop, spec.rBottom) },
  };
}

export function createGodRayMaterial(shared: SharedUniforms, spec: BeamSpec): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    uniforms: { ...shared, ...beamUniforms(spec) },
    // Back faces only: each pixel is shaded once, and anything standing in the light
    // (him, the flowers) sits in front of the glow instead of under a veil.
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.SrcAlphaFactor,
  });
  mat.name = 'god-ray';
  return mat;
}

export function createBeamMoteMaterial(shared: SharedUniforms, spec: BeamSpec): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: MOTE_VERT,
    fragmentShader: MOTE_FRAG,
    uniforms: { ...shared, ...beamUniforms(spec) },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
  });
  mat.name = 'god-ray-motes';
  return mat;
}
