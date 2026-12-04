/**
 * "Black Essence": Kishou Arima and IXA in the chiaroscuro scene.
 *
 * uEssence = 1  He is the one clean near-black in the picture (display 0.05 to 0.10): ink, kept
 *               alive by faint diagonal hatching that opens where the real light reaches him,
 *               and a thin true-HDR rim where the shaft behind him strikes hair, shoulders and
 *               the lance, so the lens bloom eats softly over those edges. Alpha carries the ink
 *               mask: the lens keeps haze and screentone off him and draws the white gap line.
 * uEssence = 0  The same figure painted in the scene's light: backlit gabardine and silver hair
 *               from the sculpt's own colours, in paintStep value planes.
 *
 * His coat hem and hair edge move on uFigTime, which the engine holds on nines when
 * "Arima 9fps Step" is on; then the inked outline also boils a little, like a redrawn cel.
 */
import * as THREE from 'three';
import { WIND_GLSL } from '../../shaders/spiderLilyShader.ts';
import { NOISE_GLSL, SHARED_UNIFORMS_GLSL } from '../../shaders/common.ts';
import { SHADOW_MATERIAL_OPTIONS } from '../lightRig.ts';
import type { V2Uniforms } from '../uniformsV2.ts';
import { SPIDER_WIND_GLSL, SURFACE_COMMON_V2_GLSL, V2_UNIFORMS_GLSL, hdr } from './commonV2.ts';

/** Vertex displacement shared by the body and its shadow twin, so the shadow follows the hem. */
const BODY_MOTION_GLSL = /* glsl */ `
uniform float uHeight;
${SHARED_UNIFORMS_GLSL}
${V2_UNIFORMS_GLSL}
${NOISE_GLSL}
${WIND_GLSL}
${SPIDER_WIND_GLSL}

const vec2 FOOT_L = vec2(0.130, -0.024);
const vec2 FOOT_R = vec2(-0.119, -0.028);

float pileHeightAt(vec2 xz, float fallbackY) {
  vec2 puv = (xz - uPileRect.xy) * uPileRect.zw;
  if (min(puv.x, puv.y) <= 0.004 || max(puv.x, puv.y) >= 0.996) return fallbackY;
  float h = textureLod(uPileMap, puv, 0.0).r;
  return h > 0.05 ? h : fallbackY;
}

void sampleFootGround(mat4 model, vec2 fc, float sideSign, float rootY, out float drop, out vec2 slope) {
  vec2 wC = (model * vec4(fc.x, 0.0, fc.y, 1.0)).xz;
  vec2 wH = (model * vec4(fc.x, 0.0, fc.y - 0.085, 1.0)).xz;
  vec2 wT = (model * vec4(fc.x, 0.0, fc.y + 0.105, 1.0)).xz;
  vec2 wI = (model * vec4(fc.x - 0.055 * sideSign, 0.0, fc.y, 1.0)).xz;
  vec2 wO = (model * vec4(fc.x + 0.055 * sideSign, 0.0, fc.y, 1.0)).xz;
  float hC = pileHeightAt(wC, rootY);
  float hH = pileHeightAt(wH, rootY);
  float hT = pileHeightAt(wT, rootY);
  float hI = pileHeightAt(wI, rootY);
  float hO = pileHeightAt(wO, rootY);
  // Seat sole into the lowest support under arch/heel/toe plus 1.6cm cloth compression so neither toe nor heel floats
  float soleY = min(hC, 0.5 * (hH + hT)) - 0.016;
  drop = clamp(rootY - soleY, -0.04, 0.28);
  // Local slope: dY/dX (across boot) and dY/dZ (heel to toe)
  float dYdX = clamp(((hO - hI) * sideSign) / 0.11, -0.35, 0.35);
  float dYdZ = clamp((hT - hH) / 0.19, -0.45, 0.45);
  slope = vec2(dYdX, dYdZ);
}

void computeFootIK(mat4 model, out float dropL, out float dropR, out vec2 slopeL, out vec2 slopeR, out float bodyDrop) {
  float ikK = smoothstep(0.05, 0.35, uReality);
  if (ikK <= 0.001) {
    dropL = 0.0; dropR = 0.0; slopeL = vec2(0.0); slopeR = vec2(0.0); bodyDrop = 0.0;
    return;
  }
  float rootY = model[3].y;
  sampleFootGround(model, FOOT_L, 1.0, rootY, dropL, slopeL);
  sampleFootGround(model, FOOT_R, -1.0, rootY, dropR, slopeR);
  dropL *= ikK;
  dropR *= ikK;
  slopeL *= ikK;
  slopeR *= ikK;
  // Drop pelvis partway between both feet so lower leg reaches comfortably while higher knee flexes naturally
  bodyDrop = min(dropL, dropR) + 0.42 * abs(dropL - dropR);
}

// ny: 0 at his soles, 1 at the crown
vec3 arimaMove(vec3 p, vec3 n, mat4 model, out float ny) {
  ny = clamp(p.y / uHeight, 0.0, 1.0);
  float rH = length(p.xz);
  // Measured leg cylinder axes in Arima's mirrored local frame (metres)
  const vec2 LEG_L = vec2(0.120, -0.050);
  const vec2 LEG_R = vec2(-0.118, -0.055);
  float dLeg = min(length(p.xz - LEG_L), length(p.xz - LEG_R));
  // Only the flared coat skirt (above the boots and clear of both shins) and outer hair move
  float clearOfLegs = smoothstep(0.085, 0.145, dLeg);
  float skirt = smoothstep(0.54, 0.24, ny) * smoothstep(0.13, 0.21, ny) * smoothstep(0.14, 0.30, rH) * clearOfLegs;
  float hair  = smoothstep(0.90, 0.98, ny) * smoothstep(0.05, 0.12, rH);

  // Analytical two-leg foot-grounding IK onto the real baked corpse pile (uPileMap)
  float dropL, dropR, bodyDrop;
  vec2 slopeL, slopeR;
  computeFootIK(model, dropL, dropR, slopeL, slopeR, bodyDrop);
  if (abs(dropL) + abs(dropR) > 0.0005) {
    float isLeft = smoothstep(-0.025, 0.025, p.x);
    float legDrop = mix(dropR, dropL, isLeft);
    vec2 fc = mix(FOOT_R, FOOT_L, isLeft);
    vec2 sl = mix(slopeR, slopeL, isLeft);
    // Coat skirt rides with upper body; legs & boots ground cleanly onto the corpse surface
    float upperK = max(smoothstep(0.07, 0.48, ny), skirt);
    float yShift = -mix(legDrop, bodyDrop, upperK);
    // Tilt the boot sole smoothly to hug the curved corpse back beneath heel & toe
    float footMask = (1.0 - smoothstep(0.045, 0.115, ny)) * (1.0 - skirt);
    float soleTilt = dot(p.xz - fc, sl) * footMask;
    // Natural forward knee flex on whichever leg is higher relative to the lowered pelvis
    float kneeFlex = max(bodyDrop - legDrop, 0.0) * sin(clamp(ny / 0.48, 0.0, 1.0) * 3.14159265) * 0.70 * (1.0 - skirt);
    p.y += yShift + soleTilt;
    p.z += kneeFlex;
  }

  float w = clamp(skirt + hair * 0.35, 0.0, 1.0);
  if (w > 0.001) {
    vec3 root = model[3].xyz;
    mat3 toLocal = transpose(mat3(model));
    float coatT = uFigStep > 0.5
      ? uFigTime
      : (uLilyStep.x > 0.5 ? floor(uTime * max(uLilyStep.y, 1.0)) / max(uLilyStep.y, 1.0) : uFigTime);
    vec2 gust = (uLilyStep.x > 0.5
      ? celWindField(root.xz, coatT, 0.37, 0.0)
      : windField(root.xz, coatT * 0.8, 0.37, 0.0)) * clamp(uWind, 0.0, 2.5);
    vec2 locW = (toLocal * vec3(gust.x, 0.0, gust.y)).xz;
    vec2 rad = p.xz / max(rH, 1e-4);
    float radDot = dot(locW, rad);
    // Downwind panels billow freely; windward panels deflect tangentially around his legs instead of clipping through them
    vec2 safeW = locW - rad * min(radDot, 0.0) * (0.88 * skirt);
    vec3 dLoc = vec3(safeW.x, length(gust) * 0.025 * skirt, safeW.y) * (0.20 * w);
    float ang = atan(p.x, p.z);
    float roll = sin(ang * 2.0 - ny * 5.2 - coatT * 0.95) * 0.65
               + sin(ang * 3.0 + ny * 3.1 - coatT * 0.62 + 1.1) * 0.35;
    float windward = 1.0 - smoothstep(-0.15, 0.25, radDot);
    float safeRoll = mix(roll, max(roll, -0.15), windward);
    p += dLoc + n * (safeRoll * 0.022 * skirt * clamp(uWind, 0.0, 2.0));

    // Hard two-leg capsule collision barrier: guarantees the coat skirt never penetrates either leg or boot
    if (skirt > 0.001 && ny < 0.46) {
      float legR = mix(0.108, 0.094, smoothstep(0.14, 0.44, ny));
      vec2 vL = p.xz - LEG_L;
      float lL = length(vL);
      if (lL < legR && lL > 1e-4) p.xz = LEG_L + (vL / lL) * legR;
      vec2 vR = p.xz - LEG_R;
      float lR = length(vR);
      if (lR < legR && lR > 1e-4) p.xz = LEG_R + (vR / lR) * legR;
    }
  }
  // on nines the edge is redrawn every step
  if (uFigStep > 0.5) {
    float k = floor(uFigTime * 9.0 + 0.5);
    p += n * ((vnoise(p * 9.0 + k * 3.71) - 0.5) * 0.008);
  }
  return p;
}
`;

const BODY_VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
${BODY_MOTION_GLSL}
out vec3 vWorldPos;
out vec3 vWorldNorm;
out vec3 vLocal;
out vec2 vUv;
out float vNormY;
flat out vec3 vAnchor;
void main() {
  float ny;
  vec3 p = arimaMove(position, normal, modelMatrix, ny);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(mat3(modelMatrix) * normal);
  vLocal = position;
  vUv = uv;
  vNormY = ny;
  // where his middle sits on the picture, so the hatching can be drawn on him like on a cel
  vec4 c = projectionMatrix * viewMatrix * modelMatrix * vec4(0.0, uHeight * 0.55, 0.0, 1.0);
  vAnchor = vec3(c.xy / c.w, c.w);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SHADOW_VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
${BODY_MOTION_GLSL}
void main() {
  float ny;
  vec3 p = arimaMove(position, normal, modelMatrix, ny);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
}
`;

/** Ink, hatching and the shaft's rim: shared by the body and the lance. */
const ESSENCE_GLSL = /* glsl */ `
const vec3 INK = ${hdr([0.046, 0.048, 0.054])};

// Diagonal pen lines in "cel space": metres on the picture plane at his depth, measured from
// his middle. They stay put on him as the camera moves and never thin below a few pixels.
float penLines(vec2 p, float spacing, float dirSign, float seed) {
  vec2 dir = normalize(vec2(0.62, dirSign * 0.78));
  float c = dot(p, dir) / spacing;
  // a hand never rules a perfect line
  c += (vnoise(vec3(p / spacing * 0.11, seed)) - 0.5) * 0.9;
  float d = abs(fract(c) - 0.5);
  float aa = fwidth(c) * 0.9;
  float line = 1.0 - smoothstep(0.17 - aa, 0.17 + aa, d);
  // strokes start and stop
  float along = dot(p, vec2(-dir.y, dir.x)) / spacing;
  float broken = smoothstep(0.24, 0.42, vnoise(vec3(along * 0.09, floor(c) * 1.7, seed + 3.0)));
  return line * broken;
}

// 0..1: how much pen work shows at this pixel. lit: 0 deep shade .. 1 the light reaches him.
float hatching(vec3 anchor, float lit) {
  vec2 ndc = gl_FragCoord.xy / uResolution * 2.0 - 1.0;
  float p11 = projectionMatrix[1][1];
  // metres per NDC unit at his depth
  vec2 p = (ndc - anchor.xy) * vec2(uResolution.x / uResolution.y, 1.0) * anchor.z / p11;
  float pxM = 2.0 * anchor.z / (p11 * uResolution.y);
  float lod = max(0.0, log2(3.6 * pxM / 0.016));
  float k = floor(lod);
  float f = smoothstep(0.35, 1.0, lod - k);
  float s0 = 0.016 * exp2(k);
  float a = mix(penLines(p, s0, 1.0, 1.0), penLines(p, s0 * 2.0, 1.0, 1.0), f);
  float b = mix(penLines(p, s0 * 1.3, -0.55, 5.0), penLines(p, s0 * 2.6, -0.55, 5.0), f);
  // shade: a few faint strokes. Where light reaches: the strokes open up, then cross.
  return a * mix(0.28, 0.85, lit) + b * 0.5 * smoothstep(0.72, 1.0, lit);
}
`;

const BODY_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;
in vec3 vLocal;
in vec2 vUv;
in float vNormY;
flat in vec3 vAnchor;
out vec4 fragColor;

uniform vec3 cameraPosition;
uniform mat4 projectionMatrix;
uniform sampler2D uMap;
uniform float uHasMap;
uniform float uHeight;

${SURFACE_COMMON_V2_GLSL}
${ESSENCE_GLSL}

void main() {
  vec3 N = normalize(vWorldNorm);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  CaveLight cl = caveLightB(vWorldPos, N, 0.03);

  // ---- the brush field on him (as on the steel): strokes wrap his body
  float ang = atan(vLocal.x, vLocal.z);
  vec2 pS = vec2(ang / TAU * 28.0 * 0.055, vNormY * uHeight);
  vec4 sA = strokeLayer(pS, vec2(0.055, 0.20), 0.08, 0.5, 41.0, 28.0);
  vec4 sB = strokeLayer(pS * 1.9 + vec2(0.0, 0.37), vec2(0.055, 0.20), 0.5, 0.9, 57.0, 28.0);
  float strokeOff = sA.x * 0.75 + sB.x * 0.40;
  float gesture = fbm(vWorldPos * vec3(2.8, 1.6, 2.8) + 5.1) - 0.5;
  float lostFound = smoothstep(0.36, 0.64, fbm(vWorldPos * vec3(3.8, 2.2, 3.8) + 17.0));

  // ---- painted light: three value shapes, one per light
  float eW, eR, eB, eRim;
  float tWell = paintStep(dot(N, cl.wellDir) * 0.5 + 0.5, 0.56, 0.06, strokeOff, lostFound, gesture, eW);
  float tRad  = paintStep(cl.radialNdL, 0.16, 0.07, strokeOff * 0.8, lostFound, gesture, eR);
  float tBeam = paintStep(cl.beamNdL * cl.beamVis, 0.10, 0.05, strokeOff * 0.7, lostFound, gesture * 0.5, eB);

  // ---- essence 0: backlit cloth and hair from the sculpt's own colours
  vec3 tex = uHasMap > 0.5 ? texture(uMap, vUv).rgb : vec3(0.82, 0.84, 0.86);
  vec3 albedo = sceneFromDisplay(tex);
  vec3 light = WELL_COL * (cl.well * mix(0.42, 1.0, tWell))
             + RADIAL_COL * (cl.radial * tRad * (0.4 + 0.6 * max(cl.radialNdL, 0.0)))
             + BEAM_COL * (cl.beamCookie * uBeamPower * tBeam * (0.3 + 0.7 * clamp(cl.beamNdL, 0.0, 1.0)));
  vec3 cloth = albedo * light;
  // scarlet (or pale) light rising off the flowers onto the hem
  cloth += albedo * cl.bounce * clamp(0.55 - 0.5 * N.y, 0.0, 1.0) * (1.0 - smoothstep(0.1, 1.1, vNormY * uHeight));
  float edgeZone = clamp(eW + eR * 0.7 + eB * 0.6, 0.0, 1.0);
  cloth *= 1.0 + (sA.x * 0.10 + sB.x * 0.05) * edgeZone * uBristle + gesture * 0.05;

  // ---- essence 1: ink, with pen work that follows the same light
  float lit = clamp(tWell * 0.45 + tRad * min(cl.radial * 5.0, 1.0) * 0.65 + tBeam * cl.beamCookie, 0.0, 1.0);
  float pen = hatching(vAnchor, lit);
  // about 5% of the display range between the black and its lightest stroke
  vec3 ink = mix(INK, ${hdr([0.088, 0.092, 0.102])}, clamp(pen, 0.0, 1.0));

  // ---- the shaft's rim: only where the light behind him really lands, and only at the edge
  // (seen from the lit side there is no rim: the ink stays ink, front-lit or not)
  float against = smoothstep(-0.15, 0.45, dot(-V, uBeamDir));
  float rimRaw = cl.beamCookie * cl.beamVis * smoothstep(0.05, 0.55, cl.beamNdL) * against
               * pow(1.0 - NdotV, mix(1.1, 2.4, uEssence));
  float tRim = paintStep(rimRaw, 0.30, 0.07, strokeOff * 0.8, lostFound, 0.0, eRim);
  vec3 rim = BEAM_COL * (uBeamPower * 0.85 * tRim);

  float e = uEssence;
  vec3 col = mix(cloth, ink, e) + rim * e;
  fragColor = vec4(col, e);
}
`;

// ------------------------------------------------------------------ IXA
const IXA_VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in float aAO;
in float aEdge;
in float aPart;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 uAnchorLocal;
uniform vec3 uBodyRoot;
uniform float uBodyYaw;
${V2_UNIFORMS_GLSL}
out vec3 vWorldPos;
out vec3 vWorldNorm;
out float vAO;
out float vEdge;
out float vPart;
flat out vec3 vAnchor;

float ixaPileY(vec2 xz, float fallbackY) {
  vec2 puv = (xz - uPileRect.xy) * uPileRect.zw;
  if (min(puv.x, puv.y) <= 0.004 || max(puv.x, puv.y) >= 0.996) return fallbackY;
  float h = textureLod(uPileMap, puv, 0.0).r;
  return h > 0.05 ? h : fallbackY;
}

float ixaFootDrop(vec2 fc) {
  float cy = cos(uBodyYaw), sy = sin(uBodyYaw);
  vec2 wC = uBodyRoot.xz + vec2(fc.x * cy + fc.y * sy, -fc.x * sy + fc.y * cy);
  vec2 wH = uBodyRoot.xz + vec2(fc.x * cy + (fc.y - 0.085) * sy, -fc.x * sy + (fc.y - 0.085) * cy);
  vec2 wT = uBodyRoot.xz + vec2(fc.x * cy + (fc.y + 0.105) * sy, -fc.x * sy + (fc.y + 0.105) * cy);
  float hC = ixaPileY(wC, uBodyRoot.y);
  float hH = ixaPileY(wH, uBodyRoot.y);
  float hT = ixaPileY(wT, uBodyRoot.y);
  return clamp(uBodyRoot.y - (min(hC, 0.5 * (hH + hT)) - 0.016), -0.04, 0.28);
}

void main() {
  float ikK = smoothstep(0.05, 0.35, uReality);
  float bodyDrop = 0.0;
  if (ikK > 0.001) {
    float dL = ixaFootDrop(vec2(0.130, -0.024)) * ikK;
    float dR = ixaFootDrop(vec2(-0.119, -0.028)) * ikK;
    bodyDrop = min(dL, dR) + 0.42 * abs(dL - dR);
  }
  vec4 wp = modelMatrix * vec4(position, 1.0);
  wp.y -= bodyDrop;
  vWorldPos = wp.xyz;
  vWorldNorm = normalize(mat3(modelMatrix) * normal);
  vAO = aAO;
  vEdge = aEdge;
  vPart = aPart;
  vec4 ac = modelMatrix * vec4(uAnchorLocal, 1.0);
  ac.y -= bodyDrop;
  vec4 c = projectionMatrix * viewMatrix * ac;
  vAnchor = vec3(c.xy / c.w, c.w);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const IXA_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec3 vWorldNorm;
in float vAO;
in float vEdge;
in float vPart;
flat in vec3 vAnchor;
out vec4 fragColor;

uniform vec3 cameraPosition;
uniform mat4 projectionMatrix;

${SURFACE_COMMON_V2_GLSL}
${ESSENCE_GLSL}

const vec3 A_BLADE = ${hdr('#B4BEC9')};
const vec3 A_GUARD = ${hdr('#3A434F')};
const vec3 A_GRIP  = ${hdr('#1B1F26')};

void main() {
  vec3 N = normalize(vWorldNorm);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  CaveLight cl = caveLightB(vWorldPos, N, 0.02);
  int part = int(vPart + 0.5);
  float occl = mix(0.45, 1.0, vAO);

  float eW, eR, eB;
  float tWell = paintStep((dot(N, cl.wellDir) * 0.5 + 0.5) * occl + vEdge * 0.08, 0.50, 0.04, 0.0, 0.35, 0.0, eW);
  float tRad  = paintStep(cl.radialNdL, 0.14, 0.05, 0.0, 0.35, 0.0, eR);
  float tBeam = paintStep(cl.beamNdL * cl.beamVis, 0.08, 0.04, 0.0, 0.35, 0.0, eB);

  vec3 albedo = part == 0 ? A_BLADE : (part == 1 ? A_GUARD : A_GRIP);
  vec3 light = WELL_COL * (cl.well * mix(0.38, 1.0, tWell))
             + RADIAL_COL * (cl.radial * tRad)
             + BEAM_COL * (cl.beamCookie * uBeamPower * tBeam * (0.3 + 0.7 * clamp(cl.beamNdL, 0.0, 1.0)));
  vec3 steel = albedo * light * occl;
  // the blade throws the shaft back as one hard glint
  vec3 H = normalize(V + uBeamDir);
  float spec = pow(max(dot(N, H), 0.0), 46.0) * cl.beam * (part == 0 ? 1.0 : 0.35);
  steel += BEAM_COL * spec * 0.9;
  steel += albedo * cl.bounce * (1.0 - smoothstep(0.05, 0.95, vWorldPos.y - groundY(vWorldPos.xz)));

  float lit = clamp(tWell * 0.4 + tRad * min(cl.radial * 5.0, 1.0) * 0.6 + tBeam * cl.beamCookie, 0.0, 1.0);
  vec3 ink = mix(INK, ${hdr([0.088, 0.092, 0.102])}, clamp(hatching(vAnchor, lit), 0.0, 1.0) * (part == 2 ? 0.4 : 1.0));

  // a hot edge along the ridge and the guard's corners where the shaft catches them
  float edgeRaw = cl.beamCookie * cl.beamVis * smoothstep(-0.05, 0.45, cl.beamNdL)
                * smoothstep(-0.25, 0.4, dot(-V, uBeamDir))
                * (0.25 + 0.75 * vEdge) * pow(1.0 - NdotV, 1.3) * (part == 2 ? 0.3 : 1.0);
  float eE;
  float tEdge = paintStep(edgeRaw, 0.26, 0.06, 0.0, 0.6, 0.0, eE);
  vec3 rim = BEAM_COL * (uBeamPower * 0.9 * tEdge);

  float e = uEssence;
  fragColor = vec4(mix(steel, ink, e) + rim * e, e);
}
`;

export interface ArimaBodyOptions {
  /** The sculpt's base colour texture, if it has one. */
  map: THREE.Texture | null;
  /** His height in the mesh's local metres (soles at y = 0). */
  height: number;
}

/** Arima's body. Attributes: position, normal, uv. */
export function createArimaEssenceMaterial(u: V2Uniforms, opts: ArimaBodyOptions): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: BODY_VERT,
    fragmentShader: BODY_FRAG,
    uniforms: { ...u, uMap: { value: opts.map }, uHasMap: { value: opts.map ? 1 : 0 }, uHeight: { value: opts.height } },
    side: THREE.DoubleSide,
  });
  mat.name = 'arima-essence';
  return mat;
}

/** Depth-only twin for the beam shadow map: moves vertices exactly as the body does. */
export function createArimaShadowMaterial(u: V2Uniforms, opts: { height: number }): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: SHADOW_VERT,
    fragmentShader: 'precision mediump float;\nout vec4 fragColor;\nvoid main() { fragColor = vec4(0.0); }',
    uniforms: { ...u, uHeight: { value: opts.height } },
    ...SHADOW_MATERIAL_OPTIONS,
  });
  mat.name = 'arima-shadow';
  return mat;
}

/**
 * IXA, the lance. Attributes: position, normal, aAO, aEdge, aPart (see geometry/ixaGeometry.ts).
 * `anchorLocal` is Arima's middle in IXA's local space, so the lance shares his hatching.
 */
export function createIxaMaterialV2(
  u: V2Uniforms,
  anchorLocal: THREE.Vector3,
  bodyRoot: THREE.Vector3,
  bodyYaw: number,
): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: IXA_VERT,
    fragmentShader: IXA_FRAG,
    uniforms: {
      ...u,
      uAnchorLocal: { value: anchorLocal.clone() },
      uBodyRoot: { value: bodyRoot.clone() },
      uBodyYaw: { value: bodyYaw },
    },
    side: THREE.DoubleSide,
  });
  mat.name = 'ixa-essence';
  return mat;
}
