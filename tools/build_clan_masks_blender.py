"""Route V14 mask sculpts. Run with Blender 5.3 --background --python <this file>.

The sculpt tables use millimetres in a front elevation (x, height, projection).
The face anchor in bake-ragdoll-pile.mjs is 36 mm above the eyes.
"""

from pathlib import Path
import math
import os
import shutil
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public/corpses"
PI = np.pi
EXP = np.exp
APE = False


def world(x, h, d):
    return np.stack(np.broadcast_arrays(x, -d, h - 36), axis=-1) * 0.001


def smooth_table(values, t):
    """Piecewise cubic Hermite interpolation with non-overshooting extrema."""
    a = np.asarray(values, dtype=float)
    x, y = a[:, 0], a[:, 1]
    s = np.diff(y) / np.diff(x)
    slopes = np.r_[s[0], np.where(s[:-1] * s[1:] > 0, (s[:-1] + s[1:]) / 2, 0), s[-1]]
    i = np.clip(np.searchsorted(x, t) - 1, 0, len(x) - 2)
    dx = x[i + 1] - x[i]
    u = np.clip((t - x[i]) / dx, 0, 1)
    return (
        (1 + 2 * u) * (1 - u) ** 2 * y[i]
        + u * (1 - u) ** 2 * dx * slopes[i]
        + u * u * (3 - 2 * u) * y[i + 1]
        + u * u * (u - 1) * dx * slopes[i + 1]
    )


def width(h):
    profile = (
        [
            (-106, 1),
            (-102, 24),
            (-91, 44),
            (-69, 61),
            (-43, 78),
            (-20, 90),
            (0, 89),
            (24, 84),
            (49, 73),
            (68, 64),
            (82, 41),
            (91, 1),
        ]
        if APE
        else [
            (-98, 1),
            (-93, 24),
            (-80, 46),
            (-57, 62),
            (-36, 72),
            (-11, 80),
            (12, 83),
            (37, 80),
            (59, 68),
            (77, 46),
            (86, 1),
        ]
    )
    return smooth_table(profile, h)


def gauss(x, h, cx, ch, rx, rh):
    return EXP(-(((x - cx) / rx) ** 2) - ((h - ch) / rh) ** 2)


def stroke(x, h, points, r):
    """Distance to a tapered sculpt stroke through a sequence of design landmarks."""
    pts = np.asarray(points, float)
    tang = np.vstack([pts[1] - pts[0], (pts[2:] - pts[:-2]) / 2, pts[-1] - pts[-2]])
    dist = np.full(np.broadcast(x, h).shape, 1e8)
    for i in range(len(pts) - 1):
        a = pts[i]
        for u in (0.25, 0.5, 0.75, 1.0):
            b = (
                (1 + 2 * u) * (1 - u) ** 2 * pts[i]
                + u * (1 - u) ** 2 * tang[i]
                + u * u * (3 - 2 * u) * pts[i + 1]
                + u * u * (u - 1) * tang[i + 1]
            )
            delta = b - a
            s = np.clip(
                ((x - a[0]) * delta[0] + (h - a[1]) * delta[1]) / delta.dot(delta), 0, 1
            )
            dist = np.minimum(
                dist, (x - a[0] - s * delta[0]) ** 2 + (h - a[1] - s * delta[1]) ** 2
            )
            a = b
    return EXP(-dist / r**2)


def rear(h):
    return -66 + 36 * np.maximum(h / 91, 0) ** 2 + 87 * np.maximum(-h / 106, 0) ** 2


def face(x, h):
    k = np.abs(x)
    v = np.minimum(k / np.maximum(1, width(h)), 1)
    # The oval turns around the temples. Crown and chin tuck back in profile.
    rim = rear(h)
    lo, hi = (-106, 91) if APE else (-98, 86)
    crown = np.maximum(0, 1 - (np.maximum(h, 0) / hi) ** 3.5) ** 0.55
    chin = np.maximum(0, 1 - (np.minimum(h, 0) / lo) ** 7) ** 0.42
    depth = rim + (29 - rim) * crown * chin * np.sqrt(np.maximum(0, 1 - v**2))
    S = lambda path, r: stroke(k, h, path, r)
    G = lambda a, b, c, d: gauss(k, h, a, b, c, d)
    if APE:
        depth += 10 * G(0, 47, 57, 29) - 13 * G(42, 0, 26, 15)
        depth += 21 * S([(6, 10), (19, 13), (36, 22), (51, 23), (63, 14)], 12.5)
        depth += 12 * S([(5, 10), (9, 26), (20, 37)], 8)
        depth += 16 * S([(22, -8), (38, -15), (57, -11), (70, 0)], 8)
        depth += 19 * G(63, -19, 18, 17) - 13 * G(59, -41, 16, 22)
        depth += (
            23 * G(0, -12, 11, 20)
            + 29 * G(0, -19, 18, 11)
            + 25 * G(18, -20, 11, 10)
            + 8 * S([(5, -23), (14, -24), (23, -19), (22, -14)], 4)
        )
        depth += 43 * G(0, -51, 52, 35) + 15 * G(16, -37, 15, 13)
        depth += 18 * S([(0, -43), (14, -42), (30, -44), (40, -50), (45, -63)], 5.4)
        depth += 17 * S([(0, -85), (18, -85), (33, -79), (44, -62)], 5.6)
        depth += 31 * G(0, -85, 39, 23) + 10 * S(
            [(24, -23), (36, -32), (49, -49), (51, -64)], 6
        )
        depth -= 4 * S([(23, -27), (34, -37), (42, -49)], 2.5)
    else:
        # Long saddle and the two flat sides of the wedge are cut from one field.
        half = smooth_table(
            [
                (-98, 13),
                (-77, 27),
                (-56, 33),
                (-37, 27),
                (-15, 19),
                (5, 16),
                (40, 20),
                (86, 34),
            ],
            h,
        )
        snout = smooth_table(
            [
                (-98, 0),
                (-91, 46),
                (-80, 78),
                (-68, 86),
                (-56, 83),
                (-43, 67),
                (-18, 34),
                (8, 15),
                (47, 5),
                (86, 0),
            ],
            h,
        )
        depth += snout * np.maximum(0, 1 - (k / (half * 1.55)) ** 2.7) ** 1.85
        depth += 12 * S([(12, 6), (22, 16), (40, 29), (61, 43)], 8.2)
        depth -= 10 * G(42, 0, 20, 12)
        depth += 11 * S([(19, -9), (32, -14), (49, -12), (65, 0)], 5.8)
        depth += 12 * S([(28, -22), (45, -25), (60, -30), (73, -18)], 8)
        depth -= 9 * S([(7, -74), (21, -76), (37, -69), (48, -56)], 2.8)
        depth += 9 * EXP(-((k / 20) ** 4) - ((h + 61) / 8) ** 4) + 6 * G(13, -61, 8, 8)
        depth += 8 * S([(6, -77), (21, -75), (33, -67), (45, -54)], 5)
        depth -= 3 * S([(0, -68), (1, -72), (3, -76)], 1.8)
        depth += 12 * G(24, -67, 12, 10) + 8 * G(12, -84, 18, 6) - 4 * G(0, -71, 2.5, 6)
    # The nasal leather has a broad frontal plane. Its septum turns under
    # the bridge, while the alar rims flank the independent air passages.
    if APE:
        pad = EXP(-((k / 25) ** 4) - ((h + 20) / 9.2) ** 4)
        depth += pad * (82 - 0.014 * k * k + 0.22 * (h + 20) - depth)
        depth += 4 * S([(4, -23), (9, -26), (18, -24), (24, -19)], 2.9)
    else:
        pad = EXP(-((k / 23) ** 6) - ((h + 60) / 12.5) ** 6)
        depth += pad * (119 - 0.021 * k * k + 0.25 * (h + 60) - depth)
        depth += 3.7 * S([(3, -66), (10, -68), (19, -63), (20, -57)], 2.8)
        depth += 9 * G(19, -73, 14, 9.5)
        depth += 18 * G(0, -16, 17, 29)
        depth += 7 * S([(53, 17), (58, 25), (60, 38), (58, 51)], 9)
        depth -= 4 * S([(24, -55), (31, -45), (39, -39), (54, -35)], 3.6)
    return depth


# Dense clay pass. Both positive and negative lobes keep the compression
# creases directional; their cross sections aren't merely engraved lines.
def detail(x, h):
    k = np.abs(x)
    S = lambda path, r: stroke(k, h, path, r)
    out = np.zeros_like(k)
    if APE:
        paths = [
            [(3, 9), (6, 18), (6, 27), (12, 36)],
            [(12, 12), (17, 21), (24, 28), (29, 37)],
            [(23, 18), (29, 26), (39, 33), (48, 38)],
            [(41, 29), (53, 31), (61, 27)],
            [(1, 35), (12, 37), (26, 46), (36, 57)],
            [(2, 43), (15, 46), (27, 54)],
            [(5, 50), (15, 54), (23, 60)],
            [(17, -5), (30, -10), (45, -9), (58, -4)],
            [(25, -15), (42, -19), (56, -15), (65, -6)],
            [(50, -18), (61, -18), (71, -12)],
            [(20, -28), (30, -36), (38, -48)],
            [(30, -29), (42, -39), (50, -54), (49, -72)],
            [(38, -29), (51, -41), (58, -57)],
            [(6, -41), (9, -35), (14, -30)],
            [(0, -87), (18, -89), (30, -84)],
            [(53, 15), (62, 18), (70, 16)],
        ]
        for j, p in enumerate(paths):
            out -= 2.35 * S(p, 1.55)
            out += 2.5 * S([(a + 1, b + 2.8) for a, b in p], 2.5)
        out += (
            0.48
            * np.sin(1.1 * k + 0.21 * h)
            * np.sin(0.8 * h + 0.017 * k * h)
            * gauss(k, h, 33, 19, 53, 85)
        )
        for y in [18, 24, 30]:
            out -= 1.8 * S([(0, y - 2), (4, y), (8, y + 2)], 1.4)
    else:
        for p in [
            [(6, -51), (13, -37), (15, -21), (23, -15)],
            [(23, -18), (39, -20), (59, -28), (70, -20), (75, -9)],
            [(6, 7), (16, 23), (39, 42), (62, 62)],
            [(23, -79), (34, -74), (46, -67), (60, -61), (69, -39)],
            [(1, -73), (17, -76), (31, -73), (44, -62)],
            [(0, -53), (12, -54), (19, -57)],
        ]:
            out -= 2.8 * S(p, 1.7)
            out += 1.4 * S([(a + 0.9, b + 2.1) for a, b in p], 1.9)
        # Stitch impressions straddle the seam as it runs up the bridge.
        out -= (
            1.3
            * S([(8, -50), (15, -36), (17, -22)], 1.25)
            * (0.5 + 0.5 * np.cos(h * 1.8 + k * 0.6))
        )
    if APE:
        for p in [
            [(47, 44), (53, 49), (55, 55), (62, 60)],
            [(53, 49), (58, 51), (62, 50)],
            [(58, -22), (64, -27), (65, -35), (70, -37)],
        ]:
            out -= 1.5 * S(p, 1.0)
    else:
        seam = [(29, -70), (38, -58), (45, -44), (60, -34), (71, -22)]
        out -= 4.7 * S(seam, 2.1)
        out += 2.1 * S([(a + 1.8, b - 0.8) for a, b in seam], 1.9)
        out -= (
            1.65
            * S([(a - 2, b + 1) for a, b in seam], 1.3)
            * (0.5 + 0.5 * np.cos(1.4 * h + 0.48 * k))
        )
        out -= 3.2 * S([(55, 18), (64, 26), (65, 38), (62, 54)], 2.1)
    return out


def mesh(name, coords, faces):
    m = bpy.data.meshes.new(name)
    m.from_pydata(np.asarray(coords).tolist(), [], faces)
    m.update()
    bm = bmesh.new()
    bm.from_mesh(m)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(m)
    bm.free()
    o = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(o)
    return o


def select(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def modifier(o, kind, **kwargs):
    select(o)
    m = o.modifiers.new(kind, kind)
    for k, v in kwargs.items():
        setattr(m, k, v)
    bpy.ops.object.modifier_apply(modifier=m.name)


def surface():
    lo, hi = (-106, 91) if APE else (-98, 86)
    hs = np.linspace(lo, hi, 123)
    # Angular sampling resolves the rounded return near the cheek edge.
    theta = np.linspace(-PI / 2, PI / 2, 111)
    x = width(hs)[:, None] * np.sin(theta)
    h = np.broadcast_to(hs[:, None], x.shape)
    d = face(x, h)
    coords = world(x, h, d).reshape(-1, 3)
    n = len(theta)
    faces = [
        (i, i + 1, i + n + 1, i + n) for i in range(len(coords) - n) if i % n != n - 1
    ]
    return mesh("Facial planes", coords, faces)


def solid_back(o, inner=False):
    source_count = len(o.data.vertices)
    if inner:
        # Solidify supplies the inner wall at constant normal distance. Extend
        # that wall behind the wearer to make the subtraction die.
        outward = o.data.polygons[len(o.data.polygons) // 2].normal.y < 0
        modifier(
            o,
            "SOLIDIFY",
            thickness=0.0052 if outward else -0.0052,
            offset=-1,
            use_rim=False,
            use_quality_normals=True,
        )
    bm = bmesh.new()
    bm.from_mesh(o.data)
    if inner:
        if len(bm.verts) != 2 * source_count:
            raise ValueError("Unexpected solidify topology")
        bmesh.ops.delete(
            bm, geom=[v for v in bm.verts if v.index < source_count], context="VERTS"
        )
    rim = [e for e in bm.edges if e.is_boundary]
    extr = bmesh.ops.extrude_edge_only(bm, edges=rim)["geom"]
    for v in extr:
        if isinstance(v, bmesh.types.BMVert):
            h = v.co.z * 1000 + 36
            v.co.y = 0.18 if inner else 0.001 * (4 - rear(h))
    back = [e for e in bm.edges if e.is_boundary]
    bmesh.ops.holes_fill(bm, edges=back)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(o.data)
    bm.free()


def boolean(o, cutter):
    modifier(o, "BOOLEAN", object=cutter, operation="DIFFERENCE", solver="EXACT")
    bpy.data.objects.remove(cutter, do_unlink=True)


def rings(name, coords, closed=False):
    a = np.asarray(coords)
    rows, n, _ = a.shape
    faces = [
        (i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j)
        for i in range(rows - 1)
        for j in range(n)
    ]
    if closed:
        faces.extend(
            ((rows - 1) * n + j, (rows - 1) * n + (j + 1) % n, (j + 1) % n, j)
            for j in range(n)
        )
    else:
        faces.extend(
            [tuple(reversed(range(n))), tuple(range((rows - 1) * n, rows * n))]
        )
    return mesh(name, a.reshape(-1, 3), faces)


def pinna(sign):
    t = np.linspace(0, 1, 52)[:, None]
    a = np.linspace(0, 2 * PI, 72, endpoint=False)[None, :]
    w = (1 - t) ** 0.70 * (23 + 14 * np.sin(t * PI))
    x = sign * (57 + 17 * t + w * np.cos(a))
    h = 29 + 130 * t + 4 * np.cos(a) * (1 - t)
    # Rolled helix with scooped concha; the root is buried in the temporal plane.
    d = (
        -23
        - 17 * t
        - 7 * (1 - t) * np.cos(a)
        + np.maximum(np.sin(a), 0)
        * (17 - 28 * np.maximum(np.sin(a), 0) ** 4)
        * (1 - t) ** 0.55
    )
    d += np.minimum(0, np.sin(a)) * 19 * (1 - t) ** 0.7
    return rings("Rolled pinna", world(x, h, d))


def join(objects):
    select(objects[0])
    for o in objects:
        o.select_set(True)
    bpy.ops.object.join()
    return objects[0]


def contour(points, n=4):
    pts = np.asarray(points, float)
    out = []
    for i, a in enumerate(pts):
        b = pts[(i + 1) % len(pts)]
        m = (b - pts[i - 1]) * 0.46
        v = (pts[(i + 2) % len(pts)] - a) * 0.46
        for u in np.arange(n) / n:
            out.append(
                (1 + 2 * u) * (1 - u) ** 2 * a
                + u * (1 - u) ** 2 * m
                + u * u * (3 - 2 * u) * b
                + u * u * (u - 1) * v
            )
    return np.array(out).T


def aperture(shell, name, p, parts, backing=True):
    x, h = contour(p)
    cutter = rings(name + " die", [world(x, h, -120), world(x, h, 160)])
    boolean(shell, cutter)
    if backing:
        cx, ch = np.mean(x), np.mean(h)
        # Cup starts at the underside of the cut edge and recedes to its center.
        rows = []
        for t in (1.045, 0.79, 0.47, 0.18):
            xx = cx + t * (x - cx)
            hh = ch + t * (h - ch)
            rim_d = face(x, h) + detail(x, h)
            # Follow the facial envelope so the eye well clears the wearer.
            d = (
                t * rim_d
                + (1 - t) * np.mean(rim_d)
                - 3.8
                - (1 - t * t) * (15 if name == "Gape" else 5)
            )
            rows.append(world(xx, hh, d))
        # Close the non-viewing side behind the bowl. This makes the inner
        # facing visible even to a renderer with back-face culling enabled.
        rear_ring = rows[0].copy()
        rear_ring[:, 1] = max(row[:, 1].max() for row in rows) + 0.001
        cup = rings(name + " shadow", [rear_ring, *rows])
        modifier(cup, "TRIANGULATE")
        modifier(cup, "DECIMATE", ratio=0.36)
        parts.append((cup, 2))
    return x, h


def tooth(sign, x, h, size, length, direction, kind):
    # Cross-sections change from gum-line root to blade. Tips curl into the gape.
    a = np.linspace(0, 2 * PI, 9, endpoint=False)
    rows = []
    for t in (0, 0.24, 0.55, 0.83, 1):
        if kind == "canine":
            w = (1 - t) ** 0.68 + 0.018
        elif kind == "incisor":
            w = (1 + 0.13 * np.sin(PI * t)) * (1 - 0.12 * t)
        else:
            w = (1 - 0.24 * t) * (1 - 0.77 * max(0, (t - 0.64) / 0.36))
        cx = sign * (x - (4.5 if kind == "canine" else 0.6) * t * t)
        ch = h + direction * length * t
        cd = (
            float(face(np.array(x), np.array(h)))
            - 2
            + 2 * np.sin(PI * t)
            - (5 if kind == "canine" else -1.6) * t * t
        )
        xx = cx + size * w * np.sign(np.cos(a)) * abs(np.cos(a)) ** 0.73
        hh = ch + 0.7 * np.cos(a) * t
        dd = cd + size * 0.72 * w * (1 - 0.58 * t if kind == "incisor" else 1) * np.sin(
            a
        )
        rows.append(world(xx, hh, dd))
    enamel = rings(kind, rows)
    modifier(enamel, "SUBSURF", levels=1)
    modifier(enamel, "TRIANGULATE")
    modifier(enamel, "DECIMATE", ratio=86 / len(enamel.data.polygons))
    return enamel


def hardware(sign, parts):
    # Strap keeper conforms to the return surface; ring is swept on the side.
    c = np.array([sign * 70.0, -45.0, -39.0])  # x, elevation, projection
    u = np.array([sign * 0.25, 1.0, 0.12])
    v = np.array([sign * 0.15, -0.12, 1.0])
    xx, hh = contour(
        [(-10, -4), (-10, 5), (-7, 8), (8, 8), (10, 5), (10, -4), (7, -7), (-7, -7)], 3
    )
    line = c + xx[:, None] * u + hh[:, None] * v
    rows = []
    for i, p in enumerate(line):
        tangent = line[(i + 1) % len(line)] - line[i - 1]
        tangent /= np.linalg.norm(tangent)
        normal = np.cross(u, v)
        normal /= np.linalg.norm(normal)
        cross = np.cross(tangent, normal)
        a = np.linspace(0, 2 * PI, 8, endpoint=False)
        q = p + 1.65 * (np.cos(a)[:, None] * normal + np.sin(a)[:, None] * cross)
        rows.append(world(*q.T))
    obj = rings("Forged keeper", rows, closed=True)
    modifier(obj, "TRIANGULATE")
    modifier(obj, "DECIMATE", ratio=0.62)
    parts.append((obj, 3))
    q = c + np.array([-sign * 2, 0, 0])
    tab = mesh(
        "Cheek strap",
        [
            world(*(q + u * i + v * j + np.array([sign * l, 0, 0])))
            for l in (-3, 1)
            for j in (-22, 6)
            for i in (-7, 7)
        ],
        [
            (0, 1, 3, 2),
            (4, 6, 7, 5),
            (0, 4, 5, 1),
            (2, 3, 7, 6),
            (0, 2, 6, 4),
            (1, 5, 7, 3),
        ],
    )
    modifier(tab, "BEVEL", width=0.0015, segments=2)
    parts.append((tab, 0))


def sculpt():
    shell = surface()
    cavity = shell.copy()
    cavity.data = shell.data.copy()
    bpy.context.collection.objects.link(cavity)
    solid_back(cavity, True)
    solid_back(shell)
    if not APE:
        shell = join([shell, pinna(-1), pinna(1)])
    shell.data.remesh_voxel_size = 0.00185
    select(shell)
    bpy.ops.object.voxel_remesh()
    modifier(
        shell,
        "LAPLACIANSMOOTH",
        iterations=3,
        lambda_factor=0.24,
        use_volume_preserve=False,
    )
    cavity.data.remesh_voxel_size = 0.0016
    select(cavity)
    bpy.ops.object.voxel_remesh()
    boolean(shell, cavity)
    # Rebuild the Boolean seam before opening the sockets. This also resolves
    # sub-voxel chips at the chin and at the ends of the ear roots.
    shell.data.remesh_voxel_size = 0.00155
    select(shell)
    bpy.ops.object.voxel_remesh()
    parts = [(shell, int(APE))]
    eye = (
        [(16, 0), (24, 6), (39, 12), (51, 11), (57, 5), (50, -1), (36, -5), (23, -4)]
        if APE
        else [
            (18, -2),
            (30, 7),
            (46, 13),
            (56, 10),
            (60, 6),
            (50, -1),
            (36, -6),
            (24, -5),
        ]
    )
    nostril = (
        [(7, -22), (11, -17), (18, -14), (22, -15), (21, -19), (16, -22), (10, -24)]
        if APE
        else [(4, -61), (7, -57), (14, -56), (17, -58), (14, -61), (8, -64)]
    )
    for sign in (-1, 1):
        for name, loop in [("Orbit", eye), ("Naris", nostril)]:
            aperture(shell, name, [(sign * x, h) for x, h in loop], parts)
    if APE:
        side = [
            (0, -46),
            (15, -45),
            (30, -47),
            (39, -52),
            (41, -60),
            (36, -71),
            (28, -78),
            (16, -81),
            (0, -82),
        ]
        xx, hh = aperture(
            shell, "Gape", side + [(-x, h) for x, h in side[-2:0:-1]], parts
        )
        # The alveolar roll follows the jaw in depth, behind the turned lip.
        # Fuse it back into the lip before the final smoothing pass.
        xx = xx * 0.978
        hh = -64 + (hh + 64) * 0.946
        dd = face(xx, hh) - 3.1
        gum = []
        for i, (x0, h0, d0) in enumerate(zip(xx, hh, dd)):
            v = np.array(
                [hh[(i + 1) % len(hh)] - hh[i - 1], xx[i - 1] - xx[(i + 1) % len(xx)]]
            )
            v /= np.linalg.norm(v)
            a = np.linspace(0, 2 * PI, 10, endpoint=False)
            r = (4.1 + 0.60 * np.cos(x0 * 0.62)) * np.cos(a)
            gum.append(world(x0 + v[0] * r, h0 + v[1] * r, d0 + 3.7 * np.sin(a)))
        shell = join([shell, rings("Alveolar ridge", gum, closed=True)])
        for sign in (-1, 1):
            for direction, stations in [
                (
                    -1,
                    [
                        (5.7, -43, 5.7, 9.8, "incisor"),
                        (16.8, -43, 5.1, 9, "incisor"),
                        (27, -45, 5.4, 22, "canine"),
                        (35, -48, 3.3, 8, "molar"),
                        (39, -52, 2.8, 7, "molar"),
                    ],
                ),
                (
                    1,
                    [
                        (4.5, -83.8, 4.4, 7.3, "incisor"),
                        (13.6, -83, 4.25, 7.4, "incisor"),
                        (24, -80, 4, 14, "canine"),
                        (31, -77, 3.2, 7, "molar"),
                        (36, -72, 2.7, 6, "molar"),
                    ],
                ),
            ]:
                for x, h, w, l, kind in stations:
                    parts.append((tooth(sign, x, h, w, l, direction, kind), 3))
    else:
        for s in (-1, 1):
            slit = [
                (14, -78),
                (24, -77),
                (36, -72),
                (44, -62),
                (48, -61),
                (44, -69),
                (33, -76),
                (23, -80),
            ]
            aperture(shell, "Jaw vent", [(s * x, h) for x, h in slit], parts)
            hardware(s, parts)
    # Roll a small radius onto the openings and remove boolean slivers before
    # sculpting wrinkles. A final remesh after the wrinkles would erase them.
    shell.data.remesh_voxel_size = 0.00125
    select(shell)
    bpy.ops.object.voxel_remesh()
    modifier(shell, "SMOOTH", factor=0.68, iterations=3)
    coords = np.empty(len(shell.data.vertices) * 3, np.float32)
    shell.data.vertices.foreach_get("co", coords)
    xyz = coords.reshape(-1, 3)
    x, h, d = xyz[:, 0] * 1000, xyz[:, 2] * 1000 + 36, -xyz[:, 1] * 1000
    weight = np.clip((26 - np.abs(d - face(x, h))) / 13, 0, 1)
    xyz[:, 1] -= 0.001 * weight * detail(x, h)
    shell.data.vertices.foreach_set("co", coords)
    shell.data.update()

    # Triangulate boolean n-gons before budgeting the shell and secondary details.
    modifier(shell, "TRIANGULATE")
    extra = sum(sum(len(f.vertices) - 2 for f in o.data.polygons) for o, _ in parts[1:])
    target = max(4600, 8300 - extra)
    modifier(shell, "DECIMATE", ratio=min(1, target / len(shell.data.polygons)))
    shell.data.validate()
    bm = bmesh.new()
    bm.from_mesh(shell.data)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.000002)
    bm.to_mesh(shell.data)
    bm.free()
    # Pull the lip perimeter and its dentition as a single sculpt region.
    # Moving the entire region keeps the gumline attached through the snarl.
    if APE:
        for o, _ in parts:
            arr = np.empty(len(o.data.vertices) * 3, np.float32)
            o.data.vertices.foreach_get("co", arr)
            p = arr.reshape(-1, 3)
            x, h = p[:, 0] * 1000, p[:, 2] * 1000 + 36
            p[:, 0] *= 1 + 0.34 * EXP(-((x / 61) ** 6) - ((h + 60) / 41) ** 4)
            height = smooth_table(
                [
                    (-110, -108),
                    (-89, -90),
                    (-81, -82),
                    (-45, -29),
                    (-22, -3),
                    (0, 17),
                    (24, 37),
                    (54, 59),
                    (91, 76),
                ],
                h,
            )
            p[:, 2] = (height - 36) * 0.001
            o.data.vertices.foreach_set("co", arr)
            o.data.update()
    # Give the base_body crown clearance at the actual face anchor. The
    # cheeks retain their original projection around the wearer's temples.
    for o, _ in parts:
        arr = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get("co", arr)
        p = arr.reshape(-1, 3)
        lift = np.clip((p[:, 2] - 0.009) / 0.027, 0, 1) ** 2
        p[:, 1] -= 0.023 * lift * np.clip((p[:, 1] + 0.013) / 0.044, 0, 1)
        if not APE:
            # Allow for the smallest worn instance at the jaw hinge and chin.
            lower = EXP(-(((p[:, 2] + 0.112) / 0.032) ** 2))
            p[:, 0] *= 1 + 0.065 * lower
            p[:, 1] -= 0.006 * lower
            p[:, 2] -= 0.004 * np.clip((-p[:, 2] - 0.100) / 0.032, 0, 1)
        if APE:
            p[:, 2] += (
                0.007
                * lift
                * EXP(-((p[:, 0] / 0.054) ** 2) - ((p[:, 1] - 0.007) / 0.078) ** 2)
            )
        o.data.vertices.foreach_set("co", arr)
        o.data.update()
    return parts


def bake(parts):
    # One shared BVH includes occlusion between the teeth, lips and inset cups.
    all_v = []
    all_f = []
    for o, _ in parts:
        m = o.data
        off = len(all_v)
        all_v.extend(v.co.copy() for v in m.vertices)
        all_f.extend([tuple(off + i for i in f.vertices) for f in m.polygons])
    tree = BVHTree.FromPolygons(all_v, all_f)
    for o, part in parts:
        m = o.data
        for f in m.polygons:
            f.use_smooth = True
        modifier(
            o,
            "WEIGHTED_NORMAL",
            mode="FACE_AREA_WITH_ANGLE",
            weight=20,
            keep_sharp=True,
        )
        adj = [[] for _ in m.vertices]
        for e in m.edges:
            a, b = e.vertices
            adj[a].append(b)
            adj[b].append(a)
        col = m.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="POINT")
        for v, neighbors in zip(m.vertices, adj):
            n = v.normal.normalized()
            p = v.co
            u = n.orthogonal().normalized()
            w = n.cross(u)
            occ = 0
            for i in range(20):
                z = (i + 0.5) / 20
                r = math.sqrt(1 - z * z)
                a = i * 2.399963
                direction = n * z + r * (u * math.cos(a) + w * math.sin(a))
                _, _, _, dist = tree.ray_cast(p + n * 0.00019, direction, 0.036)
                if dist is not None:
                    occ += 1 - dist / 0.036
            turn = sum((n - m.vertices[j].normal).length for j in neighbors) / max(
                1, len(neighbors)
            )
            bend = sum(
                (p - m.vertices[j].co).normalized().dot(n) for j in neighbors
            ) / max(1, len(neighbors))
            x, h, d = p.x * 1000, p.z * 1000 + 36, -p.y * 1000
            stain = gauss(x, h, -24, -65, 12, 19) + 0.46 * gauss(x, h, 35, -45, 7, 26)
            blood = min(
                0.75, stain * (0.24 + 0.14 * math.sin(x * 0.68 + h * 0.17))
            ) * float(d > 0)
            col.data[v.index].color = (
                part / 3,
                max(0.02, 1 - occ / 20),
                blood,
                min(1, turn * 0.9 + max(0, bend) * 1.3),
            )
        m.color_attributes.active_color = col


def connect_relief(material, image):
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    sampler = nodes.new("ShaderNodeTexImage")
    sampler.image = image
    normals = nodes.new("ShaderNodeNormalMap")
    links.new(sampler.outputs["Color"], normals.inputs["Color"])
    links.new(normals.outputs["Normal"], nodes.get("Principled BSDF").inputs["Normal"])


def tooling(parts):
    """Tangent relief for features smaller than a decimated triangle."""
    size = 768
    u = (np.arange(size, dtype=np.float32) + 0.5) / size
    columns = 1024
    lateral = (np.arange(columns, dtype=np.float32) + 0.5) / columns
    x, h = np.meshgrid(lateral * 360 - 180, u * 280 - 112)
    k = np.abs(x)
    rng = np.random.default_rng(142 if APE else 140)

    def grain(period):
        # Smooth random lattice, in millimetres, independent of render size.
        fx = (x + 180) / period
        fy = (h + 112) / period
        i = fx.astype(int)
        j = fy.astype(int)
        fx = fx - i
        fy = fy - j
        fx = fx * fx * (3 - 2 * fx)
        fy = fy * fy * (3 - 2 * fy)
        lattice = rng.uniform(-1, 1, (j.max() + 2, i.max() + 2))
        return (1 - fy) * ((1 - fx) * lattice[j, i] + fx * lattice[j, i + 1]) + fy * (
            (1 - fx) * lattice[j + 1, i] + fx * lattice[j + 1, i + 1]
        )

    relief = 0.09 * grain(0.63) + 0.10 * grain(1.65)
    drift = grain(3)
    if APE:
        # Compression wrinkles stack under the orbit and fan over the muzzle.
        folds = [
            [(19, 13), (31, 8), (45, 10), (57, 17)],
            [(33, 5), (46, 6), (59, 13)],
            [(47, 2), (57, 5), (65, 12)],
            [(50, -2), (61, 0), (69, 6)],
            [(7, 4), (15, 8), (21, 7)],
            [(7, -9), (16, -8), (25, -1)],
            [(6, -11), (13, -13), (23, -8), (28, -2)],
            [(6, -25), (10, -18), (15, -14)],
            [(17, -26), (22, -19), (28, -15)],
            [(29, -14), (40, -24), (48, -40)],
            [(36, -13), (46, -22), (55, -39)],
            [(43, -11), (53, -20), (59, -30)],
            [(6, 27), (8, 37), (15, 45)],
            [(14, 30), (20, 41), (33, 50)],
            [(27, 37), (34, 45), (46, 51)],
            [(43, 39), (51, 43), (59, 41)],
        ]
        for p in folds:
            relief -= 0.86 * stroke(k + 0.27 * drift, h, p, 0.64)
            relief += 0.65 * stroke(k, h, [(a + 0.8, b + 1.4) for a, b in p], 1.1)
        for p in [
            [(48, 49), (51, 54), (50, 57), (55, 61), (56, 66)],
            [(50, 57), (46, 60), (46, 63)],
            [(-61, -20), (-64, -27), (-62, -31), (-65, -39)],
        ]:
            relief -= 0.72 * stroke(x + drift * 0.29, h, p, 0.45)
    else:
        # Paired tool lines and oblique saddle stitches follow the leather
        # panel borders. Each stitch dives back into two awl holes.
        panels = [
            [(5, -52), (12, -45), (15, -31), (20, -19)],
            [(27, -69), (35, -56), (43, -41), (59, -31), (72, -17)],
            [(53, 16), (63, 23), (67, 36), (62, 52)],
            [(10, 13), (20, 27), (39, 43), (57, 59)],
        ]
        for path in panels:
            relief -= 1.2 * stroke(k, h, path, 0.64)
            relief += 0.90 * stroke(k, h, [(a + 1.2, b - 0.4) for a, b in path], 0.8)
            pts = np.array(path)
            distance = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
            for t in np.arange(2, distance[-1] - 1, 3.7):
                xx = np.interp(t, distance, pts[:, 0]) - 1.8
                yy = np.interp(t, distance, pts[:, 1])
                dx = k - xx
                dy = h - yy
                relief += 0.72 * EXP(
                    -(((dx - 0.48 * dy) / 0.45) ** 2) - (dy / 1.22) ** 2
                )
                relief -= 0.74 * gauss(k, h, xx + 0.52, yy + 1.06, 0.56, 0.49)
        relief += 0.26 * grain(0.81) * gauss(k, h, 0, -61, 21, 8)
    # A clear margin provides a neutral texel for the teeth and metal parts.
    relief[:8, :8] = 0
    dy, dx = np.gradient(relief * 0.72, 280 / size, 360 / columns)
    normal = np.stack([-dx, -dy, np.ones_like(dx)], axis=-1)
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    rgba = np.ones((size, columns, 4), np.float32)
    rgba[:, :, :3] = 0.5 + 0.5 * normal
    image = bpy.data.images.new(
        "Resin grain" if APE else "Tooled leather",
        columns,
        size,
        alpha=False,
        is_data=True,
    )
    image.pixels.foreach_set(rgba.ravel())
    image.update()
    image.pack()
    mat = bpy.data.materials.new("Route V14 surface")
    mat.use_nodes = True
    connect_relief(mat, image)
    shell = parts[0][0]
    for o, _ in parts:
        m = o.data
        uv = m.uv_layers.new(name="Tooling")
        for poly in m.polygons:
            for i in poly.loop_indices:
                v = m.vertices[m.loops[i].vertex_index].co
                # Unroll the temple return to preserve grain size in profile.
                lateral = v.x * 1000
                side = min(1, max(0, (abs(lateral) - 40) / 35))
                lateral += math.copysign(side * max(0, 10 + 1000 * v.y), lateral)
                uv.data[i].uv = (
                    ((lateral + 180) / 360, (v.z * 1000 + 148) / 280)
                    if o == shell
                    else (0.003, 0.003)
                )
        m.materials.append(mat)


def export():
    parts = sculpt()
    print("Baking", sum(len(o.data.vertices) for o, _ in parts), "vertices", flush=True)
    bake(parts)
    tooling(parts)
    name = "ape" if APE else "dober"
    # A single primitive allows the runtime to instance each complete mask.
    o = join([o for o, _ in parts])
    surface_material = bpy.data.materials["Route V14 surface"]
    o.data.materials.clear()
    o.data.materials.append(surface_material)
    for polygon in o.data.polygons:
        polygon.material_index = 0
    o.name = "Maen" if APE else "Kuroinu"
    o.data.calc_loop_triangles()
    print(
        name, len(o.data.loop_triangles), "triangles", tuple(o.dimensions), flush=True
    )
    bpy.ops.export_scene.gltf(
        filepath=str(ASSETS / f"mask-{name}.glb"),
        export_format="GLB",
        use_selection=True,
        export_normals=True,
        export_attributes=True,
        export_yup=True,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=True,
        export_active_vertex_color_when_no_material=True,
    )


def studio_material(o):
    # glTF COLOR_0 carries data. Decode the same part IDs for the studio study.
    m = o.data
    src = m.color_attributes.active_color
    dst = m.color_attributes.new(
        name="Studio pigments", type="FLOAT_COLOR", domain=src.domain
    )
    src = m.color_attributes.get(src.name)
    colors = [
        (0.022, 0.024, 0.028),
        (0.145, 0.046, 0.029),
        (0.0018, 0.0012, 0.001),
        (0.78, 0.61, 0.39) if APE else (0.28, 0.27, 0.24),
    ]
    for i, item in enumerate(src.data):
        r, ao, blood, fold = item.color
        rgb = (
            np.array(colors[min(3, round(r * 3))])
            * (0.17 + 0.83 * ao**1.7)
            * (1 + 0.18 * fold)
        )
        dst.data[i].color = (
            *((1 - blood) * rgb + blood * np.array([0.11, 0.018, 0.010])),
            1,
        )
    mat = bpy.data.materials.new("Museum light study")
    mat.use_nodes = True
    nt = mat.node_tree
    bs = nt.nodes.get("Principled BSDF")
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = dst.name
    nt.links.new(vc.outputs["Color"], bs.inputs["Base Color"])
    bs.inputs["Roughness"].default_value = 0.64 if APE else 0.55
    bs.inputs["Specular IOR Level"].default_value = 0.24
    # The studio shader uses the tooling texture embedded in the GLB.
    tone = nt.nodes.new("ShaderNodeMixRGB")
    tone.blend_type = "MULTIPLY"
    tone.inputs[0].default_value = 0.36
    nt.links.new(vc.outputs["Color"], tone.inputs[1])
    cloud = nt.nodes.new("ShaderNodeTexNoise")
    cloud.inputs["Scale"].default_value = 32
    nt.links.new(cloud.outputs["Fac"], tone.inputs[2])
    nt.links.new(tone.outputs[0], bs.inputs["Base Color"])
    relief = next(
        n.image for n in m.materials[0].node_tree.nodes if n.type == "TEX_IMAGE"
    )
    connect_relief(mat, relief)
    m.materials.clear()
    m.materials.append(mat)
    trap = bpy.data.materials.new("Unlit interior felt")
    trap.use_nodes = True
    felt = trap.node_tree.nodes.get("Principled BSDF")
    felt.inputs["Base Color"].default_value = (0.003, 0.002, 0.002, 1)
    felt.inputs["Roughness"].default_value = 1
    felt.inputs["Specular IOR Level"].default_value = 0.015
    m.materials.append(trap)
    for f in m.polygons:
        i = f.vertices[0] if src.domain == "POINT" else f.loop_start
        if round(src.data[i].color[0] * 3) == 2:
            f.material_index = 1


def aim(o, point):
    o.rotation_euler = (Vector(point) - o.location).to_track_quat("-Z", "Y").to_euler()


def render_row(tmp):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    name = "ape" if APE else "dober"
    bpy.ops.import_scene.gltf(filepath=str(ASSETS / f"mask-{name}.glb"))
    for o in list(bpy.context.scene.objects):
        if o.type == "MESH":
            studio_material(o)
    s = bpy.context.scene
    s.render.engine = "CYCLES" if os.getenv("MASK_CPU") else "BLENDER_EEVEE"
    s.cycles.samples = 20
    s.cycles.use_denoising = True
    s.eevee.taa_render_samples = 24
    s.world = bpy.data.worlds.new("Slate")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (
        0.23,
        0.245,
        0.26,
        1,
    )
    s.world.node_tree.nodes["Background"].inputs[1].default_value = 1.1

    def light(pos, power, color, size):
        bpy.ops.object.light_add(type="AREA", location=pos)
        o = bpy.context.object
        o.data.energy = power
        o.data.shape = "DISK"
        o.data.size = size
        o.data.color = color
        aim(o, (0, 0, -0.025))

    light((-0.22, -0.26, 0.35), 4, (1, 0.88, 0.77), 0.23)
    light((0.33, -0.17, 0.06), 1.1, (0.73, 0.85, 1), 0.25)
    light((0.06, 0.23, 0.26), 4.5, (1, 0.87, 0.75), 0.17)
    light((-0.18, -0.20, -0.18), 0.7, (1, 0.76, 0.63), 0.16)
    bpy.ops.object.camera_add()
    cam = bpy.context.object
    s.camera = cam
    cam.data.type = "ORTHO"
    cam.data.clip_start = 0.005
    cam.data.ortho_scale = 0.294 if not APE else 0.228
    size = int(os.getenv("MASK_TILE", "800"))
    s.render.resolution_x = size
    s.render.resolution_y = size
    for j, (yaw, elev) in enumerate([(0, 2), (36, 8), (83, 2), (-25, -16)]):
        a, b = np.radians([yaw, elev])
        target = Vector((0, -0.005, -0.007 if not APE else -0.044))
        cam.location = target + 0.60 * Vector(
            (np.sin(a) * np.cos(b), -np.cos(a) * np.cos(b), np.sin(b))
        )
        # Keep the crown in frame when viewed from below.
        if j == 3:
            target.z += 0.006
        aim(cam, target)
        s.render.filepath = str(tmp / f"{name}-{j}.png")
        bpy.ops.render.render(write_still=True)


def sheet(tmp):
    import subprocess

    dest = ROOT / "preview-shots/v2/blender-masks-v2.png"
    labels = ("Front", "Three-quarter left", "Profile", "Low angle")
    tiles = []
    for file_name, clan in [("dober", "Black Dober"), ("ape", "Devil Ape")]:
        for j, view in enumerate(labels):
            tiles.extend(
                ["-label", f"{clan}   /   {view}", str(tmp / f"{file_name}-{j}.png")]
            )
    subprocess.run(
        [
            "montage",
            "-font",
            "DejaVu-Sans",
            "-pointsize",
            "16",
            "-fill",
            "#e0dfdc",
            "-background",
            "#363839",
            *tiles,
            "-tile",
            "4x2",
            "-geometry",
            "+2+5",
            str(dest),
        ],
        check=True,
    )
    shutil.copyfile(dest, "/tmp/blender-masks-v2.png")


if __name__ == "__main__":
    for APE in (False, True):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        export()
    with tempfile.TemporaryDirectory() as scratch:
        for APE in (False, True):
            render_row(Path(scratch))
        sheet(Path(scratch))
