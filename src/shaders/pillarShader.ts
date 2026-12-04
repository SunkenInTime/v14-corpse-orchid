/**
 * Painted steel for pillars, conduits and the damp ground, ported from the approved v7
 * look-dev draft (pillar-draft.html). The lighting, value planes, stroke field, reflection
 * bands and biofilm are the draft's code; the ecology now reads the real part layout from
 * pillarLayout.ts instead of the draft's hard-coded rings and rivets.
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
} from '../geometry/pillarLayout.ts';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import { SURFACE_COMMON_GLSL, glslFloat as f, paint } from './common.ts';

export type SteelKind = 'pillar' | 'conduit' | 'floor';

const vec4List = (rows: ReadonlyArray<readonly [number, number, number, number]>): string =>
  rows.map((r) => `vec4(${r.map(f).join(', ')})`).join(', ');

/** Layout numbers as GLSL constants. Everything the ecology knows about the mesh is here. */
const LAYOUT_GLSL = /* glsl */ `
const float SHAFT_R     = ${f(SHAFT_R)};
const float SKIRT_TOP_Y = ${f(SKIRT_TOP_Y)};
const float SEG_H       = ${f(SEG_H)};
const float JOIN_COUNT  = ${f(JOIN_COUNT)};
// metres per radian on the drum surface where water runs (outer face of the collars)
const float ARC_R       = ${f(SHAFT_R + FLANGE.collarDr)};
// flange profile, relative to joinY(k)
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
// repair plates and splice straps
const float PT_THICK    = ${f(PATCH.thickness)};
const float PT_WELD_R   = ${f(PATCH.weldR)};
const float PT_INSET    = ${f(PATCH.boltInset)};
const float PB_WASHER_R = ${f(PATCH_BOLT.washerR)};
const int   STRAP_COUNT = ${STRAPS.length};
const vec4  STRAPS[${STRAPS.length}] = vec4[${STRAPS.length}](${vec4List(STRAPS.map((s) => [s.ang, s.y, s.w, s.h] as const))});
const int   LLUG_COUNT  = ${LIFTING_LUGS.length};
const vec2  LLUGS[${LIFTING_LUGS.length}] = vec2[${LIFTING_LUGS.length}](${LIFTING_LUGS.map((l) => `vec2(${f(l.ang)}, ${f(l.y)})`).join(', ')});
// anchor footing
const float FT_PLATE_R  = ${f(FOOTING.plateR)};
const float FT_PLATE_T  = ${f(FOOTING.plateT)};
const float FT_SKIRT_R  = ${f(FOOTING.skirtBaseR)};
const float FT_ANCHORS  = ${f(FOOTING.anchorCount)};
const float FT_ANCHOR_R = ${f(FOOTING.anchorR)};
const float AB_WASHER_R = ${f(ANCHOR_BOLT.washerR)};
const float FT_GUSSET_H = ${f(FOOTING.gussetH)};
// conduit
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
in vec2 uv;
in float aAO;
in float aCrevice;
in float aPart;

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;

out vec3 vWorldPos;
out vec3 vLocalPos;
out vec3 vWorldNorm;
out vec2 vUV;
out float vAO;
out float vCrevice;
out float vPart;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vLocalPos = position;
  // inverse-transpose: pillars are scaled (s, 1, s)
  vWorldNorm = normalize(transpose(inverse(mat3(modelMatrix))) * normal);
  vUV = uv;
  vAO = aAO;
  vCrevice = aCrevice;
  vPart = aPart;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// Floor palette, authored as display colours: a pale, misty ice-blue / white-slate ground,
// damp and painterly, with cool slate shadows under the steel and the flower beds.
const FLOOR_PALETTE = /* glsl */ `
const vec3 F_CORE  = ${paint('#8EA2BC')};
const vec3 F_BNC   = ${paint('#9FB1C8')};
const vec3 F_HALF  = ${paint('#AEBFD3')};
const vec3 F_LIGHT = ${paint('#C9D6E4')};
const vec3 F_PEAK  = ${paint('#DCE5EF')};
const vec3 F_COOL  = ${paint('#8F9DC2')};
const vec3 F_WARM  = ${paint('#D3DBE4')};
const vec3 F_SKY   = ${paint('#EEF3F9')};
const vec3 F_PETAL_W = ${paint('#EEF2F8')};
const vec3 F_PETAL_R = ${paint('#C8141C')};
const vec3 F_CRIMSON = ${paint('#C4606C')};
`;

// Light rising off the lily field, in paint space: scarlet under red, ice-blue under white.
const BOUNCE_PALETTE = /* glsl */ `
const vec3 LILY_BOUNCE = ${paint('#B81A24')};
const vec3 WHITE_BOUNCE = ${paint('#C9D8EA')};
`;

function fragmentSource(kind: SteelKind): string {
  const kindId = kind === 'pillar' ? 0 : kind === 'floor' ? 1 : 2;
  return /* glsl */ `
precision highp float;
#define KIND ${kindId}
in vec3 vWorldPos;
in vec3 vLocalPos;
in vec3 vWorldNorm;
in vec2 vUV;
in float vAO;
in float vCrevice;
in float vPart;

out vec4 fragColor;

uniform vec3 cameraPosition;
uniform float uSeed;

${SURFACE_COMMON_GLSL}
${LAYOUT_GLSL}
${FLOOR_PALETTE}
${BOUNCE_PALETTE}

// Wet runoff trail hanging below a source point (v7). dx: metres sideways from source,
// dBelow: metres below it. Returns (wet core, mineral halo, 0..1 along trail).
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

// Reflection environment (v7): bright clearing window, dark neighbouring pillars, damp floor.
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

void main() {
  const bool isPillar  = KIND == 0;
  const bool isFloor   = KIND == 1;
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

  // ---------------- Brush field (v7) ----------------
  vec2 pS; vec2 cA; vec2 cB; float wA = 0.0; float wB = 0.0; float baseA; float baseB;
  if (isFloor) {
    pS = vWorldPos.xz; cA = vec2(0.24, 1.05); cB = vec2(0.13, 0.42); baseA = 1.32; baseB = 2.05;
  } else {
    float rS = isConduit ? 0.55 : 1.65;
    float circ = TAU * rS;
    float nA = floor(circ / (isConduit ? 0.07 : 0.23) + 0.5);
    float nB = floor(circ / (isConduit ? 0.045 : 0.13) + 0.5);
    pS = vec2(ang * rS, lp.y);
    cA = vec2(circ / nA, isConduit ? 0.34 : 0.78); wA = nA;
    cB = vec2(circ / nB, isConduit ? 0.16 : 0.34); wB = nB;
    baseA = 0.0; baseB = 0.62;
    // small parts get their own, finer hand: a few strokes per hex head or plate bevel
    if (isPart) { pS *= 4.0; wA *= 4.0; wB *= 4.0; }
  }
  vec4 sA = strokeLayer(pS, cA, baseA, 0.55, uSeed, wA);
  vec4 sB = strokeLayer(pS + vec2(0.0, 0.31), cB, baseB, 0.95, uSeed + 13.0, wB);
  float strokeOff = sA.x * 0.80 + sB.x * 0.55;

  vec3 nP = isFloor ? vec3(vWorldPos.x, 0.0, vWorldPos.z) : lp;
  float gesture   = fbm(vec3(nP.x * 0.45, nP.y * 0.16, nP.z * 0.45) + uSeed * 1.7) - 0.5;
  float lostFound = smoothstep(0.36, 0.64, fbm(vec3(nP.x * 0.70, nP.y * 0.30, nP.z * 0.70) + uSeed * 3.1 + 20.0));

  // ---------------- Light rig (v7) ----------------
  vec3 L  = KEY_L;
  vec3 Lb = normalize(vec3(-0.80, -0.30, 0.10));
  vec3 Lr = normalize(vec3(-0.78, 0.30, -0.55));
  vec3 H  = normalize(L + V);
  float ndl = dot(N, L);
  float NdotH = max(dot(N, H), 0.0);

  // ---------------- Ecology & local occlusion ----------------
  float castShade = 0.0;
  float shelfMoss = 0.0, lipMoss = 0.0, tideMoss = 0.0, collar = 0.0;
  float tideDamp = 0.0, tideMark = 0.0;
  float plumeCore = 0.0, plumeHalo = 0.0, plumeT = 0.0, rust = 0.0;
  float colony = 0.0;

  if (!isFloor) {
    float y = lp.y;
    float upFace = smoothstep(0.04, 0.45, N.y);

    // Capillary tide from the wet floor (v7).
    vec2 nh = N.xz / max(length(N.xz), 1e-4);
    float hz = dot(nh, normalize(L.xz));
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
      float kA = ceil(kf);  float yA = SKIRT_TOP_Y + SEG_H * kA;   // join above
      float kB = floor(kf); float yB = SKIRT_TOP_Y + SEG_H * kB;   // join (or skirt shelf) below
      float a2 = ang < 0.0 ? ang + TAU : ang;

      float colN = fbm(vec3(lp.x * 0.75, kB * 5.3 + uSeed * 2.0, lp.z * 0.75));
      float colFine = vnoise(vec3(lp.x * 5.0, y * 4.0, lp.z * 5.0));
      colony = smoothstep(0.45, 0.61, colN + (colFine - 0.5) * 0.18);

      // (A) Water pools on each flange's top ledge and in its upper weld fillet, and in a
      //     thin line on the weld crest's upper shoulder; moss creeps up the drum above.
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

        // Stiffener lug tops are little shelves too.
        float off = mod(kB - 1.0, 2.0) * 0.5;
        float li = floor(a2 / TAU * FL_LUGS - (0.5 + off) / 2.0 + 0.5);
        float thl = (li * 2.0 + 0.5 + off) / FL_BOLTS * TAU;
        float lugX = abs(wrapPI(a2 - thl)) * ARC_R;
        float lugTop = (1.0 - smoothstep(FL_LUG_W * 0.6, FL_LUG_W * 0.9, lugX))
                     * exp(-pow((dAbove - FL_LUG_HH) / 0.03, 2.0)) * upFace;
        shelfMoss = max(shelfMoss, lugTop * smoothstep(0.3, 0.6, colN + 0.1));

        // Moss collars on the upper half of a few upper-row washers, even between colonies.
        float bi = floor(a2 / TAU * FL_BOLTS - off + 0.5);
        float thb = (bi + off) / FL_BOLTS * TAU;
        vec2 rd = vec2(wrapPI(a2 - thb) * FB_ARC_R, y - (yB + FL_BOLT_DY));
        float rr = length(rd);
        float proud = length(lp.xz) - (SHAFT_R + ${f(FLANGE.collarDr)});
        float hasC = step(hash31(vec3(mod(bi, FL_BOLTS), kB, uSeed)), 0.24)
                   * smoothstep(0.35, 0.65, vnoise(vec3(rd * 60.0, bi)));
        collar = hasC * (1.0 - smoothstep(FB_WASHER_R + 0.008, FB_WASHER_R + 0.03, rr))
                      * smoothstep(FB_HEX_R * 0.95, FB_WASHER_R * 0.92, rr)
                      * smoothstep(-0.015, 0.02, rd.y)
                      * (1.0 - smoothstep(FB_WASHER_T + 0.003, FB_WASHER_T + 0.012, proud));
      }
      // base flare: upward concave shelf (v7 skirt profile is unchanged)
      float flareShelf = smoothstep(1.40, 1.55, y) * (1.0 - smoothstep(1.86, 2.10, y)) * max(upFace, vCrevice);
      shelfMoss = max(shelfMoss, flareShelf * colony);

      // Soft sky occlusion tucked under each flange's lower fillet.
      if (kA >= 1.0 && kA <= JOIN_COUNT) {
        float dU = (yA - FL_COLLAR - FL_FILLET + 0.01) - y;
        castShade = max(castShade, step(0.0, dU) * (1.0 - smoothstep(0.02, 0.11 + 0.09 * colFine, dU)) * 0.95);
      }

      // (B) Overflow: water spills off the flange at a few low spots and runs DOWN the drum.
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

        // Iron-oxide tails bleeding from under a few lower-row washers.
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

      // (C) Bolted patch plates (v7) and splice straps: pooling on the top lip and weld,
      //     a shadow under the thick bottom edge, drips released from the bottom corners.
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
        // A wispy, broken fringe: short tufts that creep up from the weld in a few places,
        // thin threads between them, and bare steel in the gaps.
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
        // a rust bloom bleeding from the lowest bolts of each plate
        float hb = hash31(vec3(fi, 9.0, uSeed));
        if (hb < 0.6) {
          float bx = strap ? 0.0 : (hb < 0.3 ? -1.0 : 1.0) * (hxm - PT_INSET);
          vec3 rt = streak(lx - bx, (P.y - hy + PT_INSET - PB_WASHER_R * 0.8) - y,
                           mix(0.15, 0.6, hash31(vec3(fi, 10.0, uSeed))), 0.016, hb * 17.0);
          rust = max(rust, rt.x * 0.8 + rt.y * 0.3);
        }
      }

      // (D) Lifting lugs: a short rust tail under the eye, shade tucked under the plate.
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

      // (E) Anchor footing: rust blooms spread on the plate around a few anchor nuts, and the
      //     plate's top is a damp shelf against the skirt and gussets.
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
      // Conduits: moss on clamp and coupling tops, runoff below couplings, rust tails under bolts.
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
      // shade under each clamp
      float kq = clamp(floor((y - CD_CLAMP_Y0) / CD_CLAMP_DY + 1.0), 0.0, CD_CLAMPS - 1.0);
      float dq = (CD_CLAMP_Y0 + kq * CD_CLAMP_DY - CD_CLAMP_H * 0.5) - y;
      castShade = max(castShade, step(0.0, dq) * (1.0 - smoothstep(0.0, 0.06, dq)) * 0.6);
    }
  }

  // ---------------- Floor: contact, damp rings, painted cast shadows ----------------
  float floorShadow = 0.0, contact = 0.0, damp = 0.0;
  if (isFloor) {
    vec2 P = vWorldPos.xz;
    vec3 cf = casterField(P);
    floorShadow = cf.x;
    contact = cf.y;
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
  }

  // ---------------- Lighting signal ----------------
  float signal;
  float bounce = 0.0;
  float tBed = 0.0;
  if (isFloor) {
    // pale ground in diffuse white light: mostly the half-tone and light planes, with the
    // pillar shadows and the shade under the flower beds laid in as cool slate shapes
    // Beds: soft cool pools of shade where the flowers stand thickest, at two sizes, painted
    // with the same stroke boundaries as everything else.
    float bed = fbm(vec3(vWorldPos.x * 0.55, 4.0, vWorldPos.z * 0.55)) * 0.6
              + fbm(vec3(vWorldPos.x * 2.1, 9.0, vWorldPos.z * 2.1)) * 0.4;
    float eBed;
    tBed = paintStep(bed + strokeOff * 0.05, 0.52, 0.05, strokeOff, lostFound, gesture, eBed);
    signal = 0.86 - 0.40 * floorShadow - 0.28 * contact - 0.24 * tBed - 0.06 * bed + gesture * 0.10;
  } else {
    signal = (ndl * 0.5 + 0.5) * mix(0.40, 1.0, vAO) + N.y * 0.17;
    signal *= 1.0 - 0.62 * castShade;
    bounce = clamp(dot(N, Lb), 0.0, 1.0) * mix(0.5, 1.0, vAO) * (1.0 - castShade * 0.6);
  }
  // weld beads: the ripple of the bead pass reads as small crescent planes, never noise
  if (isWeld) {
    float rip = sin(dot(lp, vec3(1.0, 0.35, 1.0)) * 140.0 + vnoise(lp * 40.0) * 3.0);
    signal += rip * 0.025;
  }

  // ---------------- Painted value planes (v7) ----------------
  float eT, eH, eP, eB, eC, eW;
  float tTerm  = paintStep(signal, 0.50, 0.05, strokeOff,        lostFound, gesture, eT);
  float tHalf  = paintStep(signal, 0.71, 0.05, strokeOff * 0.85, lostFound, gesture, eH);
  float tPeak  = paintStep(signal, 0.90, 0.04, strokeOff * 0.65, lostFound, gesture, eP);
  float tBnc   = paintStep(bounce, 0.72, 0.06, -strokeOff,       lostFound, gesture, eB) * (1.0 - tTerm);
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
  if (isBolt) {
    // fasteners are a darker, oilier steel so the hex planes read against the collar
    cCore *= 0.72; cBounce *= 0.82; cHalf *= 0.86; cLight *= 0.95;
  }
  if (isFloor) {
    cCore  = mix(F_CORE, F_COOL, clamp(hueK, 0.0, 1.0) * 0.45);
    cBounce = F_BNC;
    cHalf  = F_HALF;
    cLight = F_LIGHT;
    cPeak  = F_PEAK;
    cTermCool = F_COOL;
    cTermWarm = F_WARM;
  }

  vec3 col = mix(mix(cCore, cBounce, tBnc), cHalf, tTerm);
  col = mix(col, cLight, tHalf);
  col = mix(col, cPeak, tPeak);
  col = mix(col, mix(col, cTermCool, 0.70), clamp(tCool * 0.80 * hueK, 0.0, 0.9));
  col = mix(col, mix(col, cTermWarm, 0.65), clamp(tWarm * 0.55 * hueK, 0.0, 0.7));

  col += vec3(gesture * 0.035, gesture * 0.02, -gesture * 0.01) * (isFloor ? 0.25 : 1.0);

  float edgeZone = clamp(eT + eH * 0.7 + eP * 0.5 + eB * 0.6, 0.0, 1.0);
  vec3 strokeTint = vec3(sA.w - 0.5) * vec3(-0.035, 0.012, 0.040);
  float floorK = isFloor ? 0.6 : 1.0;
  col += (sA.x * 0.060 + sB.x * 0.035) * edgeZone * uBristle * floorK;
  col += strokeTint * edgeZone * uBristle * hueK * floorK;
  col += vec3(-0.004, 0.003, 0.007) * sA.z * edgeZone * uBristle;

  // ---------------- Steel: painted reflection bands + crisp highlight stroke (v7) ----------------
  vec3 R = reflect(-V, N);
  float eL = envLum(R);
  float eR1, eR2, eS, eRim;
  float tEnvD = paintStep(eL, 0.34, 0.05, strokeOff, lostFound, gesture * 0.5, eR1);
  float tEnvB = paintStep(eL, 0.72, 0.05, strokeOff, lostFound, gesture * 0.5, eR2);
  vec3 envCol = mix(vec3(0.17, 0.21, 0.25), vec3(0.55, 0.59, 0.61), tEnvD);
  envCol = mix(envCol, vec3(0.97, 0.975, 0.96), tEnvB);
  envCol = mix(vec3(0.24, 0.28, 0.33), envCol, tTerm);

  float mossCover = 0.0;

  float fres = pow(1.0 - NdotV, 3.0);
  float reflW = clamp(uMetal * (0.80 + 0.55 * fres), 0.0, 0.85) * (isFloor ? 0.0 : 1.0) * mix(0.35, 1.0, tTerm);

  float specRaw = pow(NdotH, 26.0) * mix(0.6, 1.0, vAO);
  float tSpec = paintStep(specRaw, 0.55, 0.06, strokeOff, lostFound, 0.0, eS);

  float rimRaw = pow(1.0 - NdotV, 2.4) * clamp(dot(N, Lr) * 0.5 + 0.6, 0.0, 1.0) * (1.0 - tHalf * 0.7);
  float tRim = isFloor ? 0.0 : paintStep(rimRaw, 0.38, 0.05, strokeOff * 0.7, lostFound, 0.0, eRim);
  vec3 rimCol = mix(vec3(0.82, 0.88, 0.88), vec3(0.70, 0.90, 0.84), clamp(hueK * 0.7, 0.0, 1.0));

  // Machined edges: where the normal turns fast (chamfers, plate bevels, bead shoulders),
  // a single crisp highlight stroke where the edge faces the light. Screen-space
  // curvature, faded out once the edge is smaller than a few pixels so it never sparkles.
  float pxM = length(fwidth(vWorldPos));
  float curv = length(fwidth(N)) / max(pxM, 1e-5);
  float edgeK = smoothstep(9.0, 40.0, curv) * (1.0 - smoothstep(0.0035, 0.011, pxM)) * (isFloor ? 0.0 : 1.0);
  float catchL = smoothstep(0.15, 0.6, ndl) * (0.45 + 0.55 * pow(NdotH, 6.0));
  float eHl;
  float tEdgeHl = paintStep(edgeK * catchL, 0.42, 0.07, strokeOff, mix(lostFound, 1.0, 0.5), 0.0, eHl);

  // ---------------- Moisture (v7) ----------------
  float condense = smoothstep(0.56, 0.84, fbm(vec3(lp.x * 3.6, lp.y * 0.20, lp.z * 3.6) + uSeed * 2.0)) * (isFloor ? 0.0 : 1.0);
  float wetRaw = isFloor ? damp * 0.9
                         : max(plumeCore, max(tideDamp * 0.75, max(shelfMoss, lipMoss) * 0.5));
  float wet = clamp(wetRaw * uWet, 0.0, 1.0);
  float gloss = clamp(max(wetRaw, condense * 0.6) * uWet, 0.0, 1.0);

  // ---------------- Biofilm masks (v7) ----------------
  float mossRaw = max(max(shelfMoss, lipMoss), max(tideMoss, collar));
  if (isFloor) {
    float fc = fbm(vec3(vWorldPos.x * 1.6, 2.0, vWorldPos.z * 1.6));
    mossRaw = damp * smoothstep(0.42, 0.66, fc + contact * 0.25);
  } else if (isPart && !isPlate) {
    mossRaw = max(collar, mossRaw * 0.6); // bolt heads and beads stay mostly clean steel
  }
  float fuzz = vnoise(vec3(nP.x * 16.0, nP.y * 16.0, nP.z * 16.0)) * 0.6 + vnoise(vec3(nP.x * 45.0, nP.y * 45.0, nP.z * 45.0)) * 0.4;
  float mossMask = smoothstep(0.42, 0.58, mossRaw * uAlgae + strokeOff * 0.08 * uBristle + (fuzz - 0.5) * 0.34);
  mossCover = mossMask;
  float film  = clamp(plumeCore * uAlgae, 0.0, 1.0);
  float stain = clamp((plumeHalo * 0.55 + plumeCore * smoothstep(0.35, 0.95, plumeT)) * uAlgae, 0.0, 1.0);
  float rustA = clamp(rust * uAlgae, 0.0, 1.0);

  // ---------------- Assemble steel (v7) ----------------
  col = mix(col, col * 0.42 + envCol * 0.62, reflW * (1.0 - mossCover));
  col = mix(col, cPeak * 1.04, clamp(tSpec * (0.30 + uMetal) * (1.0 - mossCover), 0.0, 0.92));
  col = mix(col, rimCol, clamp(tRim * 0.62 * (1.0 - mossCover * 0.6), 0.0, 0.7));
  col = mix(col, cPeak * 1.06, clamp(tEdgeHl * (0.55 + 0.4 * uMetal) * (1.0 - mossCover), 0.0, 0.9));

  col *= mix(1.0, 0.80, wet * 0.75);
  vec3 upV = abs(N.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 T = normalize(cross(upV, N));
  vec3 Nw = normalize(N + T * (vnoise(vec3(nP.x * 9.0, nP.y * 1.2, nP.z * 9.0)) - 0.5) * 0.10);
  float wh = max(dot(Nw, H), 0.0);
  float glint = smoothstep(0.30, 0.65, pow(wh, 160.0) * 1.4 + pow(wh, 40.0) * 0.25);
  float wetFres = pow(1.0 - clamp(dot(Nw, V), 0.0, 1.0), 4.0);
  col += vec3(0.94, 0.99, 0.97) * (glint * 0.85 + wetFres * 0.30) * gloss * (1.0 - mossCover * 0.9) * (isFloor ? 0.35 : 1.0);

  // ---------------- Biofilm: physical colours (v7) ----------------
  col *= mix(vec3(1.0), vec3(0.87, 0.80, 0.64), stain * 0.62);
  col *= mix(vec3(1.0), vec3(0.80, 0.56, 0.40), rustA * 0.55);
  col = mix(col, vec3(0.86, 0.85, 0.77) * mix(0.62, 1.0, tTerm), clamp(tideMark * 0.32 * uAlgae * (1.0 - mossCover), 0.0, 0.5));
  vec3 filmTint = mix(vec3(0.30, 0.48, 0.40), vec3(0.62, 0.66, 0.46), plumeT);
  col = mix(col, col * filmTint, film * 0.85);
  col = mix(col, col * vec3(0.80, 0.86, 0.74), clamp(plumeHalo * uAlgae, 0.0, 1.0) * (1.0 - plumeT * 0.6) * 0.45);
  col += vec3(0.85, 0.98, 0.94) * glint * film * 0.35;

  vec3 mShadow = vec3(0.05, 0.12, 0.11);
  vec3 mBounce = vec3(0.09, 0.21, 0.19);
  vec3 mMid    = vec3(0.17, 0.25, 0.14);
  vec3 mLit    = vec3(0.33, 0.40, 0.21);
  vec3 mCol = mix(mix(mShadow, mBounce, tBnc), mMid, tTerm);
  mCol = mix(mCol, mLit, tHalf);
  mCol = mix(mCol, mLit * 1.12 + 0.03, tPeak * 0.55);
  float clump = vnoise(vec3(nP.x * 24.0, nP.y * 24.0, nP.z * 24.0));
  float clump2 = vnoise(vec3(nP.x * 7.0, nP.y * 9.0, nP.z * 7.0));
  mCol *= (0.72 + 0.36 * clump) * (0.82 + 0.30 * clump2);
  mCol *= mix(0.70, 1.06, smoothstep(0.45, 0.95, mossRaw * uAlgae));
  float cyano = clamp(vCrevice * 0.55 + (1.0 - tTerm) * 0.35 + tideDamp * 0.15, 0.0, 1.0);
  mCol = mix(mCol, mix(vec3(0.035, 0.10, 0.095), vec3(0.09, 0.19, 0.15), tTerm), cyano * 0.6);
  mCol += vec3(0.20, 0.27, 0.15) * pow(1.0 - NdotV, 3.0) * 0.45 * tTerm;
  mCol += (sA.x * 0.04) * vec3(0.8, 1.0, 0.7) * uBristle;
  // The plate-lip fringe is a thin, sun-bleached growth: greyer and lighter than the shelf
  // colonies, with darker threads where it is damp, so it never reads as a painted olive strip.
  float lipShare = smoothstep(0.0, 0.08, lipMoss - max(max(shelfMoss, tideMoss), collar));
  float mLum = dot(mCol, vec3(0.299, 0.587, 0.114));
  vec3 bleached = mix(vec3(mLum), mCol, 0.55) * mix(0.95, 1.35, fuzz) + vec3(0.03, 0.04, 0.05);
  mCol = mix(mCol, bleached, lipShare * 0.75);
  float thinFilm = smoothstep(0.20, 0.44, mossRaw * uAlgae + (fuzz - 0.5) * 0.22) * (1.0 - mossMask);
  col *= mix(vec3(1.0), mix(vec3(0.62, 0.74, 0.70), vec3(0.74, 0.80, 0.66), tTerm), thinFilm * (isFloor ? 0.3 : 0.62));
  // on the pale ground the damp reads as a cool slate stain, not green
  if (isFloor) { mCol = mix(F_CORE, F_COOL, 0.5) * mix(0.9, 1.05, tTerm); mossMask *= 0.35; }
  col = mix(col, mCol, mossMask * 0.94);

  // ---------------- Floor finish: pale wet ground glimpsed between stems ----------------
  if (isFloor) {
    vec2 P = vWorldPos.xz;
    // brushed, dragged strokes running with the ground: a light, broken drybrush texture
    float brush = vnoise(vec3(P.x * 1.4, P.y * 7.0, 2.0)) * 0.6 + vnoise(vec3(P.x * 4.5, P.y * 19.0, 5.0)) * 0.4;
    col *= 0.96 + 0.08 * brush;
    col *= mix(1.0, 0.86, damp * clamp(uWet, 0.0, 1.4) * 0.6);
    // a damp sheen catching the white sky, strongest at grazing angles and in the wet rings
    float sheenN = smoothstep(0.35, 0.8, vnoise(vec3(P * 0.7, 7.0)) * 0.7 + brush * 0.3);
    float grazing = pow(1.0 - NdotV, 3.0);
    float sheen = clamp(grazing * (0.35 + 0.65 * sheenN) + damp * 0.25, 0.0, 1.0) * clamp(uWet, 0.0, 1.6) * (1.0 - floorShadow * 0.6);
    col = mix(col, F_SKY, sheen * 0.45);
    // the stems' shadows, suggested rather than cast: thin cool slate streaks laid away from
    // the key light, broken and fading, thickest where the beds are
    vec2 sdir = -normalize(KEY_L.xz);
    vec2 sq = vec2(dot(P, sdir), dot(P, vec2(-sdir.y, sdir.x)));
    float streakN = vnoise(vec3(sq.x * 1.1, sq.y * 16.0, 3.0)) * 0.7 + vnoise(vec3(sq.x * 2.6, sq.y * 31.0, 8.0)) * 0.3;
    float stemSh = smoothstep(0.62, 0.74, streakN) * (0.45 + 0.55 * tBed) * (1.0 - floorShadow);
    col = mix(col, mix(F_CORE, F_COOL, 0.4), stemSh * 0.32);
    // fallen petals in the litter: white everywhere, red only under the red
    float crim = crimsonLocal(P);
    vec2 Pl = vec2(P.x * 3.2 + P.y * 1.1, P.y * 1.4);         // petals lie in short slivers
    float pc = vnoise(vec3(Pl * 14.0, 4.0)) * 0.6 + vnoise(vec3(Pl * 37.0, 9.0)) * 0.4;
    float litter = smoothstep(0.74, 0.80, pc) * (1.0 - contact);
    col = mix(col, mix(F_PETAL_W, F_PETAL_R, step(0.5, crim) * step(0.45, vnoise(vec3(P * 6.0, 2.0)))), litter * 0.6);
    // soft crimson light scattered down onto the ground beneath red clusters only
    col = mix(col, col * vec3(1.06, 0.84, 0.86) + F_CRIMSON * 0.10, crim * 0.55);
  }

  // ---------------- Crimson bounce off the lily carpet ----------------
  // Lowest ~2.2 m of steel; strongest on downward and outward faces near the floor, carried
  // by the shadow and half-tone planes so it reads as coloured light, not a tint.
  if (!isFloor) {
    float hgt = max(vWorldPos.y, 0.0);
    float fall = pow(1.0 - smoothstep(0.0, 2.2, hgt), 1.6);
    float facing = clamp(0.78 - 0.70 * N.y, 0.0, 1.0);
    float planes = (1.0 - tHalf * 0.62) * mix(0.55, 1.0, 1.0 - tTerm * 0.5);
    float redW = fall * facing * planes * clamp(vAO * 1.2, 0.3, 1.0);
    float eRb;
    float tRed = paintStep(redW, 0.22, 0.07, strokeOff * 0.6, lostFound, gesture * 0.5, eRb);
    float k = clamp(mix(redW * 0.6, redW * 1.25, tRed), 0.0, 0.8);
    // what colour the flowers at this spot of the base are: sample a little way out from the steel
    vec2 outW = normalize(N.xz + vec2(1e-4, 0.0));
    float crim = crimsonLocal(vWorldPos.xz + outW * 0.7);
    col = mix(col, col * vec3(0.96, 0.99, 1.04) + WHITE_BOUNCE * 0.08, k * 0.55 * (1.0 - crim));
    col = mix(col, col * vec3(1.10, 0.72, 0.74) + LILY_BOUNCE * 0.27, k * crim);
  }

  // ---------------- Chromatic occlusion (v7), tightened where parts meet the wall ----------------
  float baseAO  = isFloor ? 1.0 : mix(0.62, 1.0, smoothstep(0.0, 1.6, vWorldPos.y));
  float totalAO = mix(1.0, vAO * baseAO, 0.45);
  vec3 aoCol    = mix(vec3(0.08, 0.11, 0.15), vec3(0.05, 0.11, 0.09), clamp(uAlgae * 0.5, 0.0, 1.0));
  col = mix(aoCol, col, totalAO);
  float tight = 1.0 - smoothstep(0.22, 0.48, vAO);
  col = mix(col, vec3(0.045, 0.06, 0.085), tight * 0.55);

  // the ground only takes the far haze; near it stays in the carpet's shade
  float preK = isFloor ? mix(0.25, 1.0, smoothstep(14.0, 40.0, length(cameraPosition - vWorldPos))) : 1.0;
  fragColor = vec4(finishColorK(col, vWorldPos, cameraPosition, preK), 1.0);
}
`;
}

/**
 * Painted steel for a pillar, conduit or the ground plane.
 * Attributes: position, normal, uv, aAO, aCrevice, aPart (see pillarLayout.ts header).
 */
export function createSteelMaterial(
  shared: SharedUniforms,
  opts: { kind: SteelKind; seed: number },
): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: fragmentSource(opts.kind),
    uniforms: { ...shared, uSeed: { value: opts.seed } },
    side: opts.kind === 'floor' ? THREE.DoubleSide : THREE.FrontSide,
  });
  mat.name = `steel-${opts.kind}`;
  return mat;
}
