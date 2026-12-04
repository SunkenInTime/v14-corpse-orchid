/**
 * Spider lilies in the chiaroscuro light, painted in masses.
 *
 * Every flower shades with its normal pulled 70% toward the dome of the bulb clump it grows
 * in (clump centre and radius come per instance from the scatter), so the painted terminators
 * run across whole clumps of flowers instead of fizzing petal by petal. Value comes from
 * paintStep planes, never smooth gradients: per light (well, shaft, the pool's glow) a few
 * flat planes, each tepal folded on its midrib (one half a step darker, chosen by which way
 * the crease faces the light), a heart a step deeper and an impasto curl at the tip a step
 * brighter. Stamens are a few press-and-lift flicks with a dot of anther.
 *
 * Writes scene-referred linear light (see commonV2.ts), alpha 0.
 *  - Well light: v1's painted palette times `cl.well`, so at Cavern Dark 0 the field is v1's,
 *    and in the well the whites go to cold ash.
 *  - The shaft: front light in two planes on the side facing it, and light through the thin
 *    petals and stamens on the side away from it (the shaft comes from behind as the viewer looks):
 *    whites go blazing ivory, reds incandescent scarlet that clips toward ivory.
 *  - Red in Shadow: at 0 a red flower under well light only sinks to oxblood velvet; toward 1
 *    it glows from within at about v1's colour wherever it stands, strongest near the eye.
 *  - Spent heads (about 15%, aInst.w > 0.55) droop, shrink, darken, drop and hang petals.
 *
 * "In the dark the flowers burn, in the light they bleed." Red in five states, by the two
 * fronts of corpseMoundMath.ts (each bulb clump on its own clock, up to a second early or late):
 *   stain       the red tide takes a white flower from the tips in, over about 0.6 s
 *   ember       uRedInShadow keeps the stained field alight while the cavern closes
 *   flare       where the body front arrives a head swells open and is its own scarlet light
 *               (uEmber): hottest on the stamens and the curled tips, never past deep scarlet
 *   extinction  in the void (uVoid) the same red is only pigment on bare paper
 *   bleed       then it drains to corpse-ivory from the tips in while the stem flushes arterial
 *               from the top down; the petals let go one at a time, fall to the heap and lie on
 *               the coats; the drained stamens go last
 */
import * as THREE from 'three';
import { CASTER_GLSL } from '../../shaders/common.ts';
import { WIND_GLSL } from '../../shaders/spiderLilyShader.ts';
import { SHADOW_MATERIAL_OPTIONS } from '../lightRig.ts';
import { REALITY_WAVE_GLSL } from '../corpseMoundMath.ts';
import type { LilyLodV2 } from '../lilyGeometryV2.ts';
import type { V2Uniforms } from '../uniformsV2.ts';
import { SPIDER_WIND_GLSL, SURFACE_COMMON_V2_GLSL, hdr } from './commonV2.ts';

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in vec4 aMeta;     // part, ao, wind, radial
in vec4 aFilP;     // filament radius, side, across, id
in vec4 aPivot;
in vec3 aLat;
in vec3 aBase;
in mat4 instanceMatrix;
in vec4 aInst;     // seed, hue jitter, wind phase, age
in vec4 aClump;    // clump centre x, z, radius, crimson rank
in float aKeep;    // 1: a straggler, still rooted among the bodies when reality is complete; 2: the hero bloom

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uWindTime;
uniform float uReality;
uniform float uVoid;
uniform float uWilt;
uniform float uWind;
uniform highp sampler2D uPileMap;   // r = top of the heap seen from above, m (0 where nothing lies)
uniform vec4 uPileRect;
uniform vec3 uLilyStep;
uniform vec2 uResolution;
uniform vec3 cameraPosition;
uniform vec3 uBeamDir;
uniform vec4 uBeamShape;

out vec3 vWorldPos;
out vec3 vN;
out vec3 vDome;
out vec3 vLat;
out vec4 vMeta;    // part, ao, radial, across
out vec4 vInst;
out float vRank;
out float vHeight;
flat out float vStepTick;
flat out vec2 vFx;   // x overripe 0..1, y the flare: this head is swelling open on the crest of the bloom 0..1
flat out vec4 vRv;   // x stained 0..1, y draining to ivory 0..1, z a corpse orchid gone dark and dry 0..1, w this petal has fallen 0..1

#define TAU 6.28318531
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
${WIND_GLSL}
${SPIDER_WIND_GLSL}
${REALITY_WAVE_GLSL}

invariant gl_Position;

vec3 rotAxis(vec3 v, vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

void main() {
  mat4 im = modelMatrix * instanceMatrix;
  vec3 p = position;
  vec3 nrm = normal;
  vec3 lat = aLat;
  float part = aMeta.x;
  float id = aFilP.w;
  float age = aInst.w;
  // over-matured heads: about one in six
  float droop = smoothstep(0.55, 1.0, age);

  // Reality. Two fronts cross the field from Arima's boots: the stain, then the bodies. Each bulb
  // clump keeps its own clock (up to 1.6 field units early or late, about a second), so
  // neighbours unravel apart instead of along a ring.
  vec4 rootW = im * vec4(0.0, 0.0, 0.0, 1.0);
  bool straggler = aKeep > 0.5 && aKeep < 1.5;
  bool proud = aKeep > 1.5;
  float clumpSeed = fract(sin(dot(aClump.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float stain = 0.0;   // the red tide has this flower
  float here = 0.0;    // how far reality has come here
  float after = 0.0;   // 0..1 over the second after the flower itself is gone: its petals still lie there
  float crest = 0.0;   // the crest of the bloom is passing
  if (uReality >= 0.999) {
    stain = 1.0; here = 1.0; after = 1.0;
  } else if (uReality > 0.001 || uStainFront > -40.0) {
    float field = realityFieldAt(aClump.xy) + (fract(clumpSeed * 7.31 + 0.37) - 0.5) * 3.2 + (aInst.x - 0.5) * 0.5;
    stain = waveLocal(uStainFront, field);
    if (uReality > 0.001) {
      float front = realityFrontOf(uReality);
      float ph = wavePhase(front, field);
      here = max(smoothstep(0.0, 1.0, ph), smoothstep(0.90, 1.0, uReality));
      after = max(clamp((ph - 1.0) / 0.45, 0.0, 1.0), smoothstep(0.95, 1.0, uReality));
      crest = exp(-pow((field - (front + 0.6)) / 2.6, 2.0)) * smoothstep(0.0, 0.08, uReality) * (1.0 - smoothstep(0.92, 1.0, uReality));
      stain = max(stain, here);
    }
  }
  float gone = straggler ? 0.0 : here;
  bool isPetalV = part > 0.5 && part < 1.5;
  // the stem and the stamens are gone with the flower; its petals lie on a second longer
  if (!straggler && (after > 0.999 || (gone > 0.9985 && !isPetalV))) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  // Stage 1: the over-bloom, right before it sheds (peaks around gone ~ 0.25)
  float bloomPulse = straggler ? crest * 0.35 : sin(smoothstep(0.0, 0.54, gone) * 3.14159265);
  // Stage 2: the head comes apart. Every petal lets go on its own; the stamens hold on to the last.
  float pid = fract(id * 23.17 + aInst.x * 11.3);
  float shed = straggler ? 0.0 : smoothstep(0.30, 0.96, gone);
  float shedP = 0.0;
  if (!straggler && part > 0.5) {
    shedP = isPetalV ? smoothstep(0.30 + 0.38 * pid, 0.62 + 0.38 * pid, gone)
                     : smoothstep(0.86 + 0.05 * pid, 0.95 + 0.04 * pid, gone);
  }
  // the bared head lifts again once its petals are off it: for a few frames it is an upturned hand
  float lift = straggler ? 0.0 : smoothstep(0.50, 0.80, gone);
  float ripe = clamp(max(uWilt, max(crest * 0.95, straggler ? here : gone * 1.4)), 0.0, 1.0);
  float sagK = max(droop, ripe * (0.45 + 0.55 * fract(aInst.x * 7.77)) * (1.0 - 0.8 * lift));

  if ((sagK > 0.0 || bloomPulse > 0.001) && part > 0.5) {
    float hangK = 1.0 - 0.3 * droop - 0.5 * ripe * step(droop, 0.001);
    if (id < (part > 1.5 ? 0.5 : 0.24) * droop) {
      // dropped: the petal or stamen is gone
      p = aBase;
    } else if (part < 1.5) {
      vec3 outD = vec3(aBase.x - aPivot.x, 0.0, aBase.z - aPivot.z);
      outD = length(outD) > 1e-5 ? normalize(outD) : vec3(1.0, 0.0, 0.0);
      vec3 ax = normalize(cross(vec3(0.0, 1.0, 0.0), outD));
      // Over-blooming flares petals wide open first; letting go swings each one steeply down
      float flareAng = -0.58 * bloomPulse * (1.0 - shedP) + 1.35 * smoothstep(0.0, 0.55, shedP) * (0.7 + 0.6 * fract(id * 11.7));
      float droopAng = id > hangK ? (0.9 + 0.8 * fract(id * 17.3)) * sagK : 0.0;
      float ang = flareAng + droopAng;
      if (abs(ang) > 0.001) {
        p = aBase + rotAxis(p - aBase, ax, ang);
        nrm = rotAxis(nrm, ax, ang);
        lat = rotAxis(lat, ax, ang);
      }
    }
  }
  // Over-bloom swell: the blossom expands +40% at peak crimson flare. The stamens, last of all,
  // curl back into the throat.
  float headScale = (1.0 - 0.24 * droop) * (1.0 + 0.42 * bloomPulse) * (isPetalV ? 1.0 : 1.0 - shedP);
  p = mix(p, aPivot.xyz + (p - aPivot.xyz) * headScale, aPivot.w);

  if (aPivot.w > 0.0) {
    float h1 = fract(aInst.x * 13.17 + aPivot.x * 7.31 + aPivot.z * 11.13);
    float h2 = fract(aInst.x * 29.31 + aPivot.z * 5.17 + aPivot.x * 3.7);
    // a spent head hangs; blooming lifts slightly before collapsing downward
    float nod = (0.06 + 0.34 * h1 * h1 + sagK * (0.75 + 0.35 * h2) - 0.22 * bloomPulse + 0.30 * shed * (1.0 - lift)) * aPivot.w;
    float spin = ((h2 - 0.5) * 1.6 + shed * (h1 - 0.5) * 1.2) * aPivot.w;
    float axA = aInst.z * TAU + h2 * 3.0;
    vec3 axis = vec3(cos(axA), 0.0, sin(axA));
    p = aPivot.xyz + rotAxis(rotAxis(p - aPivot.xyz, vec3(0.0, 1.0, 0.0), spin), axis, nod);
    nrm = rotAxis(rotAxis(nrm, vec3(0.0, 1.0, 0.0), spin), axis, nod);
    lat = rotAxis(rotAxis(lat, vec3(0.0, 1.0, 0.0), spin), axis, nod);
  }
  float hN = clamp(p.y / 0.7, 0.0, 1.0);
  // The stem goes last and takes the bared head down with it, under the coats: no bare sticks.
  float sink = straggler ? 0.0 : smoothstep(0.84, 0.99, gone);
  if (sink > 0.0) p.y -= min(p.y, aPivot.y) * sink;
  if (straggler) p *= (1.0 - 0.28 * here);

#ifndef SHADOW_PASS
  // Flicks narrower than about half a pixel shorten back into the throat instead of
  // drawing as bright aliasing wires in the shaft: far heads read as painterly petal masses.
  if (part > 1.5) {
    float dC = length(cameraPosition - rootW.xyz);
    float pxC = 2.0 * dC / (projectionMatrix[1][1] * max(uResolution.y, 1.0));
    float fade = smoothstep(0.24, 0.72, 0.0013 * length(im[0].xyz) / (pxC * 0.42));
    p = mix(aBase, p, fade);
  }
#endif
  vec4 wp = im * vec4(p, 1.0);
  float scale = length(im[0].xyz);
  vec3 Nw = normalize(mat3(im) * nrm);
  vec3 latW = mat3(im) * lat;
  // A petal that has let go drifts out and down to whatever lies under it (the top of the heap,
  // read from the map of it; the mound where nothing lies), flattens there, and is gone a
  // second after its flower.
  float fallen = 0.0;
  if (isPetalV && shedP > 0.001) {
    float fall = smoothstep(0.22, 1.0, shedP);
    fall *= fall;
    float driftA = pid * TAU + aInst.z * 4.0;
    vec3 crownW = (im * vec4(aPivot.xyz, 1.0)).xyz;
    vec2 landXZ = crownW.xz + vec2(cos(driftA), sin(driftA)) * (0.10 + 0.24 * pid) * scale;
    vec2 puv = (landXZ - uPileRect.xy) * uPileRect.zw;
    float top = (min(puv.x, puv.y) > 0.004 && max(puv.x, puv.y) < 0.996) ? textureLod(uPileMap, puv, 0.0).r : 0.0;
    float landY = (top > 0.02 ? top : rootW.y + 0.012) + 0.014;
    vec3 rel = wp.xyz - crownW;
    float keep = 1.0 - smoothstep(0.45, 1.0, after);
    vec3 lying = vec3(landXZ.x, landY, landXZ.y) + vec3(rel.x, abs(rel.y) * 0.16, rel.z) * keep;
    wp.xyz = mix(wp.xyz, lying, fall);
    Nw = normalize(mix(Nw, vec3(0.0, 1.0, 0.0), fall * 0.8));
    fallen = fall;
  }
  float lever = max(wp.y - rootW.y, 0.0);
  float windW = aMeta.z;
  float flutter = windW * windW;
  float lilyTick = 0.0;
  vec2 w;
  vec2 disp;

  if (uLilyStep.x > 0.5) {
    // Stepped 2s/3s animation on a natural travelling breeze: every vertex on a flower
    // shares one clean stepped clock so blossoms never tear, spike, or flash white.
    float fps = max(uLilyStep.y, 1.0);
    float clumpOff = uLilyStep.z > 0.5 ? clumpSeed : 0.0;
    lilyTick = floor(uWindTime * fps + clumpOff);
    float lilyT = (lilyTick - clumpOff) / fps;
    float windAmp = clamp(uWind, 0.0, 2.5) * (proud ? 0.25 : 1.0);
    vec2 gustXZ = mix(aClump.xy, rootW.xz, 0.35);
    w = celWindField(gustXZ, lilyT, aInst.z, flutter / max(lever + 0.15, 0.15)) * windAmp;
    float bend = lever * lever * 1.15;
    disp = w * bend + w * flutter * 0.04 * windAmp;
    wp.xz += disp;
    wp.y -= dot(disp, disp) / max(2.0 * max(lever, 0.05), 0.05) * 0.6;
    // Gentle, rigid per-head follow-through lean (identical for the whole head - zero tearing)
    if (aPivot.w > 0.001) {
      vec2 headW = celWindField(gustXZ, lilyT - 0.08, aInst.z, 0.0) * windAmp;
      float wLen = length(headW);
      if (wLen > 1e-4) {
        vec2 wDir = headW / wLen;
        vec3 tiltAxis = vec3(wDir.y, 0.0, -wDir.x);
        float tiltAng = clamp(wLen * 0.34, 0.0, 0.32) * aPivot.w * (1.0 - fallen);
        vec3 pivotW = (im * vec4(aPivot.xyz, 1.0)).xyz;
        float pivLever = max(pivotW.y - rootW.y, 0.0);
        vec2 pivDisp = w * (pivLever * pivLever * 1.15);
        vec3 pivCur = vec3(pivotW.x + pivDisp.x, pivotW.y - dot(pivDisp, pivDisp) / max(2.0 * max(pivLever, 0.05), 0.05) * 0.6, pivotW.z + pivDisp.y);
        wp.xyz = pivCur + rotAxis(wp.xyz - pivCur, tiltAxis, tiltAng);
        Nw = normalize(rotAxis(Nw, tiltAxis, tiltAng));
        latW = rotAxis(latW, tiltAxis, tiltAng);
      }
    }
  } else {
    // Smooth continuous 60fps breeze
    w = windField(rootW.xz, uWindTime, aInst.z, flutter / max(lever + 0.15, 0.15)) * uWind;
    float bend = lever * lever * 1.15;
    disp = w * bend + w * flutter * 0.04 * uWind;
    wp.xz += disp;
    wp.y -= dot(disp, disp) / max(2.0 * max(lever, 0.05), 0.05) * 0.6;
    Nw = normalize(Nw + vec3(w.x, 0.0, w.y) * lever * 0.6 * aMeta.w);
  }

  if (aFilP.x > 0.0) {
    vec3 T = Nw;
#ifdef SHADOW_PASS
    // orthographic, looking down the shaft: true width, never under one shadow texel
    vec3 Vv = uBeamDir;
    float hw = max(aFilP.x * scale, uBeamShape.z / 1024.0);
#else
    vec3 toCam = cameraPosition - wp.xyz;
    float dist = length(toCam);
    vec3 Vv = toCam / max(dist, 1e-4);
    float px = 2.0 * dist / (projectionMatrix[1][1] * max(uResolution.y, 1.0));
    float hw = max(aFilP.x * scale, px * 0.42);
#endif
    vec3 sd = cross(T, Vv);
    float sl = length(sd);
    sd = sl > 1e-4 ? sd / sl : normalize(cross(T, vec3(0.31, 0.9, 0.3)));
    wp.xyz += sd * hw * aFilP.y;
    vec3 face = cross(sd, T);
    if (dot(face, Vv) < 0.0) face = -face;
    Nw = normalize(face + sd * aFilP.y * 0.9);
  }

  vWorldPos = wp.xyz;
  vN = Nw;
  // the clump's dome: a sphere sunk below the heads of its bulb cluster
  float headY = rootW.y + 0.5 * scale;
  float rad = max(aClump.z, 0.14);
  // shallow enough that a clump's rim turns well past 45 degrees: the shaft, only 33 degrees
  // off vertical, then puts a real terminator across it
  vec3 C = vec3(aClump.x + disp.x * 0.5, headY - rad * 0.7, aClump.y + disp.y * 0.5);
  vDome = normalize(wp.xyz - C);
  vLat = latW;
  vMeta = vec4(part, aMeta.y, aMeta.w, aFilP.z);
  vInst = aInst;
  vRank = aClump.w;
  vHeight = hN;
  vStepTick = lilyTick;
  vFx = vec2(clamp(ripe * 0.65 + shed * 0.6, 0.0, 1.0), straggler ? 0.0 : clamp(bloomPulse * 1.15 + crest * 0.75, 0.0, 1.0) * (1.0 - fallen));
  // in the light the red leaves the head for the stem; a corpse orchid keeps its red and dries dark
  vRv = vec4(stain, straggler ? 0.0 : smoothstep(0.04, 0.60, gone) * uVoid, straggler ? smoothstep(0.3, 0.9, here) : 0.0, fallen);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

function fragmentSource(lod: LilyLodV2): string {
  const lodId = lod === 'hero' ? 0 : lod === 'mid' ? 1 : 2;
  return /* glsl */ `
precision highp float;
#define LOD ${lodId}
in vec3 vWorldPos;
in vec3 vN;
in vec3 vDome;
in vec3 vLat;
in vec4 vMeta;
in vec4 vInst;
in float vRank;
in float vHeight;
flat in float vStepTick;
flat in vec2 vFx;
flat in vec4 vRv;

out vec4 fragColor;
uniform vec3 cameraPosition;

${SURFACE_COMMON_V2_GLSL}
${CASTER_GLSL}

// v1's palettes (display colours), lit by paper-white light they show exactly as in v1.
const vec3 W_PEAK   = ${hdr('#FAFBFD')};
const vec3 W_LIGHT  = ${hdr('#EBF1F8')};
const vec3 W_MID    = ${hdr('#C6D6E8')};
const vec3 W_SHADOW = ${hdr('#96AEC9')};
const vec3 W_DEEP   = ${hdr('#7F98B8')};
const vec3 W_COOL   = ${hdr('#9CA8D2')};
const vec3 W_OLD    = ${hdr('#9AA6B4')};
const vec3 WS_SHADOW = ${hdr('#9AAFC8')};
const vec3 WS_MID    = ${hdr('#C2D1E2')};
const vec3 WS_LIGHT  = ${hdr('#E4ECF5')};
const vec3 R_PEAK   = ${hdr('#FF3E30')};
const vec3 R_LIGHT  = ${hdr('#E81418')};
const vec3 R_MID    = ${hdr('#C40D14')};
const vec3 R_SHADOW = ${hdr('#9A060E')};
const vec3 R_DEEP   = ${hdr('#86050D')};
const vec3 R_COOL   = ${hdr('#9E0628')};
const vec3 RS_SHADOW = ${hdr('#8F0E14')};
const vec3 RS_MID    = ${hdr('#B31219')};
const vec3 RS_LIGHT  = ${hdr('#D4181E')};
// what the light finds: albedo of a lit white and a lit red petal
const vec3 W_ALB    = ${hdr('#F4F6F9')};
const vec3 R_ALB    = ${hdr('#F01A1A')};
// light through a red petal: deep scarlet, with a little gold so it clips toward ivory
// (green and blue stay tiny: the tone curve's toe lifts any of it into orange)
const vec3 R_TRANS  = vec3(1.0, 0.016, 0.012);
const vec3 R_HOT    = vec3(0.22, 0.008, 0.005);
// the hottest spots (curled tips, anthers): a spark of vermilion laid over the scarlet
const vec3 R_CORE   = vec3(0.85, 0.034, 0.016);
// A red petal's green and blue may rise no further than this in the shaft. The print's tone
// curve works a channel at a time and its toe is steep: scarlet at six paper whites carries
// green 0.15, which prints as (1.00, 0.70, 0.66), salmon. Held under these it prints as
// (1.00, 0.16, 0.12) at its hottest plane, and the red channel alone goes on into the bloom.
const vec2 R_GB_CEIL = vec2(0.028, 0.021);
// what a red petal sinks to in the shade: blood-oxblood velvet
const vec3 OXBLOOD  = vec3(0.30, 0.018, 0.032);
// the ember: a head on the crest of the bloom is its own light. Deep scarlet, and it must stay
// one: green and blue this low print as (1.00, .09, .13) at 2.2x; any more of them goes salmon.
const vec3 EMBER    = vec3(1.0, 0.008, 0.010);
// what the red leaves behind when it drains: corpse-ivory, the colour of the hands under it
const vec3 I_PEAK   = ${hdr('#FBF9F4')};
const vec3 I_LIGHT  = ${hdr('#F0EEE8')};
const vec3 I_MID    = ${hdr('#DAD8D3')};
const vec3 I_SHADOW = ${hdr('#B4B4B6')};
const vec3 I_DEEP   = ${hdr('#9B9CA1')};

vec3 hueShift(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}

void main() {
  float part = vMeta.x;
  float ao = vMeta.y;
  float radial = vMeta.z;
  float across = vMeta.w;
  bool isStem   = part < 0.5;
  bool isPetal  = part > 0.5 && part < 1.5;
  bool isStamen = part > 1.5;
  bool isAnther = part > 2.5;
  float seed = vInst.x;
  float age = vInst.w;
  // overripe: the same decay a spent head has, and the red spreads through its neighbours
  float decay = max(smoothstep(0.55, 1.0, age), vFx.x * 0.62);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 Np = normalize(vN);
  if (dot(Np, V) < 0.0) Np = -Np;
  vec3 Nd = normalize(vDome);
  // paint the clump: the flower's own surface only nudges the clump's dome
  vec3 Ns = normalize(mix(Np, Nd, 0.7));
  float dist = length(cameraPosition - vWorldPos);
  float farAA = smoothstep(8.0, 18.0, dist);

  // Slightly larger beam shadow bias at distance lifts shadow sampling above swaying 1-texel
  // neighbor petals, and the lookup is the soft one: a flower in its neighbour's shade dims by
  // degrees as they sway instead of flipping between blazing and oxblood petal by petal.
  CaveLight cl = caveLightS(vWorldPos, Ns, mix(0.05, 0.12, farAA), 3.0);

  // ---------------- brush field, laid in world xz so neighbours share strokes
  vec2 pS = vWorldPos.xz + vec2(0.0, vWorldPos.y * 0.6);
  if (uLilyStep.x > 0.5) {
    // Subtle cel brushstroke redraw on each stepped beat
    float k = vStepTick;
    pS += vec2(fract(sin(k * 12.71) * 43758.5) - 0.5, fract(sin(k * 29.13) * 19134.7) - 0.5) * 0.028;
  }
  vec3 nP = vWorldPos;
#if LOD == 0
  vec4 sA = strokeLayer(pS, vec2(0.16, 0.55), 1.32, 0.6, 21.0, 0.0);
  vec4 sB = strokeLayer(pS + vec2(0.0, 0.31), vec2(0.07, 0.22), 2.05, 0.9, 34.0, 0.0);
  float gesture   = fbm(vec3(nP.x * 0.45, nP.y * 0.5, nP.z * 0.45) + 3.7) - 0.5;
  float lostFound = smoothstep(0.36, 0.64, fbm(vec3(nP.x * 0.70, nP.y * 0.9, nP.z * 0.70) + 27.0));
#else
  vec4 sA = vec4(vnoise(vec3(pS * vec2(4.0, 1.4), 21.0)) - 0.5, 1.0, 0.0, 0.5);
  vec4 sB = vec4(0.0);
  float gesture   = vnoise(vec3(nP.x * 0.45, nP.y * 0.5, nP.z * 0.45) + 3.7) * 0.7 - 0.35;
  float lostFound = smoothstep(0.36, 0.64, vnoise(vec3(nP.x * 0.70, nP.y * 0.9, nP.z * 0.70) + 27.0) * 0.8 + 0.1);
#endif
  float strokeOff = sA.x * 0.80 + sB.x * 0.55;

  // ---------------- the shape of one stroke: fold, heart, curl
  // the light that decides which half of a fold is lit
  vec3 Ldom = normalize(cl.wellDir * (cl.well + 1e-4) + uBeamDir * cl.beam * 1.5 + cl.radialDir * cl.radial);
  float shapeOff = 0.0;
  float tip = 0.0;
  float foldDark = 0.0;
  if (isPetal) {
    float ll = length(vLat);
    float side = across >= 0.0 ? 1.0 : -1.0;
    float facing = ll > 1e-4 ? side * dot(vLat / ll, Ldom) : 0.0;
    float foldW = 0.015 + 0.09 * farAA;
    foldDark = 1.0 - smoothstep(-foldW, foldW, facing);
    shapeOff -= foldDark * 0.15;
    float h = fract(seed * 31.7 + across * 0.0 + vRank * 7.0);
    float fwR = max(fwidth(radial) * 1.25, 0.03);
    shapeOff -= (1.0 - smoothstep(0.2 + 0.06 * h - fwR, 0.2 + 0.06 * h + fwR, radial)) * 0.1;
    tip = smoothstep(0.84 + 0.05 * (h - 0.5) - fwR, 0.84 + 0.05 * (h - 0.5) + fwR, radial);
    shapeOff += tip * 0.14;
  } else if (isStem) {
    shapeOff -= mix(0.30, 0.04, vHeight);
  } else {
    // stamens ride with the petals' upper plane, anthers a step under
    shapeOff += isAnther ? -0.06 : 0.04;
  }
  shapeOff += (seed - 0.5) * 0.05 - decay * 0.08;

  // ---------------- well light: v1's painted planes, levelled by the well
  float wl = dot(Ns, cl.wellDir);
  float sW = (wl * 0.5 + 0.5) * mix(0.6, 1.0, ao) + Ns.y * 0.08 + shapeOff;
  // painted pillar shadows across the field from the bright clearing's key light
  float brightK = 1.0 - smoothstep(0.0, 0.45, uCavernDark);
  if (brightK > 0.001) {
    vec2 lift = normalize(KEY_L.xz) * vWorldPos.y / max(KEY_L.y, 0.2) * 0.35;
    vec3 cf = casterField(vWorldPos.xz + lift);
    sW = mix(sW, sW * 0.5, cf.x * brightK) - cf.y * 0.2 * brightK;
  }
  float eT, eH, eP;
  float tTerm = paintStep(sW, 0.48, 0.05, strokeOff,        lostFound, gesture, eT);
  float tHalf = paintStep(sW, 0.68, 0.05, strokeOff * 0.85, lostFound, gesture, eH);
  float tPeak = paintStep(sW, 0.88, 0.04, strokeOff * 0.65, lostFound, gesture, eP);

  // Red as the field was planted (its rank), or as the tide stains it: from the tips in, the
  // heart of the flower last, each one taking about 0.6 s to flush.
  float redI = crimsonOf(vRank - vFx.x * 0.16);
  float red = smoothstep(-0.06, 0.06, redI * 1.6 - (1.0 - radial) * 0.6 - 0.3);
  float thS = mix(0.70, 0.10, radial);
  red = max(red, smoothstep(thS - 0.10, thS + 0.14, vRv.x));
  // In the light it bleeds: the red drains out of the head from the tips in and leaves
  // corpse-ivory, while the stem flushes arterial from the top down.
  float ivory = 0.0;
  if (vRv.y > 0.001) {
    if (isStem) {
      float thF = (1.0 - vHeight) * 0.72 + 0.12;
      red = max(red, smoothstep(thF - 0.10, thF + 0.10, vRv.y));
    } else {
      float thD = mix(0.82, 0.12, radial);
      ivory = smoothstep(thD - 0.10, thD + 0.12, vRv.y);
      red *= 1.0 - ivory;
    }
  }
  float hueK = clamp(uHue, 0.0, 1.6);

  vec3 pw, pr;
  if (isStem) {
    pw = mix(mix(WS_SHADOW, WS_MID, tTerm), WS_LIGHT, tHalf * 0.85);
    pr = mix(mix(RS_SHADOW, RS_MID, tTerm), RS_LIGHT, tHalf * 0.85);
  } else {
    float fold = clamp((1.0 - ao) * 0.5 + foldDark * 0.25, 0.0, 1.0);
    pw = mix(mix(W_SHADOW, W_MID, 0.4), W_DEEP, fold);
    pw = mix(pw, W_MID, tTerm * 0.6);
    pw = mix(pw, W_LIGHT, tTerm * 0.55 + tHalf * 0.45);
    pw = mix(pw, W_PEAK, tPeak * 0.85);
    pr = mix(mix(R_SHADOW, R_MID, 0.5), R_DEEP, fold * 0.8);
    pr = mix(pr, R_LIGHT, tTerm);
    pr = mix(pr, mix(R_LIGHT, R_PEAK, 0.45), tHalf * 0.6);
    pr = mix(pr, R_PEAK, tPeak * 0.8);
    float tCool = (1.0 - tTerm) * smoothstep(0.30, 0.46, sW);
    pw = mix(pw, W_COOL, tCool * 0.4 * hueK);
    pr = mix(pr, R_COOL, tCool * 0.4 * hueK);
    pr = hueShift(pr, vInst.y * 0.035);
    // on bare paper, under the bleach's exposure, the lit planes of a red petal would clip
    // toward orange: as pigment it keeps less green
    pr.g *= 1.0 - 0.5 * uVoid * (1.0 - vRv.z);
    // spent blooms go greyer (white) or deeper ruby (red)
    pw = mix(pw, W_OLD * 0.8, decay * 0.55);
    pr = mix(pr, R_DEEP * 0.7, decay * 0.55);
    if (ivory > 0.001) {
      vec3 pi = mix(mix(I_SHADOW, I_MID, 0.4), I_DEEP, fold);
      pi = mix(pi, I_MID, tTerm * 0.6);
      pi = mix(pi, I_LIGHT, tTerm * 0.55 + tHalf * 0.45);
      pi = mix(pi, I_PEAK, tPeak * 0.85);
      pw = mix(pw, pi, ivory);
    }
  }

  // Red in Shadow: in the shade a red flower sinks to oxblood, or keeps glowing from within
  // (in the void there is no shade to sink into: bare paper on every side, and red is pigment.
  // A corpse orchid is the exception: it has dried dark.)
  float shade = clamp(1.0 - cl.well, 0.0, 1.0) * (1.0 - 0.8 * uVoid * (1.0 - vRv.z));
  float redS = clamp(uRedInShadow, 0.0, 1.0);
  // whites in the shade go to cold ash, not ice (what has drained to ivory keeps its warmth)
  pw = mix(pw, vec3(dot(pw, vec3(0.299, 0.587, 0.114))) * vec3(0.93, 0.97, 1.03), shade * 0.55 * (1.0 - ivory));
  vec3 prShade = mix(pr, OXBLOOD * (0.6 + 0.4 * tTerm + 0.3 * tHalf), shade * (1.0 - redS));
  vec3 col = mix(pw, prShade, red) * WELL_COL * cl.well;
  float near = mix(1.0, 0.45, smoothstep(6.0, 24.0, dist));
  float pop = smoothstep(0.15, 1.0, redS) * shade * 0.72 * near;
  // While the flowers burn (the reveal) that glow is banked right down to a coal in the body
  // of each petal: a field lit evenly from within is a red carpet, and embers are points.
  pop *= mix(1.0, 0.16, uEmber);
  // glowing from within: a deep scarlet (green and blue held down, or the toe turns it orange)
  col += pr * vec3(1.0, 0.45, 0.5) * pop * red;

  // ---------------- the shaft
  vec3 albW = W_ALB * (isAnther ? vec3(0.86, 0.89, 0.95) : vec3(1.0)) * (1.0 - decay * 0.4);
  vec3 albR = R_ALB * (isAnther ? vec3(1.0, 2.6, 2.0) : vec3(1.0)) * (1.0 - decay * 0.45);
  if (cl.beam > 1e-3) {
    float sB = cl.beamNdL * 0.5 + 0.5 + shapeOff;
    float eB1, eB2;
    // Soften high-contrast shaft value transitions at distance so swaying sub-pixel petals
    // inside the bright pool do not sparkle or shimmer across hard 1-pixel cliffs.
    float bandB = mix(0.05, 0.16, farAA);
    float tB1 = paintStep(sB, 0.53, bandB, strokeOff,       lostFound, gesture, eB1);
    float tB2 = paintStep(sB, 0.74, bandB, strokeOff * 0.8, lostFound, gesture, eB2);
    // three planes: the side away from the shaft, a half plane that stays a readable colour,
    // and the full plane that blazes and clips. At distance, ease the extreme 14x jump slightly.
    float front = mix(tB1 * 0.07 + tB2 * 0.93, tB1 * 0.22 + tB2 * 0.78, farAA * 0.7);
    // light through the thin parts: the stamens and the curled tips glow like stained glass
    // when you look into the shaft; the body of a petal only lets a little through
    float back = smoothstep(0.05, 0.75, dot(-V, uBeamDir));
    float thin = isStamen ? mix(1.0, 0.55, farAA) : (isPetal ? 0.85 * smoothstep(0.55, 0.72, radial) : 0.0);
    float trans = (thin * (0.15 + 0.85 * back * back) + (isPetal ? 0.05 : 0.02)) * (1.0 - front);
    vec3 litW = albW * (front + trans * 0.75);
    float hot = (isStamen ? mix(0.6, 0.25, farAA) : tip) * (front + trans) * (1.0 - decay);
    vec3 litR = albR * front + R_TRANS * trans * 1.15 + R_HOT * (front + trans * 0.6) * (1.0 - decay);
    vec3 beamL = BEAM_COL * cl.beam;
    // White in the shaft is paper long before six paper whites: past that it only feeds the
    // bloom, and a head that feeds it everything is a white smudge with no petals in it.
    vec3 shaftW = litW * beamL;
    shaftW /= 1.0 + max(shaftW.r, max(shaftW.g, shaftW.b)) / 5.0;
    // Red in the shaft stays red: its planes settle a little over paper white (so the body of
    // a petal prints as scarlet, not as a neon tube in its own halation) and its green and
    // blue stop under R_GB_CEIL. Only the tips and the anthers go past that, as sparks.
    vec3 shaftR = litR * beamL;
    shaftR.r /= 1.0 + shaftR.r / 1.9;
    shaftR.gb /= 1.0 + shaftR.gb / R_GB_CEIL;
    shaftR += R_CORE * (hot * min(cl.beam / 4.0, 1.0));
    vec3 shaftCol = mix(shaftW, shaftR, red);
    // Gentle soft-knee on distant sub-pixel shaft spikes so linear-HDR MSAA resolves smoothly
    float smax = max(shaftCol.r, max(shaftCol.g, shaftCol.b));
    shaftCol *= 1.0 / (1.0 + smax * 0.14 * farAA);
    col += shaftCol;
  }

  // ---------------- the pool's glow, with the pillars' radial shadows in it
  if (cl.radial > 1e-4) {
    float sR = cl.radialNdL * 0.5 + 0.5 + shapeOff;
    float eR;
    float tR = paintStep(sR, 0.46, 0.06, strokeOff, lostFound, gesture, eR);
    // only the side facing the pool: the far side of a clump stays lost
    col += mix(albW, albR, red) * RADIAL_COL * cl.radial * mix(0.04, 1.0, tR);
  }

  // coloured light rising off the flowers around
  col += mix(albW, albR * 0.8, red) * cl.bounce * clamp(0.55 - 0.45 * Ns.y, 0.0, 1.0) * 0.3;

  // In the dark the flowers burn. The crest of the bloom is its own light: hottest on the
  // stamens and the curled tips, a low coal in the body of a petal, and out the moment it falls.
  if (uEmber > 0.001 && !isStem) {
    // the crest is the fire itself: 2.2x on the stamens and the curled tips, 0.5x in the body of a petal
    float flare = vFx.y * (isStamen ? 2.2 : mix(0.5, 2.2, tip));
    // and every stained head smoulders at its own heat: a low coal in the petals, the filaments
    // alight, the anthers points of fire. That spread of values is what makes a field of embers
    // and not a red carpet.
    float coal = (0.10 + 0.34 * fract(seed * 5.71 + vRank * 3.3)) * (1.0 - vRv.w)
               * (isAnther ? 2.2 : (isStamen ? 0.75 : mix(0.10, 1.3, tip)));
    col += EMBER * (max(flare, coal) * uEmber * red);
  }
  // a corpse orchid: what is left of the red, gone dark and dry
  col *= mix(1.0, 0.34, vRv.z);
  // per-flower variation, kept small so the field stays one mass
  col *= 1.0 + (fract(seed * 7.13) - 0.5) * 0.06;
  // texture only at the transitions, like the steel
  float edgeZone = clamp(eT + eH * 0.7 + eP * 0.5, 0.0, 1.0);
  col *= 1.0 + (sA.x * 0.08 + sB.x * 0.05) * edgeZone * uBristle + gesture * 0.06;

  fragColor = vec4(max(col, 0.0), 0.0);
}
`;
}

/** Painted lily material for an InstancedMesh built from lilyGeometryV2. */
export function createLilyMaterialV2(u: V2Uniforms, lod: LilyLodV2): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: fragmentSource(lod),
    uniforms: { ...u },
    side: THREE.DoubleSide,
  });
  mat.name = `lily-v2-${lod}`;
  return mat;
}

const EMPTY_FRAG = /* glsl */ `
precision mediump float;
out vec4 fragColor;
void main() { fragColor = vec4(0.0); }
`;

/** Depth-only twin for the pre-pass: same vertex shader, so wind, droop and depth match exactly. */
export function createLilyDepthMaterialV2(u: V2Uniforms): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: EMPTY_FRAG,
    uniforms: { ...u },
    side: THREE.DoubleSide,
    colorWrite: false,
  });
  mat.name = 'lily-v2-depth';
  return mat;
}

/** The flowers in the beam shadow map: filaments at their true width (at least a texel), not a pixel. */
export function createLilyShadowMaterialV2(u: V2Uniforms): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: '#define SHADOW_PASS\n' + VERT,
    fragmentShader: EMPTY_FRAG,
    uniforms: { ...u },
    ...SHADOW_MATERIAL_OPTIONS,
  });
  mat.name = 'lily-v2-shadow';
  return mat;
}
