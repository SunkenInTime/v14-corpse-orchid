import * as THREE from 'three';
import { FOOTING } from '../geometry/pillarLayout.ts';
import { createSpiderLilyVariants } from '../geometry/spiderLilyGeometry.ts';
import type { SharedUniforms } from '../look/sharedUniforms.ts';
import { createSpiderLilyDepthMaterial, createSpiderLilyMaterial } from '../shaders/spiderLilyShader.ts';
import { CONDUITS, FIGURE, GUST_DIR, LILY_FIELD, MACRO_EYE, MACRO_SPOT, PILLARS, POV_EYE } from './layout.ts';

type Lod = 'hero' | 'mid' | 'clump';

interface Plant {
  x: number;
  z: number;
  /** Distance from Kaneki's eye on the ground plane: instances draw front to back. */
  d: number;
  /** Crimson rank, 0..1: the lowest ranks turn red first as Crimson Bloom rises. */
  rank?: number;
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

// ---------------------------------------------------------------- where the red grows
// The field is white. Red comes in on purpose: hero blooms at Kaneki's feet and in the
// macro shot, a scarlet drift that winds from the near right back between the pillars,
// a thinner one licking at the left pillar's footing, and stray pockets out in the haze.
// crimsonField() is low where the red belongs; each plant's rank is its percentile, so
// the Crimson Bloom slider maps straight to the share of red flowers.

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

/** Hero clusters: centre x, z and radius in metres. */
const RED_CLUSTERS: ReadonlyArray<readonly [number, number, number]> = [
  [MACRO_SPOT[0] + 0.1, MACRO_SPOT[1] - 0.12, 0.3], // the macro shot's hero blooms, white around them
  [-1.3, 5.2, 0.5], // a hero pair low left of Kaneki's view
  [1.75, 5.55, 0.42], // and one low right
  [-0.6, 1.2, 0.38], // a small knot further in
  [-4.3, -0.5, 0.9], // gathered at the left pillar's footing
];

/** Centre line of the main drift, x as a function of z: near right, sweeping back to far left. */
const driftX = (z: number): number => 0.9 + 2.2 * Math.sin(0.13 * z + 1.1) + 0.08 * z;
/** Thin second drift: from the near left toward the first pillar. */
const drift2X = (z: number): number => -3.0 + 0.32 * (z - 6) + 0.6 * Math.sin(z * 0.45);

function crimsonField(x: number, z: number): number {
  const warp = (noise2(x * 0.35 + 11, z * 0.35) - 0.5) * 1.6;
  let best = 1.0 + noise2(x * 0.22, z * 0.22) * 0.9;
  for (const [cx, cz, r] of RED_CLUSTERS) {
    const d = Math.hypot(x - cx, z - cz) / r;
    best = Math.min(best, d * 0.55 - 0.25);
  }
  // main drift: a thin thread near Kaneki, widening into a broad sweep as it recedes
  const w1 = 0.28 + Math.max(0, 4 - z) * 0.065 + noise2(z * 0.18, 3.1) * 0.45;
  if (z < 7.5 && z > -34) best = Math.min(best, (Math.abs(x + warp * 0.6 - driftX(z)) / w1) * 0.55 - 0.05);
  // second, thinner drift
  const w2 = 0.25 + noise2(z * 0.3, 8.4) * 0.25;
  if (z < 6.5 && z > -1.5) best = Math.min(best, (Math.abs(x + warp * 0.4 - drift2X(z)) / w2) * 0.6 + 0.05);
  // stray pockets out in the haze
  const pocket = noise2(x * 0.17 + 40, z * 0.17 - 7);
  if (z < -4) best = Math.min(best, 0.95 - smooth(0.58, 0.84, pocket) * 0.8);
  return best + warp * 0.05;
}

/** Rank every plant by its field value (with a little jitter so drift edges break up). */
function rankPlants(plants: Plant[], rng: () => number): Float32Array {
  const raw = plants.map((p) => crimsonField(p.x, p.z) + (rng() - 0.5) * 0.16);
  const order = raw.map((_, i) => i).sort((a, b) => raw[a] - raw[b]);
  order.forEach((i, k) => {
    plants[i].rank = (k + 0.5) / order.length;
  });
  return Float32Array.from(order.map((i) => raw[i]));
}

/** The same ranks as a smooth map over the ground, for the floor and the air under the red. */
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

/** Rejects plants that would crowd each other, so the carpet is dense but never stacked. */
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

/**
 * Signed clearance from the stranger, metres (< 0 = no stem may grow there): his feet and
 * a capsule along the wind, under the coat's skirt as it swings forward and out.
 */
function figureDistance(x: number, z: number): number {
  const ax = FIGURE.x;
  const az = FIGURE.z;
  const bx = ax + GUST_DIR[0] * 0.5;
  const bz = az + GUST_DIR[1] * 0.5;
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
  return Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t)) - (0.45 - 0.08 * t);
}

/** Flowers grow right up to the steel but never through it, and never onto the macro camera's lens. */
function blocked(x: number, z: number): boolean {
  for (const p of PILLARS) {
    if (Math.hypot(x - p.x, z - p.z) < FOOTING.plateR * p.s + 0.1) return true;
  }
  for (const c of CONDUITS) {
    if (Math.hypot(x - c.x, z - c.z + 0.12) < 0.48 * c.s) return true;
  }
  if (figureDistance(x, z) < 0) return true;
  // A clear wedge from the macro camera to just short of the flowers it is looking at.
  const ax = MACRO_EYE[0];
  const az = MACRO_EYE[2];
  const bx = ax + (MACRO_SPOT[0] - ax) * 0.5;
  const bz = az + (MACRO_SPOT[1] - az) * 0.5;
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
  return Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t)) < 0.52 - 0.14 * t;
}

/**
 * Density, as a 0..1 acceptance weight, for each level of detail. `d` is the ground
 * distance from Kaneki's eye and `fwd` is 1 straight ahead of him, -1 behind.
 * Full-detail flowers crowd his feet, simpler ones thicken the same ground and take
 * over through the middle distance, and clumps of three or four carry the carpet back
 * into the haze.
 */
const DENSITY: Record<Lod, (d: number, fwd: number) => number> = {
  hero: (d, fwd) => smooth(0.75, 1.4, d) * smooth(7.6, 4.0, d) * (0.42 + 0.58 * smooth(-0.3, 0.5, fwd)),
  mid: (d, fwd) => smooth(1.0, 2.6, d) * smooth(21, 8.5, d) * (0.5 + 0.5 * smooth(-0.3, 0.4, fwd)),
  clump: (d, fwd) => (smooth(7.5, 13, d) / (1 + (d / 27) ** 2)) * (0.45 + 0.55 * smooth(-0.4, 0.3, fwd)),
};

const REACH: Record<Lod, number> = { hero: 8, mid: 21.5, clump: 80 };
const MIN_GAP: Record<Lod, number> = { hero: 0.17, mid: 0.2, clump: 0.36 };
/**
 * Lycoris grows from clustered bulbs: a scape seldom stands alone. Each accepted plant is
 * the start of a clump, which keeps adding siblings (heads nearly touching) with this
 * chance per sibling, up to MAX_SIBLINGS. Clumps still keep MIN_GAP from one another, so
 * the field reads as tufts with breathing room between them instead of an even lawn.
 */
const SIBLING_CHANCE: Record<Lod, number> = { hero: 0.72, mid: 0.68, clump: 0.45 };
const SIBLING_GAP: Record<Lod, number> = { hero: 0.105, mid: 0.12, clump: 0.25 };
const MAX_SIBLINGS = 4;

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
    const p = { x, z, d };
    spacing.add(p);
    plants.push(p);
    // siblings from the same bulb cluster
    let cx = x;
    let cz = z;
    for (let k = 0; k < MAX_SIBLINGS && plants.length < count && rng() < SIBLING_CHANCE[lod]; k++) {
      const a = rng() * Math.PI * 2;
      const r = SIBLING_GAP[lod] * (1.02 + rng() * 0.6);
      const sx = cx + Math.cos(a) * r;
      const sz = cz + Math.sin(a) * r;
      if (sx < minX || sx > maxX || sz < minZ || sz > maxZ) continue;
      if (blocked(sx, sz) || !spacing.free(sx, sz, SIBLING_GAP[lod])) continue;
      const sib = { x: sx, z: sz, d: Math.hypot(sx - ex, sz - ez) };
      spacing.add(sib);
      plants.push(sib);
      // the clump creeps outward from its last bulb
      cx = sx;
      cz = sz;
    }
  }
  return plants;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _tilt = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Near flowers draw first, the steel between (see world.ts), the far carpet after it, so
 * each layer's depth hides most of the expensive painted pixels behind it.
 */
const DRAW_ORDER: Record<Lod, number> = { hero: 0, mid: 1, clump: 3 };

/** Share of each mesh that still draws when the scene thins itself out for a slow machine. */
const CORE_SHARE = 0.62;

/**
 * The carpet is cut into square tiles, one mesh per tile and variant, so the renderer can
 * skip every tile outside the view. Side length in metres per level of detail.
 */
const TILE: Record<Lod, number> = { hero: 5, mid: 7, clump: 10 };
/** Room for the tallest plant, its lean and the strongest gust around a tile's plants. */
const TILE_MARGIN = 1.6;

interface LodBuild {
  triangles: number;
  meshes: Array<{ mesh: THREE.InstancedMesh; core: number; full: number }>;
}

/** A copy of `base` that shares its vertex data but can carry its own per-instance attribute. */
function shareGeometry(base: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setIndex(base.getIndex());
  for (const name of Object.keys(base.attributes)) g.setAttribute(name, base.getAttribute(name));
  g.boundingBox = base.boundingBox;
  g.boundingSphere = base.boundingSphere;
  return g;
}

function buildLod(lod: Lod, plants: Plant[], shared: SharedUniforms, rng: () => number, group: THREE.Group): LodBuild {
  const variants = createSpiderLilyVariants({ lod });
  const material = createSpiderLilyMaterial(shared, { lod });
  // The nearest flowers overlap heavily on screen and carry the full brushwork, so their depth
  // is laid down first and each pixel is then painted once.
  const depthMaterial = lod !== 'clump' ? createSpiderLilyDepthMaterial(shared) : null;
  const tile = TILE[lod];
  const buckets = new Map<string, { variant: number; core: Plant[]; extra: Plant[] }>();
  for (const p of plants) {
    const variant = Math.floor(rng() * variants.length) % variants.length;
    const key = `${variant}:${Math.floor(p.x / tile)}:${Math.floor(p.z / tile)}`;
    let bucket = buckets.get(key);
    if (!bucket) buckets.set(key, (bucket = { variant, core: [], extra: [] }));
    (rng() < CORE_SHARE ? bucket.core : bucket.extra).push(p);
  }

  const build: LodBuild = { triangles: 0, meshes: [] };
  const byDistance = (a: Plant, b: Plant): number => a.d - b.d;
  for (const [key, bucket] of buckets) {
    // Front to back from Kaneki's eye, so the depth test throws away most hidden petals early.
    // The core plants come first: drawing only those thins the carpet evenly instead of cutting a hole in it.
    const core = bucket.core.sort(byDistance);
    const all = [...core, ...bucket.extra.sort(byDistance)];
    const geometry = shareGeometry(variants[bucket.variant]);
    const mesh = new THREE.InstancedMesh(geometry, material, all.length);
    const inst = new Float32Array(all.length * 4);
    const ranks = Float32Array.from(all, (p) => p.rank ?? 1);
    const bounds = new THREE.Box3();

    all.forEach((p, i) => {
      const yaw = rng() * Math.PI * 2;
      const lean = rng() * rng() * 0.2;
      const leanDir = rng() * Math.PI * 2;
      _axis.set(Math.cos(leanDir), 0, Math.sin(leanDir));
      _quat.setFromAxisAngle(UP, yaw);
      _tilt.setFromAxisAngle(_axis, lean);
      _quat.premultiply(_tilt);

      // Mostly fresh blooms, with a scattering that have gone over: smaller, darker, drooping.
      const age = rng() < 0.16 ? 0.62 + rng() * 0.38 : rng() * rng() * 0.6;
      // Right around the stranger the flowers stand lower, so they brush his coat instead of
      // climbing it.
      const nearFig = 1 - smooth(0.0, 0.55, figureDistance(p.x, p.z));
      const size = (0.94 + rng() * 0.38) * (1 - age * 0.12) * (1 - nearFig * 0.28);
      // Uniform scale: the flower shader relies on it to turn normals with the instance matrix alone.
      _scale.setScalar(size * (0.96 + rng() * 0.1));
      _pos.set(p.x, -0.012, p.z);
      mesh.setMatrixAt(i, _mat.compose(_pos, _quat, _scale));
      bounds.expandByPoint(_pos);

      inst[i * 4] = rng();
      inst[i * 4 + 1] = rng() * 2 - 1;
      inst[i * 4 + 2] = rng();
      inst[i * 4 + 3] = age;
    });

    geometry.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 4));
    geometry.setAttribute('aRank', new THREE.InstancedBufferAttribute(ranks, 1));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.name = `lilies-${lod}-${key}`;
    mesh.renderOrder = DRAW_ORDER[lod];
    // Hand-made bounds: the wind moves petals in the shader, where the renderer cannot see it.
    bounds.min.y = 0;
    bounds.max.y = 1.1;
    bounds.expandByScalar(TILE_MARGIN);
    mesh.boundingBox = bounds;
    mesh.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
    group.add(mesh);
    const index = geometry.getIndex();
    const tris = (index ? index.count : geometry.getAttribute('position').count) / 3;
    build.triangles += tris * all.length;
    build.meshes.push({ mesh, core: core.length, full: all.length });

    if (depthMaterial) {
      const pre = new THREE.InstancedMesh(geometry, depthMaterial, all.length);
      pre.instanceMatrix = mesh.instanceMatrix;
      pre.name = `lilies-${lod}-depth-${key}`;
      pre.renderOrder = DRAW_ORDER[lod] - 1;
      pre.boundingBox = mesh.boundingBox;
      pre.boundingSphere = mesh.boundingSphere;
      group.add(pre);
      build.meshes.push({ mesh: pre, core: core.length, full: all.length });
    }
  }
  return build;
}

export interface LilyField {
  group: THREE.Group;
  /** Flower instances drawn (a far-field clump instance carries three or four blooms). */
  instances: number;
  triangles: number;
  /** Draw the whole carpet, or only its evenly spread core when the machine is struggling. */
  setThinned(thinned: boolean): void;
}

/** The spider lily field: white to ice-blue, with the red coming in clusters and drifts. */
export function createLilyField(shared: SharedUniforms): LilyField {
  const rng = mulberry32(0x5eed14);
  const group = new THREE.Group();
  group.name = 'lilies';
  const spacing = new Spacing(0.4);

  // A knot of full-detail blooms where the macro camera looks.
  const knot: Plant[] = [];
  const [ex, , ez] = POV_EYE;
  const offsets: Array<[number, number]> = [
    [0, 0], [0.26, 0.11], [-0.2, 0.2], [0.08, -0.27], [-0.3, -0.12], [0.36, -0.2], [0.14, 0.36], [-0.06, 0.55],
  ];
  for (const [ox, oz] of offsets) {
    const x = MACRO_SPOT[0] + ox;
    const z = MACRO_SPOT[1] + oz;
    const p = { x, z, d: Math.hypot(x - ex, z - ez) };
    spacing.add(p);
    knot.push(p);
  }

  const hero = scatter('hero', LILY_FIELD.hero, rng, spacing, knot);
  const mid = scatter('mid', LILY_FIELD.mid, rng, spacing, []);
  const clump = scatter('clump', LILY_FIELD.clump, rng, spacing, []);

  const map = crimsonMap(rankPlants([...hero, ...mid, ...clump], rng));
  shared.uCrimsonMap.value = map.texture;
  shared.uCrimsonRect.value.copy(map.rect);

  const builds = [
    buildLod('hero', hero, shared, rng, group),
    buildLod('mid', mid, shared, rng, group),
    buildLod('clump', clump, shared, rng, group),
  ];
  const meshes = builds.flatMap((b) => b.meshes);

  return {
    group,
    instances: hero.length + mid.length + clump.length,
    triangles: builds.reduce((sum, b) => sum + b.triangles, 0),
    setThinned(thinned) {
      for (const m of meshes) m.mesh.count = thinned ? m.core : m.full;
    },
  };
}
