/**
 * The dead, in ink and blood. "IT WAS AN EXORBITANT AMOUNT OF... DEATH."
 *
 * One fragment program, three kinds of surface, all writing scene-referred light like every
 * other v2 surface (commonV2.ts):
 *   pile  the real dead: the baked ragdoll pile and the hero hand (world-space meshes, each
 *         vertex carrying whose body it is in aExtra)
 *   mask  the two clan masks, Black Dober and Devil Ape (instanced)
 *   bed   the continuous bed under them
 *
 *  - Value is authored as PRINT values (display greys), in flat paintStep planes, and then
 *    scaled by how the light here compares with the "Corpse Orchid" look, so the print lands
 *    exactly where it was drawn at that look and still follows Cavern Dark.
 *  - Crevice ink: the heap is drawn once from straight above into a height map (red = top of
 *    the heap, green = that blurred wide, blue = that blurred by a texel). A fragment below the
 *    blurred canopy is in a gap between bodies, a fragment below the raw top has something lying
 *    on it: both go to solid ink, which is what separates every overlapping arm, leg, coat fold
 *    and severed limb.
 *  - Who they were (aExtra.z): Black Dobers in soot-black trench coats, Devil Apes in ash-white
 *    hoodies, and the 20th ward's own in slate street clothes. The value contrast between the
 *    two clans is the manga's.
 *  - Hands and faces: cold corpse-ivory, well above the screentone's cut-off, with the webs of
 *    the fingers and the turn of every knuckle drawn in.
 *  - Blood: soaked cloth is heavy oxblood; where it lies wet it is arterial, mirrors the
 *    void and throws back hard glints. Where red lilies grew in the delusion, blood lies in
 *    reality (crimsonLocal). Where a limb was cut the cuff is drenched and the wound is open:
 *    bone, marrow, muscle. Blood Chroma takes all of it down to monochrome ink.
 *  - Arriving (the Reality front, see corpseMoundMath.ts): the palest things first. Hands,
 *    faces and teeth come up out of the shedding blooms before the wounds, the wounds before
 *    the ash-white hoodies, and the black coats last. While the flowers still burn (uEmber)
 *    what has arrived is lit red from above by them; in the void it is cold ivory. Blood under
 *    a flower that has just shed is fresh, and draws back into the gaps as the front moves on.
 *
 * `part` (aMeta.x) means different things on a body and on a mask:
 *   pile: 0 coat / hoodie / jacket, 1 trousers / shirt, 2 boots, 3 skin, 4 hair, 5 the cut face of a limb
 *   mask: 0 Black Dober shell, 1 Devil Ape shell, 2 hollow (eye, nostril, throat), 3 buckles (dober) / teeth (ape)
 *   bed:  0 a back, 5 a channel between backs, where the blood lies
 * aMeta.y is occlusion, aMeta.z blood, aMeta.w the crest of a fold or rim. On a cut face
 * aMeta.w runs from 1 at the middle of the wound to 0 at the skin (set when the pile loads).
 */
import * as THREE from 'three';
import { REALITY_WAVE_GLSL } from '../corpseMoundMath.ts';
import { SHADOW_MATERIAL_OPTIONS } from '../lightRig.ts';
import { V2_PRESETS } from '../params.ts';
import { voidFloor, type V2Uniforms } from '../uniformsV2.ts';
import { glslFloat } from '../../shaders/common.ts';
import { SPIDER_WIND_GLSL, SURFACE_COMMON_V2_GLSL } from './commonV2.ts';

export type CorpseSurfaceKind = 'pile' | 'mask' | 'bed';

/** Ground-level light of the look the print values were drawn under. */
const REF_WELL = voidFloor(V2_PRESETS.death.params.dark);

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in vec4 aMeta;       // part, ao, blood, fold crest
#ifdef INSTANCED
in mat4 instanceMatrix;
in vec4 aInst;       // seed, unused, blood soak, unused
in vec4 aTone;       // unused, unused, unused, clan (0 Black Dober, 1 Devil Ape)
#endif
#ifdef EXTRA
in vec4 aExtra;      // per body: seed, coat tone, clan (0 Black Dober, 0.5 Devil Ape, 1 civilian), 1 if a limb was cut from it
#endif
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uLastSway;
uniform vec4 uHandWrist;   // the hero's wrist; w = 1 on the hero hand
uniform vec3 uHandAlong;   // from the wrist toward the fingers
uniform vec4 uSwayAxis;    // the last sway turns the hand about this axis through the wrist, by w radians
out vec3 vWorldPos;
out vec3 vN;
out vec3 vLocal;
out vec4 vMeta;
flat out vec4 vInst;
flat out vec4 vTone;
// the depth pre-pass and the lit pass must land on exactly the same depth
invariant gl_Position;

void main() {
  vec3 p = position;
  vec3 n = normal;
#ifdef INSTANCED
  mat4 im = modelMatrix * instanceMatrix;
  vInst = aInst;
  vTone = aTone;
#else
  mat4 im = modelMatrix;
#ifdef EXTRA
  float s = aExtra.x;
  // seed, unused, how much this one bled, a limb was cut from it
  vInst = vec4(s, 0.0, 0.12 + 0.5 * fract(s * 5.37) + (abs(aExtra.z - 0.5) < 0.25 ? 0.14 : 0.0), aExtra.w);
  // coat tone, skin tone, hair tone, clan
  vTone = vec4(aExtra.y, fract(s * 7.13), fract(s * 3.71), aExtra.z);
#else
  vInst = vec4(0.5, 0.0, 0.0, 0.0);
  vTone = vec4(0.5);
#endif
#endif
  // The Last Sway: until the first twos tick after the lids open, the hand is still where
  // the lily's head was in its last wind step. Then it is where it lies, for good. It turns
  // about the wrist; the cuff and the forearm never move.
  if (uHandWrist.w > 0.5 && uLastSway < 0.999) {
    vec3 d = p - uHandWrist.xyz;
    float a = uSwayAxis.w * smoothstep(-0.012, 0.03, dot(d, uHandAlong)) * (1.0 - uLastSway);
    vec3 k = uSwayAxis.xyz;
    float c = cos(a), sn = sin(a);
    p = uHandWrist.xyz + d * c + cross(k, d) * sn + k * (dot(k, d) * (1.0 - c));
    n = n * c + cross(k, n) * sn + k * (dot(k, n) * (1.0 - c));
  }
  vec4 wp = im * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vN = normalize(mat3(im) * n);
  vLocal = position;
  vMeta = aMeta;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const HEIGHT_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
out vec4 fragColor;
void main() { fragColor = vec4(vWorldPos.y, 0.0, 0.0, 1.0); }
`;

const EMPTY_FRAG = /* glsl */ `
precision mediump float;
out vec4 fragColor;
void main() { fragColor = vec4(0.0); }
`;

/** Blood, shared by the dead and by the pools they lie in. Display colours, like a palette. */
const BLOOD_GLSL = /* glsl */ `
const float REF_WELL = ${glslFloat(REF_WELL)};
// how much of the burning flowers' red reaches what lies under them (a pale hand prints about .6 red)
const float EMBER_SPILL = 0.30;
// soaked cloth: #2A0306 in the folds, #3A0307 body, #6B070E where the light finds it
const vec3 OX_DEEP  = vec3(0.118, 0.010, 0.020);
const vec3 OX_MID   = vec3(0.227, 0.012, 0.027);
const vec3 OX_LIGHT = vec3(0.420, 0.027, 0.055);
// wet and fresh: arterial
const vec3 ART_DEEP = vec3(0.330, 0.014, 0.030);
const vec3 ART      = vec3(0.560, 0.028, 0.050);
const vec3 SCARLET  = vec3(0.760, 0.050, 0.062);
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
// Blood Chroma: at 0 blood is only its own darkness, a flat ink
vec3 bloodChroma(vec3 c) { return mix(vec3(lum(c) * 0.82), c, clamp(uBloodChroma, 0.0, 1.0)); }
// how the light here compares with the look the print was drawn under
float lightRel(float well) { return clamp(pow(max(well, 1e-4) / REF_WELL, 0.62), 0.12, 2.6); }
// the heap seen from above: x top, y top blurred wide (the canopy), z top blurred by a texel;
// w is 0 outside the square the map covers
vec4 pileAt(sampler2D map, vec4 rect, vec2 xz) {
  vec2 uv = (xz - rect.xy) * rect.zw;
  vec2 e = min(uv, 1.0 - uv);
  return vec4(texture(map, uv).rgb, smoothstep(0.0, 0.012, min(e.x, e.y)));
}
`;

function fragmentSource(kind: CorpseSurfaceKind): string {
  const kindId = kind === 'pile' ? 0 : kind === 'mask' ? 1 : 2;
  return /* glsl */ `
precision highp float;
#define KIND ${kindId}
in vec3 vWorldPos;
in vec3 vN;
in vec3 vLocal;
in vec4 vMeta;
flat in vec4 vInst;
flat in vec4 vTone;
out vec4 fragColor;
uniform vec3 cameraPosition;
uniform sampler2D uPile;     // this surface's own height map of the heap (the hero's is finer)
uniform vec4 uPileR;
uniform float uPileSoft;     // depth below the blurred canopy at which a gap is solid ink, m

${SURFACE_COMMON_V2_GLSL}
${REALITY_WAVE_GLSL}
${BLOOD_GLSL}

void main() {
  vec2 P = vWorldPos.xz;
  if (vWorldPos.y < uMirror.x) discard;
  float part = floor(vMeta.x + 0.5);
  float ao = vMeta.y;
  float wetV = vMeta.z;
  float crest = vMeta.w;
  float seed = vInst.x;

  // Where the Reality front has not come yet there is nothing here: say so before any of the
  // brushwork is paid for (through the reveal that is most of the heap, for most of its length).
  float wavePh = 2.0;    // this point's place in the front's passing (see wavePhase)
  float waveRk = 1.0;    // how far reality has come here, 0..1
  float waveField = 0.0;
  float waveFront = 0.0;
  if (uReality < 0.999) {
    waveField = realityFieldAt(P);
    waveFront = realityFrontOf(uReality);
    wavePh = wavePhase(waveFront, waveField);
    waveRk = uReality <= 0.001 ? 0.0 : max(smoothstep(0.0, 1.0, wavePh), smoothstep(0.90, 1.0, uReality));
    // (no threshold below is under 0.02)
    if (waveRk < 0.02) discard;
  }

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vN);
  if (dot(N, V) < 0.0) N = -N;
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float pxM = length(fwidth(vWorldPos));
  float nearK = 1.0 - smoothstep(0.012, 0.05, pxM);

  // ---------------- the brush
  vec2 pS = P + vec2(vWorldPos.y * 0.7, vWorldPos.y * 0.45);
  vec4 sA = vec4(0.0, 0.0, 0.0, 0.5);
  vec4 sB = vec4(0.0);
  if (nearK > 0.01) {
    sA = strokeLayer(pS, vec2(0.045, 0.17), 0.9 + seed * 2.0, 1.2, 61.0, 0.0);
    sB = strokeLayer(pS * 1.8 + vec2(0.0, 0.31), vec2(0.05, 0.16), 2.2 + seed, 1.3, 77.0, 0.0);
  }
  float strokeOff = (sA.x * 0.8 + sB.x * 0.5) * nearK;
  float gesture = vnoise(vWorldPos * vec3(1.7, 2.3, 1.7) + 5.1) - 0.5;
  float lostFound = smoothstep(0.30, 0.62, vnoise(vWorldPos * 2.6 + 17.0));

  // ---------------- what kind of thing this is
#if KIND == 1
  bool apeMask = vTone.w > 0.5;
  bool isHollow = part > 1.5 && part < 2.5;
  bool isDetail = part > 2.5;
  bool softForm = false;
  bool isSkin = false, isHair = false, isBoot = false, isLower = false, isWet = false, isStump = false;
#else
  bool isSkin = part > 2.5 && part < 3.5;
  bool isHair = part > 3.5 && part < 4.5;
  bool isBoot = part > 1.5 && part < 2.5;
  bool isLower = part > 0.5 && part < 1.5;
  bool isWet = part > 4.5;
#if KIND == 0
  bool isStump = isWet;
#else
  bool isStump = false;
#endif
  bool softForm = !(isSkin || isHair || isBoot || isStump);
#endif

  // ---------------- the Reality front: ink bleeds in, the palest things first
  float bleed = 0.0;
  float fresh = 0.0;    // blood under a flower that has only just shed
  float crestK = 0.0;   // the crest of the bloom is passing overhead
  if (uReality < 0.999) {
    float field = waveField;
    float front = waveFront;
    float ph = wavePh;
    float rk = waveRk;
    // pale hands and snarling fangs come up out of the blooms first, the black coats last
    float early = 0.0;
#if KIND == 1
    early = apeMask ? (isDetail ? -0.35 : -0.15) : 0.10;
#elif KIND == 0
    if (isSkin) early = -0.35;
    else if (isStump) early = -0.20;
    else if (!isLower && !isHair && !isBoot) early = vTone.w < 0.25 ? 0.20 : (vTone.w < 0.75 ? -0.15 : 0.0);
#endif
    float thr = 0.03 + 0.94 * (vnoise(vec3(P * 2.7, vWorldPos.y * 2.7)) * 0.6 + (sA.x + 0.5) * 0.4 * nearK + 0.2 * (1.0 - nearK));
    thr = clamp(thr + early, 0.02, 0.97);
    if (rk < thr) discard;
    bleed = 1.0 - smoothstep(0.0, 0.16, rk - thr);
    float ending = 1.0 - smoothstep(0.93, 0.999, uReality);
    fresh = (1.0 - clamp((ph - 1.0) / 1.1, 0.0, 1.0)) * ending;
    crestK = exp(-pow((field - (front + 0.6)) / 2.6, 2.0)) * ending;
  }

  // ---------------- light. The bed is shaded as one heap; real cloth keeps most of its own form.
  const float E = 0.32;
  vec3 Nm = normalize(vec3(groundY(P - vec2(E, 0.0)) - groundY(P + vec2(E, 0.0)), 2.0 * E,
                           groundY(P - vec2(0.0, E)) - groundY(P + vec2(0.0, E))));
#if KIND == 2
  vec3 Ns = normalize(mix(N, Nm, 0.45));
#else
  vec3 Ns = normalize(mix(N, Nm, softForm ? 0.24 : 0.10));
#endif
  CaveLight cl = caveLightB(vWorldPos, Ns, 0.05);
  float rel = lightRel(cl.well);

  // ---------------- crevice ink, from the height map of the heap
  vec4 pile = pileAt(uPile, uPileR, P);
  float under = smoothstep(0.06, 0.34, pile.x - vWorldPos.y) * pile.w;
  float gap = smoothstep(uPileSoft * 0.22, uPileSoft, pile.y - vWorldPos.y) * pile.w;
  float crease = 1.0 - smoothstep(0.16, 0.46, ao);
  float inkRaw = max(max(gap, under * 0.85), crease * 0.85);
#if KIND == 0
  // the hollow of a sleeve or a trouser leg, the inside of a coat: seen from behind, it is ink
  if (!gl_FrontFacing && !isSkin && !isStump) inkRaw = max(inkRaw, 0.9);
  // an open wound is never lost in the dark of the heap
  if (isStump) inkRaw *= 0.35;
#endif
#if KIND == 1
  // teeth are the last thing to go dark
  if (isDetail && apeMask) inkRaw *= 0.4;
#endif
  float eI;
  float tInk = paintStep(inkRaw, 0.52, 0.07, strokeOff * 0.8, 1.0, 0.0, eI);
  // In the pool's mirror the undersides of things are seen, which is where the ink is. The
  // mirror holds a ghost instead: pale things stay pale.
  if (uMirror.y > 0.5) { tInk *= 0.15; under = 0.0; gap = 0.0; }

  // ---------------- value planes
  float wl = dot(Ns, cl.wellDir) * 0.5 + 0.5;
  float sig = wl * 0.60 + Ns.y * 0.24 + 0.15;
  sig *= mix(0.55, 1.0, smoothstep(0.10, 0.72, ao));
  sig -= under * 0.30 + gap * 0.25;
#if KIND == 1
  if (isDetail && apeMask) sig += 0.16;
#endif
  float e1, e2;
#if KIND == 1
  // a mask keeps its modelling in the mirror: that is what makes its reflection a face
  if (uMirror.y > 0.5) sig = max(sig, 0.58);
#else
  if (uMirror.y > 0.5) sig = max(sig, 0.72);
#endif
  float t1 = paintStep(sig, 0.50, 0.05, strokeOff, lostFound, gesture, e1);
  float t2 = paintStep(sig, 0.80, 0.05, strokeOff * 0.8, lostFound, gesture, e2);
  // dry strokes along the crests of the folds, where the light rakes them
  float dry = smoothstep(0.50, 0.86, crest * 0.75 + sA.x * 0.55 * nearK + 0.2) * t1;

  vec3 d;          // the print value (display colour)
  float bloodable = 1.0;
  float gloss = 0.0;
  float wound = 0.0;   // an open cut: wet whatever the heap says
#if KIND == 1
  if (isHollow) {
    // eye cavities, nostrils, the open throat behind the fangs: pitch
    d = vec3(0.012);
    bloodable = 0.0;
  } else if (isDetail && apeMask) {
    // fangs and teeth: stark bone, yellowed where they meet the gum
    d = mix(vec3(0.600, 0.575, 0.520), vec3(0.905, 0.890, 0.825), t1);
    d = mix(d, vec3(0.985, 0.975, 0.930), t2);
    d = mix(d, vec3(0.44, 0.37, 0.30), (1.0 - smoothstep(0.50, 0.78, ao)) * 0.55);
    bloodable = 0.3;
    gloss = 0.75;
  } else if (isDetail) {
    // strap buckles: dull steel
    d = mix(vec3(0.135, 0.140, 0.150), vec3(0.350, 0.360, 0.375), t1);
    d = mix(d, vec3(0.590, 0.600, 0.610), t2);
    bloodable = 0.3;
    gloss = 0.6;
  } else if (apeMask) {
    // Devil Ape: sculpted resin the colour of dried blood, weathered. Grime in the furrows,
    // rubbed pale along the brow and the lips.
    vec3 resin = mix(vec3(0.105, 0.020, 0.020), vec3(0.250, 0.052, 0.040), t1);
    resin = mix(resin, vec3(0.430, 0.118, 0.082), t2);
    resin *= 0.80 + 0.34 * vnoise(vLocal * 58.0 + seed * 13.0);
    resin = mix(resin, resin * 0.42, (1.0 - smoothstep(0.32, 0.72, ao)) * 0.85);
    resin += vec3(0.115, 0.050, 0.038) * smoothstep(0.72, 0.95, crest) * (0.3 + 0.7 * t1);
    // at Blood Chroma 0 it is a dark grey face with white teeth
    d = mix(vec3(lum(resin) * 0.9), resin, clamp(uBloodChroma * 1.1, 0.0, 1.0));
    bloodable = 0.6;
    gloss = 0.32;
  } else {
    // Black Dober: matte carbon-black stitched leather. Only its edges are drawn: the rims of
    // the ears, the seam down the snout, the lids, as a thin grey line.
    d = mix(vec3(0.024, 0.024, 0.028), vec3(0.058, 0.058, 0.064), t1);
    d = mix(d, vec3(0.118, 0.118, 0.126), t2);
    float rim = smoothstep(0.80, 0.97, crest);
    d = mix(d, vec3(0.300, 0.305, 0.320), rim * (0.3 + 0.7 * t1) * 0.85);
    d += vec3(0.085, 0.086, 0.092) * pow(1.0 - NdotV, 3.0) * (0.4 + 0.6 * t1);
    // the grain of the leather, only where the lens is close enough to see it
    d *= 1.0 + (vnoise(vLocal * 420.0) - 0.5) * 0.22 * (1.0 - smoothstep(0.0012, 0.004, pxM));
    // black on dark blood would be no reflection at all: in the pool its ghost is a cold grey
    if (uMirror.y > 0.5) d = mix(vec3(0.270, 0.274, 0.295), vec3(0.400, 0.405, 0.430), t2) + vec3(0.28) * rim;
    bloodable = 0.8;
    gloss = 0.16;
  }
#else
#if KIND == 0
  // who this was
  float clan = vTone.w;
  bool dober = clan < 0.25;
  bool ape = !dober && clan < 0.75;
  // this body's own shade of its clan's cloth, 0..1
  float own = clamp((vTone.x - 0.12 - clan * 0.48) / 0.20, 0.0, 1.0);
#endif
  if (isSkin) {
    // the pale dead: cold lilac-grey in the shade, corpse-ivory in the light
    float sk = vTone.y;
    d = mix(vec3(0.430, 0.435, 0.480), vec3(0.650, 0.645, 0.632), t1);
    d = mix(d, mix(vec3(0.748, 0.735, 0.705), vec3(0.725, 0.730, 0.735), sk), t2);
    // the webs of the fingers and the creases of the knuckles are drawn, not shaded: wherever
    // the surface folds in on itself, and along the edge it turns away on
    float bend = -(dot(dFdx(N), dFdx(vWorldPos)) + dot(dFdy(N), dFdy(vWorldPos))) / max(pxM * pxM, 1e-9);
    float fold = smoothstep(55.0, 150.0, bend) * (1.0 - smoothstep(0.0009, 0.0030, pxM));
    float turn = (1.0 - smoothstep(0.10, 0.27, NdotV)) * nearK;
    d = mix(d, vec3(0.255, 0.250, 0.275), max(fold * 0.85, turn * 0.80));
    d = mix(d, vec3(0.30, 0.29, 0.31), (1.0 - smoothstep(0.30, 0.58, ao)) * 0.55);
    // lividity: the blood has gone to wherever is lowest
    d = mix(d, d * vec3(0.80, 0.70, 0.78), smoothstep(0.35, -0.5, N.y) * 0.5);
    bloodable = 0.55;
    gloss = 0.12;
  } else if (isHair) {
    float pale = step(0.86, vTone.z);
    float strand = vnoise(vLocal * vec3(60.0, 14.0, 60.0) + seed * 9.0);
    vec3 dk = mix(vec3(0.040), vec3(0.105, 0.100, 0.100), t1);
    dk = mix(dk, vec3(0.20, 0.195, 0.19), t2 * step(0.5, strand));
    vec3 lt = mix(vec3(0.33, 0.34, 0.37), vec3(0.60, 0.60, 0.61), t1);
    lt = mix(lt, vec3(0.82, 0.82, 0.80), t2 * (0.5 + 0.5 * strand));
    d = mix(dk, lt, pale);
    bloodable = 0.6;
  } else if (isBoot) {
    // near-black leather
    d = mix(vec3(0.034), vec3(0.078, 0.076, 0.078), t1);
    d = mix(d, vec3(0.200, 0.196, 0.192), t2);
    bloodable = 0.5;
    gloss = 0.4;
#if KIND == 0
  } else if (isStump) {
    // The cut face of a limb, from the middle out: marrow, a ring of bone, muscle in wet
    // fibres, a pale line of fat under the skin. Nothing here ever dries.
    float r = 1.0 - clamp(crest, 0.0, 1.0);
    float fib = vnoise(vWorldPos * 210.0 + seed * 7.0);
    float lobes = vnoise(vWorldPos * 52.0 + seed * 3.0);
    vec3 muscle = mix(OX_DEEP, ART_DEEP, clamp(0.25 + 0.75 * t1 + (lobes - 0.5) * 0.7, 0.0, 1.0)) * (0.70 + 0.60 * fib);
    muscle = mix(muscle, ART, t2 * 0.55);
    // the bundles of the muscle are parted by darker seams
    muscle = mix(muscle, OX_DEEP, (1.0 - smoothstep(0.035, 0.11, abs(lobes - 0.5))) * 0.75);
    float boneR = 0.21 + 0.07 * (vnoise(vWorldPos * 38.0 + seed) - 0.5);
    // far off it is a wet red mouth; the bone only shows when the lens is near
    float bone = (1.0 - smoothstep(boneR - 0.035, boneR, r)) * (1.0 - smoothstep(0.003, 0.012, pxM));
    float marrow = 1.0 - smoothstep(0.07, 0.105, r);
    vec3 boneC = mix(vec3(0.560, 0.400, 0.350), vec3(0.900, 0.830, 0.740), t1);
    boneC = mix(boneC, ART, smoothstep(0.45, 0.75, fib) * 0.45);
    vec3 flesh = mix(muscle, boneC, bone);
    flesh = mix(flesh, vec3(0.185, 0.010, 0.018), marrow);
    // toward the skin it darkens: the edge of a wound is never a clean line
    flesh *= 1.0 - 0.45 * smoothstep(0.72, 1.0, r + (lobes - 0.5) * 0.3);
    d = bloodChroma(flesh);
    bloodable = 0.0;
    wound = 1.0 - bone * (1.0 - marrow) * 0.6;
#endif
  } else {
#if KIND == 0
    // Cloth. Black Dobers: matte soot-black trench coats. Devil Apes: weathered ash-white
    // hoodies, which is the value the black coats are set against. The ward's own: slate.
    vec3 lo, mid, hi;
    if (isLower) {
      // dark trousers and jeans; a civilian's shirt is a shade up
      float up = dober ? 0.0 : ape ? 0.12 : 0.45 + 0.55 * step(0.5, fract(seed * 11.3));
      lo = vec3(mix(0.052, 0.105, up));
      mid = vec3(mix(0.105, 0.215, up));
      hi = vec3(mix(0.185, 0.345, up));
    } else if (dober) {
      lo = vec3(0.072);
      mid = vec3(mix(0.140, 0.192, own));
      hi = vec3(mix(0.215, 0.250, own));
    } else if (ape) {
      lo = vec3(0.285);
      mid = vec3(mix(0.420, 0.505, own));
      hi = vec3(mix(0.540, 0.575, own));
    } else {
      lo = vec3(0.125);
      mid = vec3(mix(0.235, 0.315, own));
      hi = vec3(mix(0.360, 0.420, own));
    }
    // cool slate or weathered warm, a body at a time
    vec3 tint = mix(vec3(0.955, 0.985, 1.045), vec3(1.035, 0.99, 0.95), step(0.72, fract(seed * 7.31)));
    d = mix(lo, mid, t1);
    d = mix(d, hi, t2);
    d = d * tint + mid * 0.24 * dry;
    // pale cloth shows where it has been lying: grime, in broad patches
    if (ape && !isLower) d *= 0.84 + 0.20 * vnoise(vWorldPos * vec3(7.0, 9.0, 7.0) + seed * 23.0);
#else
    // the bed: wool and gabardine in soot, charcoal, slate
    float tone = 0.58 + 0.34 * vnoise(vec3(P * 0.9, 3.0)) + 0.12 * vnoise(vec3(P * 3.1, 7.0));
    vec3 tint = mix(vec3(0.955, 0.985, 1.045), vec3(1.035, 0.99, 0.95), step(0.72, fract(seed * 7.31)));
    d = mix(vec3(0.100), vec3(0.200), t1);
    d = mix(d, vec3(0.330), t2);
    d = d * tone * tint + vec3(0.055) * dry * tone;
#endif
    // the weave, only where the lens is close enough to see it
    d *= 1.0 + (vnoise(vec3(pS * vec2(240.0, 60.0), seed * 5.0)) - 0.5) * 0.10 * (1.0 - smoothstep(0.0012, 0.004, pxM));
  }
#endif

  // ---------------- blood
  // It is where it ran to: the low places, the gaps, what lies under where a red lily stood,
  // in ragged patches on whoever bled, and all over whatever is next to a cut.
  float crim = crimsonLocal(P);
  float patchy = vnoise(vWorldPos * vec3(2.3, 3.1, 2.3) + seed * 19.0) * 0.6 + vnoise(vWorldPos * 6.1 + seed * 7.0) * 0.4;
  float low = smoothstep(0.10, -0.04, vWorldPos.y - pile.y) * pile.w;
#if KIND == 1
  // dried smears: on the snout, round the lips, at the gum line
  float soakRaw = 0.24 + wetV * 1.5 + (patchy - 0.5) * 1.5 * (0.35 + vInst.z) + crim * 0.22 + (1.0 - ao) * 0.20 + fresh * 0.22;
#elif KIND == 0
  // The cuff of a cut limb, a fingertip that was in the pool. The bake's blood climbs to 1 at
  // the cut: the cloth is soaked through for a hand's length (dull oxblood, torn at its edge),
  // and still running only in the last few centimetres.
  float cutV = wetV + (patchy - 0.5) * 0.10 + (vnoise(vWorldPos * 27.0 + seed * 5.0) - 0.5) * 0.07;
  float soaked = smoothstep(0.915, 0.955, cutV);
  float running = smoothstep(0.972, 0.996, cutV);
  float soakRaw = 0.20 + wetV * 0.30 + (patchy - 0.5) * 1.5 * (0.30 + vInst.z) + crim * 0.18 + gap * 0.26 + low * 0.24
                + (1.0 - ao) * 0.12 + soaked * 0.40 + running * 0.9 + fresh * (isSkin ? 0.0 : 0.24);
  // skin next to a cut is not glazed, it is covered
  if (isSkin) bloodable = mix(bloodable, 1.0, soaked);
#else
  float soakRaw = 0.22 + wetV * 0.26 + (patchy - 0.5) * 0.45 + crim * 0.30 + gap * 0.26 + low * 0.24
                + (1.0 - ao) * 0.12 + (isWet ? 1.2 : 0.0) + fresh * 0.32;
#endif
  float eB, eW;
  float tBlood = paintStep(soakRaw, 0.80, 0.06, strokeOff, lostFound, gesture, eB) * bloodable;
  // still wet: only the lowest of it, the fresh wounds, what lies under a red lily's place
  float wet = paintStep(soakRaw + low * 0.2 + crim * 0.1, 1.12, 0.06, strokeOff * 0.7, lostFound, gesture, eW) * bloodable;
#if KIND == 2
  // the channels of the bed are soaked through; they only shine where blood still stands in them
  if (isWet) { tBlood = 1.0; wet = max(wet, 0.22); }
#endif
  vec3 bloodD = mix(OX_DEEP, OX_MID, t1);
  bloodD = mix(bloodD, OX_LIGHT, t2);
  // wet cloth is dark: it drinks the blood, and only its lit planes turn arterial (the bright
  // blood is in the pools and in the wounds)
#if KIND == 2
  bloodD = mix(bloodD, mix(OX_MID, mix(ART_DEEP, ART, t2 * 0.55), t1 * 0.6 + t2 * 0.4), wet * 0.8);
#else
  bloodD = mix(bloodD, mix(OX_MID, mix(ART_DEEP, ART, t2 * 0.3), t1 * 0.5 + t2 * 0.3), wet * 0.8);
#endif
#if KIND == 0
  // on skin it is a glaze, not a dye: bright and thin. Next to a cut it is thick, and dark.
  if (isSkin) bloodD = mix(mix(ART_DEEP, ART, 0.25 + 0.75 * t1), mix(OX_DEEP, ART_DEEP, 0.3 + 0.7 * t1) * (0.75 + 0.5 * patchy), soaked);
#endif
  d = mix(d, bloodChroma(bloodD), tBlood);

  // ---------------- ink over everything: gaps, what lies underneath, the front of reality
  d = mix(d, vec3(0.036, 0.034, 0.038), clamp(tInk * 0.96, 0.0, 1.0));
  d = mix(d, vec3(0.028), bleed);

  vec3 col = sceneFromDisplay(d) * rel;

  // ---------------- the shaft, the pool's glow: real light on top of the print
  vec3 alb = sceneFromDisplay(min(d * 1.7 + 0.02, vec3(0.9)));
  float open = (1.0 - tInk) * (1.0 - under);
  if (cl.beam > 1e-3) {
    float eBm;
    float tB = paintStep(cl.beamNdL * 0.5 + 0.5, 0.56, 0.05, strokeOff, lostFound, gesture, eBm);
    // the dead stay ink even in the shaft: it only lifts their lit planes a step
    col += alb * BEAM_COL * cl.beam * (0.004 + 0.028 * tB) * open;
  }
  col += alb * RADIAL_COL * cl.radial * clamp(cl.radialNdL * 0.7 + 0.3, 0.0, 1.0) * 0.10 * open;
  // In the dark the flowers burn, and what lies under them is lit by it: red spilling down off
  // the crest of the bloom, on whatever faces up. A hand is first seen red; the void turns it cold.
  if (uEmber > 0.001) {
    float spill = uEmber * (0.34 + 0.66 * crestK) * (0.40 + 0.60 * clamp(Ns.y, 0.0, 1.0)) * (1.0 - tInk * 0.8);
    col += alb * vec3(1.0, 0.014, 0.020) * spill * EMBER_SPILL;
  }

  // ---------------- wet: the void lies in it, and it glints. Soaked cloth is matte.
  float wetness = max(wet * tBlood, wound);
  float shine = max(wetness, gloss * 0.3) * open;
  if (shine > 0.002) {
    vec3 Nw = normalize(N + (vec3(vnoise(vWorldPos * 55.0), vnoise(vWorldPos * 55.0 + 11.0), vnoise(vWorldPos * 55.0 + 23.0)) - 0.5) * 0.30 * nearK);
    vec3 R = reflect(-V, Nw);
    float fres = 0.018 + 0.982 * pow(1.0 - clamp(dot(Nw, V), 0.0, 1.0), 5.0);
    float skyVis = smoothstep(-0.05, 0.35, R.y) * (0.35 + 0.65 * smoothstep(0.2, 0.8, ao));
    // at a grazing angle wet blood is a mirror of the white overhead (cloth, even soaked, much less so)
#if KIND == 0
    col += wellSky(R) * fres * skyVis * shine * (isSkin || isStump ? 0.5 : 0.26);
#else
    col += wellSky(R) * fres * skyVis * shine * 0.5;
#endif
    // hard glints: the void overhead, and the shaft
    // matte leather and skin take the sheen but never a hard point of light
    float hard = max(wetness, smoothstep(0.25, 0.5, gloss) * gloss * 0.3) * open;
    float gV = pow(max(dot(Nw, normalize(V + vec3(0.16, 0.96, 0.22))), 0.0), 240.0);
    col += vec3(voidLevel()) * smoothstep(0.45, 0.85, gV) * 1.5 * hard * mix(1.0, uVoid, 0.6) * rel;
    float gB = pow(max(dot(Nw, normalize(V + uBeamDir)), 0.0), 90.0);
    col += BEAM_COL * cl.beam * smoothstep(0.25, 0.7, gB) * 0.9 * hard;
  }

  // alpha: 1 in the pool's mirror; otherwise <= -0.02 marks this surface as corpse/mask/bed
  // (so penLine never touches lilies, which write 0.0), with -0.02..-.90 encoding wetness for print.
  fragColor = vec4(max(col, 0.0), uMirror.y > 0.5 ? 1.0 : -0.02 - 0.88 * wetness * open);
}
`;
}

// ------------------------------------------------------------------ pools of blood
const POOL_VERT = /* glsl */ `
precision highp float;
in vec3 position;
in mat4 instanceMatrix;
in vec4 aInst;     // seed, unused, unused, unused
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
out vec3 vWorldPos;
out vec2 vDisc;
flat out float vSeed;
void main() {
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vDisc = position.xz;
  vSeed = aInst.x;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const POOL_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec2 vDisc;
flat in float vSeed;
out vec4 fragColor;
uniform vec3 cameraPosition;
uniform sampler2D uMirrorTex;   // the hero pool only: what stands over it, seen in a mirror
uniform float uHasMirror;
uniform sampler2D uPile;        // the finest height map of the heap that covers this pool
uniform vec4 uPileR;
uniform float uMaxDepth;        // deeper than this over open ground and it would hang in the air, m
uniform float uFill;            // 1: it fills the basin it lies in to the brim, and the heap alone is its shore

${SURFACE_COMMON_V2_GLSL}
${REALITY_WAVE_GLSL}
${BLOOD_GLSL}

void main() {
  vec2 P = vWorldPos.xz;
  if (uReality < 0.999) {
    float rk = realityWaveAt(P, uReality).x;
    if (rk < 0.05 + 0.9 * vnoise(vec3(P * 2.7, 1.0))) discard;
  }
  // a ragged spill, never a disc
  float r = length(vDisc);
  float ang = atan(vDisc.y, vDisc.x);
  float rim = 0.46 + 0.42 * vnoise(vec3(cos(ang) * 1.9 + vSeed * 9.0, sin(ang) * 1.9, vSeed * 5.0))
            + 0.14 * vnoise(vec3(vDisc * 6.0, vSeed * 3.0));
  rim = mix(rim, 0.80 + 0.19 * vnoise(vec3(vDisc * 3.0, vSeed * 3.0)), uFill);
  // The surface is level; the heap decides its shore. Deep only in its middle: toward the
  // rim it is a film on whatever it has reached, so it never hangs in the air. The shore is
  // read from the texel-blurred height (blue): the raw top is a staircase of texels along
  // every silhouette, and so was the pool's edge.
  float top = pileAt(uPile, uPileR, P).z;
  float depth = vWorldPos.y - top;
  float edge = smoothstep(rim * mix(0.45, 0.86, uFill), rim, r);
  // Both edges are feathered into coverage over a pixel and a half (never less than a few
  // millimetres), and blended: a hard discard here was a second staircase, of pixels.
  float limit = mix(uMaxDepth, 0.014, edge);
  float fr = max(fwidth(r) * 1.5, 0.006);
  float fd = max(fwidth(depth) * 1.5, 0.004);
  float cover = (1.0 - smoothstep(rim - fr, rim, r)) * (1.0 - smoothstep(limit - fd, limit, depth));
  if (cover < 0.004) discard;
  float thin = max(1.0 - smoothstep(0.0, 0.026, depth), edge * edge);
  // the meniscus: where blood climbs whatever breaks its surface it turns to the void and
  // shows it as a sliver of bare paper, broken along its length
  // (a line a few millimetres wide on the ground, and only against what stands up out of the
  // blood: a finger, a sleeve, a mask. A shore that slopes into it has no such line.)
  float lipN = vnoise(vec3(P * 23.0, vSeed * 11.0));
  float slope = clamp(length(vec2(dFdx(depth), dFdy(depth))) / max(length(fwidth(vWorldPos)) * 0.7, 1e-5), 0.08, 1.0);
  float lip = smoothstep(0.0, 0.0035, depth) * (1.0 - smoothstep(0.006 * slope, 0.013 * slope, depth)) * smoothstep(0.30, 0.52, lipN) * (1.0 - edge)
            * smoothstep(0.22, 0.6, slope) * mix(0.6, 0.28, uFill);

  vec3 V = normalize(cameraPosition - vWorldPos);
  // clotting skin: it wrinkles where it is drying, at the shallows
  vec2 wr = vec2(vnoise(vec3(P * 38.0, vSeed)), vnoise(vec3(P * 38.0 + 7.0, vSeed + 3.0))) - 0.5;
  vec2 wr2 = vec2(vnoise(vec3(P * 9.0, vSeed + 5.0)), vnoise(vec3(P * 9.0 + 3.0, vSeed + 8.0))) - 0.5;
  vec3 N = normalize(vec3(wr.x * 0.05 * (0.25 + thin) + wr2.x * 0.035, 1.0, wr.y * 0.05 * (0.25 + thin) + wr2.y * 0.035));
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(1.0 - NdotV, 5.0);
  vec3 R = reflect(-V, N);

  float well = wellAt(vWorldPos.y);
  float rel = lightRel(well);

  // what stands round the pool is in it: march the mirror ray over the height map
  float occ = 0.0;
  float t = 0.04;
  for (int i = 0; i < 9; i++) {
    vec3 q = vWorldPos + R * t;
    float hq = pileAt(uPile, uPileR, q.xz).z;
    occ = max(occ, smoothstep(0.0, 0.02 + 0.03 * t, hq - q.y));
    t *= 1.5;
  }
  // deep it is nearly black; in the shallows and at its creeping edge it is arterial
  float clot = vnoise(vec3(P * 6.0, vSeed * 7.0));
  vec3 bodyD = mix(vec3(0.070, 0.005, 0.011), ART, clamp(thin * mix(0.62, 0.80, uFill) + 0.08 * clot, 0.0, 1.0));
  bodyD = mix(bodyD, vec3(0.045, 0.004, 0.008), smoothstep(0.55, 0.8, clot) * (1.0 - thin) * 0.7);
  // the void lies on it as a sheen, except where something stands in the way
  vec3 col = sceneFromDisplay(bloodChroma(bodyD)) * rel * (1.0 - fres) + wellSky(R) * fres * (1.0 - occ * 0.92) * 0.5;
  col = mix(col, vec3(voidLevel()) * 0.8, lip * 0.9);
  // The hero's pool holds a true image of what leans over it, far brighter than a sheen:
  // pale fingers and the mask beside them, standing in dark blood.
  if (uHasMirror > 0.5) {
    vec4 m = texture(uMirrorTex, gl_FragCoord.xy / uResolution + N.xz * 0.006);
    // (seen through a film of blood: the image takes a little of its red)
    col = mix(col, col * 0.42 + m.rgb * vec3(0.92, 0.60, 0.58), clamp(m.a, 0.0, 1.0) * (1.0 - thin * 0.6));
  }

  // glints: the void overhead, and the shaft if it reaches
  float gV = pow(max(dot(N, normalize(V + vec3(0.16, 0.96, 0.22))), 0.0), 900.0);
  col += vec3(voidLevel()) * smoothstep(0.5, 0.9, gV) * 1.7 * mix(1.0, uVoid, 0.6) * rel;
  float ck = beamCookie(vWorldPos);
  if (ck > 0.002) {
    float gB = pow(max(dot(N, normalize(V + uBeamDir)), 0.0), 140.0);
    col += BEAM_COL * ck * beamVisibility(vWorldPos, N, 0.03) * uBeamPower * (0.02 + smoothstep(0.2, 0.7, gB) * 1.2);
  }
  // Alpha is coverage here. The blend (see createBloodPoolMaterialV2) lays the colour over what
  // is under it by that much, and takes the frame's alpha toward -1: "wet", the lens's word for
  // a surface that takes no screentone.
  fragColor = vec4(max(col, 0.0), cover);
}
`;

// ------------------------------------------------------------------ torn cloth and hair in the draft
const STRIP_VERT = /* glsl */ `
precision highp float;
in vec3 position;    // x -0.5..0.5 across, y 0..1 along
in vec4 aMeta;       // along 0..1, side -1/1
in mat4 instanceMatrix;
in vec4 aInst;       // seed, wind phase, width m, tone
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform float uTime;
uniform float uWind;
uniform float uReality;
out vec3 vWorldPos;
out vec2 vStrip;
flat out vec4 vInst;
flat out float vShow;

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
${SPIDER_WIND_GLSL}
${REALITY_WAVE_GLSL}

void main() {
  mat4 im = modelMatrix * instanceMatrix;
  vec3 root = im[3].xyz;
  vec3 up0 = mat3(im) * vec3(0.0, 1.0, 0.0);
  float len = length(up0);
  up0 /= max(len, 1e-4);
  vec3 side0 = normalize(mat3(im) * vec3(1.0, 0.0, 0.0));
  float t = aMeta.x;
  // the only thing that moves here, and it moves on twos
  float tt = floor(uTime * 12.0 + aInst.x * 7.0) / 12.0;
  vec2 w = celWindField(root.xz, tt, aInst.y, 1.0) * clamp(uWind, 0.3, 2.5);
  vec3 wd = vec3(w.x, 0.0, w.y);
  float amt = length(w);
  vec3 wn = wd / max(amt, 1e-4);
  float flap = sin(t * 5.0 - tt * 8.5 + aInst.y * 6.2832) * 0.5 + sin(t * 9.0 - tt * 13.0 + aInst.x * 40.0) * 0.25;
  vec3 spine = root + up0 * (len * t)
             + (wn * (amt * 1.5) - vec3(0.0, 0.35 * amt + 0.25, 0.0)) * (len * t * t)
             + cross(wn, vec3(0.0, 1.0, 0.0)) * (flap * 0.16 * len * t * (0.4 + amt));
  // ragged, tapering to a torn point
  float taper = (1.0 - 0.72 * t * t) * (0.75 + 0.5 * vnoise(vec3(t * 9.0, aInst.x * 31.0, 2.0)));
  vec3 sideV = normalize(side0 + wn * (flap * 0.6 * t));
  vec3 p = spine + sideV * (position.x * aInst.z * taper);
  vWorldPos = p;
  vStrip = vec2(t, aMeta.y);
  vInst = aInst;
  vShow = realityWaveAt(root.xz, uReality).x;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const STRIP_FRAG = /* glsl */ `
precision highp float;
in vec3 vWorldPos;
in vec2 vStrip;
flat in vec4 vInst;
flat in float vShow;
out vec4 fragColor;
${SURFACE_COMMON_V2_GLSL}
${BLOOD_GLSL}
void main() {
  if (vShow < 0.6 || vWorldPos.y < uMirror.x) discard;
  // frayed edges
  if (abs(vStrip.y) > 0.62 + 0.5 * vnoise(vec3(vStrip.x * 17.0, vInst.x * 53.0, 1.0))) discard;
  float tone = mix(0.045, 0.19, vInst.w) * (0.75 + 0.5 * vStrip.x);
  vec3 d = mix(vec3(tone), bloodChroma(OX_MID), step(0.78, fract(vInst.x * 13.7)) * 0.8);
  fragColor = vec4(sceneFromDisplay(d) * lightRel(wellAt(vWorldPos.y)), uMirror.y > 0.5 ? 1.0 : 0.0);
}
`;

export interface CorpseMaterialOptions {
  kind: CorpseSurfaceKind;
  /** Instanced (the masks: instanceMatrix, aInst, aTone). */
  instanced?: boolean;
  /** Carries aExtra, the per-body attribute of the baked ragdolls. */
  extra?: boolean;
  /** This surface's height map of the heap, the square of ground it covers, and how deep a gap must be to be solid ink. */
  pile: { map: THREE.IUniform<THREE.Texture | null>; rect: THREE.Vector4; soft: number };
  /** The hero hand: it finishes the lily's last sway. See CorpseHandSway. */
  hero?: CorpseHandSway;
  side?: THREE.Side;
}

/**
 * The Last Sway, in world space (the hand is a world-space mesh): everything past `wrist` along
 * `along` turns about `axis` through the wrist by `angle` radians while uLastSway is 0.
 */
export interface CorpseHandSway {
  wrist: THREE.Vector3;
  along: THREE.Vector3;
  axis: THREE.Vector3;
  angle: number;
}

function heroUniforms(hero?: CorpseHandSway): Record<string, THREE.IUniform> {
  return {
    uHandWrist: { value: hero ? new THREE.Vector4(hero.wrist.x, hero.wrist.y, hero.wrist.z, 1) : new THREE.Vector4(0, 0, 0, 0) },
    uHandAlong: { value: hero ? hero.along.clone() : new THREE.Vector3(0, 0, 1) },
    uSwayAxis: { value: hero ? new THREE.Vector4(hero.axis.x, hero.axis.y, hero.axis.z, hero.angle) : new THREE.Vector4(0, 1, 0, 0) },
  };
}

const defines = (opts: { instanced?: boolean; extra?: boolean }): string =>
  (opts.instanced ? '#define INSTANCED\n' : '') + (opts.extra ? '#define EXTRA\n' : '');

/**
 * The dead, the masks and the bed. Attributes: position, normal, aMeta, plus aExtra (`extra`)
 * or instanceMatrix, aInst, aTone (`instanced`).
 */
export function createCorpseMaterialV2(u: V2Uniforms, opts: CorpseMaterialOptions): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: defines(opts) + VERT,
    fragmentShader: fragmentSource(opts.kind),
    uniforms: {
      ...u,
      ...heroUniforms(opts.hero),
      uPile: opts.pile.map,
      uPileR: { value: opts.pile.rect },
      uPileSoft: { value: opts.pile.soft },
    },
    side: opts.side ?? THREE.FrontSide,
  });
  mat.name = `corpse-v2-${opts.kind}`;
  return mat;
}

/** Writes world height: the heap seen from straight above, for the crevice ink. */
export function createCorpseHeightMaterialV2(u: V2Uniforms, opts: { instanced?: boolean; extra?: boolean } = {}): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: defines(opts) + VERT,
    fragmentShader: HEIGHT_FRAG,
    uniforms: { uLastSway: u.uLastSway, ...heroUniforms() },
    side: THREE.DoubleSide,
  });
  mat.name = 'corpse-v2-height';
  return mat;
}

/**
 * Depth only, from the lens: drawn before the lit pass so that every pixel of the heap is shaded
 * once, whatever lies under it (the lit shader is the dearest thing on the page, and a heap is
 * all overlap). Same vertex program as the lit pass. It cannot follow the lit shader's discards,
 * so it is only drawn when reality is complete and nothing is discarded.
 */
export function createCorpseDepthMaterialV2(u: V2Uniforms, opts: { instanced?: boolean; extra?: boolean; side?: THREE.Side } = {}): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: defines(opts) + VERT,
    fragmentShader: EMPTY_FRAG,
    uniforms: { uLastSway: u.uLastSway, ...heroUniforms() },
    side: opts.side ?? THREE.FrontSide,
    colorWrite: false,
  });
  mat.name = 'corpse-v2-depth';
  return mat;
}

/** Depth-only twin for the beam shadow map: the dead near Arima cast real shadows. */
export function createCorpseShadowMaterialV2(u: V2Uniforms, opts: { instanced?: boolean; extra?: boolean } = {}): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: defines(opts) + VERT,
    fragmentShader: EMPTY_FRAG,
    uniforms: { uLastSway: u.uLastSway, ...heroUniforms() },
    ...SHADOW_MATERIAL_OPTIONS,
  });
  mat.name = 'corpse-v2-shadow';
  return mat;
}

/**
 * Level pools of blood. An instanced unit disc (xz, radius 1); aInst.x = seed.
 *
 * Blended, so their ragged edge and their shoreline are feathered instead of cut: the colour
 * goes over what is under it by the fragment's coverage c, and the frame's alpha goes to
 * (1 - c) * alpha - c, that is toward -1, which the lens reads as "wet, no screentone".
 */
export function createBloodPoolMaterialV2(
  u: V2Uniforms,
  opts: { pile: CorpseMaterialOptions['pile']; mirror?: THREE.Texture; maxDepth?: number; fill?: boolean },
): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: POOL_VERT,
    fragmentShader: POOL_FRAG,
    uniforms: {
      ...u,
      uMirrorTex: { value: opts.mirror ?? null },
      uHasMirror: { value: opts.mirror ? 1 : 0 },
      uPile: opts.pile.map,
      uPileR: { value: opts.pile.rect },
      uMaxDepth: { value: opts.maxDepth ?? 0.11 },
      uFill: { value: opts.fill ? 1 : 0 },
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.ReverseSubtractEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  mat.name = 'corpse-v2-pool';
  return mat;
}

/** Torn strips of cloth and locks of hair that still move, on twos. */
export function createClothStripMaterialV2(u: V2Uniforms): THREE.RawShaderMaterial {
  const mat = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: STRIP_VERT,
    fragmentShader: STRIP_FRAG,
    uniforms: { ...u },
    side: THREE.DoubleSide,
  });
  mat.name = 'corpse-v2-strip';
  return mat;
}
