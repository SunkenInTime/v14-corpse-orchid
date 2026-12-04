import * as THREE from 'three';
import { createConduitGeometry, createPillarGeometry } from '../geometry/pillarGeometry.ts';
import { SHAFT_R } from '../geometry/pillarLayout.ts';
import { MAX_CASTERS } from '../look/sharedUniforms.ts';
import { CONDUITS, PILLARS } from '../scene/layout.ts';
import { MOUND_RECT, moundHeight } from './corpseMoundMath.ts';
import type { LightRig } from './lightRig.ts';
import { createSteelMaterialV2 } from './shaders/pillarShaderV2.ts';
import type { V2Uniforms } from './uniformsV2.ts';

/** The ground: one sheet that follows the baked mound in the clearing and runs flat out into the haze. */
function createFloorGeometry(): THREE.BufferGeometry {
  const axis = (lo: number, hi: number, step: number): number[] => {
    const out = [-180, -90, -50, lo - 4];
    for (let v = lo; v <= hi + 1e-6; v += step) out.push(v);
    out.push(hi + 4, 50, 90, 180);
    return out;
  };
  const xs = axis(MOUND_RECT.x0 + 3, MOUND_RECT.x0 + MOUND_RECT.size - 3, 0.25);
  const zs = axis(MOUND_RECT.z0 + 3, MOUND_RECT.z0 + MOUND_RECT.size - 9, 0.25).map((z) => (Math.abs(z) > 60 ? z - 20 : z));
  const pos = new Float32Array(xs.length * zs.length * 3);
  const nor = new Float32Array(xs.length * zs.length * 3);
  let k = 0;
  for (const z of zs) {
    for (const x of xs) {
      pos[k] = x;
      pos[k + 1] = moundHeight(x, z);
      pos[k + 2] = z;
      nor[k + 1] = 1;
      k += 3;
    }
  }
  const idx: number[] = [];
  const w = xs.length;
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i;
      idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  const n = xs.length * zs.length;
  g.setAttribute('aAO', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  g.setAttribute('aCrevice', new THREE.BufferAttribute(new Float32Array(n).fill(0), 1));
  g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(0), 1));
  return g;
}

/** The v1 steel (same geometry, same places) in the v2 light, registered as shadow casters. */
export interface WorldV2 {
  group: THREE.Group;
  /** The columns are gone in the void: stop drawing (and shadowing with) them once it is fully open. */
  setSteelVisible(visible: boolean): void;
}

export function createWorldV2(u: V2Uniforms, rig: LightRig): WorldV2 {
  // where the steel stands: the plan map's radial shadows and the painted contact shade read this
  const casters = u.uCasters.value;
  let n = 0;
  for (const p of PILLARS) if (n < MAX_CASTERS) casters[n++].set(p.x, p.z, (SHAFT_R + 0.38) * p.s, SHAFT_R * p.s);
  for (const c of CONDUITS) if (n < MAX_CASTERS) casters[n++].set(c.x, c.z, 0.16 * c.s, 0.13 * c.s);
  rig.markPlanDirty();

  const group = new THREE.Group();
  group.name = 'steel';

  const steel: THREE.Mesh[] = [];
  const floor = new THREE.Mesh(createFloorGeometry(), createSteelMaterialV2(u, { kind: 'floor', seed: 0.5 }));
  floor.name = 'floor';
  floor.frustumCulled = false;
  floor.renderOrder = 4;
  group.add(floor);

  const pillarGeo = { hero: createPillarGeometry({ detail: 'hero' }), far: createPillarGeometry({ detail: 'far' }) };
  PILLARS.forEach((p, i) => {
    const mesh = new THREE.Mesh(pillarGeo[p.detail], createSteelMaterialV2(u, { kind: 'pillar', seed: p.seed }));
    mesh.name = `pillar-${i}`;
    mesh.renderOrder = 2;
    mesh.position.set(p.x, 0, p.z);
    mesh.rotation.y = p.rot;
    mesh.scale.set(p.s, 1, p.s);
    group.add(mesh);
    steel.push(mesh);
    rig.addCaster(mesh);
  });

  const conduitGeo = createConduitGeometry();
  CONDUITS.forEach((c, i) => {
    const mesh = new THREE.Mesh(conduitGeo, createSteelMaterialV2(u, { kind: 'conduit', seed: c.seed }));
    mesh.name = `conduit-${i}`;
    mesh.renderOrder = 2;
    mesh.position.set(c.x, 0, c.z);
    mesh.rotation.y = c.rot;
    mesh.scale.set(c.s, 1, c.s);
    group.add(mesh);
    steel.push(mesh);
    rig.addCaster(mesh);
  });

  return {
    group,
    setSteelVisible(visible) {
      for (const m of steel) m.visible = visible;
    },
  };
}
