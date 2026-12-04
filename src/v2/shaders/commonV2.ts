/**
 * Shared GLSL for every v2 (chiaroscuro) surface.
 *
 * THE CONTRACT
 *   1. A surface shader writes SCENE-REFERRED LINEAR LIGHT, not display colour:
 *        fragColor.rgb = radiance, where 1.0 is paper white (unlit white paper under the
 *                        bright clearing's light). The shaft pushes surfaces to 3..6.
 *        fragColor.a   = ink mask. 0 for everything; Arima and IXA write how "essence" they
 *                        are (0..1). The lens pass keeps masked pixels out of the haze and
 *                        the screentone, and draws the white gap line around them.
 *      No tone mapping, no fog, no exposure in a surface shader: the lens pass (postPass.ts)
 *      owns haze, the shaft in the air, bloom, exposure, the tone curve, screentone and grain.
 *   2. Colours are authored as display colours and converted: `hdr('#C81A24')` in TypeScript,
 *      or `sceneFromDisplay(vec3)` in GLSL. A colour written that way and lit by 1.0 shows as
 *      exactly that colour in the bright baseline. Light then multiplies it.
 *   3. All light comes from `caveLight(worldPos, N)`: the well light from the canopy, the
 *      shaft (shadow mapped), the glow radiating from the pool (with the pillars' radial
 *      shadows) and the coloured bounce off the flowers.
 */
import {
  CRIMSON_GLSL,
  NOISE_GLSL,
  PAINT_GLSL,
  SHARED_UNIFORMS_GLSL,
  STROKE_GLSL,
  glslFloat,
  glslVec3,
} from '../../shaders/common.ts';
import { BEAM } from '../layoutV2.ts';

/** Inverse of the display tone curve for one channel, in v1 "paint space". */
function paintChannel(d: number): number {
  const y = Math.min(Math.max(d, 0), 0.9995) ** (1 / 0.97);
  const a = 2.51 - 2.43 * y;
  const b = 0.03 - 0.59 * y;
  const c = -0.14 * y;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a) / 1.06;
}

/** Paper white: scene value 1.0 shows as this display value at exposure 1. */
export const PAPER_DISPLAY = 0.98;
/** Paint-space value of paper white. Scene units = paint units / PAPER. */
export const PAPER = paintChannel(PAPER_DISPLAY);

/** One display channel (0..1) as a scene-referred value. */
export const sceneChannel = (d: number): number => paintChannel(d) / PAPER;

/** A display colour (hex like '#C81A24', or 0..1 rgb) as a scene-referred GLSL vec3. */
export function hdr(hexOrRgb: string | readonly [number, number, number]): string {
  let rgb: readonly [number, number, number];
  if (typeof hexOrRgb === 'string') {
    const h = hexOrRgb.replace('#', '');
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as unknown as [number, number, number];
  } else {
    rgb = hexOrRgb;
  }
  return glslVec3(sceneChannel(rgb[0]), sceneChannel(rgb[1]), sceneChannel(rgb[2]));
}

export const V2_UNIFORMS_GLSL = /* glsl */ `
precision highp sampler2DShadow;
uniform float uCavernDark;     // 0 bright clearing .. 1 black cavern
uniform float uBeamVis;        // how much of the shaft hangs in the air (0..1.5)
uniform float uRedInShadow;    // 0 red only burns in the light .. 1 red stays bright in the dark
uniform float uEssence;        // 1 Arima is clean ink black .. 0 backlit cloth and hair
uniform float uFigTime;        // seconds; held on nines when "Arima 9fps Step" is on
uniform float uFigStep;        // 1 while "Arima 9fps Step" is on
uniform vec3  uLilyStep;       // x enabled (0/1), y fps (12 = twos), z clump stagger (0/1)
uniform float uWellFloor;      // ambient level at the ground (1 = bright clearing, 0.06 = default well)
uniform float uWellTop;        // ambient level in the canopy (1 = paper white; drops only when Cavern Dark > 0.8)
uniform float uBeamPower;      // shaft irradiance on a surface facing it, in paper whites (1.5..6.5)
uniform vec3  uBeamDir;        // unit, from the scene TOWARD the shaft's source
uniform vec3  uBeamFoot;       // where the shaft's axis meets the ground (centre of the pool)
uniform vec4  uBeamShape;      // x core radius, y outer radius, z shadow half extent, w shadow depth range (m)
uniform mat4  uBeamMatrix;     // world -> shadow uv (xy) and depth (z), 0..1
uniform sampler2DShadow uBeamShadow;
uniform sampler2D uPlanMap;    // r radial visibility, g red bounce, b pale bounce, a red share (blurred)
uniform vec4  uPlanRect;       // xz of the map's corner, 1 / size
precision highp sampler2D;
uniform float uReality;        // 0 the spider-lily delusion .. 1 an exorbitant amount of death
uniform float uVoid;           // 0..1: sky and columns erased toward bare paper (voidOf(uReality), or the reveal's own)
uniform float uEmber;          // 0..1: in the dark the crest of the bloom is its own scarlet light (the reveal)
uniform float uWilt;           // 0..1: the lilies overripen
uniform float uWindTime;       // the lilies' wind clock, s
uniform float uBloodChroma;    // 0 monochrome ink .. 1 arterial crimson
uniform float uLastSway;       // 0 the hero hand holds the lily's last wind step .. 1 dead still
uniform sampler2D uMoundMap;   // r = height of the baked mound, m
uniform vec4  uMoundRect;      // xz of the map's corner, 1 / size
uniform sampler2D uPileMap;    // r = top of the heap seen from above, g = the same blurred (m)
uniform vec4  uPileRect;
uniform vec2  uMirror;         // x clip height, y 1 during the pool's mirror pass
// how high the ground (the baked mound) is under a point
float groundY(vec2 xz) { return texture(uMoundMap, (xz - uMoundRect.xy) * uMoundRect.zw).r; }
// how bright the void is: bare paper, until the cavern is nearly closed
float voidLevel() { return mix(1.05, 0.2, smoothstep(0.72, 1.0, uCavernDark)); }
`;

/** Display <-> scene conversion. The lens pass is the only place displayFromScene runs. */
export const TONE_V2_GLSL = /* glsl */ `
const float PAPER = ${glslFloat(PAPER)};
vec3 displayFromScene(vec3 c) {
  vec3 x = max(c, 0.0) * (PAPER * 1.06);
  x = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  return pow(clamp(x, 0.0, 1.0), vec3(0.97));
}
vec3 sceneFromDisplay(vec3 d) {
  vec3 y = pow(clamp(d, 0.0, 0.9995), vec3(1.0 / 0.97));
  vec3 a = 2.51 - 2.43 * y;
  vec3 b = 0.03 - 0.59 * y;
  vec3 c = -0.14 * y;
  return ((-b + sqrt(b * b - 4.0 * a * c)) / (2.0 * a)) / (1.06 * PAPER);
}
`;

/**
 * The well: a cavern open to a white canopy far overhead. Light falls down it, so the air
 * and every surface are paper white up high and cold ash at the ground.
 */
export const WELL_GLSL = /* glsl */ `
// colour of the well light (cold, neutral), the shaft (ivory) and the pool's glow
const vec3 WELL_COL   = vec3(0.955, 0.985, 1.0);
const vec3 BEAM_COL   = vec3(1.0, 0.972, 0.925);
const vec3 RADIAL_COL = vec3(1.0, 0.965, 0.93);

// ambient level at a height: uWellFloor at the ground, uWellTop in the canopy
float wellAt(float y) {
  float w = pow(smoothstep(0.5, 23.0, y), 1.3);
  return uWellTop * pow(uWellFloor / uWellTop, 1.0 - w);
}

// where the well light mostly comes from: v1's key from camera right in the bright
// clearing, swinging to nearly overhead as the cavern closes in
vec3 wellDir() {
  return normalize(mix(KEY_L, vec3(0.20, 0.96, 0.10), smoothstep(0.0, 0.55, uCavernDark)));
}

// what is behind everything, as scene light, by world view direction: white canopy
// overhead, ash at the horizon. Haze dissolves surfaces into exactly this.
vec3 wellSky(vec3 dir) {
  float h = pow(smoothstep(-0.03, 0.60, dir.y), 0.85);
  float lo = min(uWellTop, uWellFloor * 1.3 + 0.003);
  float lvl = uWellTop * pow(lo / uWellTop, 1.0 - h);
  vec2 hz = normalize(dir.xz + vec2(1e-5, 0.0));
  vec3 sp = vec3(hz.x * 2.6, dir.y * 0.55, hz.y * 2.6) + vec3(uTime * 0.02, 0.0, 2.3 - uTime * 0.012);
  float shaft = vnoise(sp) * 0.65 + vnoise(sp * 2.04 + vec3(13.7, 7.1, 19.3)) * 0.35;
  vec3 sky = WELL_COL * lvl * (0.84 + 0.10 * h + 0.26 * shaft * mix(0.35, 1.0, h));
  // reality: nothing is behind anything but bare paper
  return mix(sky, vec3(voidLevel()), uVoid);
}
`;

export const CAVE_LIGHT_GLSL = /* glsl */ `
const vec3 RED_BOUNCE = vec3(0.60, 0.045, 0.060);
const vec3 ICE_BOUNCE = vec3(0.62, 0.70, 0.80);

// distance from the shaft's axis, m
float beamRadius(vec3 wp) {
  vec3 d = wp - uBeamFoot;
  return length(d - uBeamDir * dot(d, uBeamDir));
}

// the shaft's cross-section, 0..1: full in the core, a soft ragged skirt, nothing outside
float beamCookie(vec3 wp) {
  vec3 d = wp - uBeamFoot;
  vec3 perp = d - uBeamDir * dot(d, uBeamDir);
  float r = length(perp);
  if (r > uBeamShape.y * 1.25) return 0.0;
  vec3 q = perp / max(r, 1e-4);
  float rag = vnoise(q * 2.1 + 7.3) - 0.5 + (vnoise(q * 5.3 + 1.7) - 0.5) * 0.45;
  float c = 1.0 - smoothstep(uBeamShape.x, uBeamShape.y, r * (1.0 + rag * 0.34));
  return c * c;
}

// 1 = the shaft's source can see this point, 0 = something stands in the way.
// Pass the surface normal and a bias in metres (0.02 for solid things, more for thin ones).
float beamVisibility(vec3 wp, vec3 N, float biasM) {
  vec3 p = wp + N * biasM + uBeamDir * (biasM * 1.5);
  vec4 s = uBeamMatrix * vec4(p, 1.0);
  const float T = ${glslFloat(0.8 / BEAM.shadowSize)};
  float v = texture(uBeamShadow, vec3(s.xy + vec2(-T, -T * 0.35), s.z))
          + texture(uBeamShadow, vec3(s.xy + vec2(T * 0.35, -T), s.z))
          + texture(uBeamShadow, vec3(s.xy + vec2(T, T * 0.35), s.z))
          + texture(uBeamShadow, vec3(s.xy + vec2(-T * 0.35, T), s.z));
  return v * 0.25;
}

// The same over a disc rTex shadow texels in radius (12 taps). For what the flowers shade: a
// swaying head is a few texels of petal and filament, and looked up sharply its shadow is a
// hard stain with a staircase edge that crawls. Over a disc it is a soft dapple, and a large
// shape (Arima, a column) keeps its place and only loses the staircase.
const vec2 BEAM_DISC[12] = vec2[12](
  vec2(0.000, 0.289), vec2(0.275, -0.089), vec2(-0.170, -0.234), vec2(-0.354, 0.354),
  vec2(0.500, 0.289), vec2(0.171, -0.637), vec2(-0.612, -0.354), vec2(-0.354, 0.612),
  vec2(0.612, 0.612), vec2(0.901, -0.241), vec2(-0.250, -0.933), vec2(-0.966, 0.259));
float beamVisibilityWide(vec3 wp, vec3 N, float biasM, float rTex) {
  vec3 p = wp + N * biasM + uBeamDir * (biasM * 1.5);
  vec4 s = uBeamMatrix * vec4(p, 1.0);
  float r = rTex * ${glslFloat(1 / BEAM.shadowSize)};
  float v = 0.0;
  for (int i = 0; i < 12; i++) v += texture(uBeamShadow, vec3(s.xy + BEAM_DISC[i] * r, s.z));
  return v / 12.0;
}

vec4 planAt(vec2 xz) { return texture(uPlanMap, (xz - uPlanRect.xy) * uPlanRect.zw); }

// how the pool's glow thins with distance from where it comes from
float radialFalloff(float d) { return 1.0 / (1.0 + d * d / 9.0); }

struct CaveLight {
  float well;       // ambient level here (uWellFloor at the ground .. uWellTop in the canopy). No N term applied.
  vec3  wellDir;    // unit: where the well light mostly comes from
  float beam;       // shaft irradiance reaching this point = cookie * shadow * uBeamPower. No N.L applied.
  float beamNdL;    // dot(N, uBeamDir)
  float beamCookie; // the shaft's cross-section here, ignoring shadows (0..1)
  float beamVis;    // the shaft's shadow term alone (0 shadowed .. 1 open)
  float radial;     // glow radiating from the pool and the lit air, with the pillars' radial shadows. No N.L applied.
  vec3  radialDir;  // unit: toward the glow
  float radialNdL;  // dot(N, radialDir)
  vec3  bounce;     // coloured light rising off the flowers around this spot (scarlet under red, ice under white)
  float crimson;    // 0..1 share of red flowers around this spot
};

// biasM: shadow bias in metres, see beamVisibility. rTex: 0 for the sharp shadow lookup, or the
// radius in shadow texels of the soft one (beamVisibilityWide).
CaveLight caveLightS(vec3 wp, vec3 N, float biasM, float rTex) {
  CaveLight cl;
  cl.well = wellAt(wp.y);
  cl.wellDir = wellDir();

  cl.beamCookie = beamCookie(wp);
  cl.beamNdL = dot(N, uBeamDir);
  cl.beamVis = cl.beamCookie > 0.001 ? (rTex > 0.0 ? beamVisibilityWide(wp, N, biasM, rTex) : beamVisibility(wp, N, biasM)) : 1.0;
  cl.beam = cl.beamCookie * cl.beamVis * uBeamPower;

  // The glow comes from the lit flowers near the ground and from the lit air higher up the shaft.
  vec3 d = wp - uBeamFoot;
  vec3 axisPt = uBeamFoot + uBeamDir * clamp(dot(d, uBeamDir), 0.0, 30.0);
  vec3 src = mix(uBeamFoot + vec3(0.0, 0.7, 0.0), axisPt, smoothstep(1.0, 6.0, wp.y));
  vec3 toSrc = src - wp;
  float ds = length(toSrc);
  cl.radialDir = toSrc / max(ds, 1e-3);
  cl.radialNdL = dot(N, cl.radialDir);
  // read the map a step off the surface, so a column's lit face is lit and its far face is in its own shadow
  vec4 pm = planAt(wp.xz + N.xz * 0.3);
  float above = max(wp.y - groundY(wp.xz), 0.0);
  float lowK = 0.4 + 0.6 * exp(-above / 3.5);
  cl.radial = uBeamPower * 0.13 * (0.75 + 0.35 * min(uBeamVis, 1.5)) * radialFalloff(ds) * lowK * pm.r;

  cl.crimson = pm.a;
  float low = exp(-above / 1.5);
  float amb = wellAt(0.4);
  cl.bounce = low * (RED_BOUNCE * (pm.g * uBeamPower * 0.5 + pm.a * amb * 0.5)
                   + ICE_BOUNCE * (pm.b * uBeamPower * 0.5 + (1.0 - pm.a) * amb * 0.35));
  return cl;
}

CaveLight caveLightB(vec3 wp, vec3 N, float biasM) { return caveLightS(wp, N, biasM, 0.0); }
CaveLight caveLight(vec3 wp, vec3 N) { return caveLightB(wp, N, 0.02); }

// The plainest use of it: white light on a matte surface. A reference, and what the
// placeholder materials use; painted surfaces build their own value planes from the parts.
vec3 caveLambert(CaveLight cl, vec3 N) {
  vec3 e = WELL_COL * cl.well * (0.62 + 0.38 * dot(N, cl.wellDir));
  e += BEAM_COL * cl.beam * max(cl.beamNdL, 0.0);
  e += RADIAL_COL * cl.radial * max(cl.radialNdL * 0.7 + 0.3, 0.0);
  e += cl.bounce * clamp(0.6 - 0.5 * N.y, 0.0, 1.0);
  return e;
}
`;

/** Everything a v2 surface fragment shader needs, in dependency order. */
export const SURFACE_COMMON_V2_GLSL = [
  SHARED_UNIFORMS_GLSL,
  V2_UNIFORMS_GLSL,
  NOISE_GLSL,
  STROKE_GLSL,
  PAINT_GLSL,
  CRIMSON_GLSL,
  TONE_V2_GLSL,
  WELL_GLSL,
  CAVE_LIGHT_GLSL,
].join('\n');

/** The same without the brush chunks, for the air (sky dome, motes) and the lens pass. */
export const LIGHT_COMMON_V2_GLSL = [
  SHARED_UNIFORMS_GLSL,
  V2_UNIFORMS_GLSL,
  NOISE_GLSL,
  CRIMSON_GLSL,
  TONE_V2_GLSL,
  WELL_GLSL,
  CAVE_LIGHT_GLSL,
].join('\n');

/**
 * Natural, readable travelling wind field for stepped 2s/3s animation, shared by the spider
 * lilies and Arima's coat hem. Uses two incommensurate travelling waves + 3D noise (never a
 * mechanical periodic burst) with gentle crest holds so 12fps/8fps stepping reads clearly
 * while keeping flower silhouettes and chiaroscuro lighting completely intact.
 */
export const SPIDER_WIND_GLSL = /* glsl */ `
vec2 celWindField(vec2 xz, float t, float phase, float flutterW) {
  vec2 gDir = normalize(vec2(-0.88, -0.34));
  vec2 perp = vec2(-gDir.y, gDir.x);
  float gx = dot(xz, gDir) + 1.4 * sin(dot(xz, perp) * 0.18);
  // Two incommensurate travelling waves so gusts roll organically and never feel metronomic
  float w1 = sin(gx * 0.24 - t * 1.35) * 0.5 + 0.5;
  float w2 = sin(gx * 0.15 - t * 0.83 + 1.7) * 0.5 + 0.5;
  float n  = vnoise(vec3(xz * 0.06 - gDir * t * 0.22, t * 0.08));
  float swell = smoothstep(0.18, 0.88, w1 * 0.65 + w2 * 0.35) * (0.55 + 0.75 * n);
  float crossRip = sin(dot(xz, perp) * 0.65 - t * 2.1 + phase * 1.4) * 0.07;
  vec2 w = gDir * (0.08 + 0.52 * swell) + perp * crossRip;
  float tip = sin(t * 4.2 + phase * 6.28318531 + gx * 0.8) * 0.045 * flutterW;
  w += (gDir * 0.7 + perp * 0.7) * tip;
  return w;
}
`;
