/**
 * Spider lily (Lycoris) geometry, three cultivars per level of detail.
 *
 * Each plant: a leafless scape, an umbel of five or six florets on short pedicels, six
 * recurved tepals per floret and six long stamens plus a style sweeping up and out past
 * them, each stamen tipped with a tiny teardrop anther.
 *
 * Anything thread-like (scapes, pedicels, stamens, styles) is stored as a FILAMENT: one
 * pair of vertices per step on the centre line, tangent in the `normal` slot, radius and
 * side in `aFil`. The vertex shader turns each filament to face the camera and gives it a
 * round tube normal, so a two-triangle-per-step ribbon shades like a full tube from every
 * side, and it never thins below about half a pixel, so far stamens stay continuous
 * instead of breaking into dots. That is a third of the triangles of real tubes.
 *
 * Attributes:
 *   position, normal (tangent for filaments), aFil (radius m, side -1/+1; radius 0 = mesh),
 *   aPart (0 stem, 1 tepal, 2 stamen/anther), aAO, aWind (0 root .. 1 tip, how much it flutters),
 *   aRadial (0 at the floret heart .. 1 at the tips), aPivot (crown xyz, how much of the
 *   head's nod and spin this vertex takes).
 */
import * as THREE from 'three';

type Lod = 'hero' | 'mid' | 'clump';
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
  stamens: number;
  stamenSteps: number;
  ruffle: number;
  plants: number;
  /** Tepals per floret drawn (the far field gets away with fewer, slightly wider). */
  tepals: number;
}

const DETAIL: Record<Lod, Detail> = {
  hero: { stemSteps: 12, pedicelSteps: 3, tepalSteps: 13, tepalAcross: 2, stamens: 7, stamenSteps: 10, ruffle: 0.2, plants: 1, tepals: 6 },
  mid: { stemSteps: 6, pedicelSteps: 1, tepalSteps: 6, tepalAcross: 1, stamens: 7, stamenSteps: 4, ruffle: 0.08, plants: 1, tepals: 6 },
  clump: { stemSteps: 3, pedicelSteps: 1, tepalSteps: 3, tepalAcross: 1, stamens: 3, stamenSteps: 2, ruffle: 0, plants: 3, tepals: 4 },
};

function variant(seed: number, lod: Lod): THREE.BufferGeometry {
  const cultivar = SEEDS.indexOf(seed as (typeof SEEDS)[number]);
  const D = DETAIL[lod];
  let state = seed;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }

  const pos: number[] = [],
    norm: number[] = [],
    fil: number[] = [],
    ao: number[] = [],
    part: number[] = [],
    wind: number[] = [],
    rad: number[] = [],
    pivot: number[] = [],
    idx: number[] = [];
  let crownPivot = vec();

  function vertex(p: THREE.Vector3, n: THREE.Vector3, id: number, w: number, r: number, shade: number, head: number, filR = 0, side = 0) {
    const index = part.length;
    pos.push(p.x, p.y, p.z);
    const nn = n.clone().normalize();
    norm.push(nn.x, nn.y, nn.z);
    fil.push(filR, side);
    part.push(id);
    wind.push(w);
    rad.push(r);
    ao.push(shade);
    pivot.push(crownPivot.x, crownPivot.y, crownPivot.z, head);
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
      const row: [number, number] = [
        vertex(p, tangent, id, w, r1 * t, shade + (1 - shade) * t, head(t), width(t), -1),
        vertex(p, tangent, id, w, r1 * t, shade + (1 - shade) * t, head(t), width(t), 1),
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
    // a scape is never ruler-straight: a long gentle S with a little kink near the top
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
    // The scape's top fifth bends with the head, so the nod stays one continuous curve.
    filament(stem, (t) => 0.0047 - 0.0016 * t, D.stemSteps, 0, 0, 0.59, 0, 0.79, (t) => Math.max(0, (t - 0.8) / 0.2) ** 2);

    // two papery spathe bracts at the crown
    for (let j = 0; j < 2; j++) {
      const d = direction(phase + j * Math.PI),
        s = direction(phase + j * Math.PI + Math.PI / 2);
      const base = crown.clone().addScaledVector(up, -0.018),
        mid = crown.clone().addScaledVector(d, 0.008),
        tip = crown.clone().addScaledVector(d, 0.032).addScaledVector(up, 0.023);
      const ids = [base, mid.clone().addScaledVector(s, 0.0055), tip, mid.clone().addScaledVector(s, -0.0055)].map((p) =>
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
      filament(
        (t) => crown.clone().lerp(throat, t).addScaledVector(up, 0.006 * Math.sin(t * Math.PI)),
        (t) => 0.0024 - 0.0008 * t,
        D.pedicelSteps,
        0,
        0.59,
        0.67,
        0.13,
        0.44,
        () => 1,
      );

      // ---------------- tepals: out of the throat, then rolling back tighter toward the tip
      const roll = random() * tau;
      for (let p = 0; p < D.tepals; p++) {
        const whorl = roll + (tau * p) / D.tepals;
        const az = a + Math.atan2(Math.sin(whorl), 0.6 + Math.cos(whorl)) + 0.14 * (random() - 0.5);
        const d = direction(az),
          cross = direction(az + Math.PI / 2);
        const length = 0.108 + 0.022 * random();
        const width = (0.0125 + 0.004 * random()) * (lod === 'clump' ? 1.5 : 1);
        // total turn of the tepal, most of it in the outer half: a straight-ish blade that
        // rolls back into a curl, like the reference, instead of an even hook
        const curl = 3.3 + 1.0 * random();
        const early = 0.18 + 0.12 * random();
        // tepals leave the throat steeply, the upper whorl almost upright, so the rolled-back
        // tips gather into a loose ball of curls around the heart rather than a parasol
        const launch = 1.0 - 0.45 * Math.cos(whorl) + 0.16 * (random() - 0.5);
        const bendPlane = up.clone().applyAxisAngle(d, 0.68 * Math.sin(whorl) + 0.2 * (random() - 0.5));
        const breadth = cross.clone().applyAxisAngle(d, 0.68 * Math.sin(whorl));
        const twist = (0.55 * Math.cos(whorl) + 0.5 * (random() - 0.5)) * 1.5;
        const waves = 3 + Math.floor(random() * 3);
        const turn = (t: number) => launch - curl * (early * t + (1 - early) * t ** 2.3);
        const tangentAt = (t: number) => d.clone().multiplyScalar(Math.cos(turn(t))).addScaledVector(bendPlane, Math.sin(turn(t)));
        // integrate the centre line (the curvature changes along the blade, so no closed form)
        const S = 48;
        const centre: THREE.Vector3[] = [throat.clone()];
        for (let i = 1; i <= S; i++) centre.push(centre[i - 1].clone().addScaledVector(tangentAt((i - 0.5) / S), length / S));
        const centreAt = (t: number) => {
          const x = Math.min(S - 1e-6, Math.max(0, t * S));
          const i = Math.floor(x);
          return centre[i].clone().lerp(centre[i + 1], x - i);
        };
        const surface = (t: number, edge: number) => {
          const tangent = tangentAt(t);
          const lateral = breadth.clone().applyAxisAngle(tangent, twist * (0.25 + t ** 1.2));
          const normal = lateral.clone().cross(tangent);
          // narrow at the throat, full through the middle, easing to a rounded tip
          const envelope = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.9)), 0.7) * (1 - 0.35 * t * t);
          const halfWidth = width * 0.5 * envelope;
          // crisped margins: soft long waves along the edge, a little cupping across
          const ruffle = D.ruffle * Math.sin(tau * waves * t * 0.6 + whorl + 0.9 * edge);
          return centreAt(t)
            .addScaledVector(lateral, halfWidth * edge)
            .addScaledVector(normal, halfWidth * edge * edge * (0.24 + ruffle * envelope));
        };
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
            const normal = surface(inside, edge + 0.001)
              .sub(surface(inside, edge - 0.001))
              .cross(surface(inside + 0.001, edge).sub(surface(inside - 0.001, edge)))
              .normalize();
            row.push(vertex(surface(t, edge), normal, 1, 0.67 + 0.33 * t, t, 0.35 + 0.65 * t, 1));
          }
          if (j === 1) for (let k = 0; k < across; k++) idx.push(prev[0], row[k + 1], row[k]);
          else if (j === steps) for (let k = 0; k < across; k++) idx.push(prev[k], prev[k + 1], row[0]);
          else if (j) for (let k = 0; k < across; k++) idx.push(prev[k], prev[k + 1], row[k], prev[k + 1], row[k + 1], row[k]);
          prev = row;
        }
      }

      // ---------------- stamens and style: long fine arcs fountaining up and out
      for (let s = 0; s < 7; s++) {
        if (D.stamens < 7 && ![0, 3, 6].includes(s)) continue;
        const style = s === 6;
        const ray = direction(a + (style ? 0 : (s - 2.5) * 0.26) + 0.14 * (random() - 0.5));
        const length = (style ? 0.215 : 0.185) + 0.024 * random();
        const launch = 0.04 + 0.1 * random(),
          sweep = 1.3 + 0.32 * random();
        const path = (t: number) => {
          const angle = launch + sweep * t;
          const run = (length / sweep) * (Math.sin(angle) - Math.sin(launch));
          return throat
            .clone()
            .addScaledVector(out, run * (1 - t))
            .addScaledVector(ray, run * t)
            .addScaledVector(up, (length / sweep) * (Math.cos(launch) - Math.cos(angle)));
        };
        filament(
          path,
          (t) => (lod === 'hero' ? 0.00062 - 0.0002 * t : lod === 'clump' ? 0.0012 : 0.0008 * (1 - 0.2 * t)) * (style ? 1 - 0.8 * t * t : 1),
          D.stamenSteps,
          2,
          0.67,
          1,
          1,
          0.35,
          () => 1,
        );
        if (style || lod === 'clump') continue;
        // a tiny teardrop anther balanced across the filament tip
        const end = path(1),
          along = side
            .clone()
            .addScaledVector(up, 0.4 * (random() - 0.5))
            .normalize(),
          lift = up.clone().addScaledVector(along, -up.dot(along)).normalize();
        const tipIndex = part.length;
        const drop: ReadonlyArray<readonly [number, number]> =
          lod === 'hero'
            ? [[-0.0026, 0], [-0.0016, 0.0009], [0.0002, 0.00115], [0.0024, 0], [0.0002, -0.00115], [-0.0016, -0.0009]]
            : [[-0.0026, 0], [0, 0.0011], [0.0024, 0], [0, -0.0011]];
        for (const [l, w] of drop) vertex(end.clone().addScaledVector(along, l).addScaledVector(lift, w), ray, 2, 1, 1, 0.97, 1);
        if (lod === 'hero') for (let k = 1; k < 5; k++) idx.push(tipIndex, tipIndex + k, tipIndex + k + 1);
        else idx.push(tipIndex, tipIndex + 1, tipIndex + 2, tipIndex, tipIndex + 2, tipIndex + 3);
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('aFil', new THREE.Float32BufferAttribute(fil, 2));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
  g.setAttribute('aAO', new THREE.Float32BufferAttribute(ao, 1));
  g.setAttribute('aWind', new THREE.Float32BufferAttribute(wind, 1));
  g.setAttribute('aRadial', new THREE.Float32BufferAttribute(rad, 1));
  g.setAttribute('aPivot', new THREE.Float32BufferAttribute(pivot, 4));
  // Ribbons face different directions around the umbel: orient mesh triangles to their
  // authored normal (filaments are turned to the camera in the shader, so leave those).
  for (let j = 0; j < idx.length; j += 3) {
    const [a, b, c] = idx.slice(j, j + 3);
    if (fil[a * 2] > 0) continue;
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

export function createSpiderLilyVariants(opts: { lod?: Lod } = {}): THREE.BufferGeometry[] {
  return SEEDS.map((seed) => variant(seed, opts.lod ?? 'hero'));
}
