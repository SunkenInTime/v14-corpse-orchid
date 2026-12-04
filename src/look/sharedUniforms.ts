import * as THREE from 'three';
import { PATCHES } from '../geometry/pillarLayout.ts';
import { FIGURE } from '../scene/layout.ts';
import type { LookParams } from './params.ts';

/** Shadow/contact casters on the floor and the lily carpet: pillars first, then conduits. */
export const MAX_CASTERS = 12;
export const MAX_PATCHES = 8;

/**
 * One set of uniform objects shared BY REFERENCE by every material in the scene.
 * Materials spread these into their own `uniforms` (`{ ...shared, uSeed: { value } }`),
 * so a single write here reaches every shader on the next frame.
 */
export interface SharedUniforms {
  [name: string]: THREE.IUniform;
  /** Crimson Bloom, 0..1: how far the red has spread through the white field. */
  uCrimson: THREE.IUniform<number>;
  /** Where the red grows first, as a 0..1 rank over the field (see lilyField.ts). Set by the lily field. */
  uCrimsonMap: THREE.IUniform<THREE.Texture | null>;
  /** xz of the crimson map's (0,0) corner, and 1 / its size in metres. */
  uCrimsonRect: THREE.IUniform<THREE.Vector4>;
  /** Seconds since start. */
  uTime: THREE.IUniform<number>;
  uBristle: THREE.IUniform<number>;
  uShape: THREE.IUniform<number>;
  uHue: THREE.IUniform<number>;
  uMetal: THREE.IUniform<number>;
  uWet: THREE.IUniform<number>;
  uAlgae: THREE.IUniform<number>;
  /** Lily wind sway amount, 1 = designed look. */
  uWind: THREE.IUniform<number>;
  /** Fog / haze density multiplier, 1 = designed look. */
  uFog: THREE.IUniform<number>;
  /** White light exposure multiplier, 1 = designed look. */
  uExposure: THREE.IUniform<number>;
  /** vec4[MAX_PATCHES]: angle, centreY, arcWidth, height (pillar local space). */
  uPatches: THREE.IUniform<THREE.Vector4[]>;
  /** vec4[MAX_CASTERS]: world x, world z, base radius, shaft radius. Unused slots are radius 0. */
  uCasters: THREE.IUniform<THREE.Vector4[]>;
  /** God Ray intensity on the stranger, 1 = designed look. */
  uGodRay: THREE.IUniform<number>;
  /** The stranger: world x, z of his feet, unused, 1 when he is in the scene (0 hides his light pool). */
  uFigure: THREE.IUniform<THREE.Vector4>;
  /** Drawing-buffer size in pixels. */
  uResolution: THREE.IUniform<THREE.Vector2>;
}

export function createSharedUniforms(params: LookParams): SharedUniforms {
  const patches = PATCHES.slice(0, MAX_PATCHES).map((p) => new THREE.Vector4(p.ang, p.y, p.w, p.h));
  while (patches.length < MAX_PATCHES) patches.push(new THREE.Vector4(0, -100, 0, 0));
  const casters = Array.from({ length: MAX_CASTERS }, () => new THREE.Vector4(0, 0, 0, 0));
  return {
    uCrimson: { value: params.crimson },
    uCrimsonMap: { value: null },
    uCrimsonRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    uTime: { value: 0 },
    uBristle: { value: params.bristle },
    uShape: { value: params.shape },
    uHue: { value: params.hue },
    uMetal: { value: params.metal },
    uWet: { value: params.wet },
    uAlgae: { value: params.algae },
    uWind: { value: params.wind },
    uFog: { value: params.fog },
    uExposure: { value: params.exposure },
    uPatches: { value: patches },
    uCasters: { value: casters },
    uGodRay: { value: params.godRay },
    uFigure: { value: new THREE.Vector4(FIGURE.x, FIGURE.z, 0, 1) },
    uResolution: { value: new THREE.Vector2(1, 1) },
  };
}

export function applyLookParams(shared: SharedUniforms, params: LookParams): void {
  shared.uCrimson.value = params.crimson;
  shared.uBristle.value = params.bristle;
  shared.uShape.value = params.shape;
  shared.uHue.value = params.hue;
  shared.uMetal.value = params.metal;
  shared.uWet.value = params.wet;
  shared.uAlgae.value = params.algae;
  shared.uWind.value = params.wind;
  shared.uFog.value = params.fog;
  shared.uExposure.value = params.exposure;
  shared.uGodRay.value = params.godRay;
}
