import * as THREE from 'three';
import { createConduitGeometry, createPillarGeometry } from '../geometry/pillarGeometry.ts';
import { SHAFT_R } from '../geometry/pillarLayout.ts';
import { MAX_CASTERS, type SharedUniforms } from '../look/sharedUniforms.ts';
import { createSteelMaterial } from '../shaders/pillarShader.ts';
import { CONDUITS, PILLARS } from './layout.ts';

function createFloorGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(320, 320, 1, 1);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, -20);
  const n = g.getAttribute('position').count;
  g.setAttribute('aAO', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  g.setAttribute('aCrevice', new THREE.BufferAttribute(new Float32Array(n).fill(0), 1));
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(0), 1));
  return g;
}

/** Tell every shader where the steel stands, so it can paint contact shade and cast shadows. */
function writeCasters(shared: SharedUniforms): void {
  const casters = shared.uCasters.value;
  let i = 0;
  for (const p of PILLARS) {
    if (i >= MAX_CASTERS) break;
    casters[i++].set(p.x, p.z, (SHAFT_R + 0.38) * p.s, SHAFT_R * p.s);
  }
  for (const c of CONDUITS) {
    if (i >= MAX_CASTERS) break;
    casters[i++].set(c.x, c.z, 0.16 * c.s, 0.13 * c.s);
  }
}

/** Pillars, conduits and the damp ground under the flowers. */
export function createWorld(shared: SharedUniforms): THREE.Group {
  writeCasters(shared);
  const group = new THREE.Group();
  group.name = 'steel';

  const floor = new THREE.Mesh(createFloorGeometry(), createSteelMaterial(shared, { kind: 'floor', seed: 0.5 }));
  floor.name = 'floor';
  floor.frustumCulled = false;
  // Almost all of the ground is hidden by flowers: draw it last so those pixels are never painted.
  floor.renderOrder = 4;
  group.add(floor);

  const pillarGeo = {
    hero: createPillarGeometry({ detail: 'hero' }),
    far: createPillarGeometry({ detail: 'far' }),
  };
  PILLARS.forEach((p, i) => {
    const mesh = new THREE.Mesh(pillarGeo[p.detail], createSteelMaterial(shared, { kind: 'pillar', seed: p.seed }));
    mesh.name = `pillar-${i}`;
    mesh.renderOrder = 2;
    mesh.position.set(p.x, 0, p.z);
    mesh.rotation.y = p.rot;
    mesh.scale.set(p.s, 1, p.s);
    group.add(mesh);
  });

  const conduitGeo = createConduitGeometry();
  CONDUITS.forEach((c, i) => {
    const mesh = new THREE.Mesh(conduitGeo, createSteelMaterial(shared, { kind: 'conduit', seed: c.seed }));
    mesh.name = `conduit-${i}`;
    mesh.renderOrder = 2;
    mesh.position.set(c.x, 0, c.z);
    mesh.rotation.y = c.rot;
    mesh.scale.set(c.s, 1, c.s);
    group.add(mesh);
  });

  return group;
}
