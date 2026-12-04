import * as THREE from 'three';
import { poseFromEye, type CameraPose } from '../scene/cameraRig.ts';
import { PILLARS, POV_EYE } from '../scene/layout.ts';
import { moundHeight } from './corpseMoundMath.ts';
import { ARIMA, MACRO_V2 } from './layoutV2.ts';

export type CameraIdV2 = 'pov' | 'arima' | 'lily' | 'monument' | 'pillar' | 'death';

export interface CameraPresetV2 {
  id: CameraIdV2;
  label: string;
  /** Number key that selects it. */
  key: string;
  pose: CameraPose;
  /** Pointer parallax stays alive on this preset until the user grabs the camera. */
  parallax: boolean;
}

const vec = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/**
 * "DEATH.": Kaneki on his knees. The eye is at kneeling height and looks up the diagonal of the
 * heap, so the dead fill the lower half of the frame and Arima is a small figure on the crest
 * against bare paper, as in Ishida's double-page spread.
 *
 * The eye is not lower and the lens not wider than this on purpose: the bodies nearest Kaneki lie
 * about 1.4 m from him, and from under 0.7 m with a 60 degree lens they fill the bottom of the
 * frame as shapeless masses. From here every body in the frame reads as a body.
 */
export function deathPose(): CameraPose {
  const ex = 0.05;
  const ez = 7.0;
  return poseFromEye(vec(ex, moundHeight(ex, ez) + 0.85, ez), vec(ARIMA.x + 1.95, ARIMA.y + 0.85, ARIMA.z), 52);
}

/** Where the eye of a pose is, in world space. */
export function eyeOfPose(p: CameraPose): THREE.Vector3 {
  const cp = Math.cos(p.pitch);
  return new THREE.Vector3(Math.sin(p.yaw) * cp, Math.sin(p.pitch), Math.cos(p.yaw) * cp)
    .multiplyScalar(p.dist)
    .add(p.target);
}

/** Interpolate two CameraPoses in world eye/target/FOV space (no spherical gimbal dip). */
export function lerpCameraPose(a: CameraPose, b: CameraPose, k: number): CameraPose {
  const eye = eyeOfPose(a).lerp(eyeOfPose(b), k);
  const target = a.target.clone().lerp(b.target, k);
  return poseFromEye(eye, target, a.fov + (b.fov - a.fov) * k);
}

// ---------------------------------------------------------------------------------------------
// The camera of "Reveal Death".
//
// One unbroken shot from where Kaneki stands. The camera never travels through the field and
// never looks down into it: the scene is built to be seen from his eye (the dense hero lilies, the
// pocket in the mound, the ring the dead leave around him), so the eye stays inside a metre of that
// spot and the storytelling is done with the lens and with his height.
//
//   swell        "Why do beautiful things..."            Kaneki's own view. The push has barely begun.
//   close        "...remind us of death more than life?" A slow zoom up the shaft as the cavern
//                                                        closes: the steel towers, he is small in it.
//   darkHold     "Strangely, I thought he was beautiful. / I was so captivated by him,"
//                                                        The lens keeps tightening to a long 17.5
//                                                        degrees with a slow drift to the left, so
//                                                        the columns slide behind him. Tunnel vision.
//   crimsonPeak  "I didn't notice what lay beneath me."  The zoom turns round on "didn't": the frame
//                                                        opens and what lies beneath comes up into the
//                                                        bottom of it, while the columns are rubbed out.
//   whiteout     "It wasn't flowers."                    Arima alone on bare paper, the dying field a
//                                                        band under him. Still at standing height:
//                                                        the lens never looks through bared stems.
//   bleed        "It was an exorbitant amount of..."     Kaneki's knees go. The eye sinks 0.7 m as the
//                                                        flowers at his feet become the dead, and the
//                                                        frame swings up the diagonal of the heap.
//   inkSettle    "...death."                             The lens opens the last ten degrees across
//                                                        the word and the drop, fastest on the drop
//                                                        itself, and comes to rest on `deathPose`.
//
// Each key is placed at a fraction of a beat, so the shot stretches with the cue map (the 24 s voice
// cut and the 12 s silent cut are the same shot). Keys are joined by monotone cubics: the camera's
// velocity is continuous, it starts and ends at rest, and it cannot overshoot a key.
// ---------------------------------------------------------------------------------------------

/** [beat index, fraction of that beat, eye, look, fov]. Beat 6 (`inkSettle`) runs to the end of the score. */
type RailKey = readonly [number, number, readonly [number, number, number], readonly [number, number, number], number];

const A = ARIMA;
const RAIL: ReadonlyArray<RailKey> = [
  // Kaneki's own view (the `pov` preset, exactly)
  [0, 0.0, POV_EYE, [-0.45, 1.62, -6.0], 46],
  // "death" (the first one): the shaft has started to take the frame
  [1, 0.0, [0.29, 1.56, 7.32], [0.2, 2.4, -6.7], 37],
  // "beautiful.": the steel towering either side of him, the shaft soaring out of the top of the frame
  [2, 0.0, [0.1, 1.56, 7.1], [A.x - 0.25, A.y + 1.32, A.z], 26],
  // "captivated by him,": he fills the lens
  [2, 0.717, [-0.4, 1.58, 6.6], [A.x - 0.15, A.y + 0.99, A.z], 19],
  // "I didn't": the longest lens of the shot, and the moment it turns round
  [3, 0.0, [-0.5, 1.58, 6.5], [A.x - 0.1, A.y + 0.97, A.z], 17.5],
  // "...beneath me." has been said: the field is coming into the frame from below, the columns are going
  [3, 0.585, [-0.56, 1.58, 6.54], [A.x, A.y + 1.02, A.z], 21],
  // "flowers.": bare paper
  [4, 0.0, [-0.5, 1.58, 6.6], [A.x + 0.1, A.y + 1.07, A.z], 25],
  [4, 0.52, [-0.36, 1.56, 6.7], [A.x + 0.4, A.y + 1.17, A.z], 29],
  // "exorbitant": the knees start to go
  [5, 0.0, [-0.25, 1.4, 6.8], [A.x + 0.9, A.y + 1.17, A.z], 35],
  [5, 0.315, [-0.12, 1.15, 6.9], [A.x + 1.4, A.y + 1.07, A.z], 38.5],
  [5, 0.59, [-0.02, 0.98, 6.96], [A.x + 1.7, A.y + 0.97, A.z], 41],
  // the breath before the word: down, nearly still, the lens waiting
  [5, 0.9, [0.03, 0.91, 6.99], [A.x + 1.85, A.y + 0.89, A.z], 42.5],
];
/** Where in `inkSettle` the last opening of the lens is nearly done, and how nearly. */
const LANDING_AT = 0.3;
const LANDING_SHARE = 0.82;

const CHANNELS = 7;
const smoother = (x: number): number => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * c * (c * (c * 6 - 15) + 10);
};
const lensOf = (fov: number): number => Math.log(Math.tan((fov * Math.PI) / 360));
const fovOf = (lens: number): number => (Math.atan(Math.exp(lens)) * 360) / Math.PI;
const channelsOf = (eye: readonly number[], look: readonly number[], fov: number): number[] => [...eye, ...look, lensOf(fov)];

interface Rail {
  t: number[];
  /** Value and slope of every channel at every key. */
  v: number[][];
  m: number[][];
}

const railCache = new WeakMap<object, Rail>();

/** The shot laid over a set of beat times: [swell, close, darkHold, crimsonPeak, whiteoutReveal, bleed, inkSettle, end]. */
function buildRail(beats: readonly number[]): Rail {
  const t: number[] = [];
  const v: number[][] = [];
  const push = (time: number, values: number[]): void => {
    // (beats may coincide: keys keep their order and a sliver of time each)
    t.push(t.length ? Math.max(time, t[t.length - 1] + 1e-3) : time);
    v.push(values);
  };
  for (const [beat, frac, eye, look, fov] of RAIL) push(beats[beat] + (beats[beat + 1] - beats[beat]) * frac, channelsOf(eye, look, fov));
  const end = deathPose();
  const last = v[v.length - 1];
  const rest = channelsOf(eyeOfPose(end).toArray(), end.target.toArray(), end.fov);
  push(beats[6] + (beats[7] - beats[6]) * LANDING_AT, last.map((x, c) => x + (rest[c] - x) * LANDING_SHARE));
  push(beats[7], rest);

  // Fritsch-Carlson slopes: C1, no overshoot, at rest at both ends
  const n = t.length;
  const m: number[][] = v.map(() => new Array<number>(CHANNELS).fill(0));
  for (let i = 1; i < n - 1; i++) {
    const h0 = t[i] - t[i - 1];
    const h1 = t[i + 1] - t[i];
    for (let c = 0; c < CHANNELS; c++) {
      const d0 = (v[i][c] - v[i - 1][c]) / h0;
      const d1 = (v[i + 1][c] - v[i][c]) / h1;
      if (d0 * d1 <= 0) continue;
      const w0 = 2 * h1 + h0;
      const w1 = h1 + 2 * h0;
      m[i][c] = (w0 + w1) / (w0 / d0 + w1 / d1);
    }
  }
  return { t, v, m };
}

function sampleRail(rail: Rail, time: number): number[] {
  const { t, v, m } = rail;
  const n = t.length;
  if (time <= t[0]) return v[0];
  if (time >= t[n - 1]) return v[n - 1];
  let i = 0;
  while (i < n - 2 && time >= t[i + 1]) i++;
  const h = t[i + 1] - t[i];
  const s = (time - t[i]) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  const out = new Array<number>(CHANNELS);
  for (let c = 0; c < CHANNELS; c++) out[c] = h00 * v[i][c] + h10 * h * m[i][c] + h01 * v[i + 1][c] + h11 * h * m[i + 1][c];
  return out;
}

/**
 * The camera of "Reveal Death" at score time `t`.
 *
 * `beats` are the seven cue times and the end of the score, in order. `start` is the pose the
 * viewer was in when the score began: from Kaneki's own view the shot is the rail itself; from
 * anywhere else, the difference between that view and Kaneki's is carried along and let go of
 * over the first two beats, so by "beautiful." every start has arrived on the same frame. A long
 * way round is flown in a low arc over the flower heads, never through them.
 */
export function revealCameraAt(t: number, beats: readonly number[], start: CameraPose): CameraPose {
  let rail = railCache.get(beats);
  if (!rail) railCache.set(beats, (rail = buildRail(beats)));
  const c = sampleRail(rail, t);
  const eye = vec(c[0], c[1], c[2]);
  const look = vec(c[3], c[4], c[5]);
  let lens = c[6];

  const join = Math.max(beats[2] - beats[0], 1e-3);
  const left = 1 - smoother((t - beats[0]) / join);
  if (left > 0) {
    const from = rail.v[0];
    const startEye = eyeOfPose(start);
    const dEye = startEye.sub(vec(from[0], from[1], from[2]));
    const travel = Math.hypot(dEye.x, dEye.z);
    eye.addScaledVector(dEye, left);
    // the head turns to him first, then the body follows: the look is home in 0.6 of the time
    look.addScaledVector(start.target.clone().sub(vec(from[3], from[4], from[5])), 1 - smoother((t - beats[0]) / (join * 0.6)));
    lens += (lensOf(start.fov) - from[6]) * left;
    // the way back from across the clearing clears the flower heads (a start that is already
    // above them comes straight down)
    const low = Math.min(1, Math.max(0, (2.0 - (from[1] + dEye.y)) / 0.6));
    eye.y += Math.min(0.6, Math.max(0, travel - 1.5) * 0.11) * low * 4 * left * (1 - left);
  }
  return poseFromEye(eye, look, fovOf(lens));
}

export function createCameraPresetsV2(): CameraPresetV2[] {
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

  // Kaneki's eye, unchanged from the bright clearing so the two pages A/B exactly
  // (the look target rides up with the baked mound, so Arima on his crest keeps his place in the frame)
  const pov = poseFromEye(v(...POV_EYE), v(-0.45, 1.62, -6.0), 46);

  // Arima against his own light: from Kaneki's side and a little to Arima's left, at head
  // height looking slightly down, so the back and the lost profile stand in front of the shaft
  // and his shadow runs toward the lens across the lit flower heads
  const arima = poseFromEye(v(ARIMA.x - 1.45, ARIMA.y + 1.3, ARIMA.z + 5.3), v(ARIMA.x - 0.05, ARIMA.y + 0.98, ARIMA.z), 36);

  // the rim of the pool: red blooms alight on the left, a white clump half lit and half lost
  // on the right, ink ground and fallen petals under them
  const lilyY = moundHeight(MACRO_V2.spot[0], MACRO_V2.spot[1]);
  const lily = poseFromEye(v(MACRO_V2.eye[0], MACRO_V2.eye[1] + lilyY, MACRO_V2.eye[2]), v(MACRO_V2.spot[0] + 0.45, lilyY + 0.55, MACRO_V2.spot[1] - 0.05), 36);

  // from the floor of the well looking up: ash at the ground, paper white in the canopy
  const monument = poseFromEye(v(3.2, 1.05, 12.6), v(-1.6, 10.8, -13), 62);

  // the column beside the shaft: a blazing graze down one flank, the glow on its near face,
  // its own radial shadow thrown behind it
  const p = PILLARS[1];
  const pillar = poseFromEye(v(5.6, moundHeight(5.6, -1.6) + 1.5, -1.6), v(p.x + 1.2, 5.2, p.z), 48);

  return [
    { id: 'pov', label: 'Kaneki POV', key: '1', pose: pov, parallax: true },
    { id: 'arima', label: 'Arima Silhouette', key: '2', pose: arima, parallax: true },
    { id: 'lily', label: 'Painterly Lily Macro', key: '3', pose: lily, parallax: false },
    { id: 'monument', label: 'Monumental Well', key: '4', pose: monument, parallax: false },
    { id: 'pillar', label: 'Pillar Chiaroscuro', key: '5', pose: pillar, parallax: false },
    { id: 'death', label: 'Death Horizon', key: '6', pose: deathPose(), parallax: true },
  ];
}
