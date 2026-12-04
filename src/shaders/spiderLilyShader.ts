/**
 * Spider lilies in the same painted world as the steel: the v7 paintStep planes and stroke
 * field, pillar shadows laid across the field as painted shapes, and layered underground wind.
 * Two palettes share one set of value planes: a luminous white that falls into ice-blue and
 * slate shadow (petals, stamens and stems alike), and a pure stained-glass scarlet with ruby
 * folds and cherry-vermilion light coming through the edges. Which one a flower wears comes
 * from its crimson rank against the Crimson Bloom slider; a turning flower stains from the
 * tips inward.
 */
import * as THREE from 'three';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import { SURFACE_COMMON_GLSL, paint } from './common.ts';

export type LilyLod = 'hero' | 'mid' | 'clump';

export const WIND_GLSL = /* glsl */ `
// Horizontal wind displacement field (metres per metre of lever) at world xz.
// Three superimposed travelling waves: slow gust fronts, a medium ripple, fine flutter.
vec2 windField(vec2 xz, float t, float phase, float flutterW) {
  vec2 gDir = normalize(vec2(-0.86, -0.32));           // gusts roll in from the open clearing
  float gx = dot(xz, gDir);
  float front = sin(gx * 0.11 - t * 0.55) * 0.5 + 0.5;
  float gustN = vnoise(vec3(xz * 0.045 - gDir * t * 0.09, t * 0.03));
  float gust = pow(front, 2.2) * (0.45 + 0.8 * gustN);
  vec2 rDir = normalize(vec2(0.35, -0.94));
  float rip = sin(dot(xz, rDir) * 0.85 - t * 1.7 + phase * 1.3)
            + 0.6 * sin(dot(xz, vec2(-0.7, 0.71)) * 1.4 - t * 2.3 + phase * 2.1);
  vec2 w = gDir * (0.10 + 0.28 * gust) + vec2(-gDir.y, gDir.x) * rip * 0.035;
  // fine tip flutter, per instance phase, mostly in the petals and stamens
  float fl = sin(t * 6.3 + phase * TAU + xz.x * 2.0) * 0.6 + sin(t * 9.7 + phase * 17.0) * 0.4;
  w += vec2(fl, cos(t * 7.1 + phase * 11.0)) * 0.06 * flutterW;
  return w;
}
`;

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in vec2 aFil;
in vec4 aPivot;
in float aAO;
in float aPart;
in float aWind;
in float aRadial;
in mat4 instanceMatrix;
in vec4 aInst;
in float aRank;

uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uTime;
uniform float uWind;
uniform vec2 uResolution;
uniform vec3 cameraPosition;

out vec3 vWorldPos;
out vec3 vWorldNorm;
out float vAO;
out float vPart;
out float vRadial;
out float vHeight;
out float vCloud;
out vec4 vInst;
out float vRank;

${'' /* noise only needed for gusts */}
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

// The depth pre-pass and the colour pass must land on exactly the same depth.
invariant gl_Position;

vec3 rotAxis(vec3 v, vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

void main() {
  mat4 im = modelMatrix * instanceMatrix;
  vec3 p = position;
  vec3 nrm = normal;
  float age = aInst.w;

  // Every head holds itself a little differently: a nod about the crown in its own
  // direction and a spin about the scape. Hashed per scape, so clumps don't nod in step.
  if (aPivot.w > 0.0) {
    float h1 = fract(aInst.x * 13.17 + aPivot.x * 7.31 + aPivot.z * 11.13);
    float h2 = fract(aInst.x * 29.31 + aPivot.z * 5.17 + aPivot.x * 3.7);
    float nod = (0.06 + 0.34 * h1 * h1) * aPivot.w;
    float spin = (h2 - 0.5) * 1.6 * aPivot.w;
    float axA = aInst.z * TAU + h2 * 3.0;
    vec3 axis = vec3(cos(axA), 0.0, sin(axA));
    p = aPivot.xyz + rotAxis(rotAxis(p - aPivot.xyz, vec3(0.0, 1.0, 0.0), spin), axis, nod);
    nrm = rotAxis(rotAxis(nrm, vec3(0.0, 1.0, 0.0), spin), axis, nod);
  }

  // Over-matured blooms droop: the head sinks and nods outward, more toward the tips.
  float droop = smoothstep(0.55, 1.0, age);
  float hN = clamp(p.y / 0.7, 0.0, 1.0);
  p.y -= droop * aWind * aWind * 0.07;
  p.xz *= 1.0 + droop * aRadial * 0.10;
  p.y -= droop * aRadial * aRadial * 0.05;

  vec4 rootW = im * vec4(0.0, 0.0, 0.0, 1.0);
  vec4 wp = im * vec4(p, 1.0);
  float lever = max(wp.y - rootW.y, 0.0);

  // Bend from the root: the stalk leans with the square of height above the root, so the
  // head travels with the stalk instead of shearing off; flutter only rides on aWind^2.
  float flutter = aWind * aWind;
  vec2 w = windField(rootW.xz, uTime, aInst.z, flutter / max(lever + 0.15, 0.15)) * uWind;
  float bend = lever * lever * 1.15;
  vec2 disp = w * bend;
  disp += w * flutter * 0.04 * uWind;
  wp.xz += disp;
  // keep length: lower slightly as it leans
  wp.y -= dot(disp, disp) / max(2.0 * max(lever, 0.05), 0.05) * 0.6;

  // Filaments (scapes, pedicels, stamens) are a centre line here: open them into a ribbon
  // that faces the camera, at least about half a pixel wide, with a round tube normal.
  vec3 Nw = normalize(mat3(im) * nrm);
  if (aFil.x > 0.0) {
    vec3 T = Nw;
    vec3 toCam = cameraPosition - wp.xyz;
    float dist = length(toCam);
    vec3 Vv = toCam / max(dist, 1e-4);
    vec3 sd = cross(T, Vv);
    float sl = length(sd);
    sd = sl > 1e-4 ? sd / sl : normalize(cross(T, vec3(0.31, 0.9, 0.3)));
    float px = 2.0 * dist / (projectionMatrix[1][1] * max(uResolution.y, 1.0));
    float hw = max(aFil.x * length(im[0].xyz), px * 0.42);
    wp.xyz += sd * hw * aFil.y;
    vec3 face = cross(sd, T);
    if (dot(face, Vv) < 0.0) face = -face;
    Nw = normalize(face + sd * aFil.y * 0.9);
  }

  vWorldPos = wp.xyz;
  // Slow clouds of shade drifting over the field. They change over tens of metres, so one
  // sample at the plant's root serves the whole flower.
  vec3 cp = vec3(rootW.xz * 0.07, 5.0 + uTime * 0.01);
  vCloud = vnoise(cp) * 0.62 + vnoise(cp * 2.04 + vec3(13.7, 7.1, 19.3)) * 0.31 + 0.035;
  // Instances are placed with a uniform scale, so the instance matrix turns normals correctly.
  vWorldNorm = Nw;
  // lean the normal with the bend so the shading follows the sway
  vWorldNorm = normalize(vWorldNorm + vec3(w.x, 0.0, w.y) * lever * 0.6 * aRadial);
  vAO = aAO;
  vPart = aPart;
  vRadial = aRadial;
  vHeight = hN;
  vInst = aInst;
  vRank = aRank;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

function fragmentSource(lod: LilyLod): string {
  const lodId = lod === 'hero' ? 0 : lod === 'mid' ? 1 : 2;
  return /* glsl */ `
precision highp float;
#define LOD ${lodId}
#define FAST_HAZE
in vec3 vWorldPos;
in vec3 vWorldNorm;
in float vAO;
in float vPart;
in float vRadial;
in float vHeight;
in float vCloud;
in vec4 vInst;
in float vRank;

out vec4 fragColor;
uniform vec3 cameraPosition;

${SURFACE_COMMON_GLSL}

// Palettes, authored as display colours and inverted through the tone curve.
// White field: luminous white falling into ice-blue and slate-periwinkle shadow.
const vec3 W_PEAK   = ${paint('#FAFBFD')};
const vec3 W_LIGHT  = ${paint('#EBF1F8')};
const vec3 W_MID    = ${paint('#C6D6E8')};
const vec3 W_SHADOW = ${paint('#96AEC9')};
const vec3 W_DEEP   = ${paint('#7F98B8')};
const vec3 W_COOL   = ${paint('#9CA8D2')};
const vec3 W_GLOW   = ${paint('#FFFFFF')};
const vec3 W_OLD    = ${paint('#A9B8CB')};
const vec3 W_ANTHER = ${paint('#93A9C6')};
const vec3 WS_SHADOW = ${paint('#9AAFC8')};
const vec3 WS_MID    = ${paint('#C2D1E2')};
const vec3 WS_LIGHT  = ${paint('#E4ECF5')};
// Scarlet: ruby folds that stay red, blazing scarlet ribbons, cherry-vermilion light.
const vec3 R_PEAK   = ${paint('#FF3E30')};
const vec3 R_LIGHT  = ${paint('#E81418')};
const vec3 R_MID    = ${paint('#C40D14')};
const vec3 R_SHADOW = ${paint('#9A060E')};
const vec3 R_DEEP   = ${paint('#86050D')};
const vec3 R_COOL   = ${paint('#9E0628')};
const vec3 R_GLOW   = ${paint('#FF4634')};
const vec3 R_ANTHER = ${paint('#FF6E58')};
const vec3 RS_SHADOW = ${paint('#8F0E14')};
const vec3 RS_MID    = ${paint('#B31219')};
const vec3 RS_LIGHT  = ${paint('#D4181E')};
const vec3 HAZE_LOW  = ${paint('#DCE5EF')};
// the god-ray pool: ivory on the white flowers, sunlit vermilion on the red
const vec3 POOL_W    = ${paint('#FFFCF4')};
const vec3 POOL_R    = ${paint('#FF5A3C')};

vec3 hueShift(vec3 c, float a) {
  // rotation about the grey axis
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}

void main() {
  vec3 N = normalize(vWorldNorm);
  vec3 V = normalize(cameraPosition - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;           // thin double-sided parts face the viewer
  vec3 L = KEY_L;
  float ndl = dot(N, L);
  float dist = length(cameraPosition - vWorldPos);

  bool isStem   = vPart < 0.5;
  bool isPetal  = vPart > 0.5 && vPart < 1.5;
  bool isStamen = vPart > 1.5;
  float seed = vInst.x;
  float age  = vInst.w;

  // ---------------- Brush field on the carpet ----------------
  // Strokes are laid in world xz like the floor's, so neighbouring flowers share one
  // stroke and the carpet reads as painted masses, not per-petal texture.
  vec2 pS = vWorldPos.xz + vec2(0.0, vWorldPos.y * 0.6);
  vec3 nP = vWorldPos;
#if LOD == 0
  vec4 sA = strokeLayer(pS, vec2(0.16, 0.55), 1.32, 0.6, 21.0, 0.0);
  // Full brushwork only on the flowers at Kaneki's feet. The second, finer stroke layer and
  // the four-octave drift are smaller than a pixel on the flowers further out.
  vec4 sB = strokeLayer(pS + vec2(0.0, 0.31), vec2(0.07, 0.22), 2.05, 0.9, 34.0, 0.0);
  float gesture   = fbm(vec3(nP.x * 0.45, nP.y * 0.5, nP.z * 0.45) + 3.7) - 0.5;
  float lostFound = smoothstep(0.36, 0.64, fbm(vec3(nP.x * 0.70, nP.y * 0.9, nP.z * 0.70) + 27.0));
#else
  // Past Kaneki's feet a stroke cell is bigger than the whole flower, so all it does is
  // nudge the value planes per flower: one noise lookup does the same.
  vec4 sA = vec4(vnoise(vec3(pS * vec2(4.0, 1.4), 21.0)) - 0.5, 1.0, 0.0, 0.5);
  vec4 sB = vec4(0.0);
  float gesture   = vnoise(vec3(nP.x * 0.45, nP.y * 0.5, nP.z * 0.45) + 3.7) * 0.7 - 0.35;
  float lostFound = smoothstep(0.36, 0.64, vnoise(vec3(nP.x * 0.70, nP.y * 0.9, nP.z * 0.70) + 27.0) * 0.8 + 0.1);
#endif
  float strokeOff = sA.x * 0.80 + sB.x * 0.55;

  // ---------------- Light: pillar shadows as painted planes across the field ----------------
  // Cast shadows lie on the carpet heads, shifted along the light by height.
  vec2 lift = normalize(L.xz) * vWorldPos.y / max(L.y, 0.2) * 0.35;
  vec3 cf = casterField(vWorldPos.xz + lift);
  float shade = cf.x;
  // big soft clouds of shade from the canopy of haze, so the field has larger rhythm
  float cloud = smoothstep(0.42, 0.62, vCloud);
  float signal = (ndl * 0.5 + 0.5) * mix(0.45, 1.0, vAO) + N.y * 0.10;
  signal = mix(signal, signal * 0.45, shade);
  signal -= cloud * 0.16;
  signal -= cf.y * 0.25;
  // stems live under the heads
  if (isStem) signal *= mix(0.55, 0.9, vHeight);
  signal += (seed - 0.5) * 0.06;

  float eT, eH, eP;
  float tTerm = paintStep(signal, 0.48, 0.05, strokeOff,        lostFound, gesture, eT);
  float tHalf = paintStep(signal, 0.68, 0.05, strokeOff * 0.85, lostFound, gesture, eH);
  float tPeak = paintStep(signal, 0.88, 0.04, strokeOff * 0.65, lostFound, gesture, eP);

  // ---------------- Back-lit transmission through thin tips ----------------
  float back = pow(clamp(dot(-V, L) * 0.5 + 0.5, 0.0, 1.0), 3.0);    // looking toward the light
  float sideTrans = pow(clamp(1.0 - abs(dot(N, V)), 0.0, 1.0), 1.5);
  float thin = isStamen ? 1.0 : (isPetal ? smoothstep(0.5, 1.0, vRadial) : 0.0);
  float transRaw = thin * (back * 0.85 + sideTrans * 0.35 + max(-ndl, 0.0) * 0.25) * (1.0 - shade * 0.75);
  float eG;
  float tGlow = paintStep(transRaw, 0.40, 0.07, strokeOff * 0.7, lostFound, 0.0, eG);

  // How red this flower is, and how far the stain has reached on this part of it: a turning
  // flower reddens from the petal and stamen tips in toward the heart, then down the stem.
  // The front is kept sharp so a turning flower is two-toned (scarlet tips, white heart),
  // never a pink blend of the two.
  float redI = crimsonOf(vRank);
  float red = smoothstep(-0.06, 0.06, redI * 1.6 - (1.0 - vRadial) * 0.6 - 0.3);

  vec3 col;
  float hueK = clamp(uHue, 0.0, 1.6);
  float decay = smoothstep(0.55, 1.0, age) * (0.55 + 0.45 * vRadial);
  if (isStem) {
    vec3 sw = mix(WS_SHADOW, WS_MID, tTerm);
    sw = mix(sw, WS_LIGHT, tHalf * 0.85);
    vec3 sr = mix(RS_SHADOW, RS_MID, tTerm);
    sr = mix(sr, RS_LIGHT, tHalf * 0.85);
    col = mix(sw, sr, red);
  } else {
    // shadow -> mid -> light -> peak; the core shadow leans cool at the terminator.
    // Both palettes keep most of the flower in its main colour, as in the reference: the
    // shadow side is a lighter mix, the darkest note only in the folds and the heart.
    float fold = clamp((1.0 - vAO) * 0.6 + shade * 0.25, 0.0, 1.0);
    vec3 cw = mix(mix(W_SHADOW, W_MID, 0.4), W_DEEP, fold);
    cw = mix(cw, W_MID, tTerm * 0.6);
    cw = mix(cw, W_LIGHT, tTerm * 0.55 + tHalf * 0.45);
    cw = mix(cw, W_PEAK, tPeak * 0.85);
    // stained glass: the shade side is a lit ruby, the light side blazing scarlet
    vec3 cr = mix(mix(R_SHADOW, R_MID, 0.5), R_DEEP, fold * 0.8);
    cr = mix(cr, R_LIGHT, tTerm);
    cr = mix(cr, mix(R_LIGHT, R_PEAK, 0.45), tHalf * 0.6);
    cr = mix(cr, R_PEAK, tPeak * 0.8);
    // light pouring through the thin ribbons from the white behind
    cr = mix(cr, R_LIGHT, smoothstep(0.55, 1.0, vRadial) * 0.3 * (1.0 - tTerm));
    col = mix(cw, cr, red);
    float tCool = (1.0 - tTerm) * smoothstep(0.30, 0.46, signal);
    col = mix(col, mix(W_COOL, R_COOL, red), tCool * 0.40 * hueK);
    // the heart of the flower sits a little deeper
    col = mix(col, mix(W_MID, R_SHADOW, red), (1.0 - vRadial) * 0.35 * float(isPetal) * (1.0 - tHalf * 0.5));

    // per-instance variation: subtle, so the field stays one mass
    float hv = vInst.y;
    col = hueShift(col, hv * 0.035 * red);
    col *= 1.0 + (fract(seed * 7.13) - 0.5) * 0.06;

    // spent blooms go a little greyer (white) or deeper ruby (red) from the tips, never brown
    col = mix(col, mix(W_OLD, R_SHADOW, red), decay * 0.45);

    // light coming through thin edges: white goes whiter, red goes cherry-vermilion
    col = mix(col, mix(W_GLOW, R_GLOW, red), tGlow * mix(0.75, 0.40, decay));
    // anthers: a tiny teardrop of darker slate on the white, coral on the red
    if (isStamen) col = mix(col, mix(W_ANTHER, R_ANTHER, red), smoothstep(0.93, 0.99, vRadial) * 0.75 * (1.0 - decay * 0.5));
  }

  // texture only at the transitions, like the steel
  float edgeZone = clamp(eT + eH * 0.7 + eP * 0.5 + eG * 0.5, 0.0, 1.0);
  col += (sA.x * 0.05 + sB.x * 0.03) * edgeZone * uBristle * mix(vec3(0.80, 0.88, 1.0), vec3(1.0, 0.45, 0.45), red);
  col *= 1.0 + gesture * 0.07;

  // chromatic occlusion into slate or ruby, never grey or brown
  col = mix(mix(W_DEEP * 0.85, R_DEEP * 0.9, red), col, mix(1.0, vAO, 0.5));

  // ---------------- Distance: saturation and contrast first, then value ----------------
  float farK = smoothstep(7.0, 30.0, dist) * clamp(uFog, 0.0, 1.5);
  float l2 = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(l2), farK * mix(0.35, 0.18, red));
  col = mix(col, mix(col, W_MID, 0.5), farK * 0.30); // flatten value toward the pale mid
  // the field catches the haze: pale low haze sits over the heads
  float lowHaze = smoothstep(4.0, 26.0, dist) * 0.25 * clamp(uFog, 0.0, 2.0);
  col = mix(col, HAZE_LOW, lowHaze * 0.8);

  // ---------------- The pool of light around the stranger's feet ----------------
  // The shaft from above lands on the heads around him: they brighten toward ivory and
  // their thin tips glow through, white going whiter and red going vermilion.
  vec2 fd = vWorldPos.xz - uFigure.xy;
  float pool = exp(-dot(fd, fd) / 1.9) * uFigure.w * clamp(uGodRay, 0.0, 2.0);
  if (pool > 0.002) {
    float up = clamp(N.y * 0.5 + 0.6, 0.0, 1.0) * mix(0.55, 1.0, vAO);
    vec3 lit = mix(mix(POOL_W, POOL_R, red), col * 1.18, 0.35);
    col = mix(col, lit, clamp(pool * up * 0.55, 0.0, 0.8));
    col = mix(col, mix(W_GLOW, R_GLOW, red), pool * thin * 0.35);
  }

  fragColor = vec4(finishColor(col, vWorldPos, cameraPosition), 1.0);
}
`;
}

/** Red spider lily material for an InstancedMesh (see contract attributes in the header). */
export function createSpiderLilyMaterial(
  shared: SharedUniforms,
  opts?: { lod?: LilyLod },
): THREE.RawShaderMaterial {
  const lod = opts?.lod ?? 'hero';
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: fragmentSource(lod),
    uniforms: { ...shared },
    side: THREE.DoubleSide,
  });
  mat.name = `spider-lily-${lod}`;
  return mat;
}

/**
 * Depth-only twin of the flower material, for a pre-pass over the nearest flowers: it lays
 * down their depth first so the painted colour pass shades each pixel once instead of once
 * per overlapping petal. Same vertex shader, so wind and droop match exactly.
 */
export function createSpiderLilyDepthMaterial(shared: SharedUniforms): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
precision mediump float;
out vec4 fragColor;
void main() { fragColor = vec4(0.0); }
`,
    uniforms: { ...shared },
    side: THREE.DoubleSide,
    colorWrite: false,
  });
  mat.name = 'spider-lily-depth';
  return mat;
}
