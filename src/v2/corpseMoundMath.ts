/**
 * Shared analytical heightfield of the clearing for Chapter #138, "Corpse Orchid".
 *
 * The mound is BAKED: it is the ground from the first frame, in both states. In the delusion the
 * spider lilies are planted on it and Arima stands on its crest; in reality ("IT WAS AN
 * EXORBITANT AMOUNT OF... DEATH.") the same surface is the top of the heap of bodies. Nothing
 * ever rises out of a flat floor: only what covers the mound changes.
 *
 * Shape: a low pocket at Kaneki's boots, a long slope climbing away from him, a ridge running
 * across the clearing through Arima that swings toward the viewer and climbs on camera right
 * (the diagonal of Ishida's spread), a knoll under Arima's boots, and a fast fall into the white
 * behind him.
 */
import * as THREE from 'three';
import { CONDUITS, FIGURE, PILLARS, POV_EYE } from '../scene/layout.ts';

export const ARIMA_MOUND_X = FIGURE.x;
export const ARIMA_MOUND_Z = FIGURE.z;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

/**
 * Where the top of the real heap is under Arima's boots: `arimaY` in public/corpses/ragdoll-meta.json,
 * measured by tools/bake-ragdoll-pile.mjs on the settled bodies. His soles are here in both states.
 */
export const ARIMA_CREST_Y = 1.630918;

/** The ragdolls were dropped on a floor this far under `moundBaseHeight` (the bake's `ground`). */
export const PILE_FLOOR_DROP = 0.32;

/**
 * The mound as it was sculpted, before the real heap was measured. The ragdoll bake drops its
 * bodies on this (minus PILE_FLOOR_DROP), so it must not change when `ARIMA_CREST_Y` does.
 */
export function moundBaseHeight(x: number, z: number): number {
  // a low pocket at Kaneki's feet: the eye stays well above the foreground
  const eyeDist = Math.hypot((x - POV_EYE[0]) * 0.85, z - (POV_EYE[2] - 0.5));
  const eyeClear = smooth(0.9, 5.2, eyeDist);

  // the ridge: across the clearing through Arima, nearer the viewer and higher on camera right
  const rx = clamp(x - FIGURE.x, -12, 13);
  const ridgeZ = FIGURE.z - 0.35 + 0.2 * rx;
  const dz = z - ridgeZ;
  // long slope toward the viewer, a quicker fall into the white behind
  const ridgeBand = Math.exp(-(dz * dz) / (dz > 0 ? 34 : 15));
  const ridgeSide = smooth(-15.5, -4.5, rx) * smooth(17, 8.5, rx);
  const ridge = (0.4 + 0.028 * clamp(rx, -7, 9)) * ridgeBand * ridgeSide;

  // the knoll under Arima's boots, so he stands on a true local crest
  const dA = Math.hypot((x - FIGURE.x) * 0.8, z - FIGURE.z);
  const knoll = 0.46 * Math.exp(-(dA * dA) / 5.0);

  // the shoulder on camera right, in front of the conduits: the near end of the diagonal
  const shoulder = 0.42 * Math.exp(-(((x - 6.4) / 3.3) ** 2 + ((z + 1.6) / 3.8) ** 2));

  // the near heap on camera right: what "Death Horizon" looks up at, the high end of the diagonal
  const nearHeap = 0.78 * Math.exp(-(((x - 4.7) / 2.3) ** 2 + ((z - 3.3) / 2.4) ** 2));

  // the body of the heap between Kaneki and the ridge
  const mid = 0.26 * smooth(9.6, 2.5, z) * smooth(-18, -9, z);

  // heaps, never a smooth ramp
  const lumps =
    0.1 * Math.sin(x * 0.52 + z * 0.31) * Math.cos(z * 0.43 - x * 0.19) +
    0.06 * Math.sin(x * 1.13 - z * 0.87 + 1.4) +
    0.035 * Math.cos(x * 2.05 + z * 1.72 + 0.6);

  // a collar slumped against each column
  let collar = 0;
  for (const p of PILLARS) {
    const r = Math.hypot(x - p.x, z - p.z);
    const outer = 1.65 * p.s;
    if (r < outer + 3.4) collar += 0.18 * Math.exp(-Math.pow((r - (outer + 0.5)) / 1.5, 2));
  }

  const fieldMask = smooth(20.5, 13.5, Math.abs(x)) * smooth(-26.0, -14.0, z) * smooth(13.5, 8.5, z);
  const lumpK = 1 - 0.75 * Math.exp(-(dA * dA) / 3.0);
  const base = (0.1 + mid + ridge + knoll + shoulder + nearHeap + lumps * lumpK + collar) * (0.16 + 0.84 * eyeClear) * fieldMask;
  return Math.max(0, base);
}

const CREST_LIFT = ARIMA_CREST_Y - moundBaseHeight(FIGURE.x, FIGURE.z);

/**
 * Continuous mound surface height in metres at world (x, z): the sculpted mound, with the
 * knoll under Arima raised to the crest the real bodies settled into (four of them, stacked
 * where he stands), so the flowers he stands on in the delusion are exactly as high as the
 * backs he stands on in reality. The lift has the measured shape of that stack: all of it
 * under his soles, a third of it at half a metre, none at a metre.
 */
export function moundHeight(x: number, z: number): number {
  const d2 = (x - FIGURE.x) ** 2 + (z - FIGURE.z) ** 2;
  return moundBaseHeight(x, z) + (d2 < 9 ? CREST_LIFT * Math.exp(-d2 / 0.3) : 0);
}

/** Surface normal of moundHeight(x, z) via central differences. */
export function moundNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.22;
  const hx = moundHeight(x + e, z) - moundHeight(x - e, z);
  const hz = moundHeight(x, z + e) - moundHeight(x, z - e);
  return out.set(-hx / (2 * e), 1, -hz / (2 * e)).normalize();
}

/** True if (x, z) is safely outside every pillar & conduit column with given extra margin (m). */
export function isOutsideSteel(x: number, z: number, margin = 0.45): boolean {
  for (const p of PILLARS) {
    const r = 1.62 * p.s + margin;
    if ((x - p.x) ** 2 + (z - p.z) ** 2 < r * r) return false;
  }
  for (const c of CONDUITS) {
    const r = 0.3 * c.s + margin * 0.6;
    if ((x - c.x) ** 2 + (z - c.z) ** 2 < r * r) return false;
  }
  return true;
}

/** The square of ground the mound map covers (it is flat, y = 0, everywhere outside). */
export const MOUND_RECT = { x0: -24, z0: -30, size: 48, texels: 384 } as const;

/** The mound as a texture (red = height in metres), so shaders can ask how high the ground is. */
export function createMoundMap(): THREE.DataTexture {
  const n = MOUND_RECT.texels;
  const data = new Uint16Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = MOUND_RECT.x0 + ((i + 0.5) / n) * MOUND_RECT.size;
      const z = MOUND_RECT.z0 + ((j + 0.5) / n) * MOUND_RECT.size;
      data[j * n + i] = THREE.DataUtils.toHalfFloat(moundHeight(x, z));
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The wave field of "Flowers Bloom Into Bodies": every ground point has a field value (about
 * its distance from Arima's boots in metres, broken into painterly ink-blot islands), and two
 * fronts cross that field outward from him:
 *   the STAIN front  a red tide through the white lilies. It runs ahead on its own.
 *   the BODY front   where the flowers flare, shed, and are the dead. It is the Reality slider.
 * Both are plain numbers in field units, so the reveal can author them as a score.
 */
export const WAVE = {
  /** Body front at Reality 0 and at Reality 1 (field units). Everything Kaneki's eye sees lies between -3 and 18. */
  start: -7.5,
  end: 36,
  /** A point turns over this far ahead of a front and 0.75 of it behind: 7.35 units in all. */
  band: 4.2,
  /** The stain front when nothing is stained, and when everything is. */
  stainNone: -60,
  stainAll: 24,
} as const;

const smooth01 = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Where the body front stands for a Reality value (the shader's own mapping). */
export function frontOfReality(reality: number): number {
  return WAVE.start + (WAVE.end - WAVE.start) * smooth01((reality - 0.01) / 0.98);
}

/** The Reality value that puts the body front at `front` field units (inverse of frontOfReality). */
export function realityOfFront(front: number): number {
  const y = Math.min(1, Math.max(0, (front - WAVE.start) / (WAVE.end - WAVE.start)));
  return 0.01 + 0.98 * (0.5 - Math.sin(Math.asin(1 - 2 * y) / 3));
}

/**
 * The stain front that goes with a Reality value when nobody is directing it (the slider
 * scrubbed by hand): it leads the bodies by about nine units, so each clump flushes red,
 * then flares, then sheds.
 */
export function stainFrontOfReality(reality: number): number {
  if (reality <= 0) return WAVE.stainNone;
  return frontOfReality(reality) + 9 * smooth01(reality / 0.12);
}

/**
 * realityWaveAt(xz, reality[, off]) for a ground point:
 *   x = local reality 0..1 (0 = flowers, 1 = the dead are here)
 *   y = the crest: the over-bloom pulse, peaking where flowers swell and shed into bodies
 *   z = local stain 0..1 (how far the red tide has taken the flowers here; never behind x)
 * `off` shifts the point's field value, so a bulb clump can run up to a second early or late.
 */
export const REALITY_WAVE_GLSL = /* glsl */ `
uniform float uStainFront;   // field units: the red tide running ahead of the bodies
const float WAVE_BAND = ${WAVE.band.toFixed(2)};
const float WAVE_SPAN = ${(WAVE.band * 1.75).toFixed(3)};
// about the distance from Arima standing in the crimson pool (1.0, -7.2), in large organic
// blotches so irregular islands open across the field instead of a ring
float realityFieldAt(vec2 xz) {
  vec2 d = xz - vec2(1.0, -7.2);
  float dist = length(d * vec2(0.88, 1.0));
  float patch1 = sin(xz.x * 0.29 + xz.y * 0.21 + 0.7) * 3.1 + cos(xz.x * 0.23 - xz.y * 0.31) * 2.4;
  float patch2 = sin(xz.x * 0.67 - xz.y * 0.53 + 2.1) * 1.65 + cos(xz.x * 0.91 + xz.y * 0.77) * 0.95;
  float patch3 = sin(xz.x * 1.75 + xz.y * 1.45) * 0.48;
  return dist + patch1 + patch2 + patch3;
}
// where the body front stands for a Reality value
float realityFrontOf(float reality) {
  return mix(${WAVE.start.toFixed(1)}, ${WAVE.end.toFixed(1)}, smoothstep(0.01, 0.99, reality));
}
// a point's place in a front's passing: 0 as the front's leading edge reaches it, 1 once it has
// turned over, and on past 1 for as long again as the front keeps going
float wavePhase(float front, float field) { return (front + WAVE_BAND * 0.75 - field) / WAVE_SPAN; }
// how far a front has taken a point, 0..1
float waveLocal(float front, float field) { return smoothstep(0.0, 1.0, wavePhase(front, field)); }
vec3 realityWaveAt(vec2 xz, float reality, float off) {
  if (reality >= 0.999) return vec3(1.0, 0.0, 1.0);
  float field = realityFieldAt(xz) + off;
  float stain = waveLocal(uStainFront, field);
  if (reality <= 0.001) return vec3(0.0, 0.0, stain);
  float front = realityFrontOf(reality);
  // the whole clearing finishes cleanly near reality = 1
  float localR = max(waveLocal(front, field), smoothstep(0.90, 1.0, reality));
  float crest = exp(-pow((field - (front + 0.6)) / 2.6, 2.0)) * smoothstep(0.0, 0.08, reality) * (1.0 - smoothstep(0.92, 1.0, reality));
  return vec3(localR, crest, max(stain, localR));
}
vec3 realityWaveAt(vec2 xz, float reality) { return realityWaveAt(xz, reality, 0.0); }
`;
