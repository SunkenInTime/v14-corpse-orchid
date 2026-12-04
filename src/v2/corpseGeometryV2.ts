/**
 * What the corpse sea is made of besides the dead themselves (those are real: the baked ragdoll
 * pile, see corpseFieldV2.ts): the continuous bed that lies under them, and the torn strips of
 * cloth that still move.
 */
import * as THREE from 'three';
import { PILE_FLOOR_DROP, moundBaseHeight } from './corpseMoundMath.ts';
import { HERO } from './layoutV2.ts';

const tau = Math.PI * 2;
const clamp = (n: number): number => THREE.MathUtils.clamp(n, 0, 1);

/**
 * A torn strip of cloth or a lock of hair: a ribbon standing on its root, `aMeta.x` 0 at the
 * root and 1 at the free end, `aMeta.y` -1 / 1 across it. The shader bends it in the wind.
 */
export function createClothStripGeometryV2(segments = 7): THREE.BufferGeometry {
  const pos: number[] = [];
  const meta: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= segments; j++) {
    const t = j / segments;
    for (const s of [-1, 1]) {
      pos.push(s * 0.5, t, 0);
      meta.push(t, s, 0, 0);
    }
    if (j) {
      const a = (j - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 4));
  g.setIndex(idx);
  return g;
}

function hash(x: number, z: number, salt: number): number {
  const n = Math.sin(x * 127.1 + z * 311.7 + salt * 89.33) * 43758.5453;
  return n - Math.floor(n);
}
const bedSmooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** How far under the hero pool's surface its floor lies, m. */
const BASIN_DEPTH = 0.04;

/**
 * The continuous bed under the bodies: backs, shoulders and folds packed without a gap, so no
 * floor ever shows between the dead. Returns its height and what it is made of at a point:
 *   bump 0 a channel between backs .. 1 the crown of a back; pleat 0..1 a fold of cloth.
 *
 * `sink` says what lies on it there. 1: the real ragdolls do. They were dropped on a floor
 * PILE_FLOOR_DROP under the mound, so the bed is that floor, about a body's thickness (0.25 to
 * 0.35 m) below their tops, and what shows of it between them is the layer underneath. 0: nothing
 * does (out past the last of them, toward the edges of the clearing), and the bed is the top of
 * the heap itself, at the height of the mound, so the heap runs on at one level to the haze.
 *
 * One place is prepared by hand: the basin at Kaneki's feet where the blood lies.
 */
export function corpseBedAt(x: number, z: number, sink = 1): { y: number; bump: number; pleat: number } {
  const h = moundBaseHeight(x, z);
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let bump = 0;
  let pleat = 0;
  // Overlapping oriented backs, with one shoulder higher than the other. The upper envelope
  // leaves branching channels between them.
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const a = ix + dx;
      const b = iz + dz;
      const turn = tau * hash(a, b, 0);
      const u = x - a - 0.12 - 0.76 * hash(a, b, 1);
      const v = z - b - 0.12 - 0.76 * hash(a, b, 2);
      const along = u * Math.cos(turn) + v * Math.sin(turn);
      const across = v * Math.cos(turn) - u * Math.sin(turn);
      const girth = 0.31 + 0.085 * Math.exp(-18 * (along - 0.29) ** 2);
      const lobe = Math.exp(-((along / 0.72) ** 2 + (across / girth) ** 2));
      if (lobe > bump) {
        bump = lobe;
        pleat = 0.5 + 0.5 * Math.cos(13 * along + 8 * across + 2.1 * Math.sin(4 * across + turn));
      }
    }
  }
  const lift = 0.42 + 0.58 * bedSmooth(0.01, 0.12, h);
  // the top of the heap: backs stand proud of the mound by a hand's breadth, channels sink a little under it
  const proud = h - 0.012 + lift * (0.17 * bump - 0.1 + 0.04 * bump * pleat);
  // the layer under the ragdolls: the floor they came to rest on, in lower relief
  const floor = Math.max(0, h - PILE_FLOOR_DROP);
  const sunk = floor + 0.01 + (0.55 + 0.45 * lift) * (0.14 * bump - 0.085 + 0.035 * bump * pleat);
  let y = proud + (sunk - proud) * clamp(sink);
  // The basin at Kaneki's feet: an uneven lake bed a finger and a half under the blood, and
  // round it the backs that hold the blood in, standing a hand's breadth out of it.
  const px = x - HERO.pool[0];
  const pz = z - HERO.pool[2];
  const ang = Math.atan2(pz, px);
  const dP = Math.hypot(px, pz) / (1 + 0.16 * Math.sin(3 * ang + 1.3) + 0.09 * Math.sin(5 * ang + 0.4));
  if (dP < 2.4) {
    const basin = 1 - bedSmooth(0.74, 1.0, dP);
    const shore = bedSmooth(0.74, 1.08, dP) * (1 - bedSmooth(1.5, 2.4, dP));
    y += shore * (0.035 + 0.11 * bump);
    const basinY = HERO.pool[1] - BASIN_DEPTH - 0.012 * (1 - bump);
    y += (Math.min(y, basinY) - y) * basin;
    bump *= 1 - 0.6 * basin;
  }
  return { y, bump, pleat };
}

export interface CorpseBedShape {
  /** 0..1 at a point: how much of the ground there has ragdolls lying on it (see corpseBedAt). */
  sink(x: number, z: number): number;
  /** The bed may not rise above this within `reach` metres of the point: the underside of whatever lies there. */
  ceiling(x: number, z: number, reach: number): number;
}

/**
 * The bed as a mesh: fine in the corridor between Kaneki and the ridge, coarse out at the flanks.
 * Every vertex is held under whatever lies within reach of the triangles it belongs to, so the
 * bed can never come up through a body.
 */
export function createCorpseBedGeometryV2(shape: CorpseBedShape): THREE.BufferGeometry {
  const axis = (stops: Array<[number, number]>, end: number): number[] => {
    const out: number[] = [];
    for (let k = 0; k < stops.length; k++) {
      const [from, step] = stops[k];
      const to = k + 1 < stops.length ? stops[k + 1][0] : end;
      for (let v = from; v < to - 1e-6; v += step) out.push(v);
    }
    out.push(end);
    return out;
  };
  const xs = axis([[-20.5, 0.32], [-10.1, 0.13], [11.6, 0.32]], 20.5);
  const zs = axis([[-25.5, 0.32], [-11.9, 0.13], [7.9, 0.32]], 13.5);
  const w = xs.length;
  const positions = new Float32Array(xs.length * zs.length * 3);
  const meta = new Float32Array(xs.length * zs.length * 4);
  const index: number[] = [];
  const spacing = (a: number[], i: number): number => Math.max(a[Math.min(a.length - 1, i + 1)] - a[i], a[i] - a[Math.max(0, i - 1)]);
  zs.forEach((z, j) =>
    xs.forEach((x, i) => {
      const { y, bump, pleat } = corpseBedAt(x, z, shape.sink(x, z));
      // a triangle reaches one diagonal from its corner
      const reach = Math.hypot(spacing(xs, i), spacing(zs, j)) * 1.05;
      const top = shape.ceiling(x, z, reach);
      const held = Math.min(y, top);
      // where it is pressed down it is under something: a channel, not a back
      const pressed = clamp((y - held) / 0.06);
      const b = bump * (1 - pressed);
      const valley = (1 - b) ** 2;
      const n = j * w + i;
      positions.set([x, held, z], n * 3);
      meta.set([valley > 0.55 ? 5 : 0, clamp(0.09 + 0.77 * b), clamp(0.15 + 0.8 * valley), clamp(0.14 + 0.72 * pleat * b)], n * 4);
      if (i && j) index.push(n - w - 1, n - 1, n - w, n - 1, n, n - w);
    }),
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('aMeta', new THREE.BufferAttribute(meta, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
