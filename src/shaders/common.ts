/**
 * Shared GLSL chunks for every surface in the V14 clearing.
 *
 * Colour pipeline (same for steel, lilies, ground, sky and haze):
 *   1. surfaces are painted in "paint space" (the v7 draft's pre-tone values)
 *   2. finishColor() lays the draft's pre-tone fog over them, runs the draft's tone
 *      curve with uExposure folded in, then dissolves distance and height into the
 *      exact sky colour behind the fragment, so everything melts into one white.
 *   3. colours authored as display hex values go through paint() (inverse tone curve,
 *      evaluated here in TypeScript) so they land exactly on that hex at exposure 1.
 */
import { MAX_CASTERS, MAX_PATCHES } from '../look/sharedUniforms.ts';
import { KEY_LIGHT_DIR } from '../scene/layout.ts';

/** Format a number as a GLSL float literal (never an int: `3` -> `3.0`). */
export function glslFloat(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`glslFloat: ${n}`);
  const s = Number(n.toFixed(6)).toString();
  return /[.e]/.test(s) ? s : `${s}.0`;
}

export function glslVec3(x: number, y: number, z: number): string {
  return `vec3(${glslFloat(x)}, ${glslFloat(y)}, ${glslFloat(z)})`;
}

/** Inverse of the draft tone curve for one display channel (exposure 1). */
function invToneChannel(d: number): number {
  const y = Math.min(Math.max(d, 0), 0.9995) ** (1 / 0.97);
  // y = x(2.51x + 0.03) / (x(2.43x + 0.59) + 0.14)  ->  ax^2 + bx + c = 0
  const a = 2.51 - 2.43 * y;
  const b = 0.03 - 0.59 * y;
  const c = -0.14 * y;
  const x = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
  return x / 1.06;
}

/**
 * A display colour (hex like '#C81A24', or 0..1 rgb) as a paint-space GLSL vec3:
 * after finishColor's tone curve at exposure 1 and no fog it shows exactly that colour.
 */
export function paint(hexOrRgb: string | readonly [number, number, number]): string {
  let rgb: readonly [number, number, number];
  if (typeof hexOrRgb === 'string') {
    const h = hexOrRgb.replace('#', '');
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as unknown as [number, number, number];
  } else {
    rgb = hexOrRgb;
  }
  return glslVec3(invToneChannel(rgb[0]), invToneChannel(rgb[1]), invToneChannel(rgb[2]));
}

const keyLen = Math.hypot(KEY_LIGHT_DIR[0], KEY_LIGHT_DIR[1], KEY_LIGHT_DIR[2]);
export const KEY_L_GLSL = glslVec3(KEY_LIGHT_DIR[0] / keyLen, KEY_LIGHT_DIR[1] / keyLen, KEY_LIGHT_DIR[2] / keyLen);

/** Every shared uniform, declared once. Unused ones are optimised out by the driver. */
export const SHARED_UNIFORMS_GLSL = /* glsl */ `
#define MAX_CASTERS ${MAX_CASTERS}
#define MAX_PATCHES ${MAX_PATCHES}
uniform float uTime;
uniform float uCrimson;
uniform sampler2D uCrimsonMap;
uniform vec4 uCrimsonRect;
uniform float uBristle;
uniform float uShape;
uniform float uHue;
uniform float uMetal;
uniform float uWet;
uniform float uAlgae;
uniform float uWind;
uniform float uFog;
uniform float uExposure;
uniform vec4 uPatches[MAX_PATCHES];
uniform vec4 uCasters[MAX_CASTERS];
uniform vec2 uResolution;
uniform float uGodRay;
uniform vec4 uFigure;
const vec3 KEY_L = ${KEY_L_GLSL};
`;

/** v7 draft noise, verbatim, plus a cheap 2D value noise for full-screen haze layers. */
export const NOISE_GLSL = /* glsl */ `
#define TAU 6.28318531
#define PI  3.14159265

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), u.x),
        mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), u.x), u.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), u.x),
        mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), u.x), u.y),
    u.z
  );
}

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  mat3 rot = mat3(0.80, 0.60, 0.00, -0.60, 0.80, 0.00, 0.00, 0.00, 1.00);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.04 + vec3(13.7, 7.1, 19.3);
    a *= 0.5;
  }
  return v;
}

float wrapPI(float a) { return a - TAU * floor((a + PI) / TAU); }

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm2(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise2(p);
    p = rot * p * 2.03 + vec2(13.7, 7.1);
    a *= 0.5;
  }
  return v / 0.875;
}
`;

/**
 * v7 brush-stroke field, verbatim: overlapping tapered, bowed, dry-edged strokes laid
 * down in surface space; a pixel takes the topmost stroke covering it, so lighting
 * boundaries running through the field inherit real stroke outlines.
 * returns x = stroke value offset (-0.5..0.5), y = coverage, z = bristle groove, w = stroke id
 */
export const STROKE_GLSL = /* glsl */ `
vec4 strokeLayer(vec2 p, vec2 cell, float baseAng, float angJit, float seed, float wrapN) {
  vec2 ci = floor(p / cell);
  float best = -1.0;
  vec4 res = vec4(0.0, 0.0, 0.0, 0.5);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = ci + vec2(float(i), float(j));
      vec2 ch = vec2(wrapN > 0.0 ? mod(c.x, wrapN) : c.x, c.y);
      vec3 hs = vec3(ch, seed);
      float h1 = hash31(hs + 0.13);
      float h2 = hash31(hs + 1.71);
      float h3 = hash31(hs + 3.37);
      float h4 = hash31(hs + 5.93);
      vec2 ctr = (c + 0.5 + (vec2(h1, h2) - 0.5) * 0.95) * cell;
      float ang = baseAng + (h3 - 0.5) * angJit;
      vec2 dir = vec2(sin(ang), cos(ang));
      vec2 d = p - ctr;
      float len = cell.y * mix(0.80, 1.65, h4);
      float t = dot(d, dir) / len;
      if (abs(t) >= 1.0) continue;
      float across = dot(d, vec2(dir.y, -dir.x));
      across -= t * t * cell.x * (h2 - 0.5) * 1.1;
      float wid = cell.x * mix(0.50, 1.30, h3 * 0.55 + h1 * 0.45);
      float heel = h1 > 0.5 ? t : -t;
      float press = mix(1.0, 0.38, smoothstep(-0.7, 1.0, heel)) * sqrt(1.0 - t * t);
      float fray = (vnoise(vec3(t * 7.0 + h2 * 11.0, across / cell.x * 1.3, h4 * 17.0)) - 0.5) * 0.55;
      float e = abs(across) / max(wid * press, 1e-4) + fray;
      float cov = 1.0 - smoothstep(0.70, 1.0, e);
      if (cov > 0.5 && h4 > best) {
        best = h4;
        res = vec4(hash31(hs + 7.77) - 0.5, cov, sin(across / wid * 8.0 + h2 * 6.28), h4);
      }
    }
  }
  return res;
}
`;

/**
 * v7 paintStep, verbatim: one painted value boundary. "Found" stretches (lf -> 1) are
 * crisp and carry stroke outlines; "lost" stretches melt into a soft blend.
 * Needs SHARED_UNIFORMS_GLSL (uShape, uBristle).
 */
export const PAINT_GLSL = /* glsl */ `
float paintStep(float s, float thr, float soft, float off, float lf, float gest, out float edge) {
  float shapeK = clamp(uShape / 1.8, 0.0, 1.0);
  float nearB  = exp(-pow((s - thr) / (soft * 3.2), 2.0));
  float found  = mix(0.25, 1.0, lf);
  float d = s + gest * 0.055 * (0.4 + shapeK) + off * 0.10 * uBristle * nearB * found;
  float w = soft * mix(2.2, 0.14, shapeK) * mix(3.4, 0.65, lf);
  edge = nearB * (0.30 + 0.70 * found);
  return smoothstep(thr - w, thr + w, d);
}
`;

/**
 * Painted pillar/conduit cast shadows on anything near the floor (ground, lily carpet,
 * low haze), plus contact and an "inside a caster" mask used to keep transparent
 * layers from cutting hard lines into the steel.
 */
export const CASTER_GLSL = /* glsl */ `
// x = cast shadow 0..1, y = contact darkening 0..1, z = distance outside the nearest base (m)
vec3 casterField(vec2 P) {
  vec2 sd = -normalize(KEY_L.xz);
  float shadow = 0.0, contact = 0.0, nearD = 1e4;
  for (int i = 0; i < MAX_CASTERS; i++) {
    vec4 c = uCasters[i];
    if (c.z <= 0.0) continue;
    vec2 rel = P - c.xy;
    float r = length(rel);
    float d = r - c.z;
    nearD = min(nearD, d);
    contact = max(contact, 1.0 - smoothstep(0.0, 0.35 + c.z * 0.30, d));
    float along = dot(rel, sd);
    float perp = length(rel - sd * along);
    float halfW = c.w + max(along, 0.0) * 0.05;
    float sh = smoothstep(-0.3, 0.5, along) * (1.0 - smoothstep(halfW * 0.88, halfW * 1.12 + 0.03, perp))
             * (1.0 - smoothstep(4.0, 22.0, along));
    shadow = max(shadow, sh);
  }
  return vec3(shadow, contact, nearD);
}
`;

/**
 * Crimson Bloom. Every flower carries a rank (0..1, see lilyField.ts): the lowest ranks sit
 * in the hero clusters and the drifts, so as uCrimson rises the red appears there first and
 * then spreads out through the white field. uCrimsonMap holds the same rank as a smooth field
 * over the ground, so the floor and the air under the red can glow with it.
 */
export const CRIMSON_GLSL = /* glsl */ `
// flowers ranked below this are red
float crimsonCut() { return pow(clamp(uCrimson, 0.0, 1.0), 1.6) * 1.1 - 0.05; }
// how red a flower of this rank is right now (a short blend, so the slider sweeps smoothly)
float crimsonOf(float rank) { float k = crimsonCut(); return 1.0 - smoothstep(k - 0.02, k + 0.02, rank); }
// 0..1 share of red flowers around a ground point
float crimsonLocal(vec2 xz) {
  float r = texture(uCrimsonMap, (xz - uCrimsonRect.xy) * uCrimsonRect.zw).r;
  float k = crimsonCut();
  return 1.0 - smoothstep(k - 0.05, k + 0.09, r);
}
`;

/**
 * Tone curve (the draft's: x1.06, ACES fit, gamma 0.97) with uExposure folded into
 * the x1.06 gain, plus its inverse so display-authored colours (sky, haze) follow
 * exposure the same way painted surfaces do.
 */
export const TONE_GLSL = /* glsl */ `
vec3 toneMap(vec3 col) {
  col *= 1.06 * uExposure;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  return pow(clamp(col, 0.0, 1.0), vec3(0.97));
}

vec3 invTone(vec3 d) {
  vec3 y = pow(clamp(d, 0.0, 0.9995), vec3(1.0 / 0.97));
  vec3 a = 2.51 - 2.43 * y;
  vec3 b = 0.03 - 0.59 * y;
  vec3 c = -0.14 * y;
  return ((-b + sqrt(b * b - 4.0 * a * c)) / (2.0 * a)) / 1.06;
}
`;

/**
 * The blazing white clearing, as a function of world view direction. World anchored:
 * the same direction always shows the same sky, so the backdrop and the haze that
 * dissolves surfaces into it agree from every camera position.
 */
export const SKY_GLSL = /* glsl */ `
// display colour at exposure 1
vec3 skyBase(vec3 dir) {
  float el = dir.y;
  vec2 hz = normalize(dir.xz + vec2(1e-5, 0.0));
  vec2 lh = normalize(KEY_L.xz);
  float lightSide = smoothstep(-0.55, 1.0, dot(hz, lh));
  float upper = smoothstep(-0.22, 0.30, el);
  float top   = smoothstep(0.22, 0.85, el);
  // vertical shafts falling from the right: noise varies around the horizon, barely with
  // height, and leans with elevation so the bands slant down-left away from the key light
  vec3 sp = vec3(hz.x * 2.6 - el * 0.55 * lh.y, el * 0.55, hz.y * 2.6 + el * 0.55 * lh.x);
#ifdef FAST_HAZE
  float shaft = vnoise(sp + vec3(uTime * 0.02, 0.0, 2.3 - uTime * 0.012)) * 0.94 + 0.03;
#else
  float shaft = fbm(sp + vec3(uTime * 0.02, 0.0, 2.3 - uTime * 0.012));
#endif
  vec3 lowMist   = vec3(0.885, 0.905, 0.900);
  vec3 cleanWht  = vec3(0.972, 0.978, 0.974);
  vec3 pureBlast = vec3(1.0, 0.998, 0.990);
  vec3 col = mix(lowMist, cleanWht, upper);
  col = mix(col, pureBlast, clamp(shaft * 0.58 * (0.55 + 0.6 * lightSide) + top * 0.65, 0.0, 1.0));
  // the far side from the light stays a touch cooler and greyer
  col = mix(col, col * vec3(0.975, 0.985, 0.99), (1.0 - lightSide) * (1.0 - top) * 0.6);
  return col;
}

// final display colour of the sky in that direction, following uExposure
vec3 skyColor(vec3 dir) {
  return toneMap(invTone(skyBase(dir)));
}
`;

/**
 * The one atmosphere every surface calls. Takes a paint-space colour, returns the
 * display colour: draft pre-tone fog (identical to v7 at uFog = 1), tone curve, then a
 * distance + height dissolve into the exact sky colour behind the fragment.
 */
export const ATMOSPHERE_GLSL = /* glsl */ `
// how much of the sky shows through at this point after the tone curve (0..1)
float hazeDissolve(vec3 wp, vec3 cam) {
  float dist = length(wp - cam);
  float far = smoothstep(16.0, 95.0, dist);
  float high = pow(smoothstep(10.0, 31.0, wp.y), 1.25) * 0.86;
  return clamp((1.0 - (1.0 - far) * (1.0 - high)) * uFog, 0.0, 1.0);
}

// v7 pre-tone fog amount (distance, low animated ground haze, top blast)
float hazePre(vec3 wp, vec3 cam) {
  float dist = length(cam - wp);
  float distFog  = 1.0 - exp(-pow(dist * 0.021, 1.48));
  // Small parts drawn in their thousands (the flowers) define FAST_HAZE: one octave of the
  // same drifting mist instead of four. It moves the fog amount by under 0.02.
#ifdef FAST_HAZE
  float mistN    = vnoise(vec3(wp.x * 0.14 + uTime * 0.06, wp.y * 0.25, wp.z * 0.14 - uTime * 0.04)) * 0.94 + 0.03;
#else
  float mistN    = fbm(vec3(wp.x * 0.14 + uTime * 0.06, wp.y * 0.25, wp.z * 0.14 - uTime * 0.04));
#endif
  float lowHaze  = exp(-max(0.0, wp.y - 0.25) * 0.38) * (0.18 + 0.26 * mistN);
  float topBlast = smoothstep(11.0, 26.0, wp.y) * 0.38;
  return clamp((distFog + lowHaze * 0.16 + topBlast * 0.32) * uFog, 0.0, 1.0);
}

// A pale ice-blue veil lying on the ground: dense in the first ~20 cm, gone by about
// 0.55 m, with a ragged drifting top. Stems rise out of it and the ground melts into it.
float groundMist(vec3 wp, vec3 cam) {
  float dist = length(wp - cam);
  vec2 q = wp.xz * 0.55 + vec2(uTime * 0.05, -uTime * 0.03);
#ifdef FAST_HAZE
  float n = vnoise2(q);
#else
  float n = vnoise2(q) * 0.65 + vnoise2(q * 2.7 + 17.0) * 0.35;
#endif
  float top = 0.38 + 0.30 * n;
  float h = 1.0 - smoothstep(-0.05, top, wp.y);
  float path = 1.0 - exp(-dist / 3.0);
  return clamp(h * h * path * (0.70 + 0.30 * n) * clamp(uFog, 0.0, 1.6), 0.0, 0.9);
}

// preK scales the near pre-tone fog: 1 for everything the light reaches, lower for the
// ground under the carpet, which the flowers shade from the haze glow
vec3 finishColorK(vec3 col, vec3 wp, vec3 cam, float preK) {
  col = mix(col, vec3(0.962, 0.970, 0.966), hazePre(wp, cam) * preK);
  col = toneMap(col);
  // #E3EBF4 at exposure 1, following exposure like the sky
  float gm = groundMist(wp, cam);
  if (gm > 0.002) col = mix(col, toneMap(invTone(vec3(0.890, 0.922, 0.957))), gm);
  // Only fragments far or high enough to be dissolving need the sky behind them looked up.
  float k = hazeDissolve(wp, cam);
  if (k > 0.002) col = mix(col, skyColor(normalize(wp - cam)), k);
  return col;
}

vec3 finishColor(vec3 col, vec3 wp, vec3 cam) { return finishColorK(col, wp, cam, 1.0); }
`;

/** Everything a surface fragment shader needs, in dependency order. */
export const SURFACE_COMMON_GLSL = [
  SHARED_UNIFORMS_GLSL,
  NOISE_GLSL,
  STROKE_GLSL,
  PAINT_GLSL,
  CASTER_GLSL,
  CRIMSON_GLSL,
  TONE_GLSL,
  SKY_GLSL,
  ATMOSPHERE_GLSL,
].join('\n');
