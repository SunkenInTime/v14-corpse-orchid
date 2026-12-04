/**
 * Where the v2 (chiaroscuro) scene puts its light and its figure. Metres, +Y up, Kaneki looks
 * down -Z. The steel, the flower scatter and Kaneki's eye are the v1 layout (scene/layout.ts).
 */
import { FIGURE, POV_EYE } from '../scene/layout.ts';
import { ARIMA_CREST_Y, moundHeight } from './corpseMoundMath.ts';

const toKaneki = ((): readonly [number, number] => {
  const dx = POV_EYE[0] - FIGURE.x;
  const dz = POV_EYE[2] - FIGURE.z;
  const l = Math.hypot(dx, dz);
  return [dx / l, dz / l];
})();

/**
 * Kishou Arima. He stands where v1 put him, a little smaller against the columns, and turned
 * away from Kaneki: `yaw` is a three.js rotation.y for a body whose chest is on local +Z.
 * Rotated 155 degrees away and toward camera left, so Kaneki sees his back and a lost left
 * profile (jaw, cheek contour and hairline, no face, no tie).
 */
export const ARIMA = {
  x: FIGURE.x,
  z: FIGURE.z,
  /**
   * His soles: the crest of the baked mound, from the first frame, which is the top of the
   * real heap under him (`arimaY` of the ragdoll bake).
   */
  y: ARIMA_CREST_Y,
  height: 1.72,
  awayDeg: 155,
  yaw: Math.atan2(toKaneki[0], toKaneki[1]) - (155 * Math.PI) / 180,
} as const;

/** Unit vector on the ground along his gaze. */
export const ARIMA_FACING: readonly [number, number] = [Math.sin(ARIMA.yaw), Math.cos(ARIMA.yaw)];

/**
 * The cathedral shaft. It comes from high behind Arima as Kaneki sees him and leans toward
 * Kaneki, so Arima is backlit, his shadow falls forward across the lit flowers, and he cuts
 * a dark wedge out of the lit air. Parallel light with a round, ragged cross-section.
 */
export const BEAM = ((): {
  /** Unit vector from the scene toward the light. */
  dir: readonly [number, number, number];
  /** Where the axis meets the mound: the centre of the pool of light. */
  foot: readonly [number, number, number];
  leanDeg: number;
  /** Full brightness inside this radius from the axis, m. */
  coreR: number;
  /** No light beyond this radius, m. */
  outerR: number;
  /** The shadow map covers a square this far either side of the axis, m. */
  shadowHalf: number;
  shadowSize: number;
  /** Shadow camera distance from the foot, and its depth range, m. */
  dist: number;
  near: number;
  far: number;
} => {
  const leanDeg = 38;
  const lean = (leanDeg * Math.PI) / 180;
  // behind him from Kaneki's side, a touch to Kaneki's left: near enough to the column beside
  // him that the shaft's skirt grazes its flank, far enough that his visible profile stays lost
  const hx = -toKaneki[0] - 0.05;
  const hz = -toKaneki[1];
  const hl = Math.hypot(hx, hz);
  const dir = [(hx / hl) * Math.sin(lean), Math.cos(lean), (hz / hl) * Math.sin(lean)] as const;
  // the axis passes through his chest, wherever the mound has lifted him, and comes down on
  // the slope in front of him
  const chest = [FIGURE.x, moundHeight(FIGURE.x, FIGURE.z) + 0.95, FIGURE.z] as const;
  let k = 0.95 / dir[1];
  for (let i = 0; i < 12; i++) {
    const gx = chest[0] - dir[0] * k;
    const gz = chest[2] - dir[2] * k;
    k += (chest[1] - dir[1] * k - moundHeight(gx, gz)) / dir[1];
  }
  const foot = [chest[0] - dir[0] * k, chest[1] - dir[1] * k, chest[2] - dir[2] * k] as const;
  return { dir, foot, leanDeg, coreR: 1.25, outerR: 2.8, shadowHalf: 3.6, shadowSize: 1024, dist: 44, near: 2, far: 66 };
})();

/** The plan-view light map covers this square of ground. */
export const PLAN = { x0: -30, z0: -46, size: 60, texels: 512 } as const;

/**
 * The lily macro of the chiaroscuro page: a knot of full-detail blooms on the rim of the pool,
 * seen from the dark side looking into the light, so one clump is half lit and half lost.
 * The flower field keeps the lens clear from `eye` to half way to `spot` and plants the knot.
 */
export const MACRO_V2 = {
  spot: [2.3, -5.2] as const,
  eye: [2.89, 0.84, -3.93] as const,
} as const;

/**
 * Chapter #138's foreground, "IT... WASN'T FLOWERS.": the pale hand at Kaneki's feet.
 * `hand` is where its fingers rest; `eye` and `fov` are the lens of the look-down that the blink
 * cuts on, shared by the camera preset, the hero lily planted on the sight line (so in the
 * delusion a white bloom covers exactly the screen footprint the hand has in reality) and the
 * pool of blood its fingertips break.
 */
export const HERO = ((): {
  hand: readonly [number, number, number];
  eye: readonly [number, number, number];
  fov: number;
  /** Centre of the shallow pool in front of the fingers, and the level of its surface. */
  pool: readonly [number, number, number];
  /** Where the hero lily's bulb sits so its head covers the hand from `eye`. */
  lily: readonly [number, number];
  /** Height of that lily's head above its root, m. */
  lilyHead: number;
} => {
  const hx = 0.2;
  const hz = 6.02;
  const hand = [hx, moundHeight(hx, hz) + 0.075, hz] as const;
  const eye = [0.33, 1.14, 7.02] as const;
  const lilyHead = 0.26;
  // the point of the sight line eye -> hand that is one lily head above the ground
  let t = 0.6;
  for (let i = 0; i < 10; i++) {
    const x = eye[0] + (hand[0] - eye[0]) * t;
    const z = eye[2] + (hand[2] - eye[2]) * t;
    const want = moundHeight(x, z) + lilyHead;
    t = (eye[1] - want) / (eye[1] - hand[1]);
  }
  // (+ a trim measured on the look-down lens at the frame the blink cuts on, against the real
  // hand of the ragdoll bake, whose palm is `hand`: by then the bloom has gone over and hangs
  // below its crown, and what it has to cover is the pale shape of the whole hand, palm and
  // fingers. With this trim the middle of the bloom and the middle of that shape are the same
  // point of the frame, to within a few pixels.)
  const lily = [eye[0] + (hand[0] - eye[0]) * t + 0.009, eye[2] + (hand[2] - eye[2]) * t + 0.064] as const;
  const pool = [hx - 0.06, moundHeight(hx, hz + 0.3) + 0.03, hz + 0.3] as const;
  return { hand, eye, fov: 29, pool, lily, lilyHead };
})();
