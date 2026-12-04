/**
 * Kishou Arima in the chiaroscuro scene: the Hi3D sculpt (`public/figure/arima-hi3d.glb`),
 * turned away from Kaneki so only his back and a lost left profile show, a little smaller
 * against the columns, IXA resting point-down at his near side, both in the "Black Essence"
 * shader and both casting into the beam shadow map.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createIxaGeometry } from '../geometry/ixaGeometry.ts';
import { ARIMA } from './layoutV2.ts';
import type { LightRig } from './lightRig.ts';
import { createArimaEssenceMaterial, createArimaShadowMaterial, createIxaMaterialV2 } from './shaders/arimaEssenceShaderV2.ts';
import type { V2Uniforms } from './uniformsV2.ts';

export interface FigureV2 {
  group: THREE.Group;
  /** Resolves once his sculpt has loaded and is in the group. */
  ready: Promise<void>;
  setVisible(visible: boolean): void;
}

/**
 * Measured from the sculpt (it is 1 unit tall, soles to crown): his chest is on +Z, the
 * column through his head and feet stands at this x / z, and his hands hang at 0.455 of
 * his height, 0.12 either side of that column.
 */
const SCULPT = { centerX: 0.047, centerZ: -0.04, handY: 0.455, handX: 0.122, handZ: 0.02 } as const;

/**
 * IXA in his body's frame (chest on +Z, his left on +X, metres). The grip sits in his left
 * hand, the hand nearer Kaneki; the blade leans out to that side and a touch forward, so from
 * behind it reads as one clean diagonal running down and to the left into the flowers.
 */
const IXA_POSE = {
  position: [SCULPT.handX * ARIMA.height + 0.012, SCULPT.handY * ARIMA.height, SCULPT.handZ * ARIMA.height + 0.01] as const,
  /** Blade tip out toward +X (about Z) and forward toward +Z (about X), radians. */
  leanOut: 0.4,
  leanForward: 0.15,
} as const;

export function createFigureV2(u: V2Uniforms, rig: LightRig): FigureV2 {
  const group = new THREE.Group();
  group.name = 'figure';

  const body = new THREE.Group();
  body.name = 'figure-body';
  // on the crest of the baked mound, from the first frame
  body.position.set(ARIMA.x, ARIMA.y, ARIMA.z);
  body.rotation.y = ARIMA.yaw;
  group.add(body);

  const ixa = new THREE.Mesh(createIxaGeometry());
  ixa.name = 'figure-ixa';
  ixa.position.set(...IXA_POSE.position);
  ixa.rotation.set(-IXA_POSE.leanForward, 0, IXA_POSE.leanOut);
  ixa.updateMatrix();
  // his middle, seen from the lance's own frame, so both share one sheet of hatching
  const anchor = new THREE.Vector3(0, ARIMA.height * 0.55, 0).applyMatrix4(ixa.matrix.clone().invert());
  ixa.material = createIxaMaterialV2(u, anchor, new THREE.Vector3(ARIMA.x, ARIMA.y, ARIMA.z), ARIMA.yaw);
  ixa.renderOrder = 2;
  body.add(ixa);
  rig.addCaster(ixa);

  const ready = new GLTFLoader().loadAsync('./figure/arima-hi3d.glb').then((gltf) => {
    let src: THREE.Mesh | null = null;
    gltf.scene.traverse((o) => {
      if (!src && o instanceof THREE.Mesh) src = o;
    });
    if (!src) throw new Error('No mesh found in ./figure/arima-hi3d.glb');
    const found = src as THREE.Mesh;
    const geometry = found.geometry.clone();
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const scale = ARIMA.height / Math.max(1e-4, box.max.y - box.min.y);
    // soles on the ground, his column on the origin, chest on +Z
    geometry.translate(-SCULPT.centerX, -box.min.y, -SCULPT.centerZ);
    // Mirrored left to right: the sculpt's coat is blown toward its own right, and here the
    // wind (and the lilies) lean to his left as Kaneki sees him.
    geometry.scale(-scale, scale, scale);
    const index = geometry.getIndex();
    if (index) {
      const a = index.array;
      for (let i = 0; i < a.length; i += 3) {
        const t = a[i + 1];
        a[i + 1] = a[i + 2];
        a[i + 2] = t;
      }
      index.needsUpdate = true;
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    // the wind moves the hem in the shader, where the renderer cannot see it
    if (geometry.boundingSphere) geometry.boundingSphere.radius += 0.3;

    const srcMat = Array.isArray(found.material) ? found.material[0] : found.material;
    const map = srcMat && 'map' in srcMat && srcMat.map instanceof THREE.Texture ? srcMat.map : null;

    const mesh = new THREE.Mesh(geometry, createArimaEssenceMaterial(u, { map, height: ARIMA.height }));
    mesh.name = 'figure-mesh';
    mesh.renderOrder = 2;
    body.add(mesh);
    rig.addCaster(mesh, createArimaShadowMaterial(u, { height: ARIMA.height }));
  });

  return {
    group,
    ready,
    setVisible(visible) {
      group.visible = visible;
      u.uFigure.value.w = visible ? 1 : 0;
    },
  };
}
