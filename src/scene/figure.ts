/**
 * Kishou Arima in the clearing: the Hi3D v3.0 sculpt (`public/figure/arima-hi3d.glb`)
 * shaded in the V14 painted-light palette, his Koukaku Quinque **IXA** lance-sword held
 * angled calmly down-left into the spider lilies (matching the V14 manga panel), a feathered
 * white halo around his upper silhouette, the serene overhead shaft of light, and beam motes.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createIxaGeometry } from '../geometry/ixaGeometry.ts';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import { createHi3dFigureMaterial, createHi3dHaloMaterial } from '../shaders/hi3dFigureShader.ts';
import { createIxaMaterial } from '../shaders/ixaShader.ts';
import { BEAM_PROXY_SPREAD, createBeamMoteMaterial, createGodRayMaterial, type BeamSpec } from '../shaders/godRayShader.ts';
import { RENDER_ORDER } from './atmosphere.ts';
import { FIGURE, GOD_RAY, GUST_DIR } from './layout.ts';

/**
 * Local +Z in `figure-body` is Arima's gaze and swept-coat direction; rotating by FIGURE_YAW
 * aligns both cleanly with the lily field's gust direction (`GUST_DIR`, left & slightly away).
 */
export const FIGURE_YAW = Math.atan2(GUST_DIR[0], GUST_DIR[1]);

const ARIMA_HEIGHT_M = 1.85;
// Measured from public/figure/arima-hi3d.glb: horizontal feet/head center and coat-sweep yaw
const HI3D_CENTER_X = 0.095;
const HI3D_CENTER_Z = -0.065;
const HI3D_COAT_PRE_YAW = Math.atan2(0.477, 0.384); // rotates (-0.477, +0.384) onto local +Z

export interface Figure {
  group: THREE.Group;
  /** Resolves once his Hi3D GLB geometry has loaded and is in the group. */
  ready: Promise<void>;
  setVisible(visible: boolean): void;
}

const MOTES = 320;

function beamProxy(spec: BeamSpec): THREE.Mesh['geometry'] {
  const axis = spec.foot.clone().sub(spec.top);
  const len = axis.length();
  const g = new THREE.CylinderGeometry(spec.rTop * BEAM_PROXY_SPREAD, spec.rBottom * BEAM_PROXY_SPREAD, len, 40, 1, false);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().negate().normalize());
  g.applyQuaternion(q);
  const mid = spec.top.clone().add(spec.foot).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function beamMotes(): THREE.BufferGeometry {
  let s = 0x1d2c3b;
  const rnd = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const pos = new Float32Array(MOTES * 3);
  const data = new Float32Array(MOTES * 4);
  for (let i = 0; i < MOTES; i++) {
    pos[i * 3] = rnd();
    pos[i * 3 + 1] = Math.sqrt(-Math.log(1 - rnd() * 0.97)) * 0.75;
    pos[i * 3 + 2] = rnd() * Math.PI * 2;
    data[i * 4] = rnd();
    data[i * 4 + 1] = rnd();
    data[i * 4 + 2] = 0.6 + rnd() * 0.8;
    data[i * 4 + 3] = rnd() < 0.22 ? 1 : 0;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aMote', new THREE.BufferAttribute(data, 4));
  return g;
}

async function loadHi3dArima(
  shared: SharedUniforms,
  beamDir: THREE.Vector3,
): Promise<{ mesh: THREE.Mesh; halo: THREE.Mesh }> {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('./figure/arima-hi3d.glb');

  let srcMesh: THREE.Mesh | null = null;
  gltf.scene.traverse((obj) => {
    if (!srcMesh && obj instanceof THREE.Mesh) {
      srcMesh = obj;
    }
  });
  if (!srcMesh) {
    throw new Error('No mesh found in ./figure/arima-hi3d.glb');
  }

  const found = srcMesh as THREE.Mesh;
  const geometry = found.geometry.clone();
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const rawHeight = Math.max(1e-4, box.max.y - box.min.y);
  const scale = ARIMA_HEIGHT_M / rawHeight;

  // Normalize to 1.85 m tall with soles on y = 0, centered on his feet/head column,
  // and pre-rotated so his windswept coat & 3/4 gaze align with local +Z.
  geometry.translate(0, -box.min.y, 0);
  geometry.scale(scale, scale, scale);
  geometry.translate(-HI3D_CENTER_X, 0, -HI3D_CENTER_Z);
  geometry.rotateY(HI3D_COAT_PRE_YAW);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  if (geometry.boundingSphere) geometry.boundingSphere.radius += 0.28;

  // Extract Hi3D base color map if present
  let map: THREE.Texture | null = null;
  const srcMat = Array.isArray(found.material) ? found.material[0] : found.material;
  if (srcMat && 'map' in srcMat && srcMat.map instanceof THREE.Texture) {
    map = srcMat.map;
  }

  const material = createHi3dFigureMaterial(shared, beamDir, map, 0, ARIMA_HEIGHT_M);
  const haloMaterial = createHi3dHaloMaterial(shared, beamDir, 0, ARIMA_HEIGHT_M);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'figure-mesh';
  mesh.renderOrder = 2;

  const halo = new THREE.Mesh(geometry, haloMaterial);
  halo.name = 'figure-halo';
  halo.renderOrder = RENDER_ORDER.motes - 2;

  return { mesh, halo };
}

export function createFigure(shared: SharedUniforms): Figure {
  const group = new THREE.Group();
  group.name = 'figure';

  const feet = new THREE.Vector3(FIGURE.x, 0, FIGURE.z);
  const spec: BeamSpec = {
    top: feet.clone().add(new THREE.Vector3(...GOD_RAY.top)),
    foot: feet.clone().add(new THREE.Vector3(0, -0.4, 0)),
    rTop: GOD_RAY.rTop,
    rBottom: GOD_RAY.rBottom,
  };
  const beamDir = spec.top.clone().sub(feet).normalize();

  // ---------------------------------------------------------------- him + IXA
  const body = new THREE.Group();
  body.name = 'figure-body';
  body.position.copy(feet);
  body.rotation.y = FIGURE_YAW;
  group.add(body);

  // IXA Quinque lance-sword held effortlessly in Arima's camera-facing left hand,
  // angled calmly down-forward into the red spider lilies (matching the V14 panel silhouette).
  const ixaMesh = new THREE.Mesh(createIxaGeometry(), createIxaMaterial(shared, beamDir));
  ixaMesh.name = 'figure-ixa';
  ixaMesh.position.set(0.175, 0.865, -0.155);
  ixaMesh.rotation.set(-0.46, 0.15, 0.08);
  ixaMesh.renderOrder = 2;
  body.add(ixaMesh);

  const ready = loadHi3dArima(shared, beamDir).then(({ mesh, halo }) => {
    body.add(mesh, halo);
  });

  // ---------------------------------------------------------------- the light on him
  const beam = new THREE.Mesh(beamProxy(spec), createGodRayMaterial(shared, spec));
  beam.name = 'figure-godray';
  beam.frustumCulled = false;
  beam.renderOrder = RENDER_ORDER.motes - 4;
  group.add(beam);

  const motes = new THREE.Points(beamMotes(), createBeamMoteMaterial(shared, spec));
  motes.name = 'figure-motes';
  motes.frustumCulled = false;
  motes.renderOrder = RENDER_ORDER.motes + 1;
  group.add(motes);

  return {
    group,
    ready,
    setVisible(visible) {
      group.visible = visible;
      shared.uFigure.value.w = visible ? 1 : 0;
    },
  };
}
