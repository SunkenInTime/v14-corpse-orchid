/**
 * Shared dimensional contract for the V14 pillar + conduit.
 *
 * The geometry builders (pillarGeometry.ts) place parts from these numbers and the
 * steel shader (shaders/pillarShader.ts) reads the same numbers to grow biofilm,
 * runoff and rust tails in the right places. Change a value here and both follow.
 *
 * Local space: metres, +Y up, pillar axis on x = z = 0, floor at y = 0.
 * Angles are radians around +Y measured as atan2(z, x).
 */

export const TAU = Math.PI * 2;

// ---------------------------------------------------------------- shaft + skirt
export const SHAFT_R = 1.56;
/** Height where the flared base skirt has fully returned to the shaft radius. */
export const SKIRT_TOP_Y = 1.9;
/** Drum segment height between bolted joins. */
export const SEG_H = 3.2;
export const JOIN_COUNT = 9;
/** Centre height of join k (k = 1..JOIN_COUNT): 5.1, 8.3, ... 30.7 */
export const joinY = (k: number): number => SKIRT_TOP_Y + SEG_H * k;
export const PILLAR_TOP_Y = 31.2;

/**
 * Approved v7 skirt silhouette as [y, radius - SHAFT_R]. The builder may add samples
 * to smooth it, but the read must stay: tall flared skirt, rolled lip at ~1.5 m, then
 * an upward-facing concave shelf at ~1.64 m that returns to the shaft by 1.9 m.
 */
export const SKIRT_PROFILE: ReadonlyArray<readonly [number, number]> = [
  [0.0, 0.38],
  [0.14, 0.38],
  [0.24, 0.37],
  [0.3, 0.33],
  [0.38, 0.26],
  [0.52, 0.23],
  [1.22, 0.14],
  [1.4, 0.15],
  [1.5, 0.18],
  [1.57, 0.16],
  [1.64, 0.05],
  [1.76, 0.006],
  [1.9, 0.0],
];

// ---------------------------------------------------------------- bolted join flange
/**
 * Outward-protruding join, bottom to top (dy is relative to joinY(k), dr to SHAFT_R):
 *   weld fillet  dy -0.245 .. -0.20   dr 0 -> collarDr      (concave, faces down/out)
 *   lower collar dy -0.20  .. -0.05   dr = collarDr         (flat machined band, bolts sit here)
 *   weld crest   dy -0.05  .. +0.05   dr rises to crestDr   (crisp shoulder, rounded bead)
 *   upper collar dy +0.05  .. +0.20   dr = collarDr         (flat machined band, bolts sit here)
 *   top ledge    dy +0.20             horizontal shelf      (faces up, pools water)
 *   weld fillet  dy +0.20  .. +0.245  dr collarDr -> 0      (concave upper bend)
 */
export const FLANGE = {
  collarDr: 0.045,
  crestDr: 0.125,
  crestHalfH: 0.05,
  collarOuterDy: 0.2,
  filletH: 0.045,
  /** Bolt row centre offsets from joinY(k): one row on each collar band. */
  boltDy: 0.125,
  boltsPerRow: 28,
  lugsPerJoin: 14,
  /** Stiffener lug: chamfered block straddling collar-crest-collar. */
  lugHalfH: 0.17,
  lugWidth: 0.05,
  lugCrestDr: 0.152,
  lugEndDr: 0.062,
} as const;

/** Rows alternate by half a bolt pitch from join to join (same as the v7 draft). */
export const boltRowPhase = (k: number): number => ((k - 1) % 2) * 0.5;
/** Angle of bolt b (0..boltsPerRow-1) on join k. Both rows of a join share it. */
export const flangeBoltAngle = (k: number, b: number): number =>
  ((b + boltRowPhase(k)) / FLANGE.boltsPerRow) * TAU;
/** Angle of lug i (0..lugsPerJoin-1) on join k: midway between every second bolt pair. */
export const flangeLugAngle = (k: number, i: number): number =>
  ((i * 2 + 0.5 + boltRowPhase(k)) / FLANGE.boltsPerRow) * TAU;

export interface BoltSpec {
  washerR: number;
  washerT: number;
  /** Hex across flats. */
  hexAF: number;
  hexH: number;
  chamfer: number;
  studR: number;
  /** How far the threaded stud tip stands proud of the hex face. */
  studProud: number;
}

export const FLANGE_BOLT: BoltSpec = {
  washerR: 0.045,
  washerT: 0.008,
  hexAF: 0.062,
  hexH: 0.03,
  chamfer: 0.006,
  studR: 0.016,
  studProud: 0.016,
};

export const PATCH_BOLT: BoltSpec = {
  washerR: 0.04,
  washerT: 0.007,
  hexAF: 0.054,
  hexH: 0.026,
  chamfer: 0.005,
  studR: 0.014,
  studProud: 0.013,
};

export const ANCHOR_BOLT: BoltSpec = {
  washerR: 0.075,
  washerT: 0.012,
  hexAF: 0.105,
  hexH: 0.055,
  chamfer: 0.01,
  studR: 0.03,
  studProud: 0.05,
};

// ---------------------------------------------------------------- repair patch plates
export interface PatchSpec {
  /** Centre angle. */
  ang: number;
  /** Centre height. */
  y: number;
  /** Arc width in radians (metres = w * SHAFT_R). */
  w: number;
  h: number;
}

/** Same placement as the approved v7 draft. The shader receives these as uPatches[8]. */
export const PATCHES: ReadonlyArray<PatchSpec> = [
  { ang: -0.04, y: 3.5, w: 0.56, h: 1.08 },
  { ang: 2.25, y: 3.35, w: 0.48, h: 0.88 },
  { ang: -0.46, y: 6.7, w: 0.62, h: 1.14 },
  // Sits close under the second join so one close-up can frame plate and flange together.
  { ang: 1.45, y: 7.18, w: 0.5, h: 0.92 },
  { ang: 0.3, y: 9.85, w: 0.54, h: 0.98 },
  { ang: -1.15, y: 9.65, w: 0.56, h: 1.02 },
  { ang: -0.2, y: 13.0, w: 0.58, h: 1.08 },
  { ang: 0.75, y: 16.2, w: 0.5, h: 0.94 },
];

export const PATCH = {
  thickness: 0.055,
  bevel: 0.014,
  cornerR: 0.05,
  /** Radius of the weld-bead fillet running round the plate perimeter. */
  weldR: 0.024,
  /** Bolt centres sit this far in from the plate edge. */
  boltInset: 0.085,
} as const;

/** Narrow vertical splice straps (single column of bolts). Same fields as a patch. */
export const STRAPS: ReadonlyArray<PatchSpec> = [
  { ang: 0.95, y: 3.55, w: 0.11, h: 1.5 },
  { ang: 2.9, y: 6.7, w: 0.11, h: 1.7 },
  { ang: -1.9, y: 10.0, w: 0.11, h: 1.5 },
];

/** Lifting lugs: a welded plate eye standing radially off the shaft, eye centre at y. */
export const LIFTING_LUGS: ReadonlyArray<{ ang: number; y: number }> = [
  { ang: 0.62, y: 7.72 },
  { ang: 0.62 + Math.PI, y: 7.72 },
  { ang: -0.95, y: 4.52 },
  { ang: -0.95 + Math.PI, y: 4.52 },
];

// ---------------------------------------------------------------- anchor footing
export const FOOTING = {
  /** Machined base ring plate lying on the floor, under the skirt. */
  plateR: 2.26,
  plateT: 0.09,
  skirtBaseR: SHAFT_R + 0.38,
  anchorCount: 16,
  anchorR: 2.12,
  /** Gussets alternate with anchors: gusset i sits at (i + 0.5) / gussetCount. */
  gussetCount: 16,
  gussetH: 0.62,
  gussetT: 0.045,
  gussetOuterR: 2.21,
} as const;

// ---------------------------------------------------------------- conduit
/**
 * One conduit = a smooth vertical pipe on x = z = 0, held by two-piece bolted clamp
 * rings whose standoff ears reach back (-Z) to a slim strut rail, with flanged pipe
 * couplings between some clamps.
 */
export const CONDUIT = {
  pipeR: 0.115,
  height: 31.0,
  clampY0: 2.6,
  clampStep: 4.4,
  clampCount: 7,
  clampR: 0.15,
  clampH: 0.16,
  couplingY0: 4.8,
  couplingStep: 8.8,
  couplingCount: 3,
  couplingR: 0.205,
  couplingT: 0.028,
  couplingBolts: 8,
  railZ: -0.3,
  railW: 0.07,
  railD: 0.04,
} as const;

export const CONDUIT_BOLT: BoltSpec = {
  washerR: 0.019,
  washerT: 0.004,
  hexAF: 0.026,
  hexH: 0.014,
  chamfer: 0.003,
  studR: 0.007,
  studProud: 0.008,
};
