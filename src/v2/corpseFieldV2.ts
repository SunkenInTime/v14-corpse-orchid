/**
 * The corpse sea of Chapter #138: what the spider lilies were.
 *
 * The dead are real. `tools/bake-ragdoll-pile.mjs` dressed 180 CC0 MakeHuman people as Black
 * Dobers, Devil Apes and the 20th ward's own, cut a limb from 51 of them, dropped them as
 * Rapier3D ragdolls onto the mound in five waves and wrote where they came to rest:
 *   public/corpses/ragdoll-pile.bin   every body and every severed limb, one world-space mesh
 *   public/corpses/hero-hand.bin      the forearm and hand at Kaneki's feet ("IT... WASN'T FLOWERS.")
 *   public/corpses/ragdoll-meta.json  the layout of both files, where the clan masks lie, how
 *                                     high the heap is under Arima, and the hero hand's anchors
 * This file loads them and builds everything round them:
 *   - the rest of the heap: the bake covers the ground the lenses stand in (19 m by 17 m, and it
 *     keeps clear of the steel). Beyond that, and where the columns stood before the void took
 *     them, far bodies of the pile are laid out again, each turned and settled onto the floor there;
 *   - the bed: a continuous sheet of backs and folds under the ragdolls (no floor shows anywhere),
 *     held below whatever lies on it and running on at the heap's own height out past the last body;
 *   - the clan masks (clanMasksV2.ts): worn ones seated on the settled heads, loose ones fallen
 *     among the bodies, and one Black Dober in the shallows beside the hero hand;
 *   - pools of blood in the low places, the hero's with a true mirror image of what stands over it;
 *   - the torn cloth and hair that still move.
 * The heap is then drawn once from straight above into height maps (a coarse one of the whole
 * pile, a fine one of the hero's few square metres) that the shader turns into crevice ink.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GUST_DIR, POV_EYE } from '../scene/layout.ts';
import type { ClanMaskId } from './clanMasksV2.ts';
import { corpseBedAt, createClothStripGeometryV2, createCorpseBedGeometryV2 } from './corpseGeometryV2.ts';
import { PILE_FLOOR_DROP, isOutsideSteel, moundBaseHeight } from './corpseMoundMath.ts';
import { Fullscreen, passMaterial } from './fullscreen.ts';
import { ARIMA, BEAM, HERO } from './layoutV2.ts';
import type { LightRig } from './lightRig.ts';
import {
  createBloodPoolMaterialV2,
  createClothStripMaterialV2,
  createCorpseDepthMaterialV2,
  createCorpseHeightMaterialV2,
  createCorpseMaterialV2,
  createCorpseShadowMaterialV2,
  type CorpseHandSway,
} from './shaders/corpseShaderV2.ts';
import type { V2Uniforms } from './uniformsV2.ts';

export interface CorpseFieldV2 {
  group: THREE.Group;
  /** Resolves once the ragdoll pile has loaded and everything built on it is in the group. Then call `bake`. */
  ready: Promise<void>;
  /** Counts, 0 until `ready`. `bodies` are the baked ragdolls, `farBodies` the ones laid out again beyond them. */
  bodies: number;
  farBodies: number;
  severedLimbs: number;
  masks: number;
  strips: number;
  pools: number;
  /** Triangles drawn per frame when the whole field is in view. */
  triangles: number;
  /** Draw the heap from above into its height maps. Once, after `ready` and before the first frame that shows it. */
  bake(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void;
  /** Draw what stands over the hero's pool into its mirror. Every frame the pool can be seen. */
  renderMirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  setSize(width: number, height: number): void;
  /**
   * What state the page is in: Reality 0..1, and how far the void has opened 0..1. The field is
   * drawn once reality has begun; once the void has erased the columns the dead lie where they
   * stood too.
   */
  setState(reality: number, voidOpen: number): void;
}

// ---------------------------------------------------------------- the baked files
interface BakedAttribute {
  byteOffset: number;
  count: number;
  itemSize: number;
  type: 'Float32Array' | 'Int16Array' | 'Uint16Array' | 'Uint8Array' | 'Uint32Array';
  normalized: boolean;
}
interface BakedFile {
  file: string;
  byteLength: number;
  attributes: Record<'position' | 'normal' | 'aMeta' | 'aExtra' | 'index', BakedAttribute>;
}
type Triple = [number, number, number];
interface BakedMask {
  pos: Triple;
  quat: [number, number, number, number];
  scale: number;
  clan: ClanMaskId;
  worn: boolean;
  buried: number;
}
interface RagdollMeta {
  version: number;
  files: { pile: BakedFile; hand: BakedFile };
  masks: BakedMask[];
  arimaY: number;
  heroAnchor: { wrist: Triple; palm: Triple; fingers: Triple[]; pool: Triple; mask: Triple };
  stats: { bodies: number; severedLimbs: number; totalTriangles: number; bounds: { min: Triple; max: Triple } };
}

const CORPSE_DIR = './corpses/';

async function fetchOk(path: string): Promise<Response> {
  const res = await fetch(CORPSE_DIR + path);
  if (!res.ok) throw new Error(`${CORPSE_DIR}${path}: HTTP ${res.status}`);
  return res;
}

interface BakedMesh {
  geometry: THREE.BufferGeometry;
  position: Float32Array;
  index: Uint32Array;
  normal: Int16Array;
  /** aExtra: seed, coat tone, clan, severed, a byte each. */
  extra: Uint8Array;
  /** aMeta.x per vertex: 0 coat, 1 trousers / shirt, 2 boots, 3 skin, 4 hair, 5 a cut face. */
  part: Uint8Array;
  /** The half-float bits of aMeta, which markWounds writes to before the attribute is made. */
  meta: Uint16Array;
}

/** One baked file as typed views on its buffer (every attribute starts on a 4-byte boundary). */
function readBaked(buffer: ArrayBuffer, file: BakedFile): BakedMesh {
  if (buffer.byteLength !== file.byteLength) throw new Error(`${file.file}: ${buffer.byteLength} bytes, ragdoll-meta.json says ${file.byteLength}`);
  const a = file.attributes;
  const expect = (key: keyof BakedFile['attributes'], type: BakedAttribute['type'], itemSize: number): BakedAttribute => {
    const at = a[key];
    if (at.type !== type || at.itemSize !== itemSize) throw new Error(`${file.file}: ${key} is ${at.type} x${at.itemSize}, expected ${type} x${itemSize}`);
    return at;
  };
  const pos = expect('position', 'Float32Array', 3);
  const nor = expect('normal', 'Int16Array', 3);
  const met = expect('aMeta', 'Uint16Array', 4);
  const ext = expect('aExtra', 'Uint8Array', 4);
  const idx = expect('index', 'Uint32Array', 1);
  const position = new Float32Array(buffer, pos.byteOffset, pos.count * 3);
  const meta = new Uint16Array(buffer, met.byteOffset, met.count * 4);
  const index = new Uint32Array(buffer, idx.byteOffset, idx.count);
  const part = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) part[i] = Math.round(THREE.DataUtils.fromHalfFloat(meta[i * 4]));
  const normal = new Int16Array(buffer, nor.byteOffset, nor.count * 3);
  const extra = new Uint8Array(buffer, ext.byteOffset, ext.count * 4);
  return { geometry: bakedGeometry(position, normal, extra), position, normal, extra, index, part, meta };
}

function bakedGeometry(position: Float32Array, normal: Int16Array, extra: Uint8Array): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
  geometry.setAttribute('aExtra', new THREE.BufferAttribute(extra, 4, true));
  return geometry;
}

/** aMeta is stored as half floats (part ids 0..5 are exact in them). Made last: Float16BufferAttribute copies its array. */
function attachMeta(mesh: BakedMesh): void {
  mesh.geometry.setAttribute('aMeta', new THREE.Float16BufferAttribute(mesh.meta, 4));
}

/**
 * The cut faces of the severed limbs. The bake closes every garment a cut passes through with
 * a fan (its middle vertex first), so one wound is several coincident fans: one across the
 * flesh, wider ones across the sleeve or trouser leg round it. The flesh fan (the narrowest at
 * that place) is kept and given a radius the shader can draw bone, marrow and muscle with:
 * aMeta.w = 1 at its middle, 0 at the skin. The cloth fans are dropped (so is any fan wider than
 * a limb: the skirt of a coat), which leaves the mouth of the sleeve open round the stump, as it
 * would be. Returns the number of wounds kept.
 */
function markWounds(mesh: BakedMesh): number {
  const { position, index, part, meta } = mesh;
  const fans = new Map<number, { rim: Set<number>; tris: number[] }>();
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t];
    const b = index[t + 1];
    const c = index[t + 2];
    if (part[a] !== 5 || part[b] !== 5 || part[c] !== 5) continue;
    let fan = fans.get(a);
    if (!fan) fans.set(a, (fan = { rim: new Set(), tris: [] }));
    fan.rim.add(b).add(c);
    fan.tris.push(t);
  }
  const list = [...fans].map(([centre, fan]) => {
    const x = position[centre * 3];
    const y = position[centre * 3 + 1];
    const z = position[centre * 3 + 2];
    let r = 0;
    for (const v of fan.rim) r += Math.hypot(position[v * 3] - x, position[v * 3 + 1] - y, position[v * 3 + 2] - z);
    return { centre, fan, x, y, z, r: r / Math.max(1, fan.rim.size) };
  });
  // a limb is never wider than this; a fan that is, is the skirt of a coat the cut went through
  const LIMB = 0.12;
  const one = THREE.DataUtils.toHalfFloat(1);
  const zero = THREE.DataUtils.toHalfFloat(0);
  let kept = 0;
  list.forEach((f, i) => {
    const flesh = f.r < LIMB && !list.some((g, j) => j !== i && Math.hypot(g.x - f.x, g.y - f.y, g.z - f.z) < 0.09 && (g.r < f.r - 1e-5 || (Math.abs(g.r - f.r) <= 1e-5 && j < i)));
    if (flesh) {
      kept++;
      meta[f.centre * 4 + 3] = one;
      for (const v of f.fan.rim) meta[v * 4 + 3] = zero;
      // not a flat lid: the middle of the wound stands a little proud of its rim (or lies a
      // little in, where the bake wound the fan the other way), and never dead centre
      const n = mesh.normal;
      const k = f.r * 0.22;
      const h = (i * 0.6180339887) % 1;
      position[f.centre * 3] += (n[f.centre * 3] / 32767) * k + (h - 0.5) * f.r * 0.3;
      position[f.centre * 3 + 1] += (n[f.centre * 3 + 1] / 32767) * k;
      position[f.centre * 3 + 2] += (n[f.centre * 3 + 2] / 32767) * k + (((h * 7) % 1) - 0.5) * f.r * 0.3;
    } else {
      // degenerate: three times the same vertex draws nothing
      for (const t of f.fan.tris) index[t + 1] = index[t + 2] = index[t];
    }
  });
  return kept;
}

// ---------------------------------------------------------------- the heap beyond the baked pile
/** One body of the pile (or one severed limb lying apart from its body): its triangles and its bounds. */
interface PileBody {
  /** Offsets into the index of its triangles. */
  tris: number[];
  min: Triple;
  max: Triple;
}

/**
 * The pile is one mesh. Its bodies are found again from it: every garment, head and hand is a
 * connected piece, and the pieces of one body share its seed (aExtra.x) and touch.
 */
function findBodies(pile: BakedMesh): PileBody[] {
  const { position, index, extra } = pile;
  const parent = new Uint32Array(position.length / 3);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let t = 0; t < index.length; t += 3) {
    if (index[t] === index[t + 1]) continue;
    const r = find(index[t]);
    parent[find(index[t + 1])] = r;
    parent[find(index[t + 2])] = r;
  }
  const pieces = new Map<number, PileBody & { seed: number }>();
  for (let t = 0; t < index.length; t += 3) {
    if (index[t] === index[t + 1]) continue;
    const r = find(index[t]);
    let piece = pieces.get(r);
    if (!piece) pieces.set(r, (piece = { seed: extra[index[t] * 4], tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }));
    piece.tris.push(t);
    for (let k = 0; k < 3; k++) {
      for (let d = 0; d < 3; d++) {
        const v = position[index[t + k] * 3 + d];
        if (v < piece.min[d]) piece.min[d] = v;
        if (v > piece.max[d]) piece.max[d] = v;
      }
    }
  }
  const bySeed = new Map<number, Array<PileBody & { seed: number }>>();
  for (const piece of pieces.values()) {
    const group = bySeed.get(piece.seed);
    if (group) group.push(piece);
    else bySeed.set(piece.seed, [piece]);
  }
  const touching = (a: PileBody, b: PileBody): boolean => [0, 1, 2].every((d) => a.min[d] - 0.12 < b.max[d] && b.min[d] - 0.12 < a.max[d]);
  const bodies: PileBody[] = [];
  for (const group of bySeed.values()) {
    const left = new Set(group);
    while (left.size) {
      const first = left.values().next().value!;
      left.delete(first);
      const body: PileBody = { tris: [...first.tris], min: [...first.min], max: [...first.max] };
      for (let grew = true; grew; ) {
        grew = false;
        for (const piece of left) {
          if (!touching(body, piece)) continue;
          left.delete(piece);
          grew = true;
          for (const t of piece.tris) body.tris.push(t);
          for (let d = 0; d < 3; d++) {
            body.min[d] = Math.min(body.min[d], piece.min[d]);
            body.max[d] = Math.max(body.max[d], piece.max[d]);
          }
        }
      }
      bodies.push(body);
    }
  }
  return bodies;
}

/** The floor the ragdolls were dropped on (the bake's `ground`). */
const pileFloor = (x: number, z: number): number => Math.max(0, moundBaseHeight(x, z) - PILE_FLOOR_DROP);

/**
 * Bodies of the pile laid out again somewhere else: each turned about its own middle by `yaw`,
 * moved to (x, z), and let down vertex by vertex onto the floor there, the way it lay on the
 * floor where it was baked. A copy takes a seed of its own, so it bleeds differently.
 */
function transplant(pile: BakedMesh, spots: Array<{ body: PileBody; x: number; z: number; yaw: number }>): BakedMesh {
  let verts = 0;
  let tris = 0;
  const remaps = spots.map(({ body }) => {
    const remap = new Map<number, number>();
    for (const t of body.tris) for (let k = 0; k < 3; k++) if (!remap.has(pile.index[t + k])) remap.set(pile.index[t + k], remap.size);
    verts += remap.size;
    tris += body.tris.length;
    return remap;
  });
  const position = new Float32Array(verts * 3);
  const normal = new Int16Array(verts * 3);
  const extra = new Uint8Array(verts * 4);
  const meta = new Uint16Array(verts * 4);
  const index = new Uint32Array(tris * 3);
  let v0 = 0;
  let i0 = 0;
  spots.forEach(({ body, x, z, yaw }, n) => {
    const cx = (body.min[0] + body.max[0]) / 2;
    const cz = (body.min[2] + body.max[2]) / 2;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const [from, to] of remaps[n]) {
      const px = pile.position[from * 3] - cx;
      const pz = pile.position[from * 3 + 2] - cz;
      const o = (v0 + to) * 3;
      const nx = x + px * c + pz * s;
      const nz = z - px * s + pz * c;
      position[o] = nx;
      position[o + 1] = pile.position[from * 3 + 1] - pileFloor(px + cx, pz + cz) + pileFloor(nx, nz);
      position[o + 2] = nz;
      normal[o] = Math.round(pile.normal[from * 3] * c + pile.normal[from * 3 + 2] * s);
      normal[o + 1] = pile.normal[from * 3 + 1];
      normal[o + 2] = Math.round(-pile.normal[from * 3] * s + pile.normal[from * 3 + 2] * c);
      const e = (v0 + to) * 4;
      extra[e] = (pile.extra[from * 4] + 37 + n * 59) & 255;
      extra[e + 1] = pile.extra[from * 4 + 1];
      extra[e + 2] = pile.extra[from * 4 + 2];
      extra[e + 3] = pile.extra[from * 4 + 3];
      meta.set(pile.meta.subarray(from * 4, from * 4 + 4), e);
    }
    for (const t of body.tris) for (let k = 0; k < 3; k++) index[i0++] = v0 + remaps[n].get(pile.index[t + k])!;
    v0 += remaps[n].size;
  });
  return { geometry: bakedGeometry(position, normal, extra), position, normal, extra, index, part: new Uint8Array(0), meta };
}

// ---------------------------------------------------------------- the pile seen from above, on the CPU
/**
 * Top and underside of the ragdolls on a 10 cm grid, and how much of the ground round each
 * cell they cover. The bed is shaped from it, and the pools and the torn strips are placed with it.
 */
class Canopy {
  static readonly CELL = 0.1;
  readonly x0: number;
  readonly z0: number;
  readonly w: number;
  readonly h: number;
  readonly top: Float32Array;
  readonly bottom: Float32Array;
  private cover: Float32Array;

  constructor(x0: number, z0: number, x1: number, z1: number) {
    this.x0 = x0;
    this.z0 = z0;
    this.w = Math.ceil((x1 - x0) / Canopy.CELL);
    this.h = Math.ceil((z1 - z0) / Canopy.CELL);
    this.top = new Float32Array(this.w * this.h).fill(-Infinity);
    this.bottom = new Float32Array(this.w * this.h).fill(Infinity);
    this.cover = new Float32Array(this.w * this.h);
  }

  private cell(x: number, z: number): number {
    const i = Math.floor((x - this.x0) / Canopy.CELL);
    const j = Math.floor((z - this.z0) / Canopy.CELL);
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }

  /** Stamp a mesh in: every triangle, sampled finer than the grid. */
  add(position: Float32Array, index: Uint32Array): void {
    const step = Canopy.CELL * 0.5;
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t] * 3;
      const b = index[t + 1] * 3;
      const c = index[t + 2] * 3;
      if (a === b) continue;
      const ax = position[a];
      const ay = position[a + 1];
      const az = position[a + 2];
      const bx = position[b] - ax;
      const by = position[b + 1] - ay;
      const bz = position[b + 2] - az;
      const cx = position[c] - ax;
      const cy = position[c + 1] - ay;
      const cz = position[c + 2] - az;
      const n = Math.max(1, Math.ceil(Math.max(Math.hypot(bx, bz), Math.hypot(cx, cz), Math.hypot(cx - bx, cz - bz)) / step));
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= n - i; j++) {
          const u = i / n;
          const v = j / n;
          const k = this.cell(ax + bx * u + cx * v, az + bz * u + cz * v);
          if (k < 0) continue;
          const y = ay + by * u + cy * v;
          if (y > this.top[k]) this.top[k] = y;
          if (y < this.bottom[k]) this.bottom[k] = y;
        }
      }
    }
  }

  /** After an `add`: how much of the ground within about a metre of each cell is covered, 0..1. */
  finish(): void {
    const r = Math.round(0.6 / Canopy.CELL);
    let src = Float32Array.from(this.top, (y) => (y > -Infinity ? 1 : 0));
    let dst = new Float32Array(src.length);
    // a box blur, twice along each axis
    for (let pass = 0; pass < 4; pass++) {
      const alongX = pass % 2 === 0;
      const n = alongX ? this.w : this.h;
      const lines = alongX ? this.h : this.w;
      const stride = alongX ? 1 : this.w;
      for (let l = 0; l < lines; l++) {
        const base = alongX ? l * this.w : l;
        let sum = 0;
        for (let i = -r; i <= r; i++) sum += i >= 0 && i < n ? src[base + i * stride] : 0;
        for (let i = 0; i < n; i++) {
          dst[base + i * stride] = sum / (2 * r + 1);
          const out = i - r;
          const inn = i + r + 1;
          sum += (inn < n ? src[base + inn * stride] : 0) - (out >= 0 ? src[base + out * stride] : 0);
        }
      }
      [src, dst] = [dst, src];
    }
    this.cover = src;
  }

  /** Top of the ragdolls over a point; -Infinity where none lies. */
  topAt(x: number, z: number): number {
    const k = this.cell(x, z);
    return k < 0 ? -Infinity : this.top[k];
  }

  /** Share of the ground round a point that has a ragdoll on it, 0..1. */
  coverAt(x: number, z: number): number {
    const fx = (x - this.x0) / Canopy.CELL - 0.5;
    const fz = (z - this.z0) / Canopy.CELL - 0.5;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const at = (ii: number, jj: number): number => (ii < 0 || jj < 0 || ii >= this.w || jj >= this.h ? 0 : this.cover[jj * this.w + ii]);
    const u = fx - i;
    const v = fz - j;
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  }

  /** The lowest underside of anything within `reach` of a point; Infinity where nothing lies. */
  undersideWithin(x: number, z: number, reach: number): number {
    const i0 = Math.max(0, Math.floor((x - reach - this.x0) / Canopy.CELL));
    const i1 = Math.min(this.w - 1, Math.floor((x + reach - this.x0) / Canopy.CELL));
    const j0 = Math.max(0, Math.floor((z - reach - this.z0) / Canopy.CELL));
    const j1 = Math.min(this.h - 1, Math.floor((z + reach - this.z0) / Canopy.CELL));
    let low = Infinity;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const b = this.bottom[j * this.w + i];
        if (b < low) low = b;
      }
    }
    return low;
  }
}

/** Objects on this layer are drawn into the heap's height maps. */
const PILE_LAYER = 2;
/** Objects on this layer are drawn into the hero pool's mirror. */
const MIRROR_LAYER = 3;

/** The coarse height map: the whole pile and a margin of bed round it. Beyond it there is only bed, and no map ink. */
const FIELD_RECT = { x0: -11.3, z0: -13.8, size: 24, texels: 2048 } as const;
/** The fine one: the hero's few square metres, 2 mm to the texel. */
const HERO_RECT = { x0: HERO.hand[0] - 2.1, z0: HERO.hand[2] - 2.75, size: 4.2, texels: 2048 } as const;
/** What lies this far inside the fine map is drawn with it (and stands in the pool's mirror). */
const HERO_MARGIN = 0.25;
const inHeroRect = (x: number, z: number): boolean =>
  x > HERO_RECT.x0 + HERO_MARGIN && x < HERO_RECT.x0 + HERO_RECT.size - HERO_MARGIN && z > HERO_RECT.z0 + HERO_MARGIN && z < HERO_RECT.z0 + HERO_RECT.size - HERO_MARGIN;
/**
 * Where the heap is filled out with far bodies of the pile laid out again: the ground the
 * lenses can see past the bake (the flanks, the far side of the ridge), and the places the
 * columns stood. `count` of them at most, no two nearer than `spacing`.
 */
const FILL = { x0: -15.5, z0: -19.5, x1: 15.5, z1: 6.5, count: 120, spacing: 1.3 } as const;
/** Bodies this near the foot of the shaft are in its shadow map. */
const CAST_RADIUS = 4.6;
const nearShaft = (x: number, z: number): boolean => Math.hypot(x - BEAM.foot[0], z - BEAM.foot[2]) < CAST_RADIUS;

/** Load a Blender-sculpted clan mask GLB and unpack glTF COLOR_0 (part/3, ao, blood, fold) into aMeta. */
async function loadClanMaskGlb(loader: GLTFLoader, file: string): Promise<THREE.BufferGeometry> {
  const gltf = await loader.loadAsync(CORPSE_DIR + file);
  let src: THREE.BufferGeometry | null = null;
  gltf.scene.traverse((obj) => {
    if (!src && (obj as THREE.Mesh).isMesh) src = (obj as THREE.Mesh).geometry;
  });
  if (!src) throw new Error(`${CORPSE_DIR}${file}: no mesh found`);
  const g = (src as THREE.BufferGeometry).clone();
  const pos = g.getAttribute('position');
  const col = g.getAttribute('color');
  const meta = new Float32Array(pos.count * 4);
  if (col) {
    for (let i = 0; i < pos.count; i++) {
      meta[i * 4] = Math.round(col.getX(i) * 3);
      meta[i * 4 + 1] = col.getY(i);
      meta[i * 4 + 2] = col.getZ(i);
      meta[i * 4 + 3] = col.itemSize >= 4 ? col.getW(i) : 0.35;
    }
    g.deleteAttribute('color');
  }
  g.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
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

// ---------------------------------------------------------------- the height maps
const PILE_BLUR_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSrc;
uniform vec2 uStep;     // one tap of the wide blur (the canopy), along this pass's axis
uniform vec2 uFine;     // one texel along this pass's axis
uniform float uFirst;   // 1: blur red (the raw top) into green and blue; 0: blur those again
void main() {
  float wide = 0.0, wsum = 0.0, fine = 0.0, fsum = 0.0;
  for (int i = -5; i <= 5; i++) {
    float fi = float(i);
    float w = exp(-fi * fi / 9.0);
    vec4 s = texture(uSrc, vUv + uStep * fi);
    wide += (uFirst > 0.5 ? s.r : s.g) * w;
    wsum += w;
  }
  // the top again, softened by a texel and a half: a silhouette in it is a ramp, not a staircase
  for (int i = -3; i <= 3; i++) {
    float fi = float(i);
    float w = exp(-fi * fi / 3.4);
    vec4 s = texture(uSrc, vUv + uFine * fi);
    fine += (uFirst > 0.5 ? s.r : s.b) * w;
    fsum += w;
  }
  fragColor = vec4(texture(uSrc, vUv).r, wide / wsum, fine / fsum, 1.0);
}
`;

interface PileMap {
  uniform: THREE.IUniform<THREE.Texture | null>;
  rect: THREE.Vector4;
  bake(renderer: THREE.WebGLRenderer, scene: THREE.Scene, swap: () => () => void): void;
}

function createPileMap(rect: { x0: number; z0: number; size: number; texels: number }, tap: number): PileMap {
  const opts = {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    generateMipmaps: false,
  } as const;
  const out = new THREE.WebGLRenderTarget(rect.texels, rect.texels, { ...opts, depthBuffer: false });
  const uniform: THREE.IUniform<THREE.Texture | null> = { value: out.texture };
  // straight down, +x to the right, +z up the image, so uv = (xz - corner) / size
  const cam = new THREE.OrthographicCamera(rect.x0, rect.x0 + rect.size, -(rect.z0 + rect.size), -rect.z0, 0.1, 60);
  cam.position.set(0, 30, 0);
  cam.up.set(0, 0, -1);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  cam.layers.set(PILE_LAYER);
  const blurU = {
    uSrc: { value: null as THREE.Texture | null },
    uStep: { value: new THREE.Vector2() },
    uFine: { value: new THREE.Vector2() },
    uFirst: { value: 1 },
  };
  const blur = passMaterial(PILE_BLUR_FRAG, blurU);
  const fs = new Fullscreen();
  return {
    uniform,
    rect: new THREE.Vector4(rect.x0, rect.z0, 1 / rect.size, 1 / rect.size),
    bake(renderer, scene, swap) {
      // multisampled: along a silhouette a texel holds the mean of what is in it
      const raw = new THREE.WebGLRenderTarget(rect.texels, rect.texels, { ...opts, depthBuffer: true, samples: 4 });
      const tmp = new THREE.WebGLRenderTarget(rect.texels, rect.texels, { ...opts, depthBuffer: false });
      const prev = renderer.getRenderTarget();
      const clear = renderer.getClearColor(new THREE.Color());
      const alpha = renderer.getClearAlpha();
      const restore = swap();
      renderer.setRenderTarget(raw);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(scene, cam);
      restore();
      blurU.uSrc.value = raw.texture;
      blurU.uStep.value.set(tap / rect.texels, 0);
      blurU.uFine.value.set(1 / rect.texels, 0);
      blurU.uFirst.value = 1;
      fs.render(renderer, blur, tmp);
      blurU.uSrc.value = tmp.texture;
      blurU.uStep.value.set(0, tap / rect.texels);
      blurU.uFine.value.set(0, 1 / rect.texels);
      blurU.uFirst.value = 0;
      fs.render(renderer, blur, out);
      blurU.uSrc.value = null;
      renderer.setClearColor(clear, alpha);
      renderer.setRenderTarget(prev);
      raw.dispose();
      tmp.dispose();
    },
  };
}

// ---------------------------------------------------------------- building
type Item = { matrix: THREE.Matrix4; inst: [number, number, number, number]; tone: [number, number, number, number] };

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, items: Item[], name: string): THREE.InstancedMesh {
  // every InstancedMesh owns its instanced attributes, so share only the vertex data
  const g = new THREE.BufferGeometry();
  g.setIndex(geometry.getIndex());
  for (const key of Object.keys(geometry.attributes)) g.setAttribute(key, geometry.getAttribute(key));
  g.boundingBox = geometry.boundingBox;
  g.boundingSphere = geometry.boundingSphere;
  const mesh = new THREE.InstancedMesh(g, material, items.length);
  const inst = new Float32Array(items.length * 4);
  const tone = new Float32Array(items.length * 4);
  items.forEach((it, i) => {
    mesh.setMatrixAt(i, it.matrix);
    inst.set(it.inst, i * 4);
    tone.set(it.tone, i * 4);
  });
  g.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 4));
  g.setAttribute('aTone', new THREE.InstancedBufferAttribute(tone, 4));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = name;
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  return mesh;
}

const tris = (g: THREE.BufferGeometry): number => (g.getIndex()?.count ?? g.getAttribute('position').count) / 3;

/** A mesh over some of another geometry's triangles: the same vertex buffers, its own index. */
function subMesh(source: THREE.BufferGeometry, index: Uint32Array, material: THREE.Material, name: string): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  for (const key of Object.keys(source.attributes)) g.setAttribute(key, source.getAttribute(key));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  mesh.renderOrder = 2;
  // world-space geometry spread over the whole clearing: something of it is always in view
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * The two masks of the look-down ("IT... WASN'T FLOWERS."), placed for that lens.
 *
 * The Black Dober stands where it fell, on its neck in the shallows a hand's width to camera
 * right of the fingers: facing Kaneki and turned a little to the hand, tipped back, so from
 * his eye it is the right way up with both ears clear of the blood, and the pool in front of
 * it holds its whole face upside down.
 *
 * The Devil Ape lies on its back in the blood nearer him, to camera left, crown away, its
 * fangs toward him and up out of the blood.
 */
function heroMaskMatrix(clan: ClanMaskId, anchor: RagdollMeta['heroAnchor'], scale: number): THREE.Matrix4 {
  const pool = HERO.pool[1];
  if (clan === 'dober') {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.14, -0.34, 0.08, 'YXZ'));
    // chin sits at y = -0.138 in mask-dober.glb: rest the jaw just into the blood shallows
    const p = new THREE.Vector3(anchor.mask[0] + 0.04, pool + 0.138 * scale - 0.022, anchor.mask[2] + 0.06);
    return new THREE.Matrix4().compose(p, q, new THREE.Vector3(scale, scale, scale));
  }
  // Devil Ape lying on its back in the blood to camera left, snarling fangs & furrowed brow up
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.18, 0.42, -0.06, 'YXZ'));
  const p = new THREE.Vector3(anchor.palm[0] - 0.31, pool + 0.045, anchor.palm[2] + 0.25);
  return new THREE.Matrix4().compose(p, q, new THREE.Vector3(scale, scale, scale));
}

export function createCorpseFieldV2(u: V2Uniforms, rig: LightRig): CorpseFieldV2 {
  const group = new THREE.Group();
  group.name = 'corpses';

  const fieldMap = createPileMap(FIELD_RECT, 2.4);
  const heroMap = createPileMap(HERO_RECT, 5.0);
  u.uPileMap.value = fieldMap.uniform.value;
  u.uPileRect.value.copy(fieldMap.rect);
  const fieldPile = { map: fieldMap.uniform, rect: fieldMap.rect, soft: 0.12 };
  const heroPile = { map: heroMap.uniform, rect: heroMap.rect, soft: 0.045 };

  const heightFlat = createCorpseHeightMaterialV2(u);
  const heightInst = createCorpseHeightMaterialV2(u, { instanced: true });
  const shadowFlat = createCorpseShadowMaterialV2(u);
  const shadowInst = createCorpseShadowMaterialV2(u, { instanced: true });

  const baked: Array<{ mesh: THREE.Mesh; height: THREE.Material; lit: THREE.Material | THREE.Material[] }> = [];
  /** The far bodies that lie where the columns stand: drawn only once the void has erased the steel. */
  let steelFill: THREE.Mesh | null = null;
  let steelGone = false;
  /** Depth pre-passes of the bodies (see createCorpseDepthMaterialV2): drawn only when reality is complete. */
  const prepass: Array<{ pre: THREE.Mesh; of: THREE.Mesh }> = [];
  let whole = false;
  const depthMat = createCorpseDepthMaterialV2(u, { side: THREE.DoubleSide });
  /** A body mesh: in the height maps, and laid into the depth buffer ahead of its lit pass. */
  const registerBodies = (mesh: THREE.Mesh): void => {
    register(mesh, heightFlat);
    const pre = new THREE.Mesh(mesh.geometry, depthMat);
    pre.name = `${mesh.name}-depth`;
    pre.renderOrder = 1;
    pre.frustumCulled = false;
    pre.visible = whole && mesh.visible;
    prepass.push({ pre, of: mesh });
    group.add(pre);
  };
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const poolSphere = new THREE.Sphere(new THREE.Vector3(HERO.pool[0], HERO.pool[1], HERO.pool[2]), 1.6);
  const register = (mesh: THREE.Mesh, heightMat: THREE.Material, count = 1): void => {
    mesh.layers.enable(PILE_LAYER);
    baked.push({ mesh, height: heightMat, lit: mesh.material });
    field.triangles += tris(mesh.geometry) * count;
    group.add(mesh);
  };

  // ---- the hero pool's mirror: full size and multisampled, so what stands in it is sharp
  const mirrorTarget = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    generateMipmaps: false,
    samples: 4,
  });
  const mirrorCam = new THREE.PerspectiveCamera();
  mirrorCam.matrixAutoUpdate = false;
  mirrorCam.matrixWorldAutoUpdate = false;
  mirrorCam.layers.set(MIRROR_LAYER);
  const poolY = HERO.pool[1];
  // reflection in the plane y = poolY
  const reflect = new THREE.Matrix4().set(1, 0, 0, 0, 0, -1, 0, 2 * poolY, 0, 0, 1, 0, 0, 0, 0, 1);
  const clearColor = new THREE.Color();
  const poolCentre = new THREE.Vector3(HERO.pool[0], HERO.pool[1], HERO.pool[2]);

  const build = (
    meta: RagdollMeta,
    pileBuffer: ArrayBuffer,
    handBuffer: ArrayBuffer,
    maskGeo: Record<ClanMaskId, THREE.BufferGeometry>,
  ): void => {
    const pile = readBaked(pileBuffer, meta.files.pile);
    const hand = readBaked(handBuffer, meta.files.hand);
    const wounds = markWounds(pile);
    attachMeta(pile);
    attachMeta(hand);
    if (Math.abs(meta.arimaY - ARIMA.y) > 0.002) {
      console.warn(`[corpses v2] the heap under Arima is at ${meta.arimaY.toFixed(4)} m but he stands at ${ARIMA.y.toFixed(4)} m: set ARIMA_CREST_Y in corpseMoundMath.ts to the bake's arimaY`);
    }

    const canopy = new Canopy(FILL.x0 - 2, FILL.z0 - 2, FILL.x1 + 2, FILL.z1 + 4);
    canopy.add(pile.position, pile.index);
    canopy.add(hand.position, hand.index);
    canopy.finish();

    // ---- the rest of the heap: far bodies of the pile, laid out again wherever the heap is bare
    const rng = mulberry32(0xc0ffee138);
    const clearOfKaneki = (x: number, z: number, r = 1.35): boolean => Math.hypot((x - POV_EYE[0]) * 0.9, z - (POV_EYE[2] - 0.35)) > r;
    const clearOfArima = (x: number, z: number, r: number): boolean => Math.hypot(x - ARIMA.x, z - ARIMA.z) > r;
    // whole bodies that the bake simplified for distance, and that lie flat on the floor
    const sources = findBodies(pile).filter((b) => {
      const cx = (b.min[0] + b.max[0]) / 2;
      const cz = (b.min[2] + b.max[2]) / 2;
      const rest = b.min[1] - pileFloor(cx, cz);
      return (
        Math.hypot(cx - POV_EYE[0], cz - POV_EYE[2]) > 9 &&
        Math.hypot(b.max[0] - b.min[0], b.max[2] - b.min[2]) > 0.9 &&
        b.tris.length > 800 &&
        b.tris.length < 5200 &&
        b.max[1] - b.min[1] < 0.6 &&
        Math.abs(rest) < 0.14
      );
    });
    const spots: Array<{ body: PileBody; x: number; z: number; yaw: number; steel: boolean }> = [];
    for (let tries = 0; sources.length > 0 && spots.length < FILL.count && tries < 30000; tries++) {
      const x = FILL.x0 + rng() * (FILL.x1 - FILL.x0);
      const z = FILL.z0 + rng() * (FILL.z1 - FILL.z0);
      if (moundBaseHeight(x, z) < 0.07 || canopy.coverAt(x, z) > 0.1) continue;
      if (!clearOfKaneki(x, z, 2.6) || !clearOfArima(x, z, 1.5) || Math.hypot(x - HERO.pool[0], z - HERO.pool[2]) < 2.8) continue;
      if (spots.some((o) => Math.hypot(o.x - x, o.z - z) < FILL.spacing)) continue;
      // within a body's length of where a column stands: only there once the void has taken the steel
      spots.push({ body: sources[spots.length % sources.length], x, z, yaw: rng() * Math.PI * 2, steel: !isOutsideSteel(x, z, 1.05) });
    }
    const far = transplant(pile, spots.filter((o) => !o.steel));
    const farSteel = transplant(pile, spots.filter((o) => o.steel));
    attachMeta(far);
    attachMeta(farSteel);
    canopy.add(far.position, far.index);
    canopy.add(farSteel.position, farSteel.index);
    canopy.finish();
    const sink = (x: number, z: number): number => smooth(0.06, 0.3, canopy.coverAt(x, z));
    /** The bed as it is drawn at a point (between its vertices, near enough). */
    const bedAt = (x: number, z: number): number => Math.min(corpseBedAt(x, z, sink(x, z)).y, canopy.undersideWithin(x, z, 0.2) - 0.02);
    /** The top of the heap at a point: a ragdoll, or the bed between them. */
    const surfaceAt = (x: number, z: number): number => Math.max(canopy.topAt(x, z), bedAt(x, z));

    // ---- the bed, under everything
    const bed = new THREE.Mesh(
      createCorpseBedGeometryV2({ sink, ceiling: (x, z, reach) => canopy.undersideWithin(x, z, reach) - 0.02 }),
      createCorpseMaterialV2(u, { kind: 'bed', pile: fieldPile }),
    );
    bed.name = 'corpse-bed';
    // after the bodies: most of it is under one, and what is hidden is never shaded
    bed.renderOrder = 2.5;
    bed.frustumCulled = false;
    register(bed, heightFlat);

    // ---- the dead: by which height map covers them, and whether the shaft can reach them
    const parts: Record<'hero' | 'cast' | 'field', number[]> = { hero: [], cast: [], field: [] };
    const { position, index } = pile;
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t];
      const b = index[t + 1];
      const c = index[t + 2];
      if (a === b) continue;
      const x = (position[a * 3] + position[b * 3] + position[c * 3]) / 3;
      const z = (position[a * 3 + 2] + position[b * 3 + 2] + position[c * 3 + 2]) / 3;
      parts[inHeroRect(x, z) ? 'hero' : nearShaft(x, z) ? 'cast' : 'field'].push(a, b, c);
    }
    // Both faces: clothes are open shells, and what shows through a cuff, a hem or the mouth of
    // a cut sleeve is the inside of the cloth (the shader inks it).
    const pileMat = createCorpseMaterialV2(u, { kind: 'pile', extra: true, pile: fieldPile, side: THREE.DoubleSide });
    const heroPileMat = createCorpseMaterialV2(u, { kind: 'pile', extra: true, pile: heroPile, side: THREE.DoubleSide });
    for (const key of ['hero', 'cast', 'field'] as const) {
      if (!parts[key].length) continue;
      const mesh = subMesh(pile.geometry, Uint32Array.from(parts[key]), key === 'hero' ? heroPileMat : pileMat, `corpse-pile-${key}`);
      registerBodies(mesh);
      if (key === 'cast') rig.addCaster(mesh, shadowFlat);
      if (key === 'hero') mesh.layers.enable(MIRROR_LAYER);
    }
    if (far.index.length) registerBodies(subMesh(far.geometry, far.index, pileMat, 'corpse-pile-far'));
    if (farSteel.index.length) {
      steelFill = subMesh(farSteel.geometry, farSteel.index, pileMat, 'corpse-pile-far-steel');
      steelFill.visible = steelGone;
      registerBodies(steelFill);
    }

    // ---- the hero hand, and its last sway
    const wrist = new THREE.Vector3(...meta.heroAnchor.wrist);
    const along = new THREE.Vector3(...meta.heroAnchor.fingers[2]).sub(wrist);
    const reach = along.length();
    along.normalize();
    // the lily's last wind step: 4 cm at the fingertips, back up the gust and a little up
    const step = new THREE.Vector3(-GUST_DIR[0] * 0.038, 0.014, -GUST_DIR[1] * 0.038);
    step.addScaledVector(along, -step.dot(along));
    const sway: CorpseHandSway = { wrist, along, axis: along.clone().cross(step).normalize(), angle: step.length() / reach };
    const handMesh = subMesh(
      hand.geometry,
      hand.index,
      createCorpseMaterialV2(u, { kind: 'pile', extra: true, pile: heroPile, side: THREE.DoubleSide, hero: sway }),
      'corpse-hero-hand',
    );
    handMesh.layers.enable(MIRROR_LAYER);
    register(handMesh, heightFlat);

    // ---- the Blender-sculpted clan masks (built directly at the bake's face anchor!)
    const maskMat = createCorpseMaterialV2(u, { kind: 'mask', instanced: true, pile: fieldPile, side: THREE.DoubleSide });
    const heroMaskMat = createCorpseMaterialV2(u, { kind: 'mask', instanced: true, pile: heroPile, side: THREE.DoubleSide });
    const buckets = new Map<string, { clan: ClanMaskId; where: 'hero' | 'cast' | 'field'; items: Item[] }>();
    const mrng = mulberry32(0x0d0be2);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    // The bake's first mask is the Black Dober beside the hero hand. The first loose Devil Ape
    // joins it there. Both are placed here, for the look-down lens.
    const heroApe = meta.masks.findIndex((m, i) => i > 0 && !m.worn && m.clan === 'ape');
    meta.masks.forEach((m, i) => {
      let matrix: THREE.Matrix4;
      if (i === 0 || i === heroApe) {
        matrix = heroMaskMatrix(m.clan, meta.heroAnchor, m.scale);
      } else {
        q.set(...m.quat);
        p.set(...m.pos);
        matrix = new THREE.Matrix4().compose(p, q, s.setScalar(m.scale));
      }
      p.setFromMatrixPosition(matrix);
      const where = inHeroRect(p.x, p.z) ? 'hero' : nearShaft(p.x, p.z) ? 'cast' : 'field';
      const key = `${m.clan}:${where}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { clan: m.clan, where, items: [] }));
      b.items.push({ matrix, inst: [mrng(), 0, i === 0 || i === heroApe ? 0.35 : 0.15 + mrng() * 0.6, 0], tone: [0, 0, 0, m.clan === 'ape' ? 1 : 0] });
    });
    for (const [key, b] of buckets) {
      const mesh = instanced(maskGeo[b.clan], b.where === 'hero' ? heroMaskMat : maskMat, b.items, `corpse-mask-${key}`);
      register(mesh, heightInst, b.items.length);
      if (b.where === 'cast') rig.addCaster(mesh, shadowInst);
      if (b.where === 'hero') mesh.layers.enable(MIRROR_LAYER);
    }

    // ---- pools: the hero's, then the low places of the heap
    const pools: Array<{ x: number; y: number; z: number; r: number; seed: number; hero: boolean }> = [
      { x: HERO.pool[0], y: HERO.pool[1], z: HERO.pool[2], r: 1.45, seed: 0.318, hero: true },
    ];
    {
      const [minX, , minZ] = meta.stats.bounds.min;
      const [maxX, , maxZ] = meta.stats.bounds.max;
      const cands: Array<{ x: number; z: number; y: number; score: number }> = [];
      for (let i = 0; i < 5200; i++) {
        const x = minX + rng() * (maxX - minX);
        const z = minZ + rng() * (maxZ - minZ);
        if (canopy.coverAt(x, z) < 0.2 || !isOutsideSteel(x, z, 0.5) || !clearOfKaneki(x, z) || !clearOfArima(x, z, 0.9)) continue;
        if (Math.hypot(x - HERO.pool[0], z - HERO.pool[2]) < 2.2) continue;
        const here = surfaceAt(x, z);
        let ring = 0;
        let lowest = here;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          ring += surfaceAt(x + Math.cos(a) * 0.42, z + Math.sin(a) * 0.42) / 8;
          lowest = Math.min(lowest, surfaceAt(x + Math.cos(a) * 0.16, z + Math.sin(a) * 0.16));
        }
        cands.push({ x, z, y: lowest + 0.035, score: ring - here });
      }
      cands.sort((a, b) => b.score - a.score);
      for (const c of cands) {
        if (pools.length >= 44 || c.score < 0.05) break;
        if (pools.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 1.5)) continue;
        pools.push({ x: c.x, y: c.y, z: c.z, r: 0.5 + rng() * 0.5, seed: rng(), hero: false });
      }
    }
    const disc = new THREE.BufferGeometry();
    disc.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]), 3));
    disc.setIndex([0, 2, 1, 0, 3, 2]);
    const poolItem = (o: (typeof pools)[number]): Item => ({
      matrix: new THREE.Matrix4().compose(new THREE.Vector3(o.x, o.y, o.z), new THREE.Quaternion(), new THREE.Vector3(o.r, 1, o.r)),
      inst: [o.seed, 0, 0, 0],
      tone: [0, 0, 0, 0],
    });
    // the hero's pool lies in a basin made for it, so it may be as deep as the basin is
    const heroPool = instanced(disc, createBloodPoolMaterialV2(u, { pile: heroPile, mirror: mirrorTarget.texture, maxDepth: 0.4, fill: true }), pools.filter((o) => o.hero).map(poolItem), 'corpse-pool-hero');
    const fieldPools = instanced(disc, createBloodPoolMaterialV2(u, { pile: fieldPile }), pools.filter((o) => !o.hero).map(poolItem), 'corpse-pools');
    for (const m of [heroPool, fieldPools]) {
      m.renderOrder = 3;
      group.add(m);
      field.triangles += 2 * m.count;
    }

    // ---- what still moves: torn cloth and locks of hair, rooted on the bodies themselves
    const strips: Item[] = [];
    const count = pile.position.length / 3;
    for (let tries = 0; strips.length < 250 && tries < 40000; tries++) {
      const v = Math.floor(rng() * count);
      const kind = pile.part[v];
      if (kind !== 0 && kind !== 1 && kind !== 4) continue;
      const x = pile.position[v * 3];
      const y = pile.position[v * 3 + 1];
      const z = pile.position[v * 3 + 2];
      // on top of the heap, where the draft reaches
      if (canopy.topAt(x, z) - y > 0.03) continue;
      if (!clearOfArima(x, z, 0.7) || Math.hypot(x - HERO.hand[0], z - HERO.hand[2]) < 0.75) continue;
      // tufts and frayed ends, a hand long: anything longer stands on the horizon like a horn
      const len = 0.07 + rng() * rng() * 0.2;
      const lean = new THREE.Vector3((rng() - 0.5) * 1.1, 1, (rng() - 0.5) * 1.1).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), lean).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng() * 6.28));
      strips.push({
        matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.015, z), q, new THREE.Vector3(1, len, 1)),
        inst: [rng(), rng(), 0.012 + rng() * 0.03, kind === 4 ? rng() * 0.3 : rng()],
        tone: [0, 0, 0, 0],
      });
    }
    const stripGeo = createClothStripGeometryV2();
    const stripMesh = instanced(stripGeo, createClothStripMaterialV2(u), strips, 'corpse-strips');
    stripMesh.renderOrder = 3;
    group.add(stripMesh);
    field.triangles += tris(stripGeo) * stripMesh.count;

    field.bodies = meta.stats.bodies;
    field.farBodies = spots.length;
    field.severedLimbs = meta.stats.severedLimbs;
    field.masks = meta.masks.length;
    field.pools = pools.length;
    field.strips = strips.length;

    if (new URLSearchParams(window.location.search).has('debug')) {
      const worn = meta.masks.filter((m) => m.worn).length;
      console.info(
        `[corpses v2] ${field.bodies} ragdolls + ${field.severedLimbs} severed limbs (${wounds} open wounds), ` +
          `pile ${parts.hero.length / 3} hero / ${parts.cast.length / 3} shaft / ${parts.field.length / 3} field triangles, hand ${hand.index.length / 3}, ` +
          `${spots.length} far bodies from ${sources.length} of the pile's (${far.index.length / 3} + ${farSteel.index.length / 3} where the steel stood), ` +
          `${worn} worn + ${meta.masks.length - worn} loose masks, ${pools.length} pools, ${strips.length} strips, ${(field.triangles / 1e6).toFixed(3)}M triangles`,
      );
    }
  };

  const gltfLoader = new GLTFLoader();
  const ready = fetchOk('ragdoll-meta.json')
    .then((res) => res.json() as Promise<RagdollMeta>)
    .then(async (meta) => {
      const [pileBuffer, handBuffer, doberGeo, apeGeo] = await Promise.all([
        fetchOk(meta.files.pile.file).then((res) => res.arrayBuffer()),
        fetchOk(meta.files.hand.file).then((res) => res.arrayBuffer()),
        loadClanMaskGlb(gltfLoader, 'mask-dober.glb'),
        loadClanMaskGlb(gltfLoader, 'mask-ape.glb'),
      ]);
      build(meta, pileBuffer, handBuffer, { dober: doberGeo, ape: apeGeo });
    });

  const field: CorpseFieldV2 = {
    group,
    ready,
    bodies: 0,
    farBodies: 0,
    severedLimbs: 0,
    masks: 0,
    strips: 0,
    pools: 0,
    triangles: 0,
    bake(renderer, scene) {
      // everything the heap is made of is in the map, whatever state the page happens to be in
      const swap = (): (() => void) => {
        const wasVisible = group.visible;
        group.visible = true;
        if (steelFill) steelFill.visible = true;
        for (const b of baked) {
          b.lit = b.mesh.material;
          b.mesh.material = b.height;
        }
        return () => {
          for (const b of baked) b.mesh.material = b.lit;
          if (steelFill) steelFill.visible = steelGone;
          group.visible = wasVisible;
        };
      };
      // the hand is baked where it lies for good, not in its last sway
      const sway = u.uLastSway.value;
      u.uLastSway.value = 1;
      fieldMap.bake(renderer, scene, swap);
      heroMap.bake(renderer, scene, swap);
      u.uLastSway.value = sway;
    },
    renderMirror(renderer, scene, camera) {
      if (!group.visible || camera.position.distanceTo(poolCentre) > 7 || camera.position.y < poolY + 0.02) return;
      // nothing to mirror for a lens that cannot see the pool (Kaneki's own eye looks over it)
      if (!frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsSphere(poolSphere)) return;
      mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
      mirrorCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      mirrorCam.matrixWorld.multiplyMatrices(reflect, camera.matrixWorld);
      mirrorCam.matrixWorldInverse.copy(mirrorCam.matrixWorld).invert();
      const prev = renderer.getRenderTarget();
      renderer.getClearColor(clearColor);
      const alpha = renderer.getClearAlpha();
      u.uMirror.value.set(poolY - 0.003, 1);
      renderer.setRenderTarget(mirrorTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, mirrorCam);
      u.uMirror.value.set(-1e4, 0);
      renderer.setClearColor(clearColor, alpha);
      renderer.setRenderTarget(prev);
    },
    setSize(width, height) {
      mirrorTarget.setSize(Math.max(2, Math.ceil(width)), Math.max(2, Math.ceil(height)));
    },
    setState(reality, voidOpen) {
      group.visible = reality > 0.001;
      steelGone = voidOpen >= 0.999;
      // between the ends of the Reality slider the lit shader discards along the ink-bleed front
      whole = reality >= 0.999;
      if (steelFill) steelFill.visible = steelGone;
      for (const { pre, of } of prepass) pre.visible = whole && of.visible;
    },
  };
  return field;
}
