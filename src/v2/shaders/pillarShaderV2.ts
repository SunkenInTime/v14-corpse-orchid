/**
 * Painted steel and ground for the chiaroscuro page: v1's "v7 painted light" (brush stroke
 * field, paintStep value planes, painted reflection bands, edge highlights and the
 * gravity-fed biofilm) re-lit by the well, as scene-referred light (see commonV2.ts).
 *
 * LIGHTING RECIPE
 *   The v1 palette is a painting of steel under ONE light of strength 1. Here it becomes the
 *   WELL LAYER: its value planes are chosen by a signal from `cl.wellDir` (v1's key from
 *   camera right in the bright clearing, an overhead sky dome as the cavern closes) and the
 *   result is scaled by `cl.well`, so at Cavern Dark 0 it is v1 exactly (paint / PAPER) and in
 *   the well the steel is paper white in the canopy and ash at the ground.
 *   Every other light is a PAINTED LAYER added on top as irradiance times the steel's lit
 *   colour: the pool's glow (`cl.radial`, its own two-plane terminator round each drum), the
 *   shaft (`cl.beam`, a painted pool edge, two NdL planes and a blazing HDR grazing strip),
 *   and the flowers' bounce (`cl.bounce`, carried by the shadow planes). Highlights,
 *   reflections, glints and rims are lit by whichever of these reach them; none glow alone.
 *   The ground is the same idea: v1's pale floor as the well layer, sunk to ink under the
 *   carpet as the cavern darkens, lit by the shaft and the glow, with scattered petals.
 */
import * as THREE from 'three';
import {
  ANCHOR_BOLT,
  CONDUIT,
  CONDUIT_BOLT,
  FLANGE,
  FLANGE_BOLT,
  FOOTING,
  JOIN_COUNT,
  LIFTING_LUGS,
  PATCH,
  PATCH_BOLT,
  SEG_H,
  SHAFT_R,
  SKIRT_TOP_Y,
  STRAPS,
} from '../../geometry/pillarLayout.ts';
import { glslFloat as f, paint } from '../../shaders/common.ts';
import { REALITY_WAVE_GLSL } from '../corpseMoundMath.ts';
import type { V2Uniforms } from '../uniformsV2.ts';
import { SURFACE_COMMON_V2_GLSL, hdr } from './commonV2.ts';

export type SteelKindV2 = 'pillar' | 'conduit' | 'floor';

const vec4List = (rows: ReadonlyArray<readonly [number, number, number, number]>): string =>
  rows.map((r) => `vec4(${r.map(f).join(', ')})`).join(', ');

/** Layout numbers as GLSL constants (same as v1). */
const LAYOUT_GLSL = /* glsl */ `
const float SHAFT_R     = ${f(SHAFT_R)};
const float SKIRT_TOP_Y = ${f(SKIRT_TOP_Y)};
const float SEG_H       = ${f(SEG_H)};
const float JOIN_COUNT  = ${f(JOIN_COUNT)};
const float ARC_R       = ${f(SHAFT_R + FLANGE.collarDr)};
const float FL_CREST_H  = ${f(FLANGE.crestHalfH)};
const float FL_COLLAR   = ${f(FLANGE.collarOuterDy)};
const float FL_FILLET   = ${f(FLANGE.filletH)};
const float FL_BOLT_DY  = ${f(FLANGE.boltDy)};
const float FL_BOLTS    = ${f(FLANGE.boltsPerRow)};
const float FL_LUGS     = ${f(FLANGE.lugsPerJoin)};
const float FL_LUG_HH   = ${f(FLANGE.lugHalfH)};
const float FL_LUG_W    = ${f(FLANGE.lugWidth)};
const float FB_WASHER_R = ${f(FLANGE_BOLT.washerR)};
const float FB_WASHER_T = ${f(FLANGE_BOLT.washerT)};
const float FB_HEX_R    = ${f(FLANGE_BOLT.hexAF / Math.sqrt(3))};
const float FB_ARC_R    = ${f(SHAFT_R + FLANGE.collarDr + FLANGE_BOLT.washerT)};
const float FL_COLLAR_DR= ${f(FLANGE.collarDr)};
const float PT_THICK    = ${f(PATCH.thickness)};
const float PT_WELD_R   = ${f(PATCH.weldR)};
const float PT_INSET    = ${f(PATCH.boltInset)};
const float PB_WASHER_R = ${f(PATCH_BOLT.washerR)};
const int   STRAP_COUNT = ${STRAPS.length};
const vec4  STRAPS[${STRAPS.length}] = vec4[${STRAPS.length}](${vec4List(STRAPS.map((s) => [s.ang, s.y, s.w, s.h] as const))});
const int   LLUG_COUNT  = ${LIFTING_LUGS.length};
const vec2  LLUGS[${LIFTING_LUGS.length}] = vec2[${LIFTING_LUGS.length}](${LIFTING_LUGS.map((l) => `vec2(${f(l.ang)}, ${f(l.y)})`).join(', ')});
const float FT_PLATE_R  = ${f(FOOTING.plateR)};
const float FT_PLATE_T  = ${f(FOOTING.plateT)};
const float FT_SKIRT_R  = ${f(FOOTING.skirtBaseR)};
const float FT_ANCHORS  = ${f(FOOTING.anchorCount)};
const float FT_ANCHOR_R = ${f(FOOTING.anchorR)};
const float AB_WASHER_R = ${f(ANCHOR_BOLT.washerR)};
const float FT_GUSSET_H = ${f(FOOTING.gussetH)};
const float CD_PIPE_R   = ${f(CONDUIT.pipeR)};
const float CD_CLAMP_Y0 = ${f(CONDUIT.clampY0)};
const float CD_CLAMP_DY = ${f(CONDUIT.clampStep)};
const float CD_CLAMPS   = ${f(CONDUIT.clampCount)};
const float CD_CLAMP_H  = ${f(CONDUIT.clampH)};
const float CD_CPL_Y0   = ${f(CONDUIT.couplingY0)};
const float CD_CPL_DY   = ${f(CONDUIT.couplingStep)};
const float CD_CPLS     = ${f(CONDUIT.couplingCount)};
const float CD_CPL_R    = ${f(CONDUIT.couplingR)};
const float CD_CPL_T    = ${f(CONDUIT.couplingT)};
const float CD_CPL_BOLTS= ${f(CONDUIT.couplingBolts)};
const float CB_WASHER_R = ${f(CONDUIT_BOLT.washerR)};
`;

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in float aAO;
in float aCrevice;
in float aPart;

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uReality;
uniform float uFloorSink;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vWorldNorm;
out float vAO;
out float vCrevice;
out float vPart;
${REALITY_WAVE_GLSL}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // where reality has arrived the soil is under the dead: it sinks out of their way
  if (uFloorSink > 0.0 && uReality > 0.001) {
    wp.y -= uFloorSink * realityWaveAt(wp.xz, uReality).x * smoothstep(0.0, 0.03, wp.y);
  }
  vWorldPos = wp.xyz;
  vLocalPos = position;
  vWorldNorm = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  vAO = aAO;
  vCrevice = aCrevice;
  vPart = aPart;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// v1 floor palette in paint space (the well layer is painted there and divided by PAPER)
const FLOOR_PALETTE = /* glsl */ `
const vec3 F_CORE  = ${paint('#8EA2BC')};
const vec3 F_BNC   = ${paint('#9FB1C8')};
const vec3 F_HALF  = ${paint('#AEBFD3')};
const vec3 F_LIGHT = ${paint('#C9D6E4')};
const vec3 F_PEAK  = ${paint('#DCE5EF')};
const vec3 F_COOL  = ${paint('#8F9DC2')};
const vec3 F_WARM  = ${paint('#D3DBE4')};
const vec3 F_SKY   = ${paint('#EEF3F9')};
// petals and ground as scene-referred albedo: this colour under light 1.0
const vec3 PETAL_W   = ${hdr('#F1F3F6')};
const vec3 PETAL_R   = ${hdr('#D0141E')};
const vec3 PETAL_OX  = ${hdr('#4A0A10')};
const vec3 GROUND_LIT = ${hdr('#121110')};
`;

function fragmentSource(kind: SteelKindV2): string {
  const kindId = kind === 'pillar' ? 0 : kind === 'floor' ? 1 : 2;
  return /* glsl */ `
precision highp float;
#define KIND ${kindId}
in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vWorldNorm;
in float vAO;
in float vCrevice;
in float vPart;

out vec4 fragColor;

uniform vec3 cameraPosition;
uniform float uSeed;

${SURFACE_COMMON_V2_GLSL}
${REALITY_WAVE_GLSL}
${LAYOUT_GLSL}
${FLOOR_PALETTE}

const float INV_PAPER = 1.0 / PAPER;

float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// v1's shade colours drift blue; the well's shade is cold neutral ash
vec3 neutralize(vec3 c, float k) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(c, vec3(l) * vec3(0.975, 0.99, 1.0), k);
}

// how bright the well's sky is in a direction (the level part of wellSky, no drifting noise)
float skyLevel(vec3 dir) {
  float h = pow(smoothstep(-0.03, 0.60, dir.y), 0.85);
  float lo = min(uWellTop, uWellFloor * 1.3 + 0.003);
  return mix(uWellTop * pow(lo / uWellTop, 1.0 - h), voidLevel(), uVoid);
}

// Wet runoff trail hanging below a source point (v7). Returns (wet core, mineral halo, 0..1 along).
vec3 streak(float dx, float dBelow, float len, float w0, float h) {
  if (dBelow < 0.0 || dBelow > len * 1.3) return vec3(0.0);
  float t = dBelow / len;
  float wander = (vnoise(vec3(dBelow * 1.3, h * 37.0, 3.0)) - 0.5) * 0.20 * sqrt(dBelow + 0.02);
  float w = w0 * mix(1.0, 0.35, clamp(t, 0.0, 1.0)) * (0.65 + 0.7 * vnoise(vec3(dBelow * 5.5, h * 19.0, 5.0)));
  float lat = abs(dx - wander);
  float core = 1.0 - smoothstep(w * 0.25, w, lat);
  float halo = 1.0 - smoothstep(w * 0.8, w * 3.6 + 0.025, lat);
  float tail = t + (vnoise(vec3(dx * 18.0, dBelow * 2.5, h * 11.0)) - 0.5) * 0.35;
  float fade = 1.0 - smoothstep(0.40, 1.0, tail);
  float start = smoothstep(0.0, 0.035, dBelow);
  return vec3(core * fade * start, halo * fade * start, clamp(t, 0.0, 1.0));
}

// v7 reflection environment: the shape of what the steel sees (bright gaps, dark neighbours)
float envLum(vec3 R) {
  float up = R.y;
  float az = atan(R.x, R.z);
  float window = exp(-pow((az - 1.10) * 2.1, 2.0)) * smoothstep(-0.30, 0.35, up);
  float back   = exp(-pow((az + 2.05) * 2.2, 2.0)) * smoothstep(-0.30, 0.50, up);
  float darkA  = exp(-pow((az + 0.70) * 1.8, 2.0));
  float darkB  = exp(-pow((az - 0.48) * 3.2, 2.0)) * 0.85;
  float e = mix(0.22, 0.56, smoothstep(-0.45, 0.30, up));
  e = mix(e, 0.10, clamp(darkA * 0.85 + darkB * 0.65, 0.0, 0.9));
  e = max(e, window * 0.98);
  e = max(e, back * 0.80);
  e = max(e, smoothstep(0.55, 0.95, up) * 0.90);
  return e;
}

// Painted cast shadows of the steel on the ground from the well light (v1's casterField,
// with the shadow direction as a parameter). x shadow, y contact, z distance to nearest base.
vec3 casterFieldDir(vec2 P, vec2 sd, float reach) {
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
             * (1.0 - smoothstep(4.0 * reach, 22.0 * reach, along));
    shadow = max(shadow, sh);
  }
  return vec3(shadow, contact, nearD);
}

// moss colour for a set of value planes (v7), in paint space
vec3 mossPaint(float tT, float tH, float tP, float tB, vec3 nP, float mossRaw, float cyano,
               float NdotV, float sAx, float lipShare, float fuzz) {
  vec3 mShadow = vec3(0.05, 0.12, 0.11);
  vec3 mBounce = vec3(0.09, 0.21, 0.19);
  vec3 mMid    = vec3(0.17, 0.25, 0.14);
  vec3 mLit    = vec3(0.33, 0.40, 0.21);
  vec3 mCol = mix(mix(mShadow, mBounce, tB), mMid, tT);
  mCol = mix(mCol, mLit, tH);
  mCol = mix(mCol, mLit * 1.12 + 0.03, tP * 0.55);
  float clump = vnoise(vec3(nP.x * 24.0, nP.y * 24.0, nP.z * 24.0));
  float clump2 = vnoise(vec3(nP.x * 7.0, nP.y * 9.0, nP.z * 7.0));
  mCol *= (0.72 + 0.36 * clump) * (0.82 + 0.30 * clump2);
  mCol *= mix(0.70, 1.06, smoothstep(0.45, 0.95, mossRaw * uAlgae));
  mCol = mix(mCol, mix(vec3(0.035, 0.10, 0.095), vec3(0.09, 0.19, 0.15), tT), cyano * 0.6);
  mCol += vec3(0.20, 0.27, 0.15) * pow(1.0 - NdotV, 3.0) * 0.45 * tT;
  mCol += (sAx * 0.04) * vec3(0.8, 1.0, 0.7) * uBristle;
  float mLum = dot(mCol, vec3(0.299, 0.587, 0.114));
  vec3 bleached = mix(vec3(mLum), mCol, 0.55) * mix(0.95, 1.35, fuzz) + vec3(0.03, 0.04, 0.05);
  return mix(mCol, bleached, lipShare * 0.75);
}

#if KIND != 1
// ============================================================== steel (pillars, conduits)
void main() {
  const bool isPillar  = KIND == 0;
  const bool isConduit = KIND == 2;

  vec3 N = normalize(vWorldNorm);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  vec3 lp = vLocalPos;
  float ang = atan(lp.z, lp.x);
  bool isPart   = vPart > 0.5;
  bool isBolt   = vPart > 0.5 && vPart < 1.5;
  bool isPlate  = vPart > 1.5 && vPart < 2.5;
  bool isWeld   = vPart > 2.5;

  // how far the room has closed in
  float skyK  = smoothstep(0.12, 0.60, uCavernDark);  // the well light turns from v1's key into an overhead sky
  float neutK = smoothstep(0.10, 0.55, uCavernDark);  // the shade loses v1's blue

  // ---------------- Brush field (v7) ----------------
  float rS = isConduit ? 0.55 : 1.65;
  float circ = TAU * rS;
  float nA = floor(circ / (isConduit ? 0.07 : 0.23) + 0.5);
  float nB = floor(circ / (isConduit ? 0.045 : 0.13) + 0.5);
  vec2 pS = vec2(ang * rS, lp.y);
  vec2 cA = vec2(circ / nA, isConduit ? 0.34 : 0.78); float wA = nA;
  vec2 cB = vec2(circ / nB, isConduit ? 0.16 : 0.34); float wB = nB;
  if (isPart) { pS *= 4.0; wA *= 4.0; wB *= 4.0; }
  vec4 sA = strokeLayer(pS, cA, 0.0, 0.55, uSeed, wA);
  vec4 sB = strokeLayer(pS + vec2(0.0, 0.31), cB, 0.62, 0.95, uSeed + 13.0, wB);
  float strokeOff = sA.x * 0.80 + sB.x * 0.55;

  vec3 nP = lp;
  float gesture   = fbm(vec3(nP.x * 0.45, nP.y * 0.16, nP.z * 0.45) + uSeed * 1.7) - 0.5;
  float lostFound = smoothstep(0.36, 0.64, fbm(vec3(nP.x * 0.70, nP.y * 0.30, nP.z * 0.70) + uSeed * 3.1 + 20.0));

  // ---------------- Light ----------------
  CaveLight cl = caveLight(vWorldPos, N);
  vec3 Lw = cl.wellDir;
  vec3 Hw = normalize(Lw + V);
  float ndlW = dot(N, Lw);
  float NdotHw = max(dot(N, Hw), 0.0);
  vec3 Hb = normalize(uBeamDir + V);
  float NdotHb = max(dot(N, Hb), 0.0);
  // v1's floor bounce from camera left, turning into light from below as the sky takes over
  vec3 Lb = normalize(mix(vec3(-0.80, -0.30, 0.10), vec3(-0.25, -0.95, 0.05), skyK));
  vec3 Lr = normalize(mix(vec3(-0.78, 0.30, -0.55), cl.radialDir, skyK));

  // ---------------- Ecology & local occlusion (v7; the water history stays put) ----------------
  float castShade = 0.0;
  float shelfMoss = 0.0, lipMoss = 0.0, tideMoss = 0.0, collar = 0.0;
  float tideDamp = 0.0, tideMark = 0.0;
  float plumeCore = 0.0, plumeHalo = 0.0, plumeT = 0.0, rust = 0.0;
  float colony = 0.0;
  {
    float y = lp.y;
    float upFace = smoothstep(0.04, 0.45, N.y);

    vec2 nh = N.xz / max(length(N.xz), 1e-4);
    float hz = dot(nh, normalize(KEY_L.xz));
    float shadeSide = smoothstep(0.35, -0.70, hz);
    float tideN = fbm(vec3(lp.x * 0.55, 3.0 + uSeed, lp.z * 0.55));
    float tideH = (isConduit ? 0.35 : 0.45) + 0.85 * tideN + (isConduit ? 0.5 : 1.05) * shadeSide;
    float fingers = (fbm(vec3(lp.x * 3.4, y * 0.55 + uSeed, lp.z * 3.4)) - 0.5) * 0.75;
    float tEdge = tideH + fingers - vWorldPos.y;
    tideDamp = smoothstep(-0.03, 0.28, tEdge);
    tideMark = exp(-pow((tEdge - 0.03) / 0.05, 2.0)) * smoothstep(0.30, 0.55, tideN + 0.15);
    float mossClump = fbm(vec3(lp.x * 1.9, y * 1.5 + uSeed, lp.z * 1.9));
    tideMoss = tideDamp * smoothstep(0.44, 0.64, mossClump + (1.0 - clamp(vWorldPos.y / max(tideH, 0.3), 0.0, 1.0)) * 0.32 + vCrevice * 0.10);

    if (isPillar) {
      float kf = (y - SKIRT_TOP_Y) / SEG_H;
      float kA = ceil(kf);  float yA = SKIRT_TOP_Y + SEG_H * kA;
      float kB = floor(kf); float yB = SKIRT_TOP_Y + SEG_H * kB;
      float a2 = ang < 0.0 ? ang + TAU : ang;

      float colN = fbm(vec3(lp.x * 0.75, kB * 5.3 + uSeed * 2.0, lp.z * 0.75));
      float colFine = vnoise(vec3(lp.x * 5.0, y * 4.0, lp.z * 5.0));
      colony = smoothstep(0.45, 0.61, colN + (colFine - 0.5) * 0.18);

      // (A) water on each flange ledge, moss creeping up the drum above
      if (kB >= 1.0 && kB <= JOIN_COUNT) {
        float dAbove = y - yB;
        float creep = 0.05 + 0.30 * smoothstep(0.35, 0.8, fbm(vec3(lp.x * 2.6, kB * 3.1, lp.z * 2.6)));
        float ledgeTop = FL_COLLAR + FL_FILLET;
        float zone = smoothstep(FL_COLLAR - 0.03, FL_COLLAR + 0.005, dAbove)
                   * (1.0 - smoothstep(ledgeTop - 0.03 + creep * 0.5, ledgeTop + creep * 0.8, dAbove));
        float bend = smoothstep(0.55, 0.95, vCrevice);
        shelfMoss = zone * colony * clamp(0.30 + 0.75 * bend + 0.35 * upFace, 0.0, 1.0);
        float crestLine = exp(-pow((dAbove - FL_CREST_H - 0.008) / 0.016, 2.0)) * upFace;
        shelfMoss = max(shelfMoss, crestLine * colony * 0.75);

        float off = mod(kB - 1.0, 2.0) * 0.5;
        float li = floor(a2 / TAU * FL_LUGS - (0.5 + off) / 2.0 + 0.5);
        float thl = (li * 2.0 + 0.5 + off) / FL_BOLTS * TAU;
        float lugX = abs(wrapPI(a2 - thl)) * ARC_R;
        float lugTop = (1.0 - smoothstep(FL_LUG_W * 0.6, FL_LUG_W * 0.9, lugX))
                     * exp(-pow((dAbove - FL_LUG_HH) / 0.03, 2.0)) * upFace;
        shelfMoss = max(shelfMoss, lugTop * smoothstep(0.3, 0.6, colN + 0.1));

        float bi = floor(a2 / TAU * FL_BOLTS - off + 0.5);
        float thb = (bi + off) / FL_BOLTS * TAU;
        vec2 rd = vec2(wrapPI(a2 - thb) * FB_ARC_R, y - (yB + FL_BOLT_DY));
        float rr = length(rd);
        float proud = length(lp.xz) - (SHAFT_R + FL_COLLAR_DR);
        float hasC = step(hash31(vec3(mod(bi, FL_BOLTS), kB, uSeed)), 0.24)
                   * smoothstep(0.35, 0.65, vnoise(vec3(rd * 60.0, bi)));
        collar = hasC * (1.0 - smoothstep(FB_WASHER_R + 0.008, FB_WASHER_R + 0.03, rr))
                      * smoothstep(FB_HEX_R * 0.95, FB_WASHER_R * 0.92, rr)
                      * smoothstep(-0.015, 0.02, rd.y)
                      * (1.0 - smoothstep(FB_WASHER_T + 0.003, FB_WASHER_T + 0.012, proud));
      }
      float flareShelf = smoothstep(1.40, 1.55, y) * (1.0 - smoothstep(1.86, 2.10, y)) * max(upFace, vCrevice);
      shelfMoss = max(shelfMoss, flareShelf * colony);

      if (kA >= 1.0 && kA <= JOIN_COUNT) {
        float dU = (yA - FL_COLLAR - FL_FILLET + 0.01) - y;
        castShade = max(castShade, step(0.0, dU) * (1.0 - smoothstep(0.02, 0.11 + 0.09 * colFine, dU)) * 0.95);
      }

      // (B) overflow runoff plumes and iron-oxide tails under the flanges
      if (kA >= 1.0 && kA <= JOIN_COUNT) {
        float srcY = yA - FL_COLLAR - FL_FILLET * 0.5;
        float dBelow = srcY - y;
        float a01 = a2 / TAU;
        const float NS = 15.0;
        float slot = floor(a01 * NS);
        for (int s = -1; s <= 1; s++) {
          float sl = slot + float(s);
          vec3 hs = vec3(mod(sl, NS), kA * 7.13, uSeed * 3.1);
          float h1 = hash31(hs + 0.3), h2 = hash31(hs + 1.9), h3 = hash31(hs + 4.1), h4 = hash31(hs + 6.7);
          float srcA = (sl + 0.15 + 0.7 * h2) / NS;
          vec3 sp = vec3(cos(srcA * TAU) * ARC_R, 0.0, sin(srcA * TAU) * ARC_R);
          float colAt = smoothstep(0.40, 0.62, vnoise(vec3(sp.x * 0.75, kA * 5.3 + uSeed * 2.0, sp.z * 0.75)));
          if (h1 > 0.12 + 0.55 * colAt) continue;
          float dx = (a01 - srcA) * TAU * ARC_R;
          vec3 st = streak(dx, dBelow, mix(0.45, 2.8, h3 * h3), mix(0.045, 0.13, h4), h1 * 13.0 + h2);
          if (st.x > plumeCore) { plumeCore = st.x; plumeT = st.z; }
          plumeHalo = max(plumeHalo, st.y);
        }
        float off = mod(kA - 1.0, 2.0) * 0.5;
        float bi = floor(a2 / TAU * FL_BOLTS - off + 0.5);
        float thb = (bi + off) / FL_BOLTS * TAU;
        vec3 hr = vec3(mod(bi, FL_BOLTS), kA + 50.0, uSeed);
        if (hash31(hr) < 0.30) {
          vec3 rt = streak(wrapPI(a2 - thb) * FB_ARC_R, (yA - FL_BOLT_DY - FB_WASHER_R * 0.8) - y,
                           mix(0.18, 0.95, hash31(hr + 2.0)), mix(0.012, 0.024, hash31(hr + 3.0)), hash31(hr + 4.0) * 9.0);
          rust = max(rust, rt.x * 0.9 + rt.y * 0.35);
        }
      }

      // (C) patch plates and splice straps
      for (int i = 0; i < MAX_PATCHES + STRAP_COUNT; i++) {
        bool strap = i >= MAX_PATCHES;
        vec4 P = strap ? STRAPS[i - MAX_PATCHES] : uPatches[i];
        float da = wrapPI(ang - P.x);
        float hx = P.z * 0.5, hy = P.w * 0.5;
        float lx = da * ARC_R, hxm = hx * ARC_R;
        float py = y - P.y;
        if (P.w <= 0.0 || abs(lx) > hxm + 0.6 || py > hy + 0.6 || py < -hy - 3.2) continue;
        float fi = float(i);
        float inX = 1.0 - smoothstep(hxm - 0.01, hxm + 0.03, abs(lx));
        float topD = py - hy;
        float tuft = vnoise(vec3(lx * 14.0, P.y, uSeed + fi)) * 0.6 + vnoise(vec3(lx * 41.0, P.y, uSeed + fi + 3.0)) * 0.4;
        float lipCreep = PT_WELD_R * 0.7 + 0.004 + 0.05 * pow(tuft, 2.2) + 0.012 * vnoise(vec3(lx * 90.0, P.y, uSeed + fi));
        float lipPatch = smoothstep(0.38, 0.66, vnoise(vec3(lx * 4.5 + fi * 7.0, P.y * 2.0, uSeed)))
                       * mix(0.45, 1.0, smoothstep(0.3, 0.7, tuft));
        float lipBand = smoothstep(-0.045, -0.02, topD) * (1.0 - smoothstep(lipCreep * 0.35, lipCreep, topD));
        lipMoss = max(lipMoss, inX * lipBand * lipPatch * 0.82);
        float botD = -hy - py;
        castShade = max(castShade, inX * step(0.0, botD) * (1.0 - smoothstep(0.0, 0.03 + PT_THICK * 0.6, botD)) * 0.7);
        for (int c = 0; c < 2; c++) {
          float hc = hash31(vec3(fi, float(c), uSeed + 2.2));
          if (hc > (strap ? 0.45 : 0.72) || (strap && c == 1)) continue;
          float side = c == 0 ? -1.0 : 1.0;
          float sx = strap ? 0.0 : side * hxm * mix(0.55, 0.95, hash31(vec3(fi, float(c), uSeed + 4.4)));
          vec3 st = streak(lx - sx, botD - 0.005, mix(0.45, 2.2, hash31(vec3(fi, float(c), uSeed + 6.6))),
                           mix(0.04, 0.09, hc) * (strap ? 0.6 : 1.0), hc * 21.0);
          if (st.x > plumeCore) { plumeCore = st.x; plumeT = st.z; }
          plumeHalo = max(plumeHalo, st.y);
        }
        float hb = hash31(vec3(fi, 9.0, uSeed));
        if (hb < 0.6) {
          float bx = strap ? 0.0 : (hb < 0.3 ? -1.0 : 1.0) * (hxm - PT_INSET);
          vec3 rt = streak(lx - bx, (P.y - hy + PT_INSET - PB_WASHER_R * 0.8) - y,
                           mix(0.15, 0.6, hash31(vec3(fi, 10.0, uSeed))), 0.016, hb * 17.0);
          rust = max(rust, rt.x * 0.8 + rt.y * 0.3);
        }
      }

      // (D) lifting lugs
      for (int i = 0; i < LLUG_COUNT; i++) {
        vec2 lg = LLUGS[i];
        float lx = wrapPI(ang - lg.x) * ARC_R;
        float dB = (lg.y - 0.09) - y;
        if (abs(lx) > 0.3 || dB < -0.25 || dB > 1.6) continue;
        float hl = hash31(vec3(float(i), 31.0, uSeed));
        vec3 rt = streak(lx, dB, mix(0.4, 1.2, hl), 0.02, hl * 7.0);
        rust = max(rust, rt.x * 0.85 + rt.y * 0.3);
        castShade = max(castShade, (1.0 - smoothstep(0.03, 0.09, abs(lx))) * step(0.0, dB) * (1.0 - smoothstep(0.0, 0.08, dB)) * 0.5);
      }

      // (E) anchor footing
      float rr = length(lp.xz);
      if (y < FT_PLATE_T + 0.08 && rr > FT_SKIRT_R - 0.1) {
        float a01 = a2 / TAU;
        float ai = floor(a01 * FT_ANCHORS + 0.5);
        float tha = ai / FT_ANCHORS * TAU;
        vec2 ap = vec2(cos(tha), sin(tha)) * FT_ANCHOR_R;
        float d = length(lp.xz - ap);
        float ha = hash31(vec3(mod(ai, FT_ANCHORS), 77.0, uSeed));
        float bloom = (1.0 - smoothstep(AB_WASHER_R * 0.9, AB_WASHER_R * (1.8 + 1.6 * ha), d + (vnoise(vec3(lp.xz * 30.0, ai)) - 0.5) * 0.03));
        rust = max(rust, bloom * step(ha, 0.55) * upFace * 0.8);
        shelfMoss = max(shelfMoss, upFace * smoothstep(0.5, 0.9, vCrevice) * colony);
      }
    } else {
      // conduits
      colony = smoothstep(0.45, 0.62, fbm(vec3(lp.x * 4.0, y * 0.5 + uSeed, lp.z * 4.0)));
      shelfMoss = upFace * vCrevice * colony;
      float a01 = (ang < 0.0 ? ang + TAU : ang) / TAU;
      float kc = clamp(floor((y - CD_CPL_Y0) / CD_CPL_DY + 1.0), 0.0, CD_CPLS - 1.0);
      float cy = CD_CPL_Y0 + kc * CD_CPL_DY;
      float dBelow = (cy - CD_CPL_T) - y;
      for (int s = 0; s < 2; s++) {
        vec3 hs = vec3(kc, float(s), uSeed * 5.0);
        float h1 = hash31(hs), h2 = hash31(hs + 2.0);
        if (h1 > 0.7) continue;
        float dx = wrapPI((a01 - h2) * TAU) * CD_PIPE_R;
        vec3 st = streak(dx, dBelow, mix(0.5, 2.0, h1), 0.035, h1 * 9.0 + h2);
        if (st.x > plumeCore) { plumeCore = st.x; plumeT = st.z; }
        plumeHalo = max(plumeHalo, st.y);
      }
      float bi = floor(a01 * CD_CPL_BOLTS + 0.5);
      vec3 hb = vec3(bi, kc + 30.0, uSeed);
      if (hash31(hb) < 0.35) {
        float dxb = wrapPI(a01 * TAU - bi / CD_CPL_BOLTS * TAU) * CD_CPL_R;
        vec3 rt = streak(dxb, (cy - CD_CPL_T - CB_WASHER_R) - y, mix(0.15, 0.6, hash31(hb + 1.0)), 0.009, hash31(hb + 2.0) * 9.0);
        rust = max(rust, rt.x * 0.9 + rt.y * 0.35);
      }
      float kq = clamp(floor((y - CD_CLAMP_Y0) / CD_CLAMP_DY + 1.0), 0.0, CD_CLAMPS - 1.0);
      float dq = (CD_CLAMP_Y0 + kq * CD_CLAMP_DY - CD_CLAMP_H * 0.5) - y;
      castShade = max(castShade, step(0.0, dq) * (1.0 - smoothstep(0.0, 0.06, dq)) * 0.6);
    }
  }

  // ---------------- WELL LAYER: v1's value planes, chosen by the well light ----------------
  // v1's signal with the well's direction (exactly v1 at Cavern Dark 0) ...
  float sigKey = (ndlW * 0.5 + 0.5) * mix(0.40, 1.0, vAO) + N.y * 0.17;
  // ... becoming a sky dome as the light swings overhead: drums sit on the half-tone plane,
  // tops catch the light plane, undersides fall to the core. Light from the side comes from
  // the glow and the shaft below, not from here.
  float sigSky = (0.60 + 0.26 * N.y + 0.08 * ndlW) * mix(0.42, 1.0, vAO);
  float signal = mix(sigKey, sigSky, skyK) * (1.0 - 0.62 * castShade);
  float bounceS = clamp(dot(N, Lb), 0.0, 1.0) * mix(0.5, 1.0, vAO) * (1.0 - castShade * 0.6);
  if (isWeld) {
    float rip = sin(dot(lp, vec3(1.0, 0.35, 1.0)) * 140.0 + vnoise(lp * 40.0) * 3.0);
    signal += rip * 0.025;
  }

  float eT, eH, eP, eB, eC, eW;
  float tTerm  = paintStep(signal, 0.50, 0.05, strokeOff,        lostFound, gesture, eT);
  float tHalf  = paintStep(signal, 0.71, 0.05, strokeOff * 0.85, lostFound, gesture, eH);
  float tPeak  = paintStep(signal, 0.90, 0.04, strokeOff * 0.65, lostFound, gesture, eP);
  float tBnc   = paintStep(bounceS, 0.72, 0.06, -strokeOff,      lostFound, gesture, eB) * (1.0 - tTerm);
  float tCool  = (1.0 - tTerm) * paintStep(signal, 0.40, 0.045, strokeOff * 0.6, lostFound, gesture, eC);
  float tWarm  = tTerm * (1.0 - paintStep(signal, 0.575, 0.04, strokeOff, lostFound, gesture, eW));

  float hueK = clamp(uHue, 0.0, 1.6);
  vec3 cCore   = mix(vec3(0.21, 0.24, 0.28), vec3(0.17, 0.21, 0.30), clamp(hueK, 0.0, 1.0));
  vec3 cBounce = mix(vec3(0.36, 0.39, 0.42), vec3(0.29, 0.40, 0.43), clamp(hueK, 0.0, 1.0));
  vec3 cHalf   = vec3(0.55, 0.585, 0.61);
  vec3 cLight  = mix(vec3(0.79, 0.81, 0.81), vec3(0.82, 0.81, 0.775), clamp(hueK * 0.6, 0.0, 1.0));
  vec3 cPeak   = vec3(0.97, 0.965, 0.94);
  vec3 cTermCool = vec3(0.19, 0.37, 0.41);
  vec3 cTermWarm = vec3(0.68, 0.64, 0.55);
  cCore = neutralize(cCore, neutK * 0.92);
  cBounce = neutralize(cBounce, neutK * 0.80);
  cHalf = neutralize(cHalf, neutK * 0.6);
  if (isBolt) { cCore *= 0.72; cBounce *= 0.82; cHalf *= 0.86; cLight *= 0.95; }

  vec3 col = mix(mix(cCore, cBounce, tBnc), cHalf, tTerm);
  col = mix(col, cLight, tHalf);
  col = mix(col, cPeak, tPeak);
  col = mix(col, mix(col, cTermCool, 0.70), clamp(tCool * 0.80 * hueK, 0.0, 0.9));
  col = mix(col, mix(col, cTermWarm, 0.65), clamp(tWarm * 0.55 * hueK * (1.0 - neutK * 0.5), 0.0, 0.7));
  col += vec3(gesture * 0.035, gesture * 0.02, -gesture * 0.01) * (1.0 - neutK * 0.6);

  float edgeZone = clamp(eT + eH * 0.7 + eP * 0.5 + eB * 0.6, 0.0, 1.0);
  vec3 strokeTint = vec3(sA.w - 0.5) * vec3(-0.035, 0.012, 0.040);
  col += (sA.x * 0.060 + sB.x * 0.035) * edgeZone * uBristle;
  col += strokeTint * edgeZone * uBristle * hueK;
  col += vec3(-0.004, 0.003, 0.007) * sA.z * edgeZone * uBristle;

  vec3 diffuse = col * INV_PAPER * cl.well;

  // ---------------- GLOW LAYER: the pool's light, its own painted terminator ----------------
  float rNdl = cl.radialNdL;
  float eR1, eR2;
  float tR1 = paintStep(rNdl, -0.06, 0.06, strokeOff,       lostFound, gesture, eR1);
  float tR2 = paintStep(rNdl,  0.42, 0.05, strokeOff * 0.8, lostFound, gesture, eR2);
  float occ = mix(0.45, 1.0, vAO) * (1.0 - 0.62 * castShade);
  float radI = cl.radial * (tR1 * mix(0.38, 0.86, tR2) + max(rNdl, 0.0) * 0.22) * occ;

  // ---------------- SHAFT LAYER: a painted pool edge, two planes and a blazing strip ----------------
  float bAmt = cl.beamCookie * cl.beamVis;
  float eBa, eB1, eB2, eBk;
  float tBa = paintStep(bAmt, 0.32, 0.06, strokeOff, mix(lostFound, 1.0, 0.4), gesture, eBa);
  float beamI = uBeamPower * mix(bAmt * 0.18, 1.0, tBa) * smoothstep(0.0, 0.04, bAmt);
  float bNdl = cl.beamNdL;
  float tB1 = paintStep(bNdl, 0.02, 0.05, strokeOff * 0.9, lostFound, gesture, eB1);
  float tB2 = paintStep(bNdl, 0.30, 0.05, strokeOff * 0.7, lostFound, gesture, eB2);
  float beamDiff = beamI * (tB1 * mix(0.04, 0.11, tB2) + max(bNdl, 0.0) * 0.05) * mix(0.6, 1.0, vAO);
  // the grazing strip: where the shaft rakes the drum and the steel throws it straight back
  // Steel is a mirror for it, so even the thin skirt of the shaft blazes along the flank it
  // rakes: the strip reads the skirt saturated, with its own painted edge where the skirt ends.
  float specB = pow(NdotHb, 40.0) * mix(0.6, 1.0, vAO);
  float eBg;
  float tBg = paintStep(bAmt, 0.006, 0.004, strokeOff * 0.04, mix(lostFound, 1.0, 0.6), gesture * 0.05, eBg);
  float stripI = uBeamPower * tBg * mix(0.5, 1.0, smoothstep(0.01, 0.30, bAmt));
  // brightest where the light rakes in and the drum turns away from us, or throws it straight back
  float graze = max(bNdl, 0.0) * 0.6 + specB + pow(1.0 - NdotV, 2.0) * 0.5;
  float tBk = paintStep(graze, 0.22, 0.04, strokeOff * 0.6, mix(lostFound, 1.0, 0.5), gesture * 0.5, eBk) * tB1;

  // light other than the well, as irradiance in paper whites
  vec3 Ex = RADIAL_COL * radI + BEAM_COL * beamDiff;
  // strokes break the edges of the added light the same way they break the well's planes
  float edgeX = clamp(eR1 + eR2 * 0.7 + eB1 + eB2 * 0.7 + eBa, 0.0, 1.0);
  float strokeX = 1.0 + (sA.x * 0.34 + sB.x * 0.20) * edgeX * uBristle;
  vec3 albS = cLight * INV_PAPER * 1.15;
  diffuse += albS * Ex * strokeX;

  // ---------------- Moisture & biofilm masks (v7) ----------------
  float condense = smoothstep(0.56, 0.84, fbm(vec3(lp.x * 3.6, lp.y * 0.20, lp.z * 3.6) + uSeed * 2.0));
  float wetRaw = max(plumeCore, max(tideDamp * 0.75, max(shelfMoss, lipMoss) * 0.5));
  float wet = clamp(wetRaw * uWet, 0.0, 1.0);
  float gloss = clamp(max(wetRaw, condense * 0.6) * uWet, 0.0, 1.0);

  float mossRaw = max(max(shelfMoss, lipMoss), max(tideMoss, collar));
  if (isPart && !isPlate) mossRaw = max(collar, mossRaw * 0.6);
  float fuzz = vnoise(vec3(nP.x * 16.0, nP.y * 16.0, nP.z * 16.0)) * 0.6 + vnoise(vec3(nP.x * 45.0, nP.y * 45.0, nP.z * 45.0)) * 0.4;
  float mossMask = smoothstep(0.42, 0.58, mossRaw * uAlgae + strokeOff * 0.08 * uBristle + (fuzz - 0.5) * 0.34);
  float mossCover = mossMask;
  float film  = clamp(plumeCore * uAlgae, 0.0, 1.0);
  float stain = clamp((plumeHalo * 0.55 + plumeCore * smoothstep(0.35, 0.95, plumeT)) * uAlgae, 0.0, 1.0);
  float rustA = clamp(rust * uAlgae, 0.0, 1.0);

  // ---------------- Reflections: painted bands of what the steel sees, lit by what is there ----------------
  vec3 R = reflect(-V, N);
  float eL = envLum(R);
  float eR1b, eR2b, eS, eRim;
  float tEnvD = paintStep(eL, 0.34, 0.05, strokeOff, lostFound, gesture * 0.5, eR1b);
  float tEnvB = paintStep(eL, 0.72, 0.05, strokeOff, lostFound, gesture * 0.5, eR2b);
  vec3 envCol = mix(vec3(0.17, 0.21, 0.25), vec3(0.55, 0.59, 0.61), tEnvD);
  envCol = mix(envCol, vec3(0.97, 0.975, 0.96), tEnvB);
  envCol = mix(vec3(0.24, 0.28, 0.33), envCol, mix(tTerm, 1.0, skyK));
  envCol = neutralize(envCol, neutK * 0.7);
  // the canopy up high, ash at the horizon, never brighter than the place allows
  float envLvl = mix(cl.well, skyLevel(R), mix(0.35, 0.18, skyK));
  vec3 envScene = envCol * INV_PAPER * envLvl;
  // the lit pool, seen in the steel: a faint lift, never a shape of its own
  envScene += RADIAL_COL * cl.radial * pow(max(dot(R, cl.radialDir), 0.0), 4.0) * 0.25;

  float fres = pow(1.0 - NdotV, 3.0);
  float reflW = clamp(uMetal * (0.80 + 0.55 * fres), 0.0, 0.85) * mix(0.35, 1.0, mix(tTerm, 1.0, skyK));
  vec3 steel = mix(diffuse, diffuse * 0.42 + envScene * 0.62, reflW * (1.0 - mossCover));

  // well highlight: the canopy in the steel, as bright as the canopy light here
  float specW = pow(NdotHw, 26.0) * mix(0.6, 1.0, vAO);
  float tSpec = paintStep(specW, 0.55, 0.06, strokeOff, lostFound, 0.0, eS);
  vec3 specCol = cPeak * 1.04 * INV_PAPER * cl.well;
  steel = mix(steel, max(steel, specCol), clamp(tSpec * (0.30 + uMetal) * (1.0 - mossCover), 0.0, 0.92));

  // shaft highlight: the grazing strip, well above paper white so it blooms
  steel += BEAM_COL * stripI * tBk * (0.16 + 0.40 * uMetal) * (0.75 + 0.5 * specB) * (1.0 - mossCover * 0.75);

  // rim strokes along silhouettes, lit by the canopy in the bright room and the glow in the dark
  float rimRaw = pow(1.0 - NdotV, 2.4) * clamp(dot(N, Lr) * 0.5 + 0.6, 0.0, 1.0) * (1.0 - tHalf * 0.7 * (1.0 - skyK));
  float tRim = paintStep(rimRaw, 0.38, 0.05, strokeOff * 0.7, lostFound, 0.0, eRim);
  vec3 rimCol = mix(vec3(0.82, 0.88, 0.88), vec3(0.70, 0.90, 0.84), clamp(hueK * 0.7, 0.0, 1.0));
  float rimLvl = cl.well * mix(1.0, 0.55, skyK) + (cl.radial * 1.6 + beamI * 0.25) * skyK;
  steel = mix(steel, max(steel, rimCol * INV_PAPER * rimLvl), clamp(tRim * 0.62 * (1.0 - mossCover * 0.6), 0.0, 0.7));

  // machined edges: a crisp stroke where an edge turns toward a light, as bright as that light
  float pxM = length(fwidth(vWorldPos));
  float curv = length(fwidth(N)) / max(pxM, 1e-5);
  float edgeK = smoothstep(9.0, 40.0, curv) * (1.0 - smoothstep(0.0035, 0.011, pxM));
  float catchW = smoothstep(0.15, 0.6, ndlW) * (0.45 + 0.55 * pow(NdotHw, 6.0));
  float catchR = smoothstep(0.10, 0.55, rNdl) * step(0.002, cl.radial);
  float catchB = smoothstep(0.05, 0.45, bNdl) * (0.5 + 0.5 * pow(NdotHb, 6.0)) * tBa;
  float catchMax = max(catchW * (1.0 - skyK * 0.5), max(catchR, catchB));
  float eHl;
  float tEdgeHl = paintStep(edgeK * catchMax, 0.42, 0.07, strokeOff, mix(lostFound, 1.0, 0.5), 0.0, eHl);
  vec3 edgeCol = cPeak * 1.06 * INV_PAPER * (cl.well * catchW + cl.radial * 2.2 * catchR) / max(catchMax, 0.2)
               + BEAM_COL * beamI * 0.45 * catchB / max(catchMax, 0.2);
  steel = mix(steel, max(steel, edgeCol), clamp(tEdgeHl * (0.55 + 0.4 * uMetal) * (1.0 - mossCover), 0.0, 0.9));

  // wet: darker, with glints of whatever light lands on it
  steel *= mix(1.0, 0.80, wet * 0.75);
  vec3 upV = abs(N.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(upV, N));
  vec3 Nw = normalize(N + T * (vnoise(vec3(nP.x * 9.0, nP.y * 1.2, nP.z * 9.0)) - 0.5) * 0.10);
  float whW = max(dot(Nw, Hw), 0.0);
  float whB = max(dot(Nw, Hb), 0.0);
  float glintW = smoothstep(0.30, 0.65, pow(whW, 160.0) * 1.4 + pow(whW, 40.0) * 0.25);
  float glintB = smoothstep(0.30, 0.65, pow(whB, 160.0) * 1.4 + pow(whB, 40.0) * 0.25) * step(0.0, bNdl);
  float wetFres = pow(1.0 - clamp(dot(Nw, V), 0.0, 1.0), 4.0);
  float glintLight = INV_PAPER * (glintW * 0.85 * cl.well + wetFres * 0.30 * envLvl) + glintB * beamI * 0.55;
  steel += vec3(0.94, 0.99, 0.97) * glintLight * gloss * (1.0 - mossCover * 0.9);

  // ---------------- Biofilm: physical colours (v7) ----------------
  steel *= mix(vec3(1.0), vec3(0.87, 0.80, 0.64), stain * 0.62);
  steel *= mix(vec3(1.0), vec3(0.80, 0.56, 0.40), rustA * 0.55);
  vec3 tideCol = vec3(0.86, 0.85, 0.77) * INV_PAPER * (cl.well * mix(0.62, 1.0, tTerm) + lum(Ex) * 1.15);
  steel = mix(steel, tideCol, clamp(tideMark * 0.32 * uAlgae * (1.0 - mossCover), 0.0, 0.5));
  vec3 filmTint = mix(vec3(0.30, 0.48, 0.40), vec3(0.62, 0.66, 0.46), plumeT);
  steel = mix(steel, steel * filmTint, film * 0.85);
  steel = mix(steel, steel * vec3(0.80, 0.86, 0.74), clamp(plumeHalo * uAlgae, 0.0, 1.0) * (1.0 - plumeT * 0.6) * 0.45);
  steel += vec3(0.85, 0.98, 0.94) * glintLight * film * 0.35;

  float cyano = clamp(vCrevice * 0.55 + (1.0 - tTerm) * 0.35 + tideDamp * 0.15, 0.0, 1.0);
  float lipShare = smoothstep(0.0, 0.08, lipMoss - max(max(shelfMoss, tideMoss), collar));
  vec3 mWell = mossPaint(tTerm, tHalf, tPeak, tBnc, nP, mossRaw, cyano, NdotV, sA.x, lipShare, fuzz);
  vec3 mLitC = mossPaint(1.0, 1.0, 0.0, 0.0, nP, mossRaw, vCrevice * 0.55, NdotV, sA.x, lipShare, fuzz);
  vec3 moss = mWell * INV_PAPER * cl.well + mLitC * INV_PAPER * 1.15 * Ex * strokeX
            + BEAM_COL * stripI * tBk * 0.05;
  float thinFilm = smoothstep(0.20, 0.44, mossRaw * uAlgae + (fuzz - 0.5) * 0.22) * (1.0 - mossMask);
  steel *= mix(vec3(1.0), mix(vec3(0.62, 0.74, 0.70), vec3(0.74, 0.80, 0.66), tTerm), thinFilm * 0.62);
  vec3 outc = mix(steel, moss, mossMask * 0.94);

  // ---------------- Bounce off the flowers, carried by the shadow planes ----------------
  {
    float hgt = max(vWorldPos.y, 0.0);
    float fall = pow(1.0 - smoothstep(0.0, 2.4, hgt), 1.5);
    float facing = clamp(0.78 - 0.70 * N.y, 0.0, 1.0);
    float litPlane = mix(tHalf, max(tR1 * step(0.01, cl.radial), tB1 * tBa), skyK);
    float planes = (1.0 - litPlane * 0.62) * mix(0.55, 1.0, 1.0 - tTerm * 0.5 * (1.0 - skyK));
    float redW = fall * facing * planes * clamp(vAO * 1.2, 0.3, 1.0);
    float eRb;
    float tRed = paintStep(redW, 0.22, 0.07, strokeOff * 0.6, lostFound, gesture * 0.5, eRb);
    float k = clamp(mix(redW * 0.6, redW * 1.25, tRed), 0.0, 0.85);
    vec3 albB = mix(albS, mLitC * INV_PAPER * 1.15, mossMask * 0.94);
    outc += albB * cl.bounce * k * 2.4;
  }

  // ---------------- Chromatic occlusion (v7), as dark as the light here ----------------
  float baseAO  = mix(0.62, 1.0, smoothstep(0.0, 1.6, vWorldPos.y));
  float totalAO = mix(1.0, vAO * baseAO, 0.45);
  vec3 aoCol    = mix(vec3(0.08, 0.11, 0.15), vec3(0.05, 0.11, 0.09), clamp(uAlgae * 0.5, 0.0, 1.0));
  aoCol = neutralize(aoCol, neutK * 0.8);
  float aoLight = cl.well + lum(Ex) * 0.6;
  outc = mix(aoCol * INV_PAPER * aoLight, outc, totalAO);
  float tight = 1.0 - smoothstep(0.22, 0.48, vAO);
  outc = mix(outc, neutralize(vec3(0.045, 0.06, 0.085), neutK) * INV_PAPER * aoLight, tight * 0.55);

  // The void: the columns are rubbed out from the canopy down, along the brush, into bare paper.
  if (uVoid > 0.001) {
    float hK = 1.0 - clamp(vWorldPos.y / 15.0, 0.0, 1.0);
    float rub = hK * 0.72 + (sA.x + 0.5) * 0.28 + (sB.x + 0.5) * 0.14 + gesture * 0.2 + 0.03;
    float er = uVoid * 1.3;
    if (er > rub) discard;
    outc = mix(outc, vec3(voidLevel()), smoothstep(rub - 0.3, rub, er));
  }

  fragColor = vec4(max(outc, 0.0), 0.0);
}

#else
// ============================================================== ground
void main() {
  vec3 N = vec3(0.0, gl_FrontFacing ? 1.0 : -1.0, 0.0);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  vec2 P = vWorldPos.xz;

  float skyK = smoothstep(0.12, 0.60, uCavernDark);
  float inkK = smoothstep(0.12, 0.72, uCavernDark);   // the ground under the carpet sinks to ink

  // ---------------- Brush field (v7 floor hand) ----------------
  vec4 sA = strokeLayer(P, vec2(0.24, 1.05), 1.32, 0.55, uSeed, 0.0);
  vec4 sB = strokeLayer(P + vec2(0.0, 0.31), vec2(0.13, 0.42), 2.05, 0.95, uSeed + 13.0, 0.0);
  float strokeOff = sA.x * 0.80 + sB.x * 0.55;
  vec3 nP = vec3(P.x, 0.0, P.y);
  float gesture   = fbm(vec3(nP.x * 0.45, 0.0, nP.z * 0.45) + uSeed * 1.7) - 0.5;
  float lostFound = smoothstep(0.36, 0.64, fbm(vec3(nP.x * 0.70, 0.0, nP.z * 0.70) + uSeed * 3.1 + 20.0));

  // (the soil takes the shaft's shadows softly: what falls on it is mostly flowers, see beamVisibilityWide)
  CaveLight cl = caveLightS(vWorldPos, N, 0.02, 5.0);

  // ---------------- well layer: v1's pale floor, its shadows following the well light ----------------
  vec2 sd = -normalize(cl.wellDir.xz + vec2(1e-4, 0.0));
  vec3 cf = casterFieldDir(P, sd, mix(1.0, 0.35, skyK));
  float floorShadow = cf.x * (1.0 - skyK * 0.7);
  float contact = cf.y;
  float damp = 0.0;
  for (int i = 0; i < MAX_CASTERS; i++) {
    vec4 c = uCasters[i];
    if (c.z <= 0.0) continue;
    vec2 rel = P - c.xy;
    float d = length(rel) - c.z;
    vec2 dn = rel / max(length(rel), 1e-3);
    float rn = vnoise(vec3(dn * 2.4 + c.x, c.y));
    float dampR = c.z * (0.22 + 0.55 * rn) + 0.15;
    damp = max(damp, 1.0 - smoothstep(dampR * 0.5, dampR, d + (vnoise(vec3(P * 2.6, 1.0)) - 0.5) * 0.30));
  }
  float bed = fbm(vec3(P.x * 0.55, 4.0, P.y * 0.55)) * 0.6 + fbm(vec3(P.x * 2.1, 9.0, P.y * 2.1)) * 0.4;
  float eBed;
  float tBed = paintStep(bed + strokeOff * 0.05, 0.52, 0.05, strokeOff, lostFound, gesture, eBed);
  float signal = 0.86 - 0.40 * floorShadow - 0.28 * contact - 0.24 * tBed - 0.06 * bed + gesture * 0.10;

  float eT, eH, eP, eC, eW;
  float tTerm = paintStep(signal, 0.50, 0.05, strokeOff,        lostFound, gesture, eT);
  float tHalf = paintStep(signal, 0.71, 0.05, strokeOff * 0.85, lostFound, gesture, eH);
  float tPeak = paintStep(signal, 0.90, 0.04, strokeOff * 0.65, lostFound, gesture, eP);
  float tCool = (1.0 - tTerm) * paintStep(signal, 0.40, 0.045, strokeOff * 0.6, lostFound, gesture, eC);
  float tWarm = tTerm * (1.0 - paintStep(signal, 0.575, 0.04, strokeOff, lostFound, gesture, eW));
  float hueK = clamp(uHue, 0.0, 1.6);
  vec3 cCore = mix(F_CORE, F_COOL, clamp(hueK, 0.0, 1.0) * 0.45);
  vec3 col = mix(cCore, F_HALF, tTerm);
  col = mix(col, F_LIGHT, tHalf);
  col = mix(col, F_PEAK, tPeak);
  col = mix(col, mix(col, F_COOL, 0.70), clamp(tCool * 0.80 * hueK, 0.0, 0.9));
  col = mix(col, mix(col, F_WARM, 0.65), clamp(tWarm * 0.55 * hueK, 0.0, 0.7));
  col += vec3(gesture * 0.035, gesture * 0.02, -gesture * 0.01) * 0.25;
  float edgeZone = clamp(eT + eH * 0.7 + eP * 0.5, 0.0, 1.0);
  col += (sA.x * 0.060 + sB.x * 0.035) * edgeZone * uBristle * 0.6;
  col += vec3(sA.w - 0.5) * vec3(-0.035, 0.012, 0.040) * edgeZone * uBristle * hueK * 0.6;
  // damp stain, brushed drybrush texture
  float fc = fbm(vec3(P.x * 1.6, 2.0, P.y * 1.6));
  float mossMask = damp * smoothstep(0.42, 0.66, fc + contact * 0.25) * 0.35;
  col = mix(col, mix(F_CORE, F_COOL, 0.5) * mix(0.9, 1.05, tTerm), mossMask * 0.94);
  float brush = vnoise(vec3(P.x * 1.4, P.y * 7.0, 2.0)) * 0.6 + vnoise(vec3(P.x * 4.5, P.y * 19.0, 5.0)) * 0.4;
  col *= 0.96 + 0.08 * brush;
  col *= mix(1.0, 0.86, damp * clamp(uWet, 0.0, 1.4) * 0.6);
  // the stems' shadows from the well light: thin slate streaks, fading as the light goes overhead
  vec2 sq = vec2(dot(P, sd), dot(P, vec2(-sd.y, sd.x)));
  float streakN = vnoise(vec3(sq.x * 1.1, sq.y * 16.0, 3.0)) * 0.7 + vnoise(vec3(sq.x * 2.6, sq.y * 31.0, 8.0)) * 0.3;
  float stemSh = smoothstep(0.62, 0.74, streakN) * (0.45 + 0.55 * tBed) * (1.0 - floorShadow);
  col = mix(col, mix(F_CORE, F_COOL, 0.4), stemSh * 0.32 * (1.0 - skyK));
  // as the room darkens the ground's colour cools to neutral ash
  col = neutralize(col, skyK * 0.85);

  // under the carpet the well light barely reaches the soil: ink, a little less where beds thin
  float canopy = mix(1.0, mix(0.10, 0.20, 1.0 - tBed) * (1.0 - contact * 0.4), inkK);
  vec3 ground = col * INV_PAPER * cl.well * canopy;
  // a damp sheen at grazing angles, showing the well's sky
  vec3 R = reflect(-V, N);
  float sheenN = smoothstep(0.35, 0.8, vnoise(vec3(P * 0.7, 7.0)) * 0.7 + brush * 0.3);
  float sheen = clamp(pow(1.0 - NdotV, 3.0) * (0.35 + 0.65 * sheenN) + damp * 0.25, 0.0, 1.0)
              * clamp(uWet, 0.0, 1.6) * (1.0 - floorShadow * 0.6);
  ground = mix(ground, F_SKY * INV_PAPER * skyLevel(R) * mix(1.0, 0.25, inkK), sheen * 0.45 * mix(1.0, 0.5, inkK));

  // ---------------- the shaft's pool, and the glow with the pillars' spokes ----------------
  float bAmt = cl.beamCookie * cl.beamVis;
  float eBa;
  float tBa = paintStep(bAmt, 0.30, 0.05, strokeOff, mix(lostFound, 1.0, 0.5), gesture, eBa);
  // Three tones under the shaft, not two: the open pool, the dapple where the heads only thin
  // the light (soft, it sways with them), and the painted shadow shapes (Arima's, a column's,
  // the heart of a dense clump) with their one crisp edge.
  float dapple = mix(0.46, 1.0, smoothstep(0.40, 0.97, cl.beamVis));
  float beamI = uBeamPower * mix(bAmt * 0.15, dapple, tBa) * smoothstep(0.0, 0.04, bAmt) * max(cl.beamNdL, 0.0);
  vec4 pm = planAt(P);
  float eSp;
  float tSpoke = paintStep(pm.r, 0.55, 0.06, strokeOff, lostFound, gesture, eSp);
  float radUn = cl.radial / max(pm.r, 0.05);
  float radI = radUn * mix(pm.r * 0.25, 1.0, tSpoke) * clamp(cl.radialNdL * 0.7 + 0.3, 0.0, 1.0);
  vec3 Ex = BEAM_COL * beamI + RADIAL_COL * radI * mix(1.0, 0.55, inkK);
  float strokeX = 1.0 + (sA.x * 0.30 + sB.x * 0.18) * clamp(eBa + eSp, 0.0, 1.0) * uBristle;
  vec3 albG = mix(col * INV_PAPER * 1.15, GROUND_LIT * (0.92 + 0.16 * brush), inkK);
  ground += albG * Ex * strokeX;
  // coloured light falling from the flowers onto the soil beneath them
  ground += albG * cl.bounce * mix(0.8, 0.12, inkK);
  // wet soil in the shaft throws back a few glints
  vec3 Hb = normalize(uBeamDir + V);
  float glB = smoothstep(0.55, 0.9, pow(max(dot(normalize(N + vec3(vnoise(vec3(P * 9.0, 1.0)) - 0.5, 0.0, vnoise(vec3(P * 9.0, 7.0)) - 0.5) * 0.25), Hb), 0.0), 60.0));
  ground += BEAM_COL * beamI * glB * damp * 0.25 * clamp(uWet, 0.0, 1.5);

  // ---------------- fallen petals: slivers lying on the litter ----------------
  // (the litter under a stained flower is red too: the tide takes the fallen petals with it)
  float crim = max(crimsonLocal(P), realityWaveAt(P, uReality).z);
  // pixel footprint by area, so the long axis of a grazing view does not erase near petals
  float pxM = sqrt(length(dFdx(P)) * length(dFdy(P)));
  const float CELL = 0.16;
  vec2 g = P / CELL;
  vec2 gi = floor(g);
  float clumpP = fbm(vec3(P * 0.9, 11.0));
  float density = 0.30 + 0.45 * smoothstep(0.3, 0.7, clumpP) + 0.15 * contact;
  float pMask = 0.0, pRed = 0.0, pShade = 1.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = gi + vec2(float(i), float(j));
      float h1 = hash21(c + 0.37), h2 = hash21(c + 5.11), h3 = hash21(c + 9.73), h4 = hash21(c + 13.9);
      if (h1 > density) continue;
      vec2 ctr = (c + 0.5 + (vec2(h2, h3) - 0.5) * 0.9) * CELL;
      float a = h4 * TAU;
      vec2 d = P - ctr;
      d = vec2(d.x * cos(a) + d.y * sin(a), -d.x * sin(a) + d.y * cos(a));
      float len = CELL * mix(0.32, 0.62, h2);
      float wid = len * mix(0.16, 0.30, h3);
      d.y -= (d.x * d.x / len) * (h1 - 0.5) * 1.4;
      float e = length(vec2(d.x / len, d.y / wid));
      float aa = pxM / wid * 1.2 + 0.04;
      float m = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, e);
      if (m > pMask) {
        pMask = m;
        pRed = step(hash21(c + 21.7), crim * 1.15);
        pShade = 0.82 + 0.18 * hash21(c + 31.3) + 0.12 * (1.0 - e);
      }
    }
  }
  // far away the slivers would sparkle: settle into their average cover
  float avgCov = density * 0.10;
  float farK = smoothstep(0.5, 1.4, pxM / (CELL * 0.07));
  pMask = mix(pMask, avgCov, farK);
  pShade = mix(pShade, 0.92, farK);
  pRed = mix(pRed, crim * 0.8, farK);
  // petals lie on top of the litter, so they catch more of the well than the soil does
  float lightP = cl.well * mix(1.0, 0.42, inkK);
  vec3 litP = vec3(lightP) + Ex * 1.05 + cl.bounce * 0.6;
  vec3 whiteP = PETAL_W * litP * pShade;
  // red: in the shade it sinks toward oxblood, in the light it blazes; Red in Shadow keeps it lit
  float lumP = lum(litP);
  vec3 redAlb = mix(PETAL_OX, PETAL_R, smoothstep(0.03, 0.5, lumP + uRedInShadow));
  vec3 redP = redAlb * clamp(max(litP, vec3(uRedInShadow * 0.85)), 0.0, 2.2) * pShade;
  vec3 petal = mix(whiteP, redP, pRed);
  ground = mix(ground, petal, pMask * mix(0.6, 0.92, inkK));

  // Reality: the soil was never soil. Under the heap it is black, clotted blood; out past the
  // dead the bare floor bleaches into the void.
  if (uReality > 0.001) {
    float rk = realityWaveAt(P, uReality).x;
    float heap = smoothstep(0.0, 0.05, groundY(P));
    vec3 clot = mix(vec3(0.010), vec3(0.026, 0.0035, 0.005), uBloodChroma) * (0.6 + 0.8 * brush);
    vec3 bare = vec3(voidLevel()) * mix(0.50, 0.80, tTerm) * (0.93 + 0.1 * brush);
    // Where the flowers still stand after the void has opened (the reveal bleaches the room
    // before the bodies reach the near field) the soil between their stems is the page too:
    // pale, so the red on it is pigment on paper and not flowers over a dark pond.
    ground = mix(ground, bare * 0.72, uVoid * (1.0 - rk) * 0.8);
    ground = mix(ground, mix(mix(ground, bare, uVoid), clot, heap), rk);
  }

  fragColor = vec4(max(ground, 0.0), 0.0);
}
#endif
`;
}

/**
 * Painted steel (or ground) in the chiaroscuro light.
 * Attributes: position, normal, aAO, aCrevice, aPart (see pillarLayout.ts header).
 */
export function createSteelMaterialV2(u: V2Uniforms, opts: { kind: SteelKindV2; seed: number }): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: fragmentSource(opts.kind),
    uniforms: { ...u, uSeed: { value: opts.seed }, uFloorSink: { value: opts.kind === 'floor' ? 0.5 : 0 } },
    side: opts.kind === 'floor' ? THREE.DoubleSide : THREE.FrontSide,
  });
  mat.name = `steel-v2-${opts.kind}`;
  return mat;
}
