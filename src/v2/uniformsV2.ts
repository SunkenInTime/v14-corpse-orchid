import * as THREE from 'three';
import { LOOK_PRESETS } from '../look/params.ts';
import { createSharedUniforms, type SharedUniforms } from '../look/sharedUniforms.ts';
import { MOUND_RECT, WAVE, createMoundMap, stainFrontOfReality } from './corpseMoundMath.ts';
import { BEAM, PLAN } from './layoutV2.ts';
import type { V2Params } from './params.ts';

/**
 * One set of uniform objects shared BY REFERENCE by every v2 material, exactly like v1's
 * SharedUniforms (which it extends, at the approved 'V14 Clearing' values, so the v1 brush,
 * noise and crimson chunks keep working). Spread it into a material's `uniforms`.
 */
export interface V2Uniforms extends SharedUniforms {
  uCavernDark: THREE.IUniform<number>;
  uBeamVis: THREE.IUniform<number>;
  uRedInShadow: THREE.IUniform<number>;
  uEssence: THREE.IUniform<number>;
  /** Time for Arima's coat hem and edge: uTime, or uTime held on nines when "9fps Step" is on. */
  uFigTime: THREE.IUniform<number>;
  /** 1 while "Arima 9fps Step" is on (his inked edge may boil), else 0. */
  uFigStep: THREE.IUniform<number>;
  /** Lily stepped animation (Spider-Verse on 2s): x = enabled (0/1), y = fps (default 12), z = clump stagger (0/1). */
  uLilyStep: THREE.IUniform<THREE.Vector3>;
  /** Ambient ("well light") level at the ground, 1 = bright clearing. Derived from Cavern Dark. */
  uWellFloor: THREE.IUniform<number>;
  /** Ambient level in the canopy: 1 until the cavern is nearly closed, then the roof goes dark too. Derived. */
  uWellTop: THREE.IUniform<number>;
  /** Shaft irradiance on a surface facing it, in paper whites. Derived from Cavern Dark. */
  uBeamPower: THREE.IUniform<number>;
  /** Unit vector from the scene toward the shaft's source. */
  uBeamDir: THREE.IUniform<THREE.Vector3>;
  /** Where the shaft's axis meets the ground. */
  uBeamFoot: THREE.IUniform<THREE.Vector3>;
  /** x core radius, y outer radius, z shadow map half extent, w shadow depth range (all metres). */
  uBeamShape: THREE.IUniform<THREE.Vector4>;
  /** World position -> shadow map uv (xy) and depth (z), all 0..1. Set by the light rig. */
  uBeamMatrix: THREE.IUniform<THREE.Matrix4>;
  /** Depth of the scene seen from the shaft (sampler2DShadow). Set by the light rig. */
  uBeamShadow: THREE.IUniform<THREE.Texture | null>;
  /** Plan-view light map (see lightRig.ts). Set by the light rig. */
  uPlanMap: THREE.IUniform<THREE.Texture | null>;
  /** xz of the plan map's (0,0) corner, and 1 / its size in metres. */
  uPlanRect: THREE.IUniform<THREE.Vector4>;
  /** Reality, 0 = the spider-lily delusion .. 1 = "an exorbitant amount of death". */
  uReality: THREE.IUniform<number>;
  /**
   * The white void: sky and columns erased toward bare paper. voidOf(Reality) while the slider
   * is scrubbed by hand; the reveal drives it on its own (see ScoreDrive).
   */
  uVoid: THREE.IUniform<number>;
  /** In the dark the flowers burn: 0..1, how much the crest of the bloom is its own scarlet light. Reveal only. */
  uEmber: THREE.IUniform<number>;
  /** The red tide through the white lilies, in wave-field units (see corpseMoundMath.ts WAVE). */
  uStainFront: THREE.IUniform<number>;
  /** Overripening, 0..1: petals droop past their curl and the red deepens. Driven by the reveal. */
  uWilt: THREE.IUniform<number>;
  /** The lilies' wind clock, seconds. It is uTime until the reveal slows it and holds it. */
  uWindTime: THREE.IUniform<number>;
  /** Blood Chroma, 0 = monochrome ink .. 1 = arterial crimson: the slider, times the reveal's blood gate. */
  uBloodChroma: THREE.IUniform<number>;
  /** The Last Sway: 0 = the hero hand still holds the lily's last wind step, 1 = dead still. */
  uLastSway: THREE.IUniform<number>;
  /** Height of the baked mound (red, metres) over uMoundRect. */
  uMoundMap: THREE.IUniform<THREE.Texture | null>;
  /** xz of the mound map's (0,0) corner, and 1 / its size in metres. */
  uMoundRect: THREE.IUniform<THREE.Vector4>;
  /** The heap seen from above: red = height of its top, green = that height blurred. Set by the corpse field. */
  uPileMap: THREE.IUniform<THREE.Texture | null>;
  /** xz of the pile map's (0,0) corner, and 1 / its size in metres. */
  uPileRect: THREE.IUniform<THREE.Vector4>;
  /** x: bodies below this height are clipped (the pool's mirror pass); y: 1 during that pass. */
  uMirror: THREE.IUniform<THREE.Vector2>;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Ground-level ambient for a Cavern Dark value: 1, then 0.06 at 0.78, 0.022 at 0.94, 0.015 at 1. */
export const wellFloor = (dark: number): number => Math.exp(-4.2 * Math.pow(Math.max(0, dark), 1.6));
/** The canopy stays paper white through the well looks, and only closes over in a dark room: 1, 0.8 at 0.86, 0.29 at 0.94, 0.1 at 1. */
export const wellTop = (dark: number): number => 1 - 0.9 * smooth(0.8, 1, dark);
/** In a bright room the shaft is only a little brighter than the air; in the dark it is everything. */
export const beamPower = (dark: number): number => 1.5 + 5.0 * smooth(0, 0.9, dark);

/** How far the white void has opened for a Reality value. */
export const voidOf = (reality: number): number => smooth(0.45, 0.97, reality);
/** In the void the ground is lit by bare paper on every side; Cavern Dark still dims it. */
export const voidFloor = (dark: number): number => 0.52 * Math.exp(-3.0 * Math.pow(Math.max(0, dark), 1.8));

export function createV2Uniforms(params: V2Params): V2Uniforms {
  const shared = createSharedUniforms({ ...LOOK_PRESETS.clearing.params, crimson: params.crimson, wind: params.wind });
  return {
    ...shared,
    uCavernDark: { value: params.dark },
    uBeamVis: { value: params.beam },
    uRedInShadow: { value: params.redShadow },
    uEssence: { value: params.essence },
    uFigTime: { value: 0 },
    uFigStep: { value: params.step9 ? 1 : 0 },
    uLilyStep: { value: new THREE.Vector3(params.wind2s ? 1 : 0, params.lilyFps, params.windStagger ? 1 : 0) },
    uWellFloor: { value: wellFloor(params.dark) },
    uWellTop: { value: wellTop(params.dark) },
    uBeamPower: { value: beamPower(params.dark) },
    uBeamDir: { value: new THREE.Vector3(...BEAM.dir) },
    uBeamFoot: { value: new THREE.Vector3(...BEAM.foot) },
    uBeamShape: { value: new THREE.Vector4(BEAM.coreR, BEAM.outerR, BEAM.shadowHalf, BEAM.far - BEAM.near) },
    uBeamMatrix: { value: new THREE.Matrix4() },
    uBeamShadow: { value: null },
    uPlanMap: { value: null },
    uPlanRect: { value: new THREE.Vector4(PLAN.x0, PLAN.z0, 1 / PLAN.size, 1 / PLAN.size) },
    uReality: { value: params.reality },
    uVoid: { value: voidOf(params.reality) },
    uEmber: { value: 0 },
    uStainFront: { value: stainFrontOfReality(params.reality) },
    uWilt: { value: 0 },
    uWindTime: { value: 0 },
    uBloodChroma: { value: params.blood },
    uLastSway: { value: 1 },
    uMoundMap: { value: createMoundMap() },
    uMoundRect: { value: new THREE.Vector4(MOUND_RECT.x0, MOUND_RECT.z0, 1 / MOUND_RECT.size, 1 / MOUND_RECT.size) },
    uPileMap: { value: null },
    uPileRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uMirror: { value: new THREE.Vector2(-1e4, 0) },
  } as V2Uniforms;
}

/**
 * What the reveal's score drives on its own while it plays, apart from the params. With none
 * of it (null), everything here follows the Reality slider as it always did.
 */
export interface ScoreDrive {
  /** uVoid, 0..1: the columns are rubbed out inside the bleach, not along the body wave. */
  void: number;
  /** uEmber, 0..1. */
  ember: number;
  /** uStainFront, wave-field units. */
  stainFront: number;
  /** 0..1 on top of Blood Chroma: the page develops line, then tone, then red. The slider stays the ceiling. */
  bloodGate: number;
}

/** Write the scene-side controls. The post pass reads its own (bloom, screentone, ...) from the params. */
export function applyV2Params(u: V2Uniforms, p: V2Params, drive: ScoreDrive | null = null): void {
  u.uCavernDark.value = p.dark;
  u.uBeamVis.value = p.beam;
  u.uRedInShadow.value = p.redShadow;
  u.uEssence.value = p.essence;
  u.uCrimson.value = p.crimson;
  u.uWind.value = p.wind;
  const v = drive ? Math.min(1, Math.max(0, drive.void)) : voidOf(p.reality);
  u.uReality.value = p.reality;
  u.uVoid.value = v;
  u.uEmber.value = drive ? Math.min(1, Math.max(0, drive.ember)) : 0;
  u.uStainFront.value = drive ? drive.stainFront : p.reality >= 1 ? WAVE.stainAll : stainFrontOfReality(p.reality);
  u.uBloodChroma.value = p.blood * (drive ? Math.min(1, Math.max(0, drive.bloodGate)) : 1);
  u.uWellFloor.value = wellFloor(p.dark) + (voidFloor(p.dark) - wellFloor(p.dark)) * v;
  u.uWellTop.value = wellTop(p.dark) + (Math.max(wellTop(p.dark), 1 - 0.75 * smooth(0.8, 1, p.dark)) - wellTop(p.dark)) * v;
  u.uBeamPower.value = beamPower(p.dark);
  u.uFigure.value.w = p.arima ? 1 : 0;
  u.uFigStep.value = p.step9 ? 1 : 0;
  u.uLilyStep.value.set(p.wind2s ? 1 : 0, p.lilyFps, p.windStagger ? 1 : 0);
}
