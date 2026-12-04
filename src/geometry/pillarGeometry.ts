import * as THREE from 'three';
import {
  ANCHOR_BOLT,
  CONDUIT,
  CONDUIT_BOLT,
  FLANGE,
  FLANGE_BOLT,
  FOOTING,
  JOIN_COUNT,
  LIFTING_LUGS,
  PATCH,
  PATCH_BOLT,
  PATCHES,
  PILLAR_TOP_Y,
  SHAFT_R,
  SKIRT_PROFILE,
  SKIRT_TOP_Y,
  STRAPS,
  TAU,
  flangeBoltAngle,
  flangeLugAngle,
  joinY,
} from './pillarLayout.ts';
import type { BoltSpec, PatchSpec } from './pillarLayout.ts';

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const up = v(0, 1, 0);
const radial = (a: number) => v(Math.cos(a), 0, Math.sin(a));
const polar = (a: number, r: number, y: number) => radial(a).multiplyScalar(r).addScaledVector(up, y);
const sink = 0.0015;

class Mesh {
  p: number[] = [];
  n: number[] = [];
  uv: number[] = [];
  ao: number[] = [];
  wet: number[] = [];
  part: number[] = [];
  indices: number[] = [];
  vertex(p: THREE.Vector3, n: THREE.Vector3, part: number, ao: number, wet: number, u?: number) {
    const i = this.part.length;
    this.p.push(...p.toArray());
    this.n.push(...n.clone().normalize().toArray());
    this.uv.push(u ?? (Math.atan2(p.z, p.x) / TAU + 1) % 1, p.y);
    this.ao.push(ao);
    this.wet.push(wet);
    this.part.push(part);
    return i;
  }
  tri(a: number, b: number, c: number) {
    const A = v().fromArray(this.p, 3 * a),
      B = v().fromArray(this.p, 3 * b),
      C = v().fromArray(this.p, 3 * c);
    const cross = B.sub(A).cross(C.sub(A));
    if (cross.dot(v().fromArray(this.n, 3 * a)) < 0) this.indices.push(a, c, b);
    else this.indices.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }
  finish() {
    const g = new THREE.BufferGeometry();
    for (const [name, arr, size] of [
      ['position', this.p, 3],
      ['normal', this.n, 3],
      ['uv', this.uv, 2],
      ['aAO', this.ao, 1],
      ['aCrevice', this.wet, 1],
      ['aPart', this.part, 1],
    ] as const)
      g.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
    g.setIndex(this.indices);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

// Radius, axial height, occlusion. Each separate call introduces a hard machining edge.
type Profile = [number, number, number][];
function turn(
  m: Mesh,
  origin: THREE.Vector3,
  axis: THREE.Vector3,
  profile: Profile,
  count: number,
  part: number,
  opts: {
    flat?: boolean;
    phase?: number;
    start?: number;
    arc?: number;
    wet?: number;
    shade?: (a: number, r: number, y: number, ao: number) => number;
  } = {},
) {
  const X = Math.abs(axis.y) > 0.9 ? v(1, 0, 0) : up.clone().cross(axis).normalize();
  const Y = X.clone().cross(axis); // world +Z for upright parts
  const angle = (i: number) => (opts.start ?? 0) + (opts.phase ?? 0) + ((opts.arc ?? TAU) * i) / count;
  const ray = (a: number) => X.clone().multiplyScalar(Math.cos(a)).addScaledVector(Y, Math.sin(a));
  const onShell = origin.x === 0 && origin.z === 0 && axis === up;
  const vertex = (j: number, i: number, face: number) => {
    const [r, h, ao] = profile[j],
      prior = profile[Math.max(0, j - 1)],
      next = profile[Math.min(j + 1, profile.length - 1)];
    const d = ray(angle(i)),
      n = (opts.flat ? ray(angle(face + 0.5)) : d.clone())
        .multiplyScalar(next[1] - prior[1])
        .addScaledVector(axis, prior[0] - next[0])
        .normalize();
    const p = origin.clone().addScaledVector(axis, h).addScaledVector(d, r);
    const w = opts.wet ?? Math.max(0, n.y) * (part === 1 ? 0.9 : 0.96);
    return m.vertex(
      p,
      n,
      part,
      opts.shade?.(angle(i), r, p.y, ao) ?? ao,
      w,
      onShell && !opts.start && !opts.arc ? i / count : undefined,
    );
  };
  if (opts.flat) {
    for (let i = 0; i < count; i++)
      for (let j = 1; j < profile.length; j++)
        m.quad(vertex(j - 1, i, i), vertex(j, i, i), vertex(j, i + 1, i), vertex(j - 1, i + 1, i));
  } else {
    let prev: number[] = [];
    for (let j = 0; j < profile.length; j++) {
      const row = Array.from({ length: count + 1 }, (_, i) => vertex(j, i, i));
      if (j) for (let i = 0; i < count; i++) m.quad(prev[i], row[i], row[i + 1], prev[i + 1]);
      prev = row;
    }
  }
}
function disk(
  m: Mesh,
  o: THREE.Vector3,
  n: THREE.Vector3,
  r: number,
  h: number,
  count: number,
  phase: number,
  part: number,
) {
  const X = Math.abs(n.y) > 0.9 ? v(1) : up.clone().cross(n).normalize(),
    Y = X.clone().cross(n);
  const c = o.clone().addScaledVector(n, h),
    vert = (p: THREE.Vector3) => m.vertex(p, n, part, 1, Math.max(0, n.y) * 0.84);
  const center = vert(c),
    rim = Array.from({ length: count }, (_, i) => {
      const a = phase + (TAU * i) / count;
      return vert(
        c
          .clone()
          .addScaledVector(X, r * Math.cos(a))
          .addScaledVector(Y, r * Math.sin(a)),
      );
    });
  for (let i = 0; i < count; i++) m.tri(center, rim[i], rim[(i + 1) % count]);
}
function bolt(m: Mesh, o: THREE.Vector3, axis: THREE.Vector3, s: BoltSpec, hero: boolean, stud = true) {
  const sides = hero ? 16 : 8,
    top = s.washerT + s.hexH,
    R = s.hexAF / Math.sqrt(3);
  const phase = 0.085 * Math.sin(o.x * 54 + o.y * 93 + o.z * 74);
  const spin = (p: Profile, count = sides, flat = false) =>
    turn(m, o, axis, p, count, 1, { flat, phase: flat ? phase : 0 });
  spin([
    [s.washerR, hero ? -sink : -sink * 2, 0.35],
    [s.washerR, s.washerT, 0.94],
  ]);
  spin([
    [s.washerR, s.washerT, 0.94],
    [s.hexAF * 0.48, s.washerT, 0.36],
  ]);
  spin(
    [
      [R, s.washerT, 0.38],
      [R, top - (hero ? s.chamfer : 0), 0.95],
    ],
    6,
    true,
  );
  if (hero)
    spin(
      [
        [R, top - s.chamfer, 0.95],
        [R - s.chamfer, top, 1],
      ],
      6,
      true,
    );
  disk(m, o, axis, R - (hero ? s.chamfer : 0), top, 6, phase, 1);
  if (hero && stud) {
    const p: Profile = [[s.studR * 0.88, top, 0.35]];
    for (let j = 0; j < 2; j++)
      for (const [f, r] of [
        [0.38, 1],
        [0.72, 0.88],
      ])
        p.push([s.studR * r, top + (s.studProud * (j + f)) / 2, 0.83]);
    p.push([s.studR * 0.9, top + 0.91 * s.studProud, 0.95]);
    p.push([s.studR * 0.8, top + s.studProud, 1]);
    // Separate axial slopes keep the shallow ridges visible under grazing light.
    for (let j = 1; j < p.length; j++) spin([p[j - 1], p[j]], 14);
    disk(m, o, axis, s.studR * 0.8, top + s.studProud, 14, 0, 1);
  }
}
// Extrusions use radial distance and height as drawing coordinates, with thickness along the tangent.
function solid(
  m: Mesh,
  shape: THREE.Shape,
  a: number,
  y: number,
  t: number,
  bevel: number,
  part: number,
  ao = 0.86,
) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: t - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 1,
    curveSegments: 10,
  });
  const p = g.attributes.position,
    n = g.attributes.normal,
    R = radial(a),
    T = radial(a + Math.PI / 2);
  for (let i = 0; i < p.count; i += 3) {
    const ids: number[] = [];
    for (let j = i; j < i + 3; j++) {
      const norm = R.clone()
        .multiplyScalar(n.getX(j))
        .addScaledVector(up, n.getY(j))
        .addScaledVector(T, n.getZ(j));
      ids.push(
        m.vertex(
          R.clone()
            .multiplyScalar(p.getX(j))
            .addScaledVector(up, p.getY(j) + y)
            .addScaledVector(T, p.getZ(j) - t / 2 + bevel),
          norm,
          part,
          ao,
          0.9 * Math.max(0, norm.y),
        ),
      );
    }
    m.tri(ids[0], ids[1], ids[2]);
  }
  g.dispose();
}
function polygon(points: number[][]) {
  const s = new THREE.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

// Blend contact shadows on the receiving steel in metres of surface distance.
function contact(distance: number, reach: number, open: number) {
  const u = THREE.MathUtils.clamp(distance / reach, 0, 1);
  const cavity = Math.min(open, 0.51);
  return cavity + (open - cavity) * u * u * (3 - 2 * u);
}
function repair(m: Mesh, p: PatchSpec, strap: boolean, hero: boolean) {
  const W = (p.w * SHAFT_R) / 2,
    H = p.h / 2,
    cr = PATCH.cornerR,
    t = PATCH.thickness;
  // Horizontal ruled strips bend the plate face around the drum, including its rounded corners.
  const levels = (inset: number) => {
    const r = cr - inset,
      rows: { x: number; y: number; nx: number; ny: number }[] = [];
    for (const sign of [-1, 1]) {
      for (let j = 0; j <= 4; j++) {
        const a = sign < 0 ? -Math.PI / 2 + (j * Math.PI) / 8 : (j * Math.PI) / 8;
        rows.push({
          x: W - cr + r * Math.cos(a),
          y: sign * (H - cr) + r * Math.sin(a),
          nx: Math.cos(a),
          ny: Math.sin(a),
        });
      }
    }
    return rows;
  };
  const map = (x: number, y: number, d: number) => polar(p.ang + x / SHAFT_R, SHAFT_R + d, p.y + y);
  const slices = hero ? 18 : 8;
  const contour = (inset: number) => {
    const rows = levels(inset),
      pts = [...rows];
    const end = rows.at(-1)!;
    for (let j = 1; j < slices; j++) pts.push({ ...end, x: end.x * (1 - (2 * j) / slices) });
    pts.push(
      ...rows
        .slice()
        .reverse()
        .map((q) => ({ ...q, x: -q.x, nx: -q.nx })),
    );
    for (let j = 1; j < slices; j++) pts.push({ ...rows[0], x: rows[0].x * ((2 * j) / slices - 1) });
    return pts;
  };
  const rows = strap ? 5 : p.h > 1 ? 4 : 3,
    cols = strap ? 1 : 3;
  const bolts: { x: number; y: number }[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      if (i === 1 && j > 0 && j < rows - 1) continue;
      bolts.push({
        x: strap ? 0 : (i - 1) * (W - PATCH.boltInset),
        y: ((2 * j) / (rows - 1) - 1) * (H - PATCH.boltInset),
      });
    }
  const faceRows = levels(PATCH.bevel);
  let prev: number[] = [];
  for (const row of faceRows) {
    const ids = Array.from({ length: slices + 1 }, (_, j) => {
      const x = row.x * ((2 * j) / slices - 1);
      return m.vertex(
        map(x, row.y, t),
        radial(p.ang + x / SHAFT_R),
        2,
        0.98,
        0.04,
      );
    });
    if (prev.length) for (let j = 0; j < slices; j++) m.quad(prev[j], ids[j], ids[j + 1], prev[j + 1]);
    prev = ids;
  }
  // Bands share positions at creases but carry independent bevel, side and fillet normals.
  const band = (
    inset: number,
    d: number,
    endInset: number,
    endD: number,
    nr: number,
    nt: number,
    part: number,
    ao: number,
    endAO: number,
    endNormal = [nr, nt],
  ) => {
    const from = contour(inset),
      to = contour(endInset);
    const ring = (pts: typeof from, depth: number, shade: number, radialN: number, tangentN: number) =>
      pts.map((q, i) => {
        const a = p.ang + q.x / SHAFT_R,
          normal = radial(a)
            .multiplyScalar(radialN)
            .addScaledVector(radial(a + Math.PI / 2), tangentN * q.nx)
            .addScaledVector(up, tangentN * q.ny)
            .normalize();
        const ripple =
          part === 3 && hero ? 0.0009 * Math.sin(i * 2.2 + p.y) * Math.max(0, depth / PATCH.weldR) : 0;
        return m.vertex(
          map(q.x, q.y, depth + ripple),
          normal,
          part,
          shade,
          Math.max(0, q.ny) * (part === 3 ? 0.98 : 0.86),
        );
      });
    const A = ring(from, d, ao, nr, nt),
      B = ring(to, endD, endAO, endNormal[0], endNormal[1]);
    for (let i = 0; i < A.length; i++) {
      const j = (i + 1) % A.length;
      m.quad(A[i], B[i], B[j], A[j]);
    }
  };
  band(0, -sink, 0, t - PATCH.bevel, 0, 1, 2, 0.31, 0.8);
  band(0, t - PATCH.bevel, PATCH.bevel, t, 1, 1, 2, 0.83, 0.98);
  const r = PATCH.weldR;
  for (let j = 0; j < 4; j++) {
    const a = (j * Math.PI) / 8,
      b = a + Math.PI / 8;
    band(
      -r * (1 - Math.sin(a)),
      r * (1 - Math.cos(a)) - sink,
      -r * (1 - Math.sin(b)),
      r * (1 - Math.cos(b)) - sink,
      Math.cos(a),
      Math.sin(a),
      3,
      0.4 + j * 0.04,
      0.44 + j * 0.04,
      [Math.cos(b), Math.sin(b)],
    );
  }
  for (const { x, y } of bolts) bolt(m, map(x, y, t), radial(p.ang + x / SHAFT_R), PATCH_BOLT, hero);
}

export function createPillarGeometry(opts: { detail?: 'hero' | 'far' } = {}): THREE.BufferGeometry {
  const m = new Mesh(),
    hero = opts.detail !== 'far',
    N = hero ? 128 : 64,
    F = FLANGE,
    B = FOOTING,
    R = SHAFT_R;
  const lathe = (p: Profile, part = 0) => turn(m, v(), up, p, N, part);
  lathe(
    [
      [B.plateR, 0, 0.54],
      [B.plateR, B.plateT - 0.009, 0.82],
    ],
    2,
  );
  lathe(
    [
      [B.plateR, B.plateT - 0.009, 0.87],
      [B.plateR - 0.009, B.plateT, 0.98],
    ],
    2,
  );
  turn(
    m,
    v(),
    up,
    [B.plateR - 0.009, B.anchorR + 0.09, B.anchorR, B.anchorR - 0.09, B.skirtBaseR - 0.001].map((r) => [
      r,
      B.plateT,
      r < B.skirtBaseR ? 0.43 : 0.96,
    ]),
    N,
    2,
    {
      shade: (a, r, _y, open) => {
        const gussetPitch = TAU / B.gussetCount;
        const ribDx = r * (a - gussetPitch * (Math.floor(a / gussetPitch) + 0.5));
        return contact(Math.hypot(Math.max(0, r - B.gussetOuterR), ribDx) - B.gussetT / 2, 0.047, open);
      },
    },
  );
  const skirt: Profile = [];
  for (let i = 0; i < SKIRT_PROFILE.length - 1; i++) {
    const [y, r] = SKIRT_PROFILE[i],
      [Y, S] = SKIRT_PROFILE[i + 1],
      h = Y - y;
    // Limited Hermite slopes preserve the rolled lip without overshooting its extrema.
    const tangent = (k: number) => {
      if (!k || k === SKIRT_PROFILE.length - 1) return 0;
      const [a, b] = SKIRT_PROFILE[k - 1],
        [c, d] = SKIRT_PROFILE[k],
        [e, f] = SKIRT_PROFILE[k + 1];
      const l = (d - b) / (c - a),
        u = (f - d) / (e - c);
      return l * u > 0 ? (2 * l * u) / (l + u) : 0;
    };
    for (let s = 0; s < (hero ? 3 : 1); s++) {
      const u = s / (hero ? 3 : 1),
        height = y + h * u;
      if (height < B.plateT) continue;
      const dr =
        r +
        (S - r) * u * u * (3 - 2 * u) +
        h * u * (1 - u) * ((1 - u) * tangent(i) - u * tangent(i + 1));
      skirt.push([R + dr, height, 0.97 - 0.4 * Math.exp(-((height - 1.64) ** 2) / 0.003)]);
    }
  }
  skirt.unshift([B.skirtBaseR, B.plateT - sink, 0.42]);
  skirt.push([R, SKIRT_TOP_Y, 0.99]);
  lathe(skirt);
  for (let i = 0; i < B.anchorCount; i++)
    bolt(m, polar((i * TAU) / B.anchorCount, B.anchorR, B.plateT), up, ANCHOR_BOLT, hero);
  const ribTop = B.plateT + B.gussetH;
  const skirtRadius = (height: number) => {
    const j = skirt.findIndex((row) => row[1] >= height);
    const [r0, y0] = skirt[j - 1],
      [r1, y1] = skirt[j];
    return THREE.MathUtils.lerp(r0, r1, (height - y0) / (y1 - y0));
  };
  const contactHeights = [
    B.plateT,
    ...skirt.map((row) => row[1]).filter((y) => y > B.plateT && y < ribTop),
    ribTop,
  ];
  for (let i = 0; i < B.gussetCount; i++) {
    const a = ((i + 0.5) * TAU) / B.gussetCount,
      h = B.gussetH,
      r = B.gussetOuterR;
    const foot = polygon([

      [r - 0.008, 0],
      [r - 0.008, 0.047],
      [R + 0.255, h - 0.018],
      ...contactHeights.slice().reverse().map(y => [skirtRadius(y) - 0.005, y - B.plateT]),
    ]);
    solid(m, foot, a, B.plateT, B.gussetT, 0.004, 2);
    for (const side of [-1, 1]) {
      const da = (side * (B.gussetT / 2 + 0.001)) / B.skirtBaseR;
      solid(
        m,
        polygon([
          [B.skirtBaseR - 0.004, 0.002],
          [r - 0.012, 0.002],
          [r - 0.018, 0.006],
          [B.skirtBaseR - 0.004, 0.011],
        ]),
        a + da,
        B.plateT,
        0.012,
        0.002,
        3,
        0.44,
      );
      // Sweep a concave fillet along the actual skirt profile on each side of the rib.
      let prev: number[] = [];
      const Rn = radial(a),
        T = radial(a + Math.PI / 2).multiplyScalar(side);
      for (const height of contactHeights) {
        const r = skirtRadius(height),
          row: number[] = [];
        for (let j = 0; j <= 3; j++) {
          const q = (j * Math.PI) / 6;
          const point = polar(a, r - sink + 0.01 * (1 - Math.cos(q)), height).addScaledVector(
            T,
            B.gussetT / 2 + 0.01 * (1 - Math.sin(q)),
          );
          row.push(
            m.vertex(
              point,
              Rn.clone().multiplyScalar(Math.cos(q)).addScaledVector(T, Math.sin(q)),
              3,
              0.39,
              0.47,
            ),
          );
        }
        if (prev.length) for (let j = 0; j < 3; j++) m.quad(prev[j], row[j], row[j + 1], prev[j + 1]);
        prev = row;
      }
    }
  }
  let y0 = SKIRT_TOP_Y;
  for (let k = 1; k <= JOIN_COUNT; k++) {
    const y = joinY(k),
      outer = F.collarOuterDy,
      fh = F.filletH,
      rc = R + F.collarDr,
      crest = F.crestHalfH;
    const plates = [...PATCHES, ...STRAPS].filter((p) => p.y > y0 && p.y < y);
    const stop = y - outer - fh,
      wallLevels = [y0, stop];
    if (hero)
      for (const p of plates)
        for (const dir of [-1, 1]) {
          const edge = p.y + (dir * p.h) / 2;
          wallLevels.push(edge, edge + dir * 0.058);
        }
    const profile: Profile = [...new Set(wallLevels)].sort((a, b) => a - b).map((h) => [R, h, 0.99]);
    turn(m, v(), up, profile, N, 0, {
      shade: (a, _r, h, open) => {
        for (const p of plates) {
          const angle = Math.atan2(Math.sin(a - p.ang), Math.cos(a - p.ang));
          const dx = Math.max(0, (Math.abs(angle) - p.w / 2) * R),
            dy = Math.max(0, Math.abs(h - p.y) - p.h / 2);
          open = Math.min(open, contact(Math.hypot(dx, dy) - PATCH.weldR * 0.6, 0.05, open));
        }
        return open;
      },
    });
    for (const sign of [-1, 1]) {
      const fillet: Profile = [];
      for (let j = 0; j <= 4; j++) {
        const a = (j * Math.PI) / 8;
        fillet.push([
          R + F.collarDr * 0.62 * (1 - Math.cos(a)),
          y + sign * (outer + fh * (1 - Math.sin(a))),
          0.44 + 0.4 * (1 - Math.sin(a)),
        ]);
      }
      if (sign > 0) fillet.reverse();
      lathe(fillet, 3);
      const ledge: Profile = [
        [R + F.collarDr * 0.62, y + sign * outer, 0.38],
        [rc, y + sign * outer, 0.89],
      ];
      if (sign > 0) ledge.reverse();
      lathe(ledge);
      lathe([[rc, y + Math.min(sign * outer, sign * crest), 0.94],
             [rc, y + Math.max(sign * outer, sign * crest), 0.94]]);
      for (let b = 0; b < F.boltsPerRow; b++) {
        const a = flangeBoltAngle(k, b);
        bolt(m, polar(a, rc, y + sign * F.boltDy), radial(a), FLANGE_BOLT, hero);
      }
    }
    const ridge: Profile = [];
    for (let j = 0; j <= (hero ? 8 : 4); j++) {
      const a = (j * Math.PI) / (hero ? 8 : 4);
      ridge.push([
        rc + (F.crestDr - F.collarDr) * Math.sin(a),
        y - crest * Math.cos(a),
        0.68 + 0.29 * Math.sin(a),
      ]);
    }
    lathe(ridge, 3);
    for (let i = 0; i < F.lugsPerJoin; i++) {
      const h = F.lugHalfH,
        e = R + F.lugEndDr,
        c = R + F.lugCrestDr;
      solid(
        m,
        polygon([
          [rc - 0.003, -h],
          [e, -h],
          [c, -crest * 0.68],
          [c, crest * 0.68],
          [e, h],
          [rc - 0.003, h],
        ]),
        flangeLugAngle(k, i),
        y,
        F.lugWidth,
        hero ? 0.003 : 0,
        2,
      );
    }
    y0 = y + outer + fh;
  }
  lathe([
    [R, y0, 0.9],
    [R, PILLAR_TOP_Y, 1],
  ]);
  disk(m, v(), up, R, PILLAR_TOP_Y, N, 0, 0);
  for (const p of PATCHES) repair(m, p, false, hero);
  for (const p of STRAPS) repair(m, p, true, hero);
  for (const { ang, y } of LIFTING_LUGS) {
    const s = new THREE.Shape();
    s.moveTo(R - 0.003, -0.08);
    s.lineTo(R + 0.071, -0.073);
    s.absarc(R + 0.07, 0, 0.073, -Math.PI / 2, Math.PI / 2, false);
    s.lineTo(R - 0.003, 0.08);
    s.closePath();
    const hole = new THREE.Path();
    hole.absarc(R + 0.076, 0, 0.032, 0, TAU, true);
    s.holes.push(hole);
    solid(m, s, ang, y, 0.03, 0.002, 2);
    solid(
      m,
      polygon([
        [R - 0.002, -0.083],
        [R + 0.006, -0.079],
        [R + 0.006, 0.079],
        [R - 0.002, 0.083],
      ]),
      ang,
      y,
      0.043,
      0.002,
      3,
      0.45,
    );
  }
  return m.finish();
}

export function createConduitGeometry(): THREE.BufferGeometry {
  const m = new Mesh(),
    C = CONDUIT;
  const ring = (p: Profile, part = 0) => turn(m, v(), up, p, 40, part);
  ring([
    [C.pipeR, 0, 0.86],
    [C.pipeR, C.height, 1],
  ]);
  disk(m, v(), up, C.pipeR, C.height, 40, 0, 0);
  const rail = -Math.PI / 2,
    back = -C.railZ;
  solid(
    m,
    polygon([
      [back - C.railD / 2, 0.001],
      [back + C.railD / 2, 0.001],
      [back + C.railD / 2, C.height - 0.001],
      [back - C.railD / 2, C.height - 0.001],
    ]),
    rail,
    0,
    C.railW,
    0.001,
    2,
  );
  for (let i = 0; i < C.clampCount; i++) {
    const y = C.clampY0 + i * C.clampStep,
      lo = y - C.clampH / 2,
      hi = y + C.clampH / 2;
    for (let half = 0; half < 2; half++) {
      const start = Math.PI / 2 + half * Math.PI + 0.052,
        arc = Math.PI - 0.104;
      for (const profile of [
        [
          [C.pipeR - sink, lo, 0.36],
          [C.clampR, lo, 0.79],
        ],
        [
          [C.clampR, lo, 0.78],
          [C.clampR, hi, 0.84],
        ],
        [
          [C.clampR, hi, 0.9],
          [C.pipeR - sink, hi, 0.5],
        ],
      ] as Profile[])
        turn(m, v(), up, profile, 20, 2, { start, arc });
      for (const [a, dir] of [
        [start, -1],
        [start + arc, 1],
      ]) {
        const n = radial(a + Math.PI / 2).multiplyScalar(dir);
        const corners = [
          [C.pipeR - sink, lo],
          [C.clampR, lo],
          [C.clampR, hi],
          [C.pipeR - sink, hi],
        ].map(([r, h]) => m.vertex(polar(a, r, h), n, 2, 0.49, 0.03));
        m.quad(corners[0], corners[1], corners[2], corners[3]);
      }
    }
    for (const a of [Math.PI / 2, rail]) {
      const length = a === rail ? back - C.railD / 2 : C.clampR + 0.063,
        T = radial(a + Math.PI / 2);
      turn(
        m,
        polar(a, C.clampR + 0.033, y),
        T,
        [
          [CONDUIT_BOLT.studR, -0.006, 0.48],
          [CONDUIT_BOLT.studR, 0.006, 0.48],
        ],
        10,
        1,
      );
      for (const sign of [-1, 1]) {
        // The ear starts inside the annular band and fills the end face of the split.
        const g = new THREE.BoxGeometry(length - C.pipeR, C.clampH - 0.002, 0.018);
        g.translate((length + C.pipeR) / 2, y, sign * 0.015);
        g.rotateY(-a);
        const P = g.attributes.position,
          N = g.attributes.normal,
          I = g.index!;
        const ids = Array.from({ length: P.count }, (_, j) =>
          m.vertex(
            v().fromBufferAttribute(P, j),
            v().fromBufferAttribute(N, j),
            2,
            0.81,
            0.9 * Math.max(0, N.getY(j)),
          ),
        );
        for (let j = 0; j < I.count; j += 3)
          m.tri(ids[I.getX(j)], ids[I.getX(j + 1)], ids[I.getX(j + 2)]);
        g.dispose();
        bolt(
          m,
          polar(a, C.clampR + 0.033, y).addScaledVector(T, sign * 0.024),
          T.clone().multiplyScalar(sign),
          CONDUIT_BOLT,
          true,
          sign > 0,
        );
      }
    }
  }
  for (let i = 0; i < C.couplingCount; i++) {
    const y = C.couplingY0 + i * C.couplingStep;
    ring(
      [
        [C.couplingR - 0.012, y - 0.002, 0.38],
        [C.couplingR - 0.012, y + 0.002, 0.38],
      ],
      2,
    );
    for (const s of [-1, 1]) {
      const a = y + s * 0.002,
        b = a + s * C.couplingT;
      const profile: Profile = [
        [C.pipeR - sink, a, 0.48],
        [C.couplingR, a, 0.77],
        [C.couplingR, b, 0.86],
        [C.pipeR - sink, b, 0.62],
      ];
      if (s < 0) profile.reverse();
      for (let j = 1; j < profile.length; j++) ring([profile[j - 1], profile[j]], 2);
      for (let k = 0; k < C.couplingBolts; k++)
        bolt(
          m,
          polar((k * TAU) / C.couplingBolts, (C.pipeR + C.couplingR) / 2, b),
          v(0, s, 0),
          CONDUIT_BOLT,
          true,
          s < 0,
        );
    }
  }
  return m.finish();
}
