import * as THREE from 'three';
import { FLANGE, PATCHES, SHAFT_R, joinY } from '../geometry/pillarLayout.ts';
import { poseFromEye, type CameraPose } from './cameraRig.ts';
import { FIGURE_YAW } from './figure.ts';
import { FIGURE, INSPECT_PILLAR, MACRO_EYE, MACRO_SPOT, PILLARS, POV_EYE, type PillarPlacement } from './layout.ts';

export type CameraPresetId = 'pov' | 'bolt' | 'lily' | 'monument' | 'figure';

export interface CameraPreset {
  id: CameraPresetId;
  label: string;
  /** Number key that selects it. */
  key: string;
  pose: CameraPose;
  /** Pointer parallax stays alive on this preset until the user grabs the camera. */
  parallax: boolean;
}

/** World-space point on (or `proud` metres off) a pillar's shaft at local angle `ang`, height `y`. */
export function pillarSurfacePoint(p: PillarPlacement, ang: number, y: number, proud = 0): THREE.Vector3 {
  const worldAng = ang - p.rot;
  const r = SHAFT_R * p.s + proud;
  return new THREE.Vector3(p.x + Math.cos(worldAng) * r, y, p.z + Math.sin(worldAng) * r);
}

function boltCloseUp(): CameraPose {
  // Frame the second join flange together with the patch plate that hangs just below it.
  const pillar = PILLARS[INSPECT_PILLAR];
  const patch = PATCHES[3];
  const top = joinY(2) + FLANGE.collarOuterDy + FLANGE.filletH + 0.14;
  const bottom = patch.y - patch.h * 0.3;
  const midY = (top + bottom) / 2;
  const fov = 34;
  const dist = (top - bottom) / 2 / Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  const ang = patch.ang - 0.04;
  const target = pillarSurfacePoint(pillar, ang, midY, 0.04);
  // Stand off toward the lit side so every bolt head shows a face, a flank and a shadow.
  const viewAng = ang - pillar.rot - 0.4;
  const eye = new THREE.Vector3(
    target.x + Math.cos(viewAng) * dist,
    midY + 0.16,
    target.z + Math.sin(viewAng) * dist,
  );
  return poseFromEye(eye, target, fov);
}

/**
 * Mid-shot of Kishou Arima: low, from just behind his left shoulder line, so his face is in
 * profile, his coat sweeps out toward the left of frame, and the columns and shaft of light
 * rise behind him.
 */
function figureShot(): CameraPose {
  // angle around him in his own frame: 0 = in front of him, +90 = his left
  const a = THREE.MathUtils.degToRad(104);
  const lx = Math.sin(a);
  const lz = Math.cos(a);
  const c = Math.cos(FIGURE_YAW);
  const s = Math.sin(FIGURE_YAW);
  const dir = new THREE.Vector3(lx * c + lz * s, 0, -lx * s + lz * c);
  const feet = new THREE.Vector3(FIGURE.x, 0, FIGURE.z);
  const eye = feet.clone().addScaledVector(dir, 4.4).setY(1.02);
  // aim a little ahead of him, into the space his coat and his gaze sweep across
  const fwd = new THREE.Vector3(Math.sin(FIGURE_YAW), 0, Math.cos(FIGURE_YAW));
  const target = feet.clone().addScaledVector(fwd, 0.35).setY(1.3);
  return poseFromEye(eye, target, 36);
}

export function createCameraPresets(): CameraPreset[] {
  const pov = poseFromEye(new THREE.Vector3(...POV_EYE), new THREE.Vector3(-0.45, 0.98, -6.0), 46);

  const macroTarget = new THREE.Vector3(MACRO_SPOT[0], 0.64, MACRO_SPOT[1]);
  // Shoot into the light so the petals and stamens are rim-lit and glowing.
  const macro = poseFromEye(new THREE.Vector3(...MACRO_EYE), macroTarget, 36);

  const monument = poseFromEye(new THREE.Vector3(3.2, 1.05, 12.6), new THREE.Vector3(-1.6, 10.8, -13), 62);

  return [
    { id: 'pov', label: 'Kaneki POV', key: '1', pose: pov, parallax: true },
    { id: 'bolt', label: 'Pillar Bolt Close-Up', key: '2', pose: boltCloseUp(), parallax: false },
    { id: 'lily', label: 'Spider Lily Macro', key: '3', pose: macro, parallax: false },
    { id: 'monument', label: 'Monumental Clearing', key: '4', pose: monument, parallax: false },
    { id: 'figure', label: 'Arima', key: '5', pose: figureShot(), parallax: true },
  ];
}
