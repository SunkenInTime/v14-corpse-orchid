/**
 * Procedural high-craft 3D geometry for Kishou Arima's Koukaku Quinque **IXA**
 * in lance-sword form (Route V14).
 *
 * Local coordinate frame:
 *   - Origin (0, 0, 0) = center of Arima's palm grip
 *   - +Y = toward the sharp spiked pommel (+0.26 m)
 *   - -Y = down the sculpted mechanical guard and long tapered lance-blade (-1.18 m)
 *   - +Z = blade spine / trigger-guard forward side
 *
 * Vertex attributes: position, normal, uv, aAO, aEdge, aPart
 *   aPart: 0 = bare gleaming steel blade/edges, 1 = dark mechanical gun-sword housing/guard, 2 = grip wrap
 */
import * as THREE from 'three';

interface MeshBuilder {
  pos: number[];
  norm: number[];
  uv: number[];
  ao: number[];
  edge: number[];
  part: number[];
  idx: number[];
}

function createBuilder(): MeshBuilder {
  return { pos: [], norm: [], uv: [], ao: [], edge: [], part: [], idx: [] };
}

/** Add a flat-shaded or smooth faceted lofted ring stack along Y. */
function addLoft(
  b: MeshBuilder,
  rings: Array<{
    y: number;
    rx: number;
    rz: number;
    zOff?: number;
    ao: number;
    edge: number;
    part: number;
    sharp?: boolean;
  }>,
  sides: number,
  phase = 0,
  diamondFactor = 0,
): void {
  const ringVerts = (r: (typeof rings)[number], ny: number, nrScale: number): number => {
    const start = b.pos.length / 3;
    const zOff = r.zOff ?? 0;
    for (let i = 0; i <= sides; i++) {
      const u = i / sides;
      const a = phase + u * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Optional diamond/fluted cross-section for razor lance edges
      const fluting = diamondFactor > 0 ? 1 - diamondFactor * Math.abs(Math.sin(2 * a)) : 1;
      const x = ca * r.rx * fluting;
      const z = zOff + sa * r.rz * fluting;
      // Outward radial normal approximation for elliptical cross-section
      const gx = ca / Math.max(1e-4, r.rx);
      const gz = sa / Math.max(1e-4, r.rz);
      const gl = Math.hypot(gx, gz) || 1;
      const nx = (gx / gl) * nrScale;
      const nz = (gz / gl) * nrScale;
      const nl = Math.hypot(nx, ny, nz) || 1;

      b.pos.push(x, r.y, z);
      b.norm.push(nx / nl, ny / nl, nz / nl);
      b.uv.push(u, r.y);
      b.ao.push(r.ao);
      b.edge.push(r.edge);
      b.part.push(r.part);
    }
    return start;
  };

  for (let j = 0; j < rings.length - 1; j++) {
    const r0 = rings[j];
    const r1 = rings[j + 1];
    const dy = r1.y - r0.y;
    const dr = (r1.rx + r1.rz - (r0.rx + r0.rz)) * 0.5;
    const sl = Math.hypot(dy, dr) || 1;
    // Note: rings may run from +Y to -Y or -Y to +Y; keep outward normals consistent
    const sign = dy >= 0 ? 1 : -1;
    const ny = (-dr / sl) * sign;
    const nr = (dy / sl) * sign;

    const s0 = ringVerts(r0, ny, nr);
    const s1 = ringVerts(r1, ny, nr);
    for (let i = 0; i < sides; i++) {
      const a = s0 + i;
      const b0 = a + 1;
      const c = s1 + i;
      const d = c + 1;
      if (dy >= 0) {
        b.idx.push(a, c, b0, b0, c, d);
      } else {
        b.idx.push(a, b0, c, b0, d, c);
      }
    }
  }
}

/** Add a sleek mechanical box/rib/trigger-guard segment. */
function addChamferedBox(
  b: MeshBuilder,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  ao: number,
  edge: number,
  part: number,
): void {
  const faces: Array<{ n: [number, number, number]; v: Array<[number, number, number]> }> = [
    { n: [1, 0, 0], v: [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]] },
    { n: [-1, 0, 0], v: [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]] },
    { n: [0, 1, 0], v: [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]] },
    { n: [0, -1, 0], v: [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]] },
    { n: [0, 0, 1], v: [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]] },
    { n: [0, 0, -1], v: [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]] },
  ];
  for (const f of faces) {
    const base = b.pos.length / 3;
    for (const [vx, vy, vz] of f.v) {
      b.pos.push(cx + vx, cy + vy, cz + vz);
      b.norm.push(f.n[0], f.n[1], f.n[2]);
      b.uv.push(0.5, cy + vy);
      b.ao.push(ao);
      b.edge.push(edge);
      b.part.push(part);
    }
    b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

export function createIxaGeometry(): THREE.BufferGeometry {
  const b = createBuilder();

  // 1. Sharp spiked pommel (+0.115 m -> +0.265 m)
  addLoft(
    b,
    [
      { y: 0.115, rx: 0.014, rz: 0.017, ao: 0.55, edge: 0.4, part: 1 },
      { y: 0.125, rx: 0.022, rz: 0.025, ao: 0.90, edge: 0.95, part: 1 },
      { y: 0.155, rx: 0.020, rz: 0.023, ao: 0.95, edge: 0.80, part: 1 },
      { y: 0.165, rx: 0.014, rz: 0.016, ao: 0.65, edge: 0.70, part: 0 },
      { y: 0.215, rx: 0.0085, rz: 0.010, ao: 0.98, edge: 0.95, part: 0 },
      { y: 0.265, rx: 0.0012, rz: 0.0012, ao: 1.0, edge: 1.0, part: 0 },
    ],
    8,
    Math.PI / 8,
  );

  // 2. Ergonomic wrapped hilt grip (-0.095 m -> +0.115 m) with subtle ribbed grip rings
  const gripRings: Parameters<typeof addLoft>[1] = [];
  const gSteps = 16;
  for (let i = 0; i <= gSteps; i++) {
    const t = i / gSteps;
    const y = -0.095 + t * 0.21;
    const rib = Math.sin(t * Math.PI * 12) * 0.0012;
    gripRings.push({
      y,
      rx: 0.0135 + rib,
      rz: 0.0175 + rib,
      ao: 0.72 + (rib > 0 ? 0.16 : -0.10),
      edge: 0.22,
      part: 2,
    });
  }
  addLoft(b, gripRings, 14);

  // 3. Gun-sword mechanical trigger guard & side knuckle frame
  // Swept vertical guard bar on +Z side of grip
  addChamferedBox(b, 0, 0.01, 0.044, 0.0045, 0.105, 0.0045, 0.85, 0.85, 1);
  // Top & bottom brackets joining guard bar to hilt/housing
  addChamferedBox(b, 0, 0.112, 0.028, 0.006, 0.006, 0.019, 0.72, 0.75, 1);
  addChamferedBox(b, 0, -0.092, 0.028, 0.007, 0.008, 0.020, 0.72, 0.75, 1);
  // Subtle mechanical trigger inside guard
  addChamferedBox(b, 0, -0.042, 0.024, 0.003, 0.016, 0.009, 0.65, 0.80, 0);

  // 4. Sculpted mechanical Koukaku lance-guard housing (-0.31 m -> -0.095 m)
  // Faceted tapered shroud where IXA expands into shield/lance modes
  addLoft(
    b,
    [
      { y: -0.095, rx: 0.018, rz: 0.024, ao: 0.50, edge: 0.65, part: 1 },
      { y: -0.108, rx: 0.036, rz: 0.046, zOff: 0.004, ao: 0.96, edge: 1.0, part: 1 },
      { y: -0.145, rx: 0.042, rz: 0.054, zOff: 0.005, ao: 0.98, edge: 0.92, part: 1 },
      { y: -0.155, rx: 0.034, rz: 0.044, zOff: 0.004, ao: 0.42, edge: 0.85, part: 1 }, // expansion seam recess
      { y: -0.165, rx: 0.039, rz: 0.050, zOff: 0.004, ao: 0.94, edge: 0.95, part: 1 },
      { y: -0.245, rx: 0.032, rz: 0.042, zOff: 0.003, ao: 0.95, edge: 0.82, part: 1 },
      { y: -0.258, rx: 0.024, rz: 0.033, zOff: 0.002, ao: 0.45, edge: 0.88, part: 1 }, // mechanical collar groove
      { y: -0.270, rx: 0.028, rz: 0.038, zOff: 0.002, ao: 0.96, edge: 0.98, part: 0 },
      { y: -0.315, rx: 0.021, rz: 0.034, zOff: 0.001, ao: 0.92, edge: 0.90, part: 0 },
    ],
    8,
    Math.PI / 8,
    0.08,
  );

  // Lateral Koukaku mechanical fin ribs flanking the handguard
  addChamferedBox(b, 0.041, -0.185, 0.003, 0.005, 0.068, 0.011, 0.90, 0.98, 0);
  addChamferedBox(b, -0.041, -0.185, 0.003, 0.005, 0.068, 0.011, 0.90, 0.98, 0);

  // 5. Long, lethal, diamond-fluted tapered IXA lance-blade (-1.20 m -> -0.315 m)
  // Built with crisp 4-sided diamond lance geometry + subtle mechanical expansion collar steps
  const bladeRings: Parameters<typeof addLoft>[1] = [
    { y: -0.315, rx: 0.020, rz: 0.034, ao: 0.88, edge: 0.95, part: 0 },
    { y: -0.480, rx: 0.0175, rz: 0.030, ao: 0.96, edge: 0.95, part: 0 },
    // Subtle Koukaku segment seam 1
    { y: -0.490, rx: 0.0145, rz: 0.026, ao: 0.48, edge: 0.90, part: 1 },
    { y: -0.502, rx: 0.0172, rz: 0.0295, ao: 0.98, edge: 1.0, part: 0 },
    { y: -0.740, rx: 0.0135, rz: 0.0235, ao: 0.98, edge: 0.96, part: 0 },
    // Subtle Koukaku segment seam 2
    { y: -0.750, rx: 0.0110, rz: 0.020, ao: 0.48, edge: 0.90, part: 1 },
    { y: -0.762, rx: 0.0130, rz: 0.0225, ao: 0.98, edge: 1.0, part: 0 },
    { y: -0.980, rx: 0.0082, rz: 0.0145, ao: 1.0, edge: 0.98, part: 0 },
    { y: -1.110, rx: 0.0040, rz: 0.0072, ao: 1.0, edge: 1.0, part: 0 },
    { y: -1.200, rx: 0.0008, rz: 0.0010, ao: 1.0, edge: 1.0, part: 0 },
  ];
  addLoft(b, bladeRings, 4, 0, 0.18);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  geo.setAttribute('aAO', new THREE.Float32BufferAttribute(b.ao, 1));
  geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(b.edge, 1));
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(b.part, 1));
  geo.setIndex(b.idx);
  geo.computeVertexNormals();
  return geo;
}
