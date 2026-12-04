/**
 * Spider lily (Lycoris) geometry for the chiaroscuro page: v1's plants (scape, umbel of five
 * or six florets, six recurved tepals each, see geometry/spiderLilyGeometry.ts) repainted as
 * brushwork rather than botany.
 *
 *  - Each tepal knows which side of its midrib a fragment is on (`across`, -1..1) and which way
 *    "across" points (`aLat`), so the shader can fold it: one half a value step darker than
 *    the other, a hard crease down the middle, one flat stroke per half.
 *  - Half as many stamens as v1 (three and the style per floret, two in the far clumps), drawn
 *    as press-and-lift brush flicks: they swell just above the throat, then lift to a fine tip,
 *    and the anther is a separate fat dot at the end of the flick.
 *  - Every tepal and stamen carries its root point (`aBase`) and a random id, so spent heads
 *    can drop some petals and let others hang.
 *
 * Attributes (packed: an instanced flower must stay under 16 vertex attributes):
 *   position, normal (tangent for filaments),
 *   aMeta  = (part 0 stem / 1 tepal / 2 stamen / 3 anther, ao, wind 0 root..1 tip, radial 0 heart..1 tip)
 *   aFilP  = (filament radius m (0 = mesh), ribbon side -1/+1, across -1..1 on tepals, id 0..1)
 *   aPivot = (crown xyz, how much of the head's nod and spin this vertex takes)
 *   aLat   = unit "across" direction of a tepal (0 elsewhere)
 *   aBase  = root of this tepal or stamen (crown for stem parts)
 */
import * as THREE from 'three';

export type LilyLodV2 = 'hero' | 'mid' | 'clump';
const tau = Math.PI * 2;
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const up = vec(0, 1);
const direction = (a: number) => vec(Math.cos(a), 0, Math.sin(a));

const SEEDS = [11421, 38097, 78332] as const;

interface Detail {
  stemSteps: number;
  pedicelSteps: number;
  tepalSteps: number;
  tepalAcross: number;
  /** Stamen flicks per floret, the style included. */
  flicks: number;
  stamenSteps: number;
  /** Steps of the anther dot (0 = none). */
  antherSteps: number;
  ruffle: number;
  plants: number;
  tepals: number;
}

const DETAIL: Record<LilyLodV2, Detail> = {
  hero: { stemSteps: 12, pedicelSteps: 3, tepalSteps: 13, tepalAcross: 2, flicks: 4, stamenSteps: 8, antherSteps: 3, ruffle: 0.2, plants: 1, tepals: 6 },
  mid: { stemSteps: 6, pedicelSteps: 1, tepalSteps: 6, tepalAcross: 1, flicks: 4, stamenSteps: 4, antherSteps: 2, ruffle: 0.08, plants: 1, tepals: 6 },
  clump: { stemSteps: 3, pedicelSteps: 1, tepalSteps: 3, tepalAcross: 1, flicks: 2, stamenSteps: 2, antherSteps: 0, ruffle: 0, plants: 3, tepals: 4 },
};

function variant(seed: number, lod: LilyLodV2): THREE.BufferGeometry {
  const cultivar = SEEDS.indexOf(seed as (typeof SEEDS)[number]);
  const D = DETAIL[lod];
  let state = seed;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }

  const pos: number[] = [],
    norm: number[] = [],
    meta: number[] = [],
    filp: number[] = [],
    pivot: number[] = [],
    lat: number[] = [],
    base: number[] = [],
    idx: number[] = [];
  let crownPivot = vec();
  // per-part state the vertex() helper stamps on every vertex
  let curBase = vec();
  let curLat = vec();
  let curId = 0;

  function vertex(p: THREE.Vector3, n: THREE.Vector3, id: number, w: number, r: number, shade: number, head: number, filR = 0, side = 0, across = 0) {
    const index = meta.length / 4;
    pos.push(p.x, p.y, p.z);
    const nn = n.clone().normalize();
    norm.push(nn.x, nn.y, nn.z);
    meta.push(id, shade, w, r);
    filp.push(filR, side, across, curId);
    pivot.push(crownPivot.x, crownPivot.y, crownPivot.z, head);
    lat.push(curLat.x, curLat.y, curLat.z);
    base.push(curBase.x, curBase.y, curBase.z);
    return index;
  }

  /** A camera-facing thread along `path`, radius `width(t)`. */
  function filament(
    path: (t: number) => THREE.Vector3,
    width: (t: number) => number,
    steps: number,
    id: number,
    w0: number,
    w1: number,
    r0: number,
    r1: number,
    shade: number,
    head: (t: number) => number,
  ) {
    let prev: [number, number] | null = null;
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      const p = path(t);
      const tangent = path(Math.min(1, t + 0.002)).sub(path(Math.max(0, t - 0.002))).normalize();
      const w = w0 + (w1 - w0) * t;
      const r = r0 + (r1 - r0) * t;
      const row: [number, number] = [
        vertex(p, tangent, id, w, r, shade + (1 - shade) * t, head(t), width(t), -1),
        vertex(p, tangent, id, w, r, shade + (1 - shade) * t, head(t), width(t), 1),
      ];
      if (prev) idx.push(prev[0], prev[1], row[0], row[0], prev[1], row[1]);
      prev = row;
    }
  }

  for (let plant = 0; plant < D.plants; plant++) {
    const phase = random() * tau;
    const root = D.plants > 1 ? direction((plant * tau) / 3 + phase * 0.2).multiplyScalar(0.09 + random() * 0.085) : vec();
    const height = 0.418 + 0.071 * cultivar + 0.015 * random() - 0.018 * plant;
    const lean = direction(phase).multiplyScalar(0.023 + 0.022 * cultivar + 0.012 * random());
    const kink = direction(phase + 2.1 + random());
    const stem = (t: number) =>
      root
        .clone()
        .addScaledVector(up, height * t)
        .addScaledVector(lean, t * t)
        .addScaledVector(direction(phase + 1.3), 0.018 * Math.sin(Math.PI * t))
        .addScaledVector(kink, 0.006 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.62) / 0.38))));
    const crown = stem(1);
    crownPivot = crown.clone();
    curBase = crown.clone();
    curLat = vec();
    curId = random();
    filament(stem, (t) => 0.0047 - 0.0016 * t, D.stemSteps, 0, 0, 0.59, 0, 0, 0.79, (t) => Math.max(0, (t - 0.8) / 0.2) ** 2);

    // two papery spathe bracts at the crown
    for (let j = 0; j < 2; j++) {
      const d = direction(phase + j * Math.PI),
        s = direction(phase + j * Math.PI + Math.PI / 2);
      const b0 = crown.clone().addScaledVector(up, -0.018),
        mid = crown.clone().addScaledVector(d, 0.008),
        tip = crown.clone().addScaledVector(d, 0.032).addScaledVector(up, 0.023);
      const ids = [b0, mid.clone().addScaledVector(s, 0.0055), tip, mid.clone().addScaledVector(s, -0.0055)].map((p) =>
        vertex(p, d, 0, 0.59, 0, 0.63, 1),
      );
      idx.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
    }

    const florets = (cultivar + plant) % 2 ? 6 : 5;
    for (let f = 0; f < florets; f++) {
      const a = phase + (tau * (f + 0.22 * (random() - 0.5))) / florets,
        out = direction(a),
        side = direction(a + Math.PI / 2);
      const ped = 0.053 + 0.008 * cultivar + 0.012 * random() + (cultivar === 2 ? 0.016 * Math.cos(a - phase) : 0),
        rise = 0.022 + 0.025 * random();
      const throat = crown.clone().addScaledVector(out, ped).addScaledVector(up, rise);
      curBase = crown.clone();
      curLat = vec();
      filament(
        (t) => crown.clone().lerp(throat, t).addScaledVector(up, 0.006 * Math.sin(t * Math.PI)),
        (t) => 0.0024 - 0.0008 * t,
        D.pedicelSteps,
        0,
        0.59,
        0.67,
        0,
        0.13,
        0.44,
        () => 1,
      );

      // ---------------- tepals: one flat stroke per half, folded on the midrib
      const roll = random() * tau;
      for (let p = 0; p < D.tepals; p++) {
        const whorl = roll + (tau * p) / D.tepals;
        const az = a + Math.atan2(Math.sin(whorl), 0.6 + Math.cos(whorl)) + 0.14 * (random() - 0.5);
        const d = direction(az),
          cross = direction(az + Math.PI / 2);
        const length = 0.108 + 0.022 * random();
        const width = (0.0135 + 0.004 * random()) * (lod === 'clump' ? 1.5 : 1);
        const curl = 3.3 + 1.0 * random();
        const early = 0.18 + 0.12 * random();
        const launch = 1.0 - 0.45 * Math.cos(whorl) + 0.16 * (random() - 0.5);
        const bendPlane = up.clone().applyAxisAngle(d, 0.68 * Math.sin(whorl) + 0.2 * (random() - 0.5));
        const breadth = cross.clone().applyAxisAngle(d, 0.68 * Math.sin(whorl));
        const twist = (0.55 * Math.cos(whorl) + 0.5 * (random() - 0.5)) * 1.5;
        const waves = 3 + Math.floor(random() * 3);
        const turn = (t: number) => launch - curl * (early * t + (1 - early) * t ** 2.3);
        const tangentAt = (t: number) => d.clone().multiplyScalar(Math.cos(turn(t))).addScaledVector(bendPlane, Math.sin(turn(t)));
        const S = 48;
        const centre: THREE.Vector3[] = [throat.clone()];
        for (let i = 1; i <= S; i++) centre.push(centre[i - 1].clone().addScaledVector(tangentAt((i - 0.5) / S), length / S));
        const centreAt = (t: number) => {
          const x = Math.min(S - 1e-6, Math.max(0, t * S));
          const i = Math.floor(x);
          return centre[i].clone().lerp(centre[i + 1], x - i);
        };
        const lateralAt = (t: number) => breadth.clone().applyAxisAngle(tangentAt(t), twist * (0.25 + t ** 1.2));
        const surface = (t: number, edge: number) => {
          const tangent = tangentAt(t);
          const lateral = lateralAt(t);
          const normal = lateral.clone().cross(tangent);
          const envelope = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.9)), 0.7) * (1 - 0.35 * t * t);
          const halfWidth = width * 0.5 * envelope;
          const ruffle = D.ruffle * Math.sin(tau * waves * t * 0.6 + whorl + 0.9 * edge);
          // a V fold on the midrib (|edge|), not a cup: two flat halves
          return centreAt(t)
            .addScaledVector(lateral, halfWidth * edge)
            .addScaledVector(normal, halfWidth * Math.abs(edge) * (0.3 + ruffle * envelope));
        };
        curBase = throat.clone();
        curId = random();
        const steps = D.tepalSteps,
          across = D.tepalAcross;
        let prev: number[] = [];
        for (let j = 0; j <= steps; j++) {
          const t = j / steps,
            endpoint = j === 0 || j === steps;
          const row: number[] = [];
          for (let k = 0; k <= (endpoint ? 0 : across); k++) {
            const u = endpoint ? 0.5 : k / across,
              edge = 2 * u - 1;
            const inside = THREE.MathUtils.clamp(t, 0.002, 0.998);
            // the stroke's surface normal ignores the fold (the shader paints the fold)
            const normal = lateralAt(inside).cross(tangentAt(inside)).normalize();
            curLat = lateralAt(inside).normalize();
            row.push(vertex(surface(t, edge), normal, 1, 0.67 + 0.33 * t, t, 0.35 + 0.65 * t, 1, 0, 0, edge));
          }
          if (j === 1) for (let k = 0; k < across; k++) idx.push(prev[0], row[k + 1], row[k]);
          else if (j === steps) for (let k = 0; k < across; k++) idx.push(prev[k], prev[k + 1], row[0]);
          else if (j) for (let k = 0; k < across; k++) idx.push(prev[k], prev[k + 1], row[k], prev[k + 1], row[k + 1], row[k]);
          prev = row;
        }
      }

      // ---------------- stamens: a few press-and-lift flicks fountaining up and out
      curLat = vec();
      for (let s = 0; s < D.flicks; s++) {
        const style = s === D.flicks - 1 && D.flicks > 2;
        const n = Math.max(1, D.flicks - (style ? 1 : 0));
        const spread = style ? 0 : (s - (n - 1) / 2) * (1.3 / Math.max(1, n - 1)) * 0.75;
        const ray = direction(a + spread + 0.18 * (random() - 0.5));
        const length = (style ? 0.215 : 0.19) + 0.03 * random();
        const launch = 0.04 + 0.12 * random(),
          sweep = 1.25 + 0.4 * random();
        const path = (t: number) => {
          const angle = launch + sweep * t;
          const run = (length / sweep) * (Math.sin(angle) - Math.sin(launch));
          return throat
            .clone()
            .addScaledVector(out, run * (1 - t))
            .addScaledVector(ray, run * t)
            .addScaledVector(up, (length / sweep) * (Math.cos(launch) - Math.cos(angle)));
        };
        // press: swell to full width a fifth of the way up, then lift to a fine tip
        const R = lod === 'hero' ? 0.0015 : lod === 'mid' ? 0.0014 : 0.0016;
        const press = (t: number) => R * (0.5 + 0.5 * Math.sin(Math.PI * 0.5 * Math.min(1, t / 0.22))) * (0.16 + 0.84 * (1 - t) ** 1.25);
        curBase = throat.clone();
        curId = random();
        filament(path, (t) => press(t) * (style ? 0.8 : 1), D.stamenSteps, 2, 0.67, 1, 0.05, 0.95, 0.35, () => 1);
        if (style || D.antherSteps === 0) continue;
        // the anther: the dot at the end of the flick, a fat camera-facing lozenge across the tip
        const end = path(1);
        const along = side
          .clone()
          .addScaledVector(up, 0.5 * (random() - 0.5))
          .normalize();
        const dotLen = lod === 'hero' ? 0.0058 : 0.0066;
        const dotR = lod === 'hero' ? 0.0026 : 0.0026;
        filament(
          (t) => end.clone().addScaledVector(along, (t - 0.42) * dotLen),
          (t) => dotR * Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.6) + 0.0002,
          D.antherSteps,
          3,
          1,
          1,
          1,
          1,
          0.97,
          () => 1,
        );
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 4));
  g.setAttribute('aFilP', new THREE.Float32BufferAttribute(filp, 4));
  g.setAttribute('aPivot', new THREE.Float32BufferAttribute(pivot, 4));
  g.setAttribute('aLat', new THREE.Float32BufferAttribute(lat, 3));
  g.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
  // orient mesh triangles to their authored normal (filaments face the camera in the shader)
  for (let j = 0; j < idx.length; j += 3) {
    const [a, b, c] = idx.slice(j, j + 3);
    if (filp[a * 4] > 0) continue;
    const A = vec().fromArray(pos, a * 3);
    const face = vec()
      .fromArray(pos, b * 3)
      .sub(A)
      .cross(vec().fromArray(pos, c * 3).sub(A));
    if (face.dot(vec().fromArray(norm, a * 3)) < 0) [idx[j + 1], idx[j + 2]] = [c, b];
  }
  g.setIndex(idx);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function createSpiderLilyVariantsV2(lod: LilyLodV2): THREE.BufferGeometry[] {
  return SEEDS.map((seed) => variant(seed, lod));
}
