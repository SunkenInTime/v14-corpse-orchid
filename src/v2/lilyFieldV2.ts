/**
 * The spider lily carpet of the chiaroscuro page: v1's scatter (bulb clumps, the crimson
 * rank and its map, level of detail, tiles, depth pre-pass, thinning; see scene/lilyField.ts),
 * planted with the painterly v2 flowers (lilyGeometryV2.ts, shaders/lilyShaderV2.ts).
 *
 * What is new here:
 *  - every plant records the bulb clump it belongs to (centre and radius), passed per
 *    instance so the shader can shade whole clumps as one painted mass;
 *  - a knot of hero blooms on the rim of the pool for the v2 lily macro (MACRO_V2), with its
 *    lens kept clear, as v1 does for its own macro (which is kept too);
 *  - the flowers around the pool are cut into small tiles of their own and drawn into the
 *    beam shadow map, so they shade each other and the ground under the shaft.
 */
import * as THREE from 'three';
import { FOOTING } from '../geometry/pillarLayout.ts';
import { CONDUITS, FIGURE, GUST_DIR, LILY_FIELD, MACRO_EYE, MACRO_SPOT, PILLARS, POV_EYE } from '../scene/layout.ts';
import { moundHeight } from './corpseMoundMath.ts';
import { BEAM, HERO, MACRO_V2 } from './layoutV2.ts';
import type { LightRig } from './lightRig.ts';
import { createSpiderLilyVariantsV2, type LilyLodV2 as Lod } from './lilyGeometryV2.ts';
import { createLilyDepthMaterialV2, createLilyMaterialV2, createLilyShadowMaterialV2 } from './shaders/lilyShaderV2.ts';
import type { V2Uniforms } from './uniformsV2.ts';

export interface LilyFieldV2 {
  group: THREE.Group;
  /** Flower instances drawn. */
  instances: number;
  triangles: number;
  /** Draw the whole carpet, or only its evenly spread core when the machine is struggling. */
  setThinned(thinned: boolean): void;
  /**
   * Reality is complete: draw only the stragglers, the few wilted crimson "corpse orchids" left
   * rooted among the bodies (they are the first instances of every tile, so this is only a count).
   */
  setStragglersOnly(only: boolean): void;
  /** How many flowers stay when reality is complete. */
  stragglers: number;
}

interface Clump {
  x: number;
  z: number;
  r: number;
}

interface Plant {
  x: number;
  z: number;
  /** Distance from the viewer's eye on the ground plane: instances draw front to back. */
  d: number;
  rank?: number;
  clump?: Clump;
  /** Hand-planted blooms may fix their size (1 = the sculpt's own) and colour rank. */
  size?: number;
  fixedRank?: number;
  /** One of the ~1.5% that stay, wilted and crimson, when reality is complete. */
  keep?: boolean;
  /** The hero bloom: it never overripens or leans, so it stands open exactly where the hand will be. */
  proud?: boolean;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- where the red grows (v1)

function hash2(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

const RED_CLUSTERS: ReadonlyArray<readonly [number, number, number]> = [
  [MACRO_SPOT[0] + 0.1, MACRO_SPOT[1] - 0.12, 0.3],
  [-1.3, 5.2, 0.5],
  [1.75, 5.55, 0.42],
  [-0.6, 1.2, 0.38],
  [-4.3, -0.5, 0.9],
  // the v2 macro's knot: red on the rim of the pool, where the shaft can set it alight
  [MACRO_V2.spot[0] - 0.05, MACRO_V2.spot[1] - 0.1, 0.32],
];

const driftX = (z: number): number => 0.9 + 2.2 * Math.sin(0.13 * z + 1.1) + 0.08 * z;
const drift2X = (z: number): number => -3.0 + 0.32 * (z - 6) + 0.6 * Math.sin(z * 0.45);

function crimsonField(x: number, z: number): number {
  const warp = (noise2(x * 0.35 + 11, z * 0.35) - 0.5) * 1.6;
  let best = 1.0 + noise2(x * 0.22, z * 0.22) * 0.9;
  for (const [cx, cz, r] of RED_CLUSTERS) {
    const d = Math.hypot(x - cx, z - cz) / r;
    best = Math.min(best, d * 0.55 - 0.25);
  }
  const w1 = 0.28 + Math.max(0, 4 - z) * 0.065 + noise2(z * 0.18, 3.1) * 0.45;
  if (z < 7.5 && z > -34) best = Math.min(best, (Math.abs(x + warp * 0.6 - driftX(z)) / w1) * 0.55 - 0.05);
  const w2 = 0.25 + noise2(z * 0.3, 8.4) * 0.25;
  if (z < 6.5 && z > -1.5) best = Math.min(best, (Math.abs(x + warp * 0.4 - drift2X(z)) / w2) * 0.6 + 0.05);
  const pocket = noise2(x * 0.17 + 40, z * 0.17 - 7);
  if (z < -4) best = Math.min(best, 0.95 - smooth(0.58, 0.84, pocket) * 0.8);
  return best + warp * 0.05;
}

function rankPlants(plants: Plant[], rng: () => number): Float32Array {
  const raw = plants.map((p) => crimsonField(p.x, p.z) + (rng() - 0.5) * 0.16);
  const order = raw.map((_, i) => i).sort((a, b) => raw[a] - raw[b]);
  order.forEach((i, k) => {
    plants[i].rank = plants[i].fixedRank ?? (k + 0.5) / order.length;
  });
  return Float32Array.from(order.map((i) => raw[i]));
}

function crimsonMap(sortedRaw: Float32Array): { texture: THREE.DataTexture; rect: THREE.Vector4 } {
  const x0 = LILY_FIELD.minX;
  const z0 = LILY_FIELD.farZ;
  const sx = LILY_FIELD.maxX - x0;
  const sz = LILY_FIELD.nearZ - z0;
  const W = Math.round(sx * 4);
  const H = Math.round(sz * 4);
  const data = new Uint8Array(W * H);
  const n = sortedRaw.length;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const v = crimsonField(x0 + ((i + 0.5) / W) * sx, z0 + ((j + 0.5) / H) * sz);
      let lo = 0;
      let hi = n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sortedRaw[mid] < v) lo = mid + 1;
        else hi = mid;
      }
      data[j * W + i] = Math.round((lo / n) * 255);
    }
  }
  const texture = new THREE.DataTexture(data, W, H, THREE.RedFormat, THREE.UnsignedByteType);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return { texture, rect: new THREE.Vector4(x0, z0, 1 / sx, 1 / sz) };
}

class Spacing {
  private readonly cells = new Map<number, Plant[]>();
  constructor(private readonly cell: number) {}

  private key(ix: number, iz: number): number {
    return (ix + 4096) * 8192 + (iz + 4096);
  }

  free(x: number, z: number, minDist: number): boolean {
    const ix = Math.floor(x / this.cell);
    const iz = Math.floor(z / this.cell);
    const r = Math.ceil(minDist / this.cell);
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        const bucket = this.cells.get(this.key(ix + i, iz + j));
        if (!bucket) continue;
        for (const p of bucket) {
          if (Math.hypot(p.x - x, p.z - z) < minDist) return false;
        }
      }
    }
    return true;
  }

  add(p: Plant): void {
    const k = this.key(Math.floor(p.x / this.cell), Math.floor(p.z / this.cell));
    const bucket = this.cells.get(k);
    if (bucket) bucket.push(p);
    else this.cells.set(k, [p]);
  }
}

function figureDistance(x: number, z: number): number {
  const ax = FIGURE.x;
  const az = FIGURE.z;
  const bx = ax + GUST_DIR[0] * 0.5;
  const bz = az + GUST_DIR[1] * 0.5;
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
  return Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t)) - (0.45 - 0.08 * t);
}

/** True inside the clear wedge from a macro camera's eye to half way to the flowers it frames. */
function inLens(
  x: number,
  z: number,
  eye: readonly [number, number, number],
  spot: readonly [number, number],
  reach = 0.5,
  width = 0.52,
): boolean {
  const ax = eye[0];
  const az = eye[2];
  const bx = ax + (spot[0] - ax) * reach;
  const bz = az + (spot[1] - az) * reach;
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
  return Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t)) < width - 0.14 * t;
}

function blocked(x: number, z: number): boolean {
  for (const p of PILLARS) {
    if (Math.hypot(x - p.x, z - p.z) < FOOTING.plateR * p.s + 0.1) return true;
  }
  for (const c of CONDUITS) {
    if (Math.hypot(x - c.x, z - c.z + 0.12) < 0.48 * c.s) return true;
  }
  if (figureDistance(x, z) < 0) return true;
  // the look-down that the blink cuts on: nothing between that eye and the hero bloom but the bloom
  if (inLens(x, z, HERO.eye, [HERO.hand[0], HERO.hand[2]], 1.0, 0.3)) return true;
  if (Math.hypot(x - HERO.hand[0], z - HERO.hand[2]) < 0.34) return true;
  return inLens(x, z, MACRO_EYE, MACRO_SPOT) || inLens(x, z, MACRO_V2.eye, MACRO_V2.spot);
}

const DENSITY: Record<Lod, (d: number, fwd: number) => number> = {
  hero: (d, fwd) => smooth(0.75, 1.4, d) * smooth(7.6, 4.0, d) * (0.42 + 0.58 * smooth(-0.3, 0.5, fwd)),
  mid: (d, fwd) => smooth(1.0, 2.6, d) * smooth(21, 8.5, d) * (0.5 + 0.5 * smooth(-0.3, 0.4, fwd)),
  clump: (d, fwd) => (smooth(7.5, 13, d) / (1 + (d / 27) ** 2)) * (0.45 + 0.55 * smooth(-0.4, 0.3, fwd)),
};

const REACH: Record<Lod, number> = { hero: 8, mid: 21.5, clump: 80 };
const MIN_GAP: Record<Lod, number> = { hero: 0.17, mid: 0.2, clump: 0.36 };
const SIBLING_CHANCE: Record<Lod, number> = { hero: 0.72, mid: 0.68, clump: 0.45 };
const SIBLING_GAP: Record<Lod, number> = { hero: 0.105, mid: 0.12, clump: 0.25 };
const MAX_SIBLINGS = 4;
/** How far a head (or a far clump instance of three heads) reaches out from its root, m. */
const HEAD_R: Record<Lod, number> = { hero: 0.14, mid: 0.14, clump: 0.26 };

/** Close a bulb clump: its centre and the radius its heads cover. */
function sealClump(members: Plant[], headR: number): void {
  let x = 0;
  let z = 0;
  for (const m of members) {
    x += m.x;
    z += m.z;
  }
  x /= members.length;
  z /= members.length;
  let r = 0;
  for (const m of members) r = Math.max(r, Math.hypot(m.x - x, m.z - z));
  const clump = { x, z, r: r + headR };
  for (const m of members) m.clump = clump;
}

function scatter(lod: Lod, count: number, rng: () => number, spacing: Spacing, seeded: Plant[]): Plant[] {
  const plants = [...seeded];
  const [ex, , ez] = POV_EYE;
  const reach = REACH[lod];
  const minX = Math.max(LILY_FIELD.minX, ex - reach);
  const maxX = Math.min(LILY_FIELD.maxX, ex + reach);
  const minZ = Math.max(LILY_FIELD.farZ, ez - reach);
  const maxZ = Math.min(LILY_FIELD.nearZ, ez + reach);
  const density = DENSITY[lod];
  const gap = MIN_GAP[lod];

  for (let tries = 0; plants.length < count && tries < count * 400; tries++) {
    const x = minX + rng() * (maxX - minX);
    const z = minZ + rng() * (maxZ - minZ);
    const dx = x - ex;
    const dz = z - ez;
    const d = Math.hypot(dx, dz);
    const fwd = d > 1e-4 ? -dz / d : 1;
    if (rng() > density(d, fwd)) continue;
    if (blocked(x, z) || !spacing.free(x, z, gap)) continue;
    const p: Plant = { x, z, d };
    spacing.add(p);
    plants.push(p);
    const members = [p];
    let cx = x;
    let cz = z;
    for (let k = 0; k < MAX_SIBLINGS && plants.length < count && rng() < SIBLING_CHANCE[lod]; k++) {
      const a = rng() * Math.PI * 2;
      const r = SIBLING_GAP[lod] * (1.02 + rng() * 0.6);
      const sx = cx + Math.cos(a) * r;
      const sz = cz + Math.sin(a) * r;
      if (sx < minX || sx > maxX || sz < minZ || sz > maxZ) continue;
      if (blocked(sx, sz) || !spacing.free(sx, sz, SIBLING_GAP[lod])) continue;
      const sib: Plant = { x: sx, z: sz, d: Math.hypot(sx - ex, sz - ez) };
      spacing.add(sib);
      plants.push(sib);
      members.push(sib);
      cx = sx;
      cz = sz;
    }
    sealClump(members, HEAD_R[lod]);
  }
  return plants;
}

/** A hand-planted knot of hero blooms, in bulb clumps of a few heads each. */
function plantKnot(
  spot: readonly [number, number],
  clumps: ReadonlyArray<ReadonlyArray<readonly [number, number]>>,
  spacing: Spacing,
  fixed: { size?: number; rank?: number; proud?: boolean } = {},
): Plant[] {
  const [ex, , ez] = POV_EYE;
  const out: Plant[] = [];
  for (const offsets of clumps) {
    const members: Plant[] = [];
    for (const [ox, oz] of offsets) {
      const x = spot[0] + ox;
      const z = spot[1] + oz;
      const p: Plant = { x, z, d: Math.hypot(x - ex, z - ez), size: fixed.size, fixedRank: fixed.rank, proud: fixed.proud };
      spacing.add(p);
      members.push(p);
    }
    sealClump(members, HEAD_R.hero);
    out.push(...members);
  }
  return out;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _tilt = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

const DRAW_ORDER: Record<Lod, number> = { hero: 0, mid: 1, clump: 3 };
const CORE_SHARE = 0.62;
const TILE: Record<Lod, number> = { hero: 5, mid: 7, clump: 10 };
const TILE_MARGIN = 1.6;

/**
 * The flowers that can shade each other in the shaft: heads within this distance of the
 * shaft's axis (taken at head height) go into small tiles of their own, and only those tiles
 * are drawn into the beam shadow map (it covers BEAM.shadowHalf either side of the axis).
 */
const POOL_R = 3.9;
const POOL_TILE = 2.6;
const POOL_AXIS = ((): [number, number] => {
  const k = 0.5 / BEAM.dir[1];
  return [BEAM.foot[0] + BEAM.dir[0] * k, BEAM.foot[2] + BEAM.dir[2] * k];
})();
/** How the hero bloom is turned about its stem, radians. */
const PROUD_YAW = 0.6;
/** Share of the field that stays, wilted and crimson, when reality is complete. */
const STRAGGLER_SHARE = 0.015;

interface LodBuild {
  triangles: number;
  casterTriangles: number;
  meshes: Array<{ mesh: THREE.InstancedMesh; core: number; full: number; keep: number }>;
}

function shareGeometry(base: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setIndex(base.getIndex());
  for (const name of Object.keys(base.attributes)) g.setAttribute(name, base.getAttribute(name));
  g.boundingBox = base.boundingBox;
  g.boundingSphere = base.boundingSphere;
  return g;
}

function buildLod(lod: Lod, plants: Plant[], u: V2Uniforms, rig: LightRig, rng: () => number, group: THREE.Group): LodBuild {
  const variants = createSpiderLilyVariantsV2(lod);
  const material = createLilyMaterialV2(u, lod);
  const depthMaterial = lod !== 'clump' ? createLilyDepthMaterialV2(u) : null;
  const shadowMaterial = createLilyShadowMaterialV2(u);
  const buckets = new Map<string, { variant: number; pool: boolean; core: Plant[]; extra: Plant[] }>();
  for (const p of plants) {
    // (the hero bloom is always the same flower, turned the same way: the look-down lens is
    // trimmed to it, see HERO.lily)
    const drawn = Math.floor(rng() * variants.length) % variants.length;
    const variant = p.proud ? 0 : drawn;
    const pool = Math.hypot(p.x - POOL_AXIS[0], p.z - POOL_AXIS[1]) < POOL_R;
    const tile = pool ? POOL_TILE : TILE[lod];
    const key = `${variant}:${pool ? 'pool' : 'field'}:${Math.floor(p.x / tile)}:${Math.floor(p.z / tile)}`;
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, (bucket = { variant, pool, core: [], extra: [] }));
    // stragglers stand where bodies will lie thickest, and never right at Kaneki's feet
    p.keep = p.fixedRank === undefined && p.d > 5.5 && moundHeight(p.x, p.z) > 0.2 && rng() < STRAGGLER_SHARE * (lod === 'clump' ? 0.7 : 1.3);
    (p.keep || rng() < CORE_SHARE ? bucket.core : bucket.extra).push(p);
  }

  const build: LodBuild = { triangles: 0, casterTriangles: 0, meshes: [] };
  const byDistance = (a: Plant, b: Plant): number => a.d - b.d;
  for (const [key, bucket] of buckets) {
    // stragglers first, so "only the stragglers" is just a smaller instance count
    const core = bucket.core.sort((a, b) => Number(b.keep) - Number(a.keep) || byDistance(a, b));
    const keep = core.filter((q) => q.keep).length;
    const all = [...core, ...bucket.extra.sort(byDistance)];
    const geometry = shareGeometry(variants[bucket.variant]);
    const mesh = new THREE.InstancedMesh(geometry, material, all.length);
    const inst = new Float32Array(all.length * 4);
    const clumps = new Float32Array(all.length * 4);
    const keeps = new Float32Array(all.length);
    const bounds = new THREE.Box3();

    all.forEach((p, i) => {
      const spin = rng() * Math.PI * 2;
      const yaw = p.proud ? PROUD_YAW : spin;
      const lean = p.proud ? 0 : rng() * rng() * 0.2;
      const leanDir = rng() * Math.PI * 2;
      _axis.set(Math.cos(leanDir), 0, Math.sin(leanDir));
      _quat.setFromAxisAngle(UP, yaw);
      _tilt.setFromAxisAngle(_axis, lean);
      _quat.premultiply(_tilt);

      // Mostly fresh blooms; about one in six over-matured: drooping, smaller, darker, shedding.
      const age = rng() < 0.15 ? 0.66 + rng() * 0.34 : rng() * rng() * 0.6;
      const nearFig = 1 - smooth(0.0, 0.55, figureDistance(p.x, p.z));
      const size = p.size ?? (0.94 + rng() * 0.38) * (1 - age * 0.12) * (1 - nearFig * 0.28) * (0.96 + rng() * 0.1);
      _scale.setScalar(size);
      // planted on the baked mound, from the first frame
      _pos.set(p.x, moundHeight(p.x, p.z) - 0.012, p.z);
      mesh.setMatrixAt(i, _mat.compose(_pos, _quat, _scale));
      bounds.expandByPoint(_pos);

      inst[i * 4] = rng();
      inst[i * 4 + 1] = rng() * 2 - 1;
      inst[i * 4 + 2] = rng();
      inst[i * 4 + 3] = p.size !== undefined ? 0.1 : age;
      keeps[i] = p.proud ? 2 : p.keep ? 1 : 0;
      const c = p.clump ?? { x: p.x, z: p.z, r: HEAD_R[lod] };
      clumps[i * 4] = c.x;
      clumps[i * 4 + 1] = c.z;
      clumps[i * 4 + 2] = c.r;
      clumps[i * 4 + 3] = p.rank ?? 1;
    });

    geometry.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 4));
    geometry.setAttribute('aClump', new THREE.InstancedBufferAttribute(clumps, 4));
    geometry.setAttribute('aKeep', new THREE.InstancedBufferAttribute(keeps, 1));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.name = `lilies-${lod}-${key}`;
    mesh.renderOrder = DRAW_ORDER[lod];
    bounds.min.y -= 0.05;
    bounds.max.y += 1.1;
    bounds.expandByScalar(TILE_MARGIN);
    mesh.boundingBox = bounds;
    mesh.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
    group.add(mesh);
    const index = geometry.getIndex();
    const tris = (index ? index.count : geometry.getAttribute('position').count) / 3;
    build.triangles += tris * all.length;
    build.meshes.push({ mesh, core: core.length, full: all.length, keep });
    if (bucket.pool) {
      rig.addCaster(mesh, shadowMaterial);
      build.casterTriangles += tris * all.length;
    }

    if (depthMaterial) {
      const pre = new THREE.InstancedMesh(geometry, depthMaterial, all.length);
      pre.instanceMatrix = mesh.instanceMatrix;
      pre.name = `lilies-${lod}-depth-${key}`;
      pre.renderOrder = DRAW_ORDER[lod] - 1;
      pre.boundingBox = mesh.boundingBox;
      pre.boundingSphere = mesh.boundingSphere;
      group.add(pre);
      build.meshes.push({ mesh: pre, core: core.length, full: all.length, keep });
    }
  }
  return build;
}

/** The spider lily field in the chiaroscuro light. */
export function createLilyFieldV2(u: V2Uniforms, rig: LightRig): LilyFieldV2 {
  const rng = mulberry32(0x5eed14);
  const group = new THREE.Group();
  group.name = 'lilies';
  const spacing = new Spacing(0.4);

  // v1's macro knot, kept so the bright baseline's macro still has its blooms
  const knotV1 = plantKnot(
    MACRO_SPOT,
    [
      [[0, 0], [0.26, 0.11], [0.08, -0.27], [0.36, -0.2]],
      [[-0.2, 0.2], [-0.3, -0.12], [0.14, 0.36], [-0.06, 0.55]],
    ],
    spacing,
  );
  // the v2 macro's knot on the rim of the pool: twelve heads in three bulb clumps, so one
  // clump can sit half in the light and half lost
  const knotV2 = plantKnot(
    MACRO_V2.spot,
    [
      [[0, 0], [0.13, 0.07], [-0.05, 0.14], [0.1, -0.11]],
      [[-0.3, -0.12], [-0.42, 0.02], [-0.22, -0.26], [-0.4, -0.3]],
      [[0.36, -0.18], [0.5, -0.04], [0.28, -0.36], [0.52, -0.3]],
    ],
    spacing,
  );

  // The hero bloom: one white head standing on the sight line of the look-down, exactly over
  // the place the pale hand lies, with two red heads over what will be the pool of blood.
  const heroWhite = plantKnot(HERO.lily, [[[0, 0]]], spacing, { size: HERO.lilyHead / 0.455, rank: 0.999, proud: true });
  const heroRed = plantKnot(
    [HERO.pool[0], HERO.pool[2]],
    [[[-0.2, 0.34], [0.52, 0.34], [0.02, 0.5]]],
    spacing,
    { size: 0.8, rank: 0.0005 },
  );

  const hero = scatter('hero', LILY_FIELD.hero, rng, spacing, [...knotV1, ...knotV2, ...heroWhite, ...heroRed]);
  const mid = scatter('mid', LILY_FIELD.mid, rng, spacing, []);
  const clump = scatter('clump', LILY_FIELD.clump, rng, spacing, []);

  const map = crimsonMap(rankPlants([...hero, ...mid, ...clump], rng));
  u.uCrimsonMap.value = map.texture;
  u.uCrimsonRect.value.copy(map.rect);
  // the plan map reads the crimson rank map
  rig.markPlanDirty();

  const builds = [
    buildLod('hero', hero, u, rig, rng, group),
    buildLod('mid', mid, u, rig, rng, group),
    buildLod('clump', clump, u, rig, rng, group),
  ];
  const meshes = builds.flatMap((b) => b.meshes);
  const triangles = builds.reduce((sum, b) => sum + b.triangles, 0);

  if (new URLSearchParams(window.location.search).has('debug')) {
    const casters = builds.reduce((sum, b) => sum + b.casterTriangles, 0);
    console.info(
      `[lilies v2] ${hero.length}/${mid.length}/${clump.length} hero/mid/clump, ${(triangles / 1e6).toFixed(3)}M triangles, ${(casters / 1e6).toFixed(3)}M in the beam shadow map`,
    );
  }

  let thinnedNow = false;
  let stragglersNow = false;
  const applyCounts = (): void => {
    for (const m of meshes) {
      m.mesh.count = stragglersNow ? m.keep : thinnedNow ? m.core : m.full;
      m.mesh.visible = m.mesh.count > 0;
    }
  };
  return {
    group,
    instances: hero.length + mid.length + clump.length,
    triangles,
    stragglers: [...hero, ...mid, ...clump].filter((p) => p.keep).length,
    setThinned(thinned) {
      thinnedNow = thinned;
      applyCounts();
    },
    setStragglersOnly(only) {
      if (only === stragglersNow) return;
      stragglersNow = only;
      applyCounts();
    },
  };
}
