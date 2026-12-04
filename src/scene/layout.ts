/**
 * World layout of the V14 clearing. Metres, +Y up, Kaneki looks down -Z.
 * Left: staggered monumental pillars. Right: conduits with more pillars behind.
 * The centre stays open all the way back into the white.
 */

export interface PillarPlacement {
  x: number;
  z: number;
  /** Rotation about +Y, radians. A local angle `a` (atan2(z, x)) faces world angle `a - rot`. */
  rot: number;
  /** Horizontal scale (height is never scaled). */
  s: number;
  seed: number;
  detail: 'hero' | 'far';
}

export interface ConduitPlacement {
  x: number;
  z: number;
  rot: number;
  s: number;
  seed: number;
}

/** Index of the pillar the "Pillar Bolt Close-Up" camera inspects. */
export const INSPECT_PILLAR = 1;

export const PILLARS: ReadonlyArray<PillarPlacement> = [
  // Rotations of the two hero pillars are chosen so a patch plate faces the camera and the light.
  { x: -5.6, z: -3.4, rot: 1.5, s: 1.12, seed: 1.1, detail: 'hero' },
  { x: -2.2, z: -10.4, rot: 0.5, s: 1.0, seed: 2.7, detail: 'hero' },
  { x: -8.4, z: -17.5, rot: 2.35, s: 1.04, seed: 5.9, detail: 'far' },
  { x: -4.3, z: -26.0, rot: 3.05, s: 1.02, seed: 8.8, detail: 'far' },
  { x: 7.3, z: -15.2, rot: 0.75, s: 0.96, seed: 4.3, detail: 'far' },
  { x: 10.6, z: -27.0, rot: 0.3, s: 1.0, seed: 9.6, detail: 'far' },
  { x: -12.5, z: -31.0, rot: 1.15, s: 0.98, seed: 7.4, detail: 'far' },
];

export const CONDUITS: ReadonlyArray<ConduitPlacement> = [
  { x: 5.05, z: -4.9, rot: 0.0, s: 1.0, seed: 3.2 },
  { x: 5.62, z: -5.3, rot: 0.12, s: 0.85, seed: 6.1 },
  { x: 6.35, z: -6.5, rot: -0.1, s: 1.08, seed: 8.4 },
];

/** World direction the lily wind's gusts blow, on the ground (spiderLilyShader windField's gDir). */
export const GUST_DIR: readonly [number, number] = [-0.86 / Math.hypot(0.86, 0.32), -0.32 / Math.hypot(0.86, 0.32)];

/** Blown-out clearing light, hard from camera right (matches the approved v7 light rig). */
export const KEY_LIGHT_DIR: readonly [number, number, number] = [0.9, 0.4, 0.12];

/** Where Kaneki stands. The lily carpet is densest in front of this point. */
export const POV_EYE: readonly [number, number, number] = [0.35, 1.56, 7.4];

/** A knot of hero flowers the "Spider Lily Macro" camera frames. */
export const MACRO_SPOT: readonly [number, number] = [0.95, 3.3];
/** Where the macro camera sits. No flower grows on it or right in front of its lens. */
export const MACRO_EYE: readonly [number, number, number] = [-0.02, 0.86, 4.02];

/** Spider lily carpet. */
export const LILY_FIELD = {
  hero: 1000,
  mid: 4400,
  clump: 3800,
  minX: -21,
  maxX: 21,
  nearZ: 15,
  farZ: -42,
} as const;

/**
 * The stranger standing in the clearing: in the open gap just right of the second pillar
 * as Kaneki sees it, on the scarlet drift. `yaw` turns the sculpt (chest on local +Z) so its
 * swept coat follows the lily wind; from Kaneki's eye he is seen from behind and to his left,
 * his head in profile looking across the clearing.
 */
export const FIGURE = { x: 1.0, z: -7.2 } as const;

/**
 * The shaft of light that falls on him: from high up between the columns, leaning in from
 * the left so it crosses open haze, down to a pool around his feet. Offsets from his feet, m.
 */
export const GOD_RAY = {
  top: [-1.9, 17.0, -1.6] as const,
  /** Radius of the soft core at the top and at the ground. */
  rTop: 0.55,
  rBottom: 1.05,
} as const;
