/**
 * The master lens. The scene is drawn as scene-referred linear light into a half-float,
 * multisampled target (with its depth); this turns it into the picture:
 *
 *   air      shaft and pool glow marched through the air at half size, against scene depth
 *            and the beam shadow map, so Arima cuts a dark wedge out of it
 *   develop  haze into the well's sky, the ground veil, the air added, Arima's white gap line
 *   gouache  (optional) the far lily carpet massed into strokes (anisotropic Kuwahara)
 *   meter    (optional) the eye's exposure follows what is in view
 *   bloom    halation of everything brighter than paper white (dual Kawase)
 *   print    exposure, bloom, the one tone curve, screentone in the shadows, paper grain
 */
import * as THREE from 'three';
import { Fullscreen, passMaterial } from './fullscreen.ts';
import type { V2Params } from './params.ts';
import { REALITY_WAVE_GLSL } from './corpseMoundMath.ts';
import { LIGHT_COMMON_V2_GLSL, hdr } from './shaders/commonV2.ts';
import type { V2Uniforms } from './uniformsV2.ts';

export interface LensPass {
  /** Draw the scene into this. */
  readonly sceneTarget: THREE.WebGLRenderTarget;
  /** Drawing-buffer size in pixels. */
  setSize(width: number, height: number): void;
  apply(params: V2Params): void;
  /** Run the lens over what is in `sceneTarget` and put the picture on the screen. */
  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, dt: number): void;
  /** Current eye exposure and metered scene level (reads one pixel back; for the stats line only). */
  readExposure(renderer: THREE.WebGLRenderer): { exposure: number; metered: number };
  /**
   * The eye, for the directed reveal. All zero / one when nothing is being directed.
   *   blink    0 open .. 1 the lids are shut
   *   ev       exposure multiplier on top of everything (the eye settling after it opens)
   *   burnPos  the retinal burn held positive over the picture (0..1)
   *   burnNeg  the same image as a dark afterimage stain (0..1)
   */
  readonly eye: { blink: number; ev: number; burnPos: number; burnNeg: number };
  /**
   * Take the retinal burn from the next frame drawn: the bright flowers, locked to the screen.
   * `redOnly` keeps only what was red (the burning field), so a shaft of light in the same
   * frame leaves no ghost of its own.
   */
  captureBurn(redOnly?: boolean): void;
}

const CAMERA_GLSL = /* glsl */ `
uniform sampler2D uDepth;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec2 uNearFar;
vec3 worldAt(vec2 uv, float depth) {
  vec4 h = uInvViewProj * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return h.xyz / h.w;
}
float viewZ(float depth) {
  float n = uNearFar.x, f = uNearFar.y;
  return 2.0 * n * f / (f + n - (depth * 2.0 - 1.0) * (f - n));
}
`;

// ------------------------------------------------------------------ air (half size)
const AIR_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform float uFrame;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uHaloPx;
${LIGHT_COMMON_V2_GLSL}
${CAMERA_GLSL}

float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

// forward-scattering mist: brightest looking up the shaft toward its source
float phaseHG(float c) {
  const float g = 0.6;
  return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
}

const int BEAM_STEPS = 36;
const int POOL_STEPS = 12;

void main() {
  float depth = texture(uDepth, vUv).r;
  vec3 wp = worldAt(vUv, depth);
  vec3 rd = wp - uCamPos;
  float tScene = length(rd);
  rd /= tScene;
  if (depth >= 0.99999) tScene = 150.0;
  // Static screen-space IGN dither (never temporal uFrame jitter without TAA, which strobes at 60Hz)
  float jit = ign(gl_FragCoord.xy);
  // how much of the shaft hangs in the air: a slider that starts gently
  float gain = pow(max(uBeamVis, 0.0), 1.5);
  vec3 acc = vec3(0.0);

  if (gain > 0.0005) {
    // ---- the shaft: only the stretch of the ray inside its cylinder is marched
    vec3 oc = uCamPos - uBeamFoot;
    vec3 rdP = rd - uBeamDir * dot(rd, uBeamDir);
    vec3 ocP = oc - uBeamDir * dot(oc, uBeamDir);
    float R = uBeamShape.y * 1.2;
    float a = dot(rdP, rdP), b = dot(rdP, ocP), c = dot(ocP, ocP) - R * R;
    float disc = b * b - a * c;
    if (disc > 0.0 && a > 1e-6) {
      float sq = sqrt(disc);
      float t0 = max((-b - sq) / a, 0.0);
      float t1 = min((-b + sq) / a, tScene);
      // above the ground, below the canopy
      if (rd.y < -1e-4) t1 = min(t1, -uCamPos.y / rd.y);
      if (rd.y > 1e-4) t1 = min(t1, (34.0 - uCamPos.y) / rd.y);
      if (t1 > t0) {
        float dt = (t1 - t0) / float(BEAM_STEPS);
        float s = 0.0;
        for (int i = 0; i < BEAM_STEPS; i++) {
          float t = t0 + (float(i) + jit) * dt;
          vec3 p = uCamPos + rd * t;
          float ck = beamCookie(p);
          if (ck < 0.002) continue;
          // What shadows the air is asked for from above the flower heads, further up the same
          // ray of light: Arima and the columns stand in that ray just the same, and the flowers
          // do not. (Their shadows are a few texels of swaying petal: marched at half size
          // through a field of them, the lit air came back as a crawling grey murk round every stem.)
          float above = p.y - groundY(p.xz);
          vec3 ps = p + uBeamDir * (max(1.1 - above, 0.0) / uBeamDir.y);
          vec4 sm = uBeamMatrix * vec4(ps, 1.0);
          float sh = texture(uBeamShadow, sm.xyz);
          // mist lies thicker near the ground and drifts; it thins out into the canopy
          float n = vnoise(p * vec3(0.55, 0.22, 0.55) + vec3(uTime * 0.05, -uTime * 0.035, 0.0)) * 0.7
                  + vnoise(p * 1.9 + vec3(0.0, -uTime * 0.06, uTime * 0.04)) * 0.3;
          // (only a little thicker: a bank of it at flower height is a white cloud laid over
          // the lit flowers, three times brighter than the soil it hides)
          float dens = (0.40 + 1.0 * exp(-max(p.y - uBeamFoot.y, 0.0) / 1.4)) * (0.62 + 0.76 * n) * (1.0 - smoothstep(18.0, 34.0, p.y));
          // A shadow in mist is faint in life (the lit air in front of it and behind it fills it in).
          // Shadowed air here takes light back out of the ray so Arima and the columns cut a dark
          // wedge through the shaft, down to his shadow on the pool.
          float shTerm = sh - (1.0 - sh) * 2.0;
          s += ck * dens * exp(-pow(t * 0.021, 1.48)) * shTerm;
        }
        s = max(s, 0.0);
        acc += BEAM_COL * (s * dt * phaseHG(dot(rd, uBeamDir)) * gain * uBeamPower * 0.030);
      }
    }

    // ---- the pool's glow in the ground mist, cut by the pillars' radial shadows
    float yTop = 4.4;
    float ta = 0.0, tb = min(tScene, 60.0);
    if (rd.y > 1e-4) { tb = min(tb, (yTop - uCamPos.y) / rd.y); }
    else if (rd.y < -1e-4) { ta = max(ta, (yTop - uCamPos.y) / rd.y); tb = min(tb, -uCamPos.y / rd.y); }
    else if (uCamPos.y > yTop) { tb = -1.0; }
    // keep to the 16 m around the pool
    vec2 o2 = uCamPos.xz - uBeamFoot.xz;
    vec2 d2 = rd.xz;
    float a2 = dot(d2, d2), b2 = dot(o2, d2), c2 = dot(o2, o2) - 256.0;
    float disc2 = b2 * b2 - a2 * c2;
    if (disc2 > 0.0 && a2 > 1e-6) {
      float sq2 = sqrt(disc2);
      ta = max(ta, (-b2 - sq2) / a2);
      tb = min(tb, (-b2 + sq2) / a2);
    } else {
      tb = -1.0;
    }
    if (tb > ta) {
      float dt = (tb - ta) / float(POOL_STEPS);
      vec3 s = vec3(0.0);
      for (int i = 0; i < POOL_STEPS; i++) {
        float t = ta + (float(i) + jit) * dt;
        vec3 p = uCamPos + rd * t;
        vec4 pm = planAt(p.xz);
        float d = length(p.xz - uBeamFoot.xz);
        float n = vnoise(vec3(p.xz * 0.5 + vec2(uTime * 0.05, -uTime * 0.03), p.y * 1.3));
        float dens = exp(-max(p.y - groundY(p.xz), 0.0) / 0.75) * (0.45 + 1.1 * n);
        // the mist over red flowers carries their colour
        vec3 tint = mix(RADIAL_COL, vec3(1.0, 0.30, 0.26), clamp(pm.g * 1.6, 0.0, 0.8));
        s += tint * (pm.r * dens / (1.0 + d * d / 4.5) * exp(-pow(t * 0.021, 1.48)));
      }
      acc += s * (dt * gain * uBeamPower * 0.008);
    }
  }
  // Lit air can pass paper white and bloom, but it never becomes a wall of pure light:
  // looking up the shaft it saturates like thick mist does.
  const float CAP = 2.4;
  // alpha: is there any ink within the gap line's reach of here? Lets the full-size pass
  // skip its search everywhere but around Arima.
  float near = 0.0;
  vec2 reach = (uHaloPx + 2.5) / uRes;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) near = max(near, texture(uScene, vUv + vec2(float(i), float(j)) * reach).a);
  }
  fragColor = vec4(CAP * (1.0 - exp(-acc / CAP)), near);
}
`;

// ------------------------------------------------------------------ develop (full size)
const DEVELOP_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uAir;
uniform vec2 uRes;
uniform vec2 uAirRes;
uniform float uHalo;
uniform float uHaloPx;
uniform float uHaloSeed;
uniform float uInkSeed;
${LIGHT_COMMON_V2_GLSL}
${CAMERA_GLSL}
${REALITY_WAVE_GLSL}

const vec3 VEIL_COL = ${hdr('#E3EBF4')};

// The pen line on the heap: ink wherever depth breaks between two overlapping things (a
// second difference, so a plain slope draws nothing). Lost and found along its length, and
// redrawn a little differently on every stepped beat, like a line inked again on a new cel.
float penLine(vec2 uv, float zc, float dist) {
  float s = uRes.y / 900.0;
  vec2 jit = (vec2(hash31(vec3(uInkSeed, 1.0, 2.0)), hash31(vec3(uInkSeed, 5.0, 3.0))) - 0.5) * 0.4;
  vec2 o = (1.15 * max(s, 0.8) + jit) / uRes;
  float zl = viewZ(texture(uDepth, uv - vec2(o.x, 0.0)).r);
  float zr = viewZ(texture(uDepth, uv + vec2(o.x, 0.0)).r);
  float zd = viewZ(texture(uDepth, uv - vec2(0.0, o.y)).r);
  float zu = viewZ(texture(uDepth, uv + vec2(0.0, o.y)).r);
  // only where a neighbour is FARTHER: the line belongs to the nearer thing's edge
  float lap = (max(zl + zr - 2.0 * zc, 0.0) + max(zd + zu - 2.0 * zc, 0.0)) / zc;
  float line = smoothstep(0.0035, 0.011, lap);
  vec2 fp = gl_FragCoord.xy / s;
  float brk = vnoise(vec3(fp * 0.045, uInkSeed * 3.7)) * 0.7 + vnoise(vec3(fp * 0.16, uInkSeed * 1.9 + 4.0)) * 0.3;
  return line * (0.45 + 0.55 * smoothstep(0.25, 0.5, brk)) * (1.0 - 0.6 * smoothstep(12.0, 30.0, dist));
}

// v1's pale veil on the ground: dense in the first 20 cm, gone by half a metre
float groundVeil(vec3 wp, float dist) {
  vec2 q = wp.xz * 0.55 + vec2(uTime * 0.05, -uTime * 0.03);
  float n = vnoise2(q) * 0.65 + vnoise2(q * 2.7 + 17.0) * 0.35;
  float top = 0.38 + 0.30 * n;
  float h = 1.0 - smoothstep(-0.05, top, wp.y - groundY(wp.xz));
  return clamp(h * h * (1.0 - exp(-dist / 3.0)) * (0.70 + 0.30 * n) * clamp(uFog, 0.0, 1.6), 0.0, 0.9);
}

// the half-size air, read back with a 3x3 depth-aware tent filter so IGN dithering stays silky
// and thin far flower tips crossing the shaft do not snap across hard 2x2 depth cliffs
vec3 airAt(vec2 uv, float depth) {
  vec2 texel = 1.0 / uAirRes;
  vec2 base = (floor(uv * uAirRes) + 0.5) * texel;
  float zc = viewZ(depth);
  // Keep depth edge sharp on nearby foreground & Arima, slightly gentler on far thin flower silhouettes
  float zSharp = mix(28.0, 12.0, smoothstep(10.0, 22.0, zc));
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 q = base + vec2(float(i), float(j)) * texel;
      float zq = viewZ(texture(uDepth, q).r);
      float ks = (i == 0 && j == 0) ? 4.0 : ((i == 0 || j == 0) ? 2.0 : 1.0);
      float w = ks / (1.0 + zSharp * abs(zq - zc) / max(zc, 0.25));
      acc += texture(uAir, q).rgb * w;
      wsum += w;
    }
  }
  return acc / max(wsum, 1e-4);
}

void main() {
  vec4 sc = texture(uScene, vUv);
  float depth = texture(uDepth, vUv).r;
  vec3 wp = worldAt(vUv, depth);
  vec3 rd = normalize(wp - uCamPos);
  vec3 col = sc.rgb;
  float ink = clamp(sc.a, 0.0, 1.0);

  if (depth < 0.99999) {
    float dist = length(wp - uCamPos);
    // pen work ONLY on the dead (corpses/masks/bed write alpha <= -0.02; flowers write 0, Arima > 0)
    if (uReality > 0.001 && sc.a < -0.005) {
      float rk = realityWaveAt(wp.xz, uReality).x;
      if (rk > 0.5) col = mix(col, vec3(0.0085, 0.0082, 0.009), penLine(vUv, viewZ(depth), dist) * 0.92);
    }
    float distFog = 1.0 - exp(-pow(dist * 0.021, 1.48));
    float far = smoothstep(16.0, 95.0, dist);
    float high = pow(smoothstep(10.0, 31.0, wp.y), 1.25) * 0.86;
    float k = 1.0 - (1.0 - distFog * 0.85) * (1.0 - far) * (1.0 - high);
    // The void is thirty times brighter than a coat, so a breath of it bleaches the dead:
    // there the near heap stands clear and only its far reaches go out into the paper.
    float kv = 0.014 * smoothstep(5.0, 16.0, dist) + pow(smoothstep(17.0, 40.0, dist), 2.4);
    k = mix(k, kv, uVoid);
    // ink stands clear of the haze: nothing between the eye and Arima greys him
    k = clamp(k * uFog, 0.0, 1.0) * (1.0 - ink * 0.94);
    col = mix(col, wellSky(rd), k);
    // in the dark the veil thins, so the ground between the stems can stay ink
    // (the veil lies on the flowers; there is none on the dead)
    float veil = groundVeil(wp, dist) * (1.0 - ink) * mix(1.0, 0.3, smoothstep(0.0, 0.6, uCavernDark)) * (1.0 - uVoid);
    // (it is ash because it lies in the shade; where the shaft comes down it is lit air, and the air pass has that)
    veil *= 1.0 - 0.85 * beamCookie(wp);
    // pale ice in the bright clearing, plain ash in the dark
    col = mix(col, mix(VEIL_COL, vec3(0.905, 0.915, 0.925), smoothstep(0.0, 0.6, uCavernDark)) * (wellAt(0.2) * 1.2), veil);
  }

  // a shaft needs dark air to hang in: against bare paper there is almost nothing to see of it
  // Lit air is laid over a lit, coloured surface as a glaze of that colour, not as white: the
  // tone curve's toe is so steep that 0.2 of white light on a scarlet petal (green 0.03) prints
  // it salmon. Dark things and grey things take the air as it is.
  vec3 air = airAt(vUv, depth);
  float cMax = max(col.r, max(col.g, col.b));
  float cMin = min(col.r, min(col.g, col.b));
  float glaze = (cMax - cMin) / max(cMax, 1e-4) * smoothstep(0.03, 0.22, cMax);
  air *= mix(vec3(1.0), col / max(cMax, 1e-4), glaze * 0.94);
  col += air * (1.0 - ink * 0.92) * (1.0 - 0.88 * uVoid);

  // The gap line: a thin band of bare paper hugging the ink wherever something farther
  // away sits behind it, lost and found along its length like an erased pencil edge.
  if (uHalo > 0.001 && texture(uAir, vUv).a > 0.0) {
    float mx = 0.0;
    float dN = 1.0;
    for (int i = 0; i < 16; i++) {
      float a = float(i) * 0.39269908 + 0.2;
      float rr = (i & 1) == 0 ? 1.0 : 0.55;
      vec2 o = vec2(cos(a), sin(a)) * rr * uHaloPx / uRes;
      float m = texture(uScene, vUv + o).a;
      if (m > mx) { mx = m; dN = texture(uDepth, vUv + o).r; }
    }
    float edge = clamp(mx - ink * 1.7, 0.0, 1.0) * step(dN, depth);
    if (edge > 0.001) {
      vec2 hp = gl_FragCoord.xy / uHaloPx;
      float n = vnoise(vec3(hp * 0.33, uHaloSeed)) * 0.65 + vnoise(vec3(hp * 0.9, uHaloSeed + 7.0)) * 0.35;
      edge *= 0.30 + 0.70 * smoothstep(0.30, 0.52, n);
      // strongest round the head, shoulders and coat, fading into the flowers
      edge *= mix(0.35, 1.0, smoothstep(0.45, 1.15, worldAt(vUv, dN).y));
      col = mix(col, vec3(1.02, 1.03, 1.04), clamp(edge * uHalo * 1.15, 0.0, 1.0));
    }
  }
  // negative alpha is not ink: it says "wet", and goes through to the print untouched
  fragColor = vec4(col, sc.a < 0.0 ? sc.a : ink);
}
`;

// ------------------------------------------------------------------ gouache (full size, optional)
const GOUACHE_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uHdr;
uniform vec2 uRes;
uniform float uTime;
uniform float uMoundTop;
uniform float uGouacheOff;
${CAMERA_GLSL}

const vec3 LUMA = vec3(0.299, 0.587, 0.114);
// work in a compressed space so one blazing petal does not own the statistics
vec3 squash(vec3 c) { vec3 cc = clamp(c, 0.0, 8.0); return cc / (1.0 + cc); }
vec3 unsquash(vec3 c) { return c / max(1.0 - c, 0.11); }

void main() {
  vec4 c0 = texture(uHdr, vUv);
  float depth = texture(uDepth, vUv).r;
  if (depth >= 0.99999) { fragColor = c0; return; }
  vec3 wp = worldAt(vUv, depth);
  float dist = length(wp - uCamPos);
  // only the far carpet: flower-height pixels beyond about 14 m
  float mask = smoothstep(11.5, 17.0, dist) * (1.0 - smoothstep(0.95, 1.5, wp.y - uMoundTop)) * (1.0 - max(c0.a, 0.0)) * (1.0 - uGouacheOff);
  if (mask < 0.01) { fragColor = c0; return; }

  float zc = viewZ(depth);
  vec3 s0 = squash(c0.rgb);
  vec2 px = 1.0 / uRes;
  float s = uRes.y / 900.0;
  // which way the picture runs here: strokes follow the edges, not cross them
  float lx = dot(squash(texture(uHdr, vUv + vec2(px.x * 1.5, 0.0)).rgb) - squash(texture(uHdr, vUv - vec2(px.x * 1.5, 0.0)).rgb), LUMA);
  float ly = dot(squash(texture(uHdr, vUv + vec2(0.0, px.y * 1.5)).rgb) - squash(texture(uHdr, vUv - vec2(0.0, px.y * 1.5)).rgb), LUMA);
  float gl = length(vec2(lx, ly));
  // with no clear edge, smoothly fall back to laying the stroke along the ground's recession (no hard angle snap)
  vec2 gdir = normalize(mix(vec2(0.0, 1.0), vec2(lx, ly) / max(gl, 1e-4), smoothstep(0.008, 0.032, gl)));
  vec2 tang = vec2(-gdir.y, gdir.x);
  float radius = mix(2.2, 4.6, smoothstep(14.0, 40.0, dist)) * s;
  vec2 ax = tang * radius * 1.55 * px;   // long along the stroke
  vec2 ay = gdir * radius * 0.72 * px;   // short across it

  // Depth-aware soft-weighted Kuwahara: rejects sky/pillar/Arima samples across depth discontinuities
  // so blazing shaft air and dark ink silhouettes never smear blotches into the far flowers.
  vec3 wSum = vec3(0.0);
  float totalW = 0.0;
  for (int q = 0; q < 4; q++) {
    vec2 sx = (q == 0 || q == 3) ? ax : -ax;
    vec2 sy = (q < 2) ? ay : -ay;
    vec3 m = vec3(0.0);
    vec3 m2 = vec3(0.0);
    for (int j = 0; j < 3; j++) {
      for (int i = 0; i < 3; i++) {
        vec2 qUv = vUv + sx * (float(i) * 0.5) + sy * (float(j) * 0.5);
        vec4 qHdr = texture(uHdr, qUv);
        float qDepth = texture(uDepth, qUv).r;
        float zq = viewZ(qDepth);
        float sameDepth = qDepth < 0.99999 ? exp(-abs(zq - zc) / max(zc * 0.16, 0.8)) : 0.0;
        float notInk = 1.0 - clamp(qHdr.a * 4.0, 0.0, 1.0);
        vec3 v = mix(s0, squash(qHdr.rgb), sameDepth * notInk);
        m += v;
        m2 += v * v;
      }
    }
    m /= 9.0;
    float var = max(dot(m2 / 9.0 - m * m, vec3(1.0)), 0.0);
    float w = exp(-var * 28.0);
    wSum += m * w;
    totalW += w;
  }
  vec3 best = wSum / max(totalW, 1e-5);
  fragColor = vec4(mix(c0.rgb, unsquash(best), mask), c0.a);
}
`;

// ------------------------------------------------------------------ meter + eye
const METER_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uHdr;
uniform vec2 uStep;
void main() {
  vec3 c = texture(uHdr, vUv + uStep * vec2(-1.0, -1.0)).rgb + texture(uHdr, vUv + uStep * vec2(1.0, -1.0)).rgb
         + texture(uHdr, vUv + uStep * vec2(-1.0, 1.0)).rgb + texture(uHdr, vUv + uStep * vec2(1.0, 1.0)).rgb;
  fragColor = vec4(vec3(dot(c * 0.25, vec3(0.299, 0.587, 0.114))), 1.0);
}
`;

export const METER_W = 64;
export const METER_H = 36;

const EYE_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
out vec4 fragColor;
uniform sampler2D uMeter;
uniform sampler2D uPrev;
uniform float uDt;
uniform float uInit;
uniform float uKey;
uniform float uGlare;   // 0..1: how squarely the shaft sits in view
void main() {
  float sum = 0.0, sum2 = 0.0, wsum = 0.0;
  for (int y = 0; y < ${METER_H}; y++) {
    for (int x = 0; x < ${METER_W}; x++) {
      float L = min(texelFetch(uMeter, ivec2(x, y), 0).r, 6.0);
      vec2 q = (vec2(float(x), float(y)) + 0.5) / vec2(${METER_W}.0, ${METER_H}.0) * 2.0 - 1.0;
      float w = 1.0 - 0.4 * dot(q, q);
      sum += L * w;
      sum2 += L * L * w;
      wsum += w;
    }
  }
  // the eye answers to the bright things in view more than to the average
  float avg = sum / wsum;
  float hot = sum2 / max(sum, 1e-4);
  // ... and most of all to the shaft itself: a small blinding thing closes the iris far more
  // than its share of the picture would suggest
  float metered = avg * 0.55 + hot * 0.45 + uGlare;
  float target = clamp(pow(uKey / max(metered, 0.003), 0.8), 0.5, 5.0);
  float prev = texelFetch(uPrev, ivec2(0), 0).r;
  // the iris closes fast and opens slowly
  float rate = target < prev ? 2.6 : 0.5;
  float e = uInit > 0.5 ? target : mix(prev, target, 1.0 - exp(-uDt * rate));
  fragColor = vec4(e, metered, 0.0, 1.0);
}
`;

// ------------------------------------------------------------------ bloom
const BRIGHT_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uHdr;
uniform sampler2D uEye;
uniform float uAdaptive;
uniform vec2 uStep;
vec3 softBloom(vec3 c) {
  // Smooth soft-knee above paper white (1.0) so swaying sub-pixel petals never pop across a hard cliff
  const float THRESH = 1.0;
  const float KNEE = 0.45;
  float m = max(c.r, max(c.g, c.b));
  float rq = clamp(m - THRESH + KNEE, 0.0, 2.0 * KNEE);
  float soft = (rq * rq) / (4.0 * KNEE + 1e-4);
  float contrib = max(soft, m - THRESH) / max(m, 1e-4);
  vec3 b = c * contrib;
  return b / (1.0 + max(b.r, max(b.g, b.b)) / 7.5);
}
void main() {
  float ev = mix(1.0, texture(uEye, vec2(0.5)).r, uAdaptive);
  // 9-tap Karis-weighted prefilter suppresses sub-pixel HDR firefly shimmering on distant flower filaments
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float k = (i == 0 && j == 0) ? 4.0 : ((i == 0 || j == 0) ? 2.0 : 1.0);
      vec3 c = texture(uHdr, vUv + uStep * vec2(float(i), float(j)) * 0.75).rgb * ev;
      vec3 b = softBloom(c);
      float lum = dot(b, vec3(0.299, 0.587, 0.114));
      float w = k / (1.0 + lum * 0.85);
      acc += b * w;
      wsum += w;
    }
  }
  fragColor = vec4(acc / max(wsum, 1e-4), 1.0);
}
`;

const DOWN_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSrc;
uniform vec2 uStep;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 4.0
         + texture(uSrc, vUv + uStep).rgb + texture(uSrc, vUv - uStep).rgb
         + texture(uSrc, vUv + vec2(uStep.x, -uStep.y)).rgb + texture(uSrc, vUv - vec2(uStep.x, -uStep.y)).rgb;
  fragColor = vec4(c / 8.0, 1.0);
}
`;

const UP_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSrc;    // the blurrier level below
uniform sampler2D uHere;   // this level
uniform vec2 uStep;
uniform float uSrcGain;
uniform float uHereGain;
void main() {
  vec2 s = uStep;
  vec3 c = texture(uSrc, vUv + vec2(-2.0 * s.x, 0.0)).rgb + texture(uSrc, vUv + vec2(2.0 * s.x, 0.0)).rgb
         + texture(uSrc, vUv + vec2(0.0, 2.0 * s.y)).rgb + texture(uSrc, vUv + vec2(0.0, -2.0 * s.y)).rgb
         + (texture(uSrc, vUv + vec2(-s.x, s.y)).rgb + texture(uSrc, vUv + vec2(s.x, s.y)).rgb
          + texture(uSrc, vUv + vec2(s.x, -s.y)).rgb + texture(uSrc, vUv + vec2(-s.x, -s.y)).rgb) * 2.0;
  fragColor = vec4(c / 12.0 * uSrcGain + texture(uHere, vUv).rgb * uHereGain, 1.0);
}
`;

// ------------------------------------------------------------------ retinal burn (half size, on demand)
// The last thing the eye saw before it shut: the bright flowers, keyed out of the frame and
// kept in SCREEN space. rgb = the picture as printed, a = how strongly it burned in.
const BURN_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uHdr;
uniform sampler2D uEye;
uniform float uAdaptive;
uniform float uRedOnly;   // 1: only what was red burns in (the burning field, not the shaft over it)
uniform vec2 uStep;
${LIGHT_COMMON_V2_GLSL}
void main() {
  float ev = mix(1.0, texture(uEye, vec2(0.5)).r, uAdaptive);
  vec3 acc = vec3(0.0);
  float key = 0.0, wsum = 0.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec2 o = vec2(float(i), float(j));
      float w = exp(-dot(o, o) / 3.2);
      vec3 d = displayFromScene(texture(uHdr, vUv + o * uStep).rgb * ev);
      float l = dot(d, vec3(0.299, 0.587, 0.114));
      // pale petals by their light, red ones by their colour
      float k = max(smoothstep(0.11, 0.27, l) * (1.0 - uRedOnly), smoothstep(0.07, 0.24, d.r - max(d.g, d.b)));
      acc += d * w;
      key += k * w;
      wsum += w;
    }
  }
  fragColor = vec4(acc / wsum, key / wsum);
}
`;

// ------------------------------------------------------------------ print (to the screen)
const PRINT_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uHdr;
uniform sampler2D uBloom;
uniform sampler2D uEye;
uniform float uAdaptive;
uniform float uBloomAmt;
uniform float uScreentone;
uniform vec2 uRes;
uniform sampler2D uBurn;
uniform vec4 uEyeFx;     // x blink, y exposure multiplier, z burn positive, w burn negative
${LIGHT_COMMON_V2_GLSL}

const vec3 LUMA = vec3(0.299, 0.587, 0.114);

void main() {
  vec4 h = texture(uHdr, vUv);
  float ink = max(h.a, 0.0);
  // Corpses write alpha <= -0.02 (-0.02 dry, -0.90 wet blood); map -0.02..0 to glossy=0 so dry corpses keep screentone
  float glossy = clamp((-h.a - 0.02) / 0.88, 0.0, 1.0);
  float ev = mix(1.0, texture(uEye, vec2(0.5)).r, uAdaptive) * uEyeFx.y;
  vec3 c = h.rgb * ev;
  float s = uRes.y / 900.0;
  vec2 fp = gl_FragCoord.xy / s;

  // Halation, laid on like a dry brush: where the glow is faint its edge breaks up along
  // diagonal strokes instead of fading as a perfect lens gradient.
  vec3 b = texture(uBloom, vUv).rgb;
  float bl = max(b.r, max(b.g, b.b));
  float stroke = vnoise(vec3(dot(fp, vec2(0.016, 0.011)), dot(fp, vec2(-0.055, 0.080)), 3.0)) * 0.7
               + vnoise(vec3(dot(fp, vec2(0.05, 0.03)), dot(fp, vec2(-0.16, 0.24)), 9.0)) * 0.3;
  b *= mix(0.74 + 0.52 * stroke, 1.0, smoothstep(0.0, 0.5, bl));
  // the glow eats softly over the ink's edges; it does not flood the black
  c += b * (uBloomAmt * (1.0 - ink * 0.6));

  // the one tone curve: everything past paper white resolves to bare paper
  vec3 d = displayFromScene(c);

  // Screentone: below about 0.55 the tone is printed as ink dots on lighter ground whose
  // average is the tone it replaces. The ground keeps the hue, so red stays red.
  if (uScreentone > 0.001) {
    float lum = dot(d, LUMA);
    const float GROUND = 0.58;
    const float INK = 0.045;
    if (lum < GROUND) {
      float period = 5.4 * max(s, 0.8);
      vec2 g = mat2(0.7071, -0.7071, 0.7071, 0.7071) * gl_FragCoord.xy / period;
      float dd = length(fract(g) - 0.5);
      float cover = clamp((GROUND - lum) / (GROUND - INK), 0.0, 1.0);
      float rad = sqrt(cover / 3.14159265) * 1.06;
      float aa = 0.85 / period;
      float dotInk = 1.0 - smoothstep(rad - aa, rad + aa, dd);
      vec3 hue = d / max(lum, 1e-3);
      vec3 ground = mix(vec3(GROUND) * vec3(0.985, 0.995, 1.01), min(hue * GROUND, vec3(1.0)), 0.72);
      vec3 inkCol = mix(vec3(INK) * vec3(0.96, 0.99, 1.05), hue * INK, 0.35);
      vec3 printed = mix(ground, inkCol, dotInk);
      // wet blood is never dotted: it stays a solid, liquid colour
      d = mix(d, printed, uScreentone * (1.0 - ink * 0.9) * (1.0 - glossy * 0.9));
    }
  }

  // Retinal burn, locked to the screen. First the flowers themselves hang over whatever is
  // there now; then they turn into their own negative, a faint dark stain in the flower's
  // shape (a red flower leaves a colder one) that the world slides under as the eye moves.
  if (uEyeFx.z + uEyeFx.w > 0.001) {
    vec4 bt = texture(uBurn, vUv);
    // (what burned in was the brightest thing in a dark frame: it hangs there brighter than it was)
    vec3 after = min(bt.rgb * 1.9 + 0.06, vec3(1.0));
    d = mix(d, max(d, after), clamp(uEyeFx.z * bt.a * 1.3, 0.0, 1.0) * 0.9);
    d *= 1.0 - uEyeFx.w * clamp(bt.a * 1.3, 0.0, 1.0) * mix(vec3(0.30), after * 0.42 + 0.06, 0.6);
  }

  // The lids: an almond that closes from above and below, soft at its edge like lashes.
  if (uEyeFx.x > 0.001) {
    float b = uEyeFx.x * 1.06;
    float bow = (vUv.x * 2.0 - 1.0) * (vUv.x * 2.0 - 1.0);
    float upper = 1.0 - b * 0.5 * (1.0 + 0.34 * bow);
    float lower = b * 0.5 * (1.0 + 0.22 * bow);
    float soft = 0.05 * (1.0 - uEyeFx.x) + 0.004;
    float lid = max(smoothstep(upper - soft, upper + soft * 0.15, vUv.y), 1.0 - smoothstep(lower - soft * 0.15, lower + soft, vUv.y));
    // the picture dims as the lids come together
    d *= 1.0 - 0.55 * uEyeFx.x * uEyeFx.x;
    d = mix(d, vec3(0.0), lid);
    fragColor = vec4(clamp(d, 0.0, 1.0), 1.0);
    if (lid > 0.999) return;
  }

  // cold paper, its tooth, and a breath of dither so dark gradients never band
  float tooth = vnoise(vec3(fp * 0.9, 1.0)) * 0.55 + hash31(vec3(floor(fp * 1.6), 4.0)) * 0.45;
  d *= vec3(0.990, 0.994, 0.996) * (1.0 + (tooth - 0.5) * 0.030);
  d += (hash31(vec3(gl_FragCoord.xy, fract(uTime) * 61.0)) - 0.5) / 255.0;
  fragColor = vec4(clamp(d, 0.0, 1.0), 1.0);
}
`;

const BLOOM_LEVELS = 6;
/** How much each bloom level adds, tight to wide. */
const BLOOM_GAIN = [0.30, 0.26, 0.2, 0.14, 0.07, 0.03];

export function createLensPass(u: V2Uniforms): LensPass {
  const fs = new Fullscreen();
  const size = new THREE.Vector2(2, 2);

  const hdrOpts = {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    generateMipmaps: false,
  } as const;

  const sceneDepth = new THREE.DepthTexture(2, 2, THREE.FloatType);
  const sceneTarget = new THREE.WebGLRenderTarget(2, 2, {
    ...hdrOpts,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: sceneDepth,
    samples: 4,
  });
  sceneTarget.texture.name = 'scene-hdr';

  const air = new THREE.WebGLRenderTarget(1, 1, hdrOpts);
  const hdrA = new THREE.WebGLRenderTarget(2, 2, hdrOpts);
  const hdrB = new THREE.WebGLRenderTarget(2, 2, hdrOpts);
  const meter = new THREE.WebGLRenderTarget(METER_W, METER_H, { ...hdrOpts, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const eye = [0, 1].map(
    () => new THREE.WebGLRenderTarget(1, 1, { ...hdrOpts, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
  );
  const down = Array.from({ length: BLOOM_LEVELS }, () => new THREE.WebGLRenderTarget(1, 1, hdrOpts));
  const up = Array.from({ length: BLOOM_LEVELS - 1 }, () => new THREE.WebGLRenderTarget(1, 1, hdrOpts));

  // ---------------------------------------------------------------- uniforms
  const cam = {
    uDepth: { value: sceneDepth as THREE.Texture },
    uInvViewProj: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uNearFar: { value: new THREE.Vector2(0.1, 100) },
  };
  const state = { bloom: 0.7, screentone: 0.18, halo: 0.8, adaptive: 0, gouache: true };

  const uRes = { value: new THREE.Vector2(2, 2) };
  const uHaloPx = { value: 2.4 };
  const airU = { ...u, ...cam, uFrame: { value: 0 }, uScene: { value: sceneTarget.texture }, uRes, uHaloPx };
  const airMat = passMaterial(AIR_FRAG, airU);

  const developU = {
    ...u,
    ...cam,
    uScene: { value: sceneTarget.texture },
    uAir: { value: air.texture },
    uRes,
    uAirRes: { value: new THREE.Vector2(1, 1) },
    uHalo: { value: 0.8 },
    uHaloPx,
    uHaloSeed: { value: 0 },
    uInkSeed: { value: 0 },
  };
  const developMat = passMaterial(DEVELOP_FRAG, developU);

  const gouacheU = { ...cam, uHdr: { value: hdrA.texture }, uRes: developU.uRes, uTime: u.uTime, uMoundTop: { value: 1.25 }, uGouacheOff: u.uVoid };
  const gouacheMat = passMaterial(GOUACHE_FRAG, gouacheU);

  const meterU = { uHdr: { value: hdrA.texture as THREE.Texture }, uStep: { value: new THREE.Vector2() } };
  const meterMat = passMaterial(METER_FRAG, meterU);
  const eyeU = {
    uMeter: { value: meter.texture },
    uPrev: { value: eye[0].texture },
    uDt: { value: 0.016 },
    uInit: { value: 1 },
    uKey: { value: 0.5 },
    uGlare: { value: 0 },
  };
  const eyeMat = passMaterial(EYE_FRAG, eyeU);

  const brightU = {
    uHdr: { value: hdrA.texture as THREE.Texture },
    uEye: { value: eye[0].texture },
    uAdaptive: { value: 0 },
    uStep: { value: new THREE.Vector2() },
  };
  const brightMat = passMaterial(BRIGHT_FRAG, brightU);
  const downU = { uSrc: { value: null as THREE.Texture | null }, uStep: { value: new THREE.Vector2() } };
  const downMat = passMaterial(DOWN_FRAG, downU);
  const upU = {
    uSrc: { value: null as THREE.Texture | null },
    uHere: { value: null as THREE.Texture | null },
    uStep: { value: new THREE.Vector2() },
    uSrcGain: { value: 1 },
    uHereGain: { value: 1 },
  };
  const upMat = passMaterial(UP_FRAG, upU);

  const printU = {
    ...u,
    uHdr: { value: hdrA.texture as THREE.Texture },
    uBloom: { value: up[0].texture },
    uEye: { value: eye[0].texture },
    uAdaptive: { value: 0 },
    uBloomAmt: { value: 0.7 },
    uScreentone: { value: 0.18 },
    uRes: developU.uRes,
    uBurn: { value: null as THREE.Texture | null },
    uEyeFx: { value: new THREE.Vector4(0, 1, 0, 0) },
  };
  const printMat = passMaterial(PRINT_FRAG, printU);

  const burn = new THREE.WebGLRenderTarget(1, 1, { ...hdrOpts, type: THREE.UnsignedByteType });
  burn.texture.name = 'retinal-burn';
  const burnU = {
    ...u,
    uHdr: { value: hdrA.texture as THREE.Texture },
    uEye: { value: eye[0].texture },
    uAdaptive: { value: 0 },
    uRedOnly: { value: 0 },
    uStep: { value: new THREE.Vector2() },
  };
  const burnMat = passMaterial(BURN_FRAG, burnU);
  printU.uBurn.value = burn.texture;
  const eyeFx = { blink: 0, ev: 1, burnPos: 0, burnNeg: 0 };
  let wantBurn = false;

  const viewProj = new THREE.Matrix4();
  const toShaft = new THREE.Vector3();
  const forward = new THREE.Vector3();
  let eyeIndex = 0;
  let frame = 0;
  let wasAdaptive = false;
  const readBuf = new Float32Array(4);

  return {
    sceneTarget,
    setSize(width, height) {
      const w = Math.max(2, Math.floor(width));
      const h = Math.max(2, Math.floor(height));
      if (size.x === w && size.y === h) return;
      size.set(w, h);
      sceneTarget.setSize(w, h);
      hdrA.setSize(w, h);
      hdrB.setSize(w, h);
      const aw = Math.max(1, Math.ceil(w / 2));
      const ah = Math.max(1, Math.ceil(h / 2));
      air.setSize(aw, ah);
      burn.setSize(aw, ah);
      developU.uRes.value.set(w, h);
      developU.uAirRes.value.set(aw, ah);
      let bw = aw;
      let bh = ah;
      for (let i = 0; i < BLOOM_LEVELS; i++) {
        down[i].setSize(bw, bh);
        if (i < BLOOM_LEVELS - 1) up[i].setSize(bw, bh);
        bw = Math.max(1, Math.ceil(bw / 2));
        bh = Math.max(1, Math.ceil(bh / 2));
      }
    },
    apply(p) {
      state.bloom = p.bloom;
      state.screentone = p.screentone;
      state.halo = p.halo;
      state.adaptive = p.adaptive ? 1 : 0;
      state.gouache = p.gouache;
    },
    render(renderer, camera, dt) {
      frame++;
      viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      cam.uInvViewProj.value.copy(viewProj).invert();
      cam.uCamPos.value.copy(camera.position);
      cam.uNearFar.value.set(camera.near, camera.far);
      const prevAutoClear = renderer.autoClear;
      renderer.autoClear = false;

      const s = size.y / 900;
      uHaloPx.value = Math.max(1.6, 2.5 * s);

      // air
      airU.uFrame.value = frame % 64;
      fs.render(renderer, airMat, air);

      // develop
      developU.uHalo.value = state.halo * Math.min(1, u.uEssence.value * 1.6) * u.uFigure.value.w;
      // the gap line redraws itself on nines, like a hand-inked edge
      developU.uHaloSeed.value = Math.floor(u.uFigTime.value * 9) * 3.7;
      // the pen line on the dead is re-inked on nines
      developU.uInkSeed.value = Math.floor(u.uTime.value * 9) % 97;
      fs.render(renderer, developMat, hdrA);

      // gouache
      let hdr = hdrA;
      if (state.gouache) {
        fs.render(renderer, gouacheMat, hdrB);
        hdr = hdrB;
      }

      // meter + eye
      if (state.adaptive > 0.5) {
        meterU.uHdr.value = hdr.texture;
        meterU.uStep.value.set(0.25 / METER_W, 0.25 / METER_H);
        fs.render(renderer, meterMat, meter);
        const prev = eye[eyeIndex];
        const next = eye[1 - eyeIndex];
        eyeU.uPrev.value = prev.texture;
        eyeU.uDt.value = dt;
        eyeU.uInit.value = wasAdaptive ? 0 : 1;
        // Glare: the shaft blinds when it is in view AND shining toward the eye (Kaneki's side,
        // looking up it at its source). Walk round behind it, or pan off it, and it is only a
        // lit column of air: the iris opens and the cavern bleaches out.
        toShaft.copy(u.uBeamFoot.value).addScaledVector(u.uBeamDir.value, 3.5).sub(camera.position);
        const dist = toShaft.length();
        camera.getWorldDirection(forward);
        const fov = THREE.MathUtils.degToRad(camera.fov);
        const inView = THREE.MathUtils.smoothstep(toShaft.normalize().dot(forward), Math.cos(fov * 1.05), Math.cos(fov * 0.4));
        const b = u.uBeamDir.value;
        const intoLight = (forward.x * b.x + forward.z * b.z) / Math.max(1e-4, Math.hypot(forward.x, forward.z) * Math.hypot(b.x, b.z));
        const facing = THREE.MathUtils.smoothstep(intoLight, -0.3, 0.8);
        eyeU.uGlare.value = inView * facing * Math.min(1, 14 / Math.max(dist, 1)) * (u.uBeamPower.value / 6.5) * (0.35 + 0.45 * Math.min(u.uBeamVis.value, 1.5));
        fs.render(renderer, eyeMat, next);
        eyeIndex = 1 - eyeIndex;
      }
      wasAdaptive = state.adaptive > 0.5;
      const eyeTex = eye[eyeIndex].texture;

      // bloom
      if (state.bloom > 0.001) {
        brightU.uHdr.value = hdr.texture;
        brightU.uEye.value = eyeTex;
        brightU.uAdaptive.value = state.adaptive;
        brightU.uStep.value.set(1 / size.x, 1 / size.y);
        fs.render(renderer, brightMat, down[0]);
        for (let i = 1; i < BLOOM_LEVELS; i++) {
          downU.uSrc.value = down[i - 1].texture;
          downU.uStep.value.set(1 / down[i - 1].width, 1 / down[i - 1].height);
          fs.render(renderer, downMat, down[i]);
        }
        // back up the chain: each level adds its own share on top of the blurrier ones below it
        let below: THREE.WebGLRenderTarget = down[BLOOM_LEVELS - 1];
        for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
          upU.uSrc.value = below.texture;
          upU.uHere.value = down[i].texture;
          upU.uStep.value.set(0.5 / below.width, 0.5 / below.height);
          upU.uSrcGain.value = i === BLOOM_LEVELS - 2 ? BLOOM_GAIN[BLOOM_LEVELS - 1] : 1;
          upU.uHereGain.value = BLOOM_GAIN[i];
          fs.render(renderer, upMat, up[i]);
          below = up[i];
        }
      }

      // retinal burn: taken from this frame, before the lids
      if (wantBurn) {
        wantBurn = false;
        burnU.uHdr.value = hdr.texture;
        burnU.uEye.value = eyeTex;
        burnU.uAdaptive.value = state.adaptive;
        burnU.uStep.value.set(1.6 / size.x, 1.6 / size.y);
        fs.render(renderer, burnMat, burn);
      }

      // print
      printU.uEyeFx.value.set(eyeFx.blink, eyeFx.ev, eyeFx.burnPos, eyeFx.burnNeg);
      printU.uHdr.value = hdr.texture;
      printU.uEye.value = eyeTex;
      printU.uAdaptive.value = state.adaptive;
      printU.uBloomAmt.value = state.bloom > 0.001 ? state.bloom * 1.6 : 0;
      printU.uScreentone.value = state.screentone;
      fs.render(renderer, printMat, null);

      renderer.autoClear = prevAutoClear;
    },
    eye: eyeFx,
    captureBurn(redOnly = false) {
      wantBurn = true;
      burnU.uRedOnly.value = redOnly ? 1 : 0;
    },
    readExposure(renderer) {
      renderer.readRenderTargetPixels(eye[eyeIndex], 0, 0, 1, 1, readBuf);
      return { exposure: readBuf[0], metered: readBuf[1] };
    },
  };
}
