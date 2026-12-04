/**
 * The air of the V14 clearing: the white backdrop, haze ribbons drifting between the
 * columns and over the flower heads, and back-lit pollen / ash motes.
 * Add `group` to the scene and call `update` every frame.
 */
import * as THREE from 'three';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import {
  createHazeMaterial,
  createMoteMaterial,
  createSkyMaterial,
  type HazeLayerSpec,
} from '../shaders/atmosphereShader.ts';

export interface Atmosphere {
  group: THREE.Group;
  update(camera: THREE.PerspectiveCamera, timeSeconds: number): void;
}

/** Render order bands. Opaque scene draws at 0. */
export const RENDER_ORDER = {
  /** after every solid mesh (they draw at 0..4), before the transparent air */
  sky: 10,
  /** high canopy sheets, drawn first among the transparent layers */
  hazeHigh: 5,
  /** low sheets and curtains: 20 + round(z / 5), so farther layers draw first */
  hazeLow: 20,
  motes: 40,
} as const;

interface PlacedLayer extends HazeLayerSpec {
  /** centre */
  pos: [number, number, number];
  size: [number, number];
  /** rotation about Y for vertical curtains */
  yaw?: number;
}

// Flat sheets lie over the flower heads (heads top out at ~0.75 m) and higher in the
// columns; vertical curtains hang between the columns. Everything is world anchored.
const LAYERS: PlacedLayer[] = [
  // the pale veil the stems rise out of: three thin sheets in the bottom half metre
  { layer: 9, vertical: false, pos: [0, 0.1, -8], size: [64, 56], density: 0.30, scale: 0.42, drift: [-0.10, -0.04], tint: [0.93, 0.955, 0.99], near: [0.4, 2.2] },
  { layer: 10, vertical: false, pos: [0, 0.26, -8], size: [64, 56], density: 0.24, scale: 0.3, drift: [-0.13, 0.03], tint: [0.94, 0.962, 0.995], near: [0.4, 2.4] },
  { layer: 11, vertical: false, pos: [0, 0.46, -8], size: [64, 56], density: 0.16, scale: 0.22, drift: [-0.16, -0.02], tint: [0.955, 0.972, 1.0], near: [0.5, 2.8] },
  // ground haze over the carpet
  { layer: 0, vertical: false, pos: [0, 0.86, -14], size: [70, 64], density: 0.20, scale: 0.16, drift: [-0.14, -0.05], tint: [0.975, 0.985, 1.0] },
  { layer: 1, vertical: false, pos: [0, 1.12, -16], size: [80, 70], density: 0.16, scale: 0.09, drift: [-0.09, 0.03], tint: [0.985, 0.99, 1.0] },
  // high sheets in the column canopy, drawn behind everything else transparent
  { layer: 2, vertical: false, pos: [0, 9.5, -16], size: [90, 80], density: 0.22, scale: 0.05, drift: [-0.25, -0.06], tint: [1, 1, 1] },
  { layer: 3, vertical: false, pos: [0, 16.0, -16], size: [100, 90], density: 0.28, scale: 0.035, drift: [-0.3, 0.04], tint: [1, 1, 1] },
  // curtains hanging between the columns, facing the main view (-Z), staggered in depth
  { layer: 4, vertical: true, pos: [-3.8, 3.2, -7.2], size: [9, 7.5], yaw: 0.15, density: 0.17, scale: 0.28, drift: [-0.16, 0.025], tint: [1, 1, 1] },
  { layer: 5, vertical: true, pos: [2.6, 4.0, -12.5], size: [14, 9], yaw: -0.1, density: 0.20, scale: 0.20, drift: [-0.12, 0.02], tint: [1, 1, 1] },
  { layer: 6, vertical: true, pos: [-6.5, 5.0, -21.5], size: [18, 11], yaw: 0.2, density: 0.24, scale: 0.15, drift: [-0.10, 0.03], tint: [1, 1, 1] },
  { layer: 7, vertical: true, pos: [3.0, 6.0, -30.0], size: [26, 13], yaw: 0.0, density: 0.26, scale: 0.11, drift: [-0.08, 0.02], tint: [1, 1, 1] },
  { layer: 8, vertical: true, pos: [9.0, 3.0, -9.5], size: [10, 6.5], yaw: -0.55, density: 0.16, scale: 0.26, drift: [-0.18, 0.02], tint: [1, 1, 1] },
];

const MOTE_COUNT = 1400;
const MOTE_BOX = new THREE.Box3(new THREE.Vector3(-14, 0.25, -30), new THREE.Vector3(14, 7.5, 8));

function buildMotes(): THREE.BufferGeometry {
  const pos = new Float32Array(MOTE_COUNT * 3);
  const data = new Float32Array(MOTE_COUNT * 4);
  let s = 1234567;
  const rnd = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const size = MOTE_BOX.getSize(new THREE.Vector3());
  for (let i = 0; i < MOTE_COUNT; i++) {
    // denser low over the flowers and near the main view
    const h = Math.pow(rnd(), 1.8);
    pos[i * 3] = MOTE_BOX.min.x + rnd() * size.x;
    pos[i * 3 + 1] = MOTE_BOX.min.y + h * size.y;
    pos[i * 3 + 2] = MOTE_BOX.min.z + Math.pow(rnd(), 0.7) * size.z;
    data[i * 4] = rnd();
    data[i * 4 + 1] = rnd();
    data[i * 4 + 2] = 0.6 + rnd() * 0.8;
    data[i * 4 + 3] = rnd() < 0.3 ? 1 : 0;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aMote', new THREE.BufferAttribute(data, 4));
  return g;
}

export function createAtmosphere(shared: SharedUniforms): Atmosphere {
  const group = new THREE.Group();
  group.name = 'atmosphere';
  const time: THREE.IUniform<number> = { value: 0 };

  // Sky: a camera-centred sphere pinned to the far plane; colour depends only on the
  // world view direction, so it holds still while the camera orbits.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), createSkyMaterial(shared, time));
  sky.name = 'atmo-sky';
  sky.frustumCulled = false;
  sky.renderOrder = RENDER_ORDER.sky;
  group.add(sky);

  const plane = new THREE.PlaneGeometry(1, 1);
  for (const spec of LAYERS) {
    const m = new THREE.Mesh(plane, createHazeMaterial(shared, time, spec));
    m.name = `atmo-haze-${spec.layer}`;
    m.position.set(...spec.pos);
    if (spec.vertical) {
      m.rotation.y = spec.yaw ?? 0;
    } else {
      m.rotation.x = -Math.PI / 2;
    }
    m.scale.set(spec.size[0], spec.size[1], 1);
    m.frustumCulled = false;
    // far layers first; the high canopy sheets sit behind the low ones
    const high = !spec.vertical && spec.pos[1] > 2;
    m.renderOrder = high ? RENDER_ORDER.hazeHigh - spec.pos[1] / 100 : RENDER_ORDER.hazeLow + Math.round(spec.pos[2] / 5);
    group.add(m);
  }

  const motes = new THREE.Points(buildMotes(), createMoteMaterial(shared, time, MOTE_BOX));
  motes.name = 'atmo-motes';
  motes.frustumCulled = false;
  motes.renderOrder = RENDER_ORDER.motes;
  group.add(motes);

  return {
    group,
    update(_camera: THREE.PerspectiveCamera, timeSeconds: number): void {
      time.value = timeSeconds;
    },
  };
}
