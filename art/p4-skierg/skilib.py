"""Geometry kit for the P4 SkiErg (Blender 5.x), built on the P3 sled kit.

Everything is modelled in GAME coordinates (x right, y up, +z toward the player, -z push
direction, 1 unit = 1 m, pivot on the floor at the sled centre) and converted to Blender axes
(x, -z, y) only when an object is created, so the glTF export lands back in game axes.

The same builder runs twice: level 'high' makes the bake source (dense tubes, 3-segment bevels,
tread, bolts, grip ridges, twisted rope) and level 'low' makes the hand-budgeted game mesh
(few sides, 3 mm chamfers, only the silhouette-relevant forms). Detail that the low mesh leaves
out comes back through the baked atlas (colour times ambient occlusion).
"""

import bmesh
import bpy
import json
import math
import os
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
LIBRARY = json.load(open(os.path.join(HERE, '..', 'materials', 'materials.json')))['materials']

# How shiny the game renderer shows each library material (vertex colour channel 0, see
# src/render/equipment.js: roughness = mix(0.9, 0.3, shine), metalness = shine * 0.6).
SHINE = {
    'steel_black': 0.75,
    'housing': 0.5,
    'steel_chrome': 1.0,
    'plastic_monitor': 0.4,
    'rubber_black': 0.08,
    'nylon_grey': 0.0,
    'led_white': 0.3,
    'screen': 0.7,
}
# Slot names that are the same library material seen differently (shine / source wear only).
ALIAS = {'housing': 'steel_black', 'screen': 'plastic_monitor'}

# Where the three exported parts sit while baking, so their rays never see each other.
BAKE_OFFSET = {'frame': (0, 0, 0), 'handle': (3, 0, 0), 'cord': (6, 0, 0)}

LOD = {
    'high': dict(sides=40, rr_steps=4, bevel_w=0.004, bevel_seg=3, ring=160, detail=True),
    'low': dict(sides=12, rr_steps=2, bevel_w=0.003, bevel_seg=1, ring=40, detail=False),
}


def to_blender(p):
    return (p[0], -p[2], p[1])


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_linear(h):
    h = h.lstrip('#')
    return tuple(srgb_to_linear(int(h[i : i + 2], 16) / 255) for i in (0, 2, 4))


# ---- mesh container --------------------------------------------------------------------------


class Mesh:
    """A bmesh in game coordinates with named material slots."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []

    def slot(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def face(self, verts, mat):
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return None
        f.material_index = self.slot(mat)
        return f

    def absorb(self, other, mat):
        """Copy another bmesh in (keeping its per-face material index = 0 -> mat)."""
        lookup = {v: self.bm.verts.new(v.co) for v in other.verts}
        for f in other.faces:
            nf = self.bm.faces.new([lookup[v] for v in f.verts])
            nf.material_index = self.slot(mat)

    def finish(self, sharp_deg=38.0, offset=(0, 0, 0)):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        limit = math.radians(sharp_deg)
        for e in bm.edges:
            if len(e.link_faces) == 2:
                e.smooth = e.calc_face_angle(0) < limit
            else:
                e.smooth = True
        for f in bm.faces:
            f.smooth = True
        for v in bm.verts:
            v.co = Vector(to_blender((v.co.x + offset[0], v.co.y + offset[1], v.co.z + offset[2])))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(self.name)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        obj['mats'] = self.mats
        return obj


# ---- path and sweep --------------------------------------------------------------------------


def arc_pts(centre, radius, a0, a1, steps, plane='yz'):
    """Points on an arc (angles in radians) in the yz or xz plane around `centre` (x, y, z)."""
    out = []
    for i in range(steps + 1):
        a = a0 + (a1 - a0) * i / steps
        c, s = math.cos(a) * radius, math.sin(a) * radius
        if plane == 'yz':
            out.append(Vector((centre[0], centre[1] + s, centre[2] + c)))
        elif plane == 'xy':
            out.append(Vector((centre[0] + c, centre[1] + s, centre[2])))
        else:
            out.append(Vector((centre[0] + c, centre[1], centre[2] + s)))
    return out


def fillet(points, radius, steps):
    """Round the interior corners of a polyline with arcs of the given radius."""
    pts = [Vector(p) for p in points]
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        d0, d1 = (a - b).normalized(), (c - b).normalized()
        ang = d0.angle(d1)
        t = radius / math.tan(ang / 2)
        p0, p1 = b + d0 * t, b + d1 * t
        mid = (d0 + d1).normalized()
        centre = b + mid * (radius / math.sin(ang / 2))
        v0, v1 = (p0 - centre).normalized(), (p1 - centre).normalized()
        sweep = v0.angle(v1)
        axis = v0.cross(v1).normalized()
        for k in range(steps + 1):
            q = Matrix.Rotation(sweep * k / steps, 3, axis)
            out.append(centre + (q @ v0) * radius)
    out.append(pts[-1])
    return out


class Path:
    def __init__(self, pts):
        self.pts = [Vector(p) for p in pts]
        self.cum = [0.0]
        for a, b in zip(self.pts, self.pts[1:]):
            self.cum.append(self.cum[-1] + (b - a).length)
        self.length = self.cum[-1]

    def seg(self, s):
        for i in range(len(self.pts) - 1):
            if s <= self.cum[i + 1] + 1e-9:
                return i
        return len(self.pts) - 2

    def at(self, s):
        i = self.seg(s)
        a, b = self.pts[i], self.pts[i + 1]
        t = (s - self.cum[i]) / max(1e-9, (self.cum[i + 1] - self.cum[i]))
        tangent = (b - a).normalized()
        # At a joint use the mean tangent so the rings of an arc line up.
        for j in range(1, len(self.pts) - 1):
            if abs(s - self.cum[j]) < 1e-9:
                tangent = ((self.pts[j] - self.pts[j - 1]).normalized() + (self.pts[j + 1] - self.pts[j]).normalized()).normalized()
        return a.lerp(b, min(1, max(0, t))), tangent


def rounded_rect(w, h, r, steps):
    """Profile (side, up) points of a rounded rectangle, counter clockwise."""
    pts = []
    corners = [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)]
    for cx, cy, a0 in corners:
        for k in range(steps + 1):
            a = math.radians(a0 + 90 * k / steps)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def circle(r, sides):
    return [(r * math.cos(2 * math.pi * i / sides), r * math.sin(2 * math.pi * i / sides)) for i in range(sides)]


def sweep(mesh, path, profile, stations=None, mat='steel_black', mat_fn=None, caps=True, up=(0, 1, 0), start_ends=None, end_ends=None):
    """Loft `profile` (list of (side, up)) along `path`.

    stations: list of (s, scale) ring positions by arc length (default: the path joints);
    duplicate s values make a hard step. mat_fn(s_mid, profile_index) picks each quad's material.
    start_ends / end_ends: list of (offset along tangent, scale) that round off an open end.
    """
    if stations is None:
        stations = [(s, 1.0) for s in path.cum]
    else:
        # the joints always get a ring so arcs stay round
        have = {round(s, 6) for s, _ in stations}
        stations = list(stations)
        for s in path.cum:
            if round(s, 6) not in have:
                stations.append((s, None))
        stations.sort(key=lambda t: t[0])
        last = 1.0
        fixed = []
        for s, k in stations:
            if k is None:
                k = last
            fixed.append((s, k))
            last = k
        stations = fixed
    rings, ring_s = [], []
    U = Vector(up)
    prev_t = None

    def make_ring(p, t, scale, U):
        side = t.cross(U).normalized()
        n = len(profile)
        sa, sb = (scale, scale) if not isinstance(scale, tuple) else scale
        return [mesh.bm.verts.new(p + side * a * sa + U * b * sb) for a, b in profile]

    frames = []
    for s, k in stations:
        p, t = path.at(s)
        if prev_t is not None:
            U = (U - t * U.dot(t)).normalized()
        else:
            U = (U - t * U.dot(t)).normalized()
        prev_t = t
        frames.append((p, t, k, U.copy()))
    # end rounding rings
    seq = []
    if start_ends:
        p, t, k, Uu = frames[0]
        for off, sc in reversed(start_ends):
            seq.append((p - t * off, t, sc * k, Uu, frames[0][0]))
    for i, (p, t, k, Uu) in enumerate(frames):
        seq.append((p, t, k, Uu, p))
    if end_ends:
        p, t, k, Uu = frames[-1]
        for off, sc in end_ends:
            seq.append((p + t * off, t, sc * k, Uu, p))
    s_list = []
    ss = [s for s, _ in stations]
    for i, (p, t, k, Uu, ref) in enumerate(seq):
        rings.append(make_ring(p, t, k, Uu))
    # arc length for each ring in seq
    n_start = len(start_ends) if start_ends else 0
    for i in range(len(seq)):
        if i < n_start:
            s_list.append(ss[0] - 1e-3 * (n_start - i))
        elif i < n_start + len(ss):
            s_list.append(ss[i - n_start])
        else:
            s_list.append(ss[-1] + 1e-3 * (i - n_start - len(ss) + 1))
    n = len(profile)
    for i in range(len(rings) - 1):
        smid = 0.5 * (s_list[i] + s_list[i + 1])
        for j in range(n):
            m = mat_fn(smid, j) if mat_fn else mat
            mesh.face([rings[i][j], rings[i][(j + 1) % n], rings[i + 1][(j + 1) % n], rings[i + 1][j]], m)
    if caps:
        m0 = mat_fn(s_list[0], 0) if mat_fn else mat
        m1 = mat_fn(s_list[-1], 0) if mat_fn else mat
        mesh.face(rings[0], m0)
        mesh.face(list(reversed(rings[-1])), m1)
    return rings


def lathe(mesh, profile, segs, centre=(0, 0, 0), mat='steel_black', mat_fn=None, closed=True):
    """Revolve a (radius, height) profile about the vertical axis through `centre`.

    closed=True treats the profile as a closed loop (a solid ring cross-section); points with
    radius 0 collapse onto the axis.
    """
    cx, cy, cz = centre
    rings = []
    for r, y in profile:
        if r < 1e-9:
            rings.append([mesh.bm.verts.new((cx, cy + y, cz))] * segs)
        else:
            rings.append([mesh.bm.verts.new((cx + r * math.cos(2 * math.pi * i / segs), cy + y, cz + r * math.sin(2 * math.pi * i / segs))) for i in range(segs)])
    last = len(profile) if closed else len(profile) - 1
    for j in range(last):
        a, b = rings[j], rings[(j + 1) % len(profile)]
        m = mat_fn(j) if mat_fn else mat
        for i in range(segs):
            i2 = (i + 1) % segs
            quad = [a[i], a[i2], b[i2], b[i]]
            uniq = []
            for v in quad:
                if v not in uniq:
                    uniq.append(v)
            if len(uniq) >= 3:
                mesh.face(uniq, m)


def box(mesh, centre, size, mat, bevel, segs, skip=(), rot=None):
    """A bevelled box. skip: faces to drop ('-y' hidden underside, ...)."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    for v in tmp.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
    if bevel > 0:
        bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=bevel, offset_type='OFFSET', segments=segs, profile=0.5, affect='EDGES')
    if rot is not None:
        bmesh.ops.rotate(tmp, verts=tmp.verts, cent=(0, 0, 0), matrix=rot)
    for v in tmp.verts:
        v.co += Vector(centre)
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    drop = []
    for f in tmp.faces:
        n = f.normal
        for s in skip:
            axis = {'x': 0, 'y': 1, 'z': 2}[s[1]]
            sign = -1 if s[0] == '-' else 1
            if n[axis] * sign > 0.99:
                drop.append(f)
    if drop:
        bmesh.ops.delete(tmp, geom=drop, context='FACES_ONLY')
    mesh.absorb(tmp, mat)
    tmp.free()


def hex_bolt(mesh, centre, radius, height, mat, normal='y', detail=True):
    """A hex head bolt standing on a surface; centre is the base of the head."""
    segs = 6
    prof = [(radius, 0), (radius, height * 0.7), (radius * 0.82, height)] if detail else [(radius, 0), (radius * 0.92, height)]
    tmp = bmesh.new()
    lathe(_Tmp(tmp), prof + [(0, height)], segs, closed=False)
    if normal == 'x+':
        rot = Matrix.Rotation(-math.pi / 2, 3, 'Z')
    elif normal == 'x-':
        rot = Matrix.Rotation(math.pi / 2, 3, 'Z')
    elif normal == 'z+':
        rot = Matrix.Rotation(math.pi / 2, 3, 'X')
    elif normal == 'z-':
        rot = Matrix.Rotation(-math.pi / 2, 3, 'X')
    else:
        rot = None
    # bottom cap omitted: the head sits on the surface
    if rot is not None:
        bmesh.ops.rotate(tmp, verts=tmp.verts, cent=(0, 0, 0), matrix=rot)
    for v in tmp.verts:
        v.co += Vector(centre)
    mesh.absorb(tmp, mat)
    tmp.free()


class _Tmp:
    """Adapter so lathe() can fill a bare bmesh."""

    def __init__(self, bm):
        self.bm = bm

    def face(self, verts, mat):
        try:
            self.bm.faces.new(verts)
        except ValueError:
            pass


# ---- the SkiErg ------------------------------------------------------------------------------

# Dimensions (metres). Anchors follow the renderer contract (tests/anchors.test.js); the sizes
# that come from Concept2 (stand footprint 60 x 127 cm, wall mount 48-52 x 40.6 x 216 cm) are in
# docs/equipment-reference.md. Everything else here is a stylised estimate and marked as such in
# art/p4-skierg/qa.md.
RAIL_X = 0.275  # rail centre; outer width 0.60 m = manufacturer stand width
RAIL_W, RAIL_H = 0.05, 0.045
STAND_Z0, STAND_Z1 = -0.10, 1.17  # 1.27 m deep stand
RAIL_Y = 0.012 + RAIL_H / 2
DECK_TOP = 0.052
HOUSING_C = (0.0, 2.05, 0.03)
BAR_Y, BAR_Z = 2.365, 0.04
PULLEY_X, PULLEY_Y, PULLEY_Z = 0.48, 2.27, 0.15
MON_C = (0.0, 1.52, 0.18)
MON_FRONT = 0.205


def lathe_axis(mesh, profile, segs, centre, axis, mat=None, mat_fn=None):
    """Revolve a closed (radius, offset) loop about the z or x axis through `centre`."""
    cx, cy, cz = centre
    rings = []
    for r, h in profile:
        if r < 1e-9:
            p = (cx, cy, cz + h) if axis == 'z' else (cx + h, cy, cz)
            rings.append([mesh.bm.verts.new(p)] * segs)
            continue
        ring = []
        for i in range(segs):
            c, s = math.cos(2 * math.pi * i / segs) * r, math.sin(2 * math.pi * i / segs) * r
            p = (cx + c, cy + s, cz + h) if axis == 'z' else (cx + h, cy + c, cz + s)
            ring.append(mesh.bm.verts.new(p))
        rings.append(ring)
    n = len(profile)
    for j in range(n):
        a, b = rings[j], rings[(j + 1) % n]
        m = mat_fn(j) if mat_fn else mat
        for i in range(segs):
            i2 = (i + 1) % segs
            uniq = []
            for v in (a[i], a[i2], b[i2], b[i]):
                if v not in uniq:
                    uniq.append(v)
            if len(uniq) >= 3:
                mesh.face(uniq, m)


def cyl(mesh, centre, r, length, axis, mat, sides, bevel=0.002):
    h = length / 2
    b = min(bevel, r * 0.5, h * 0.5)
    prof = [(0, -h), (r - b, -h), (r, -h + b), (r, h - b), (r - b, h), (0, h)] if b > 0 else [(0, -h), (r, -h), (r, h), (0, h)]
    lathe_axis(mesh, prof, sides, centre, axis, mat=mat)


def build(level):
    P = LOD[level]
    hi = level == 'high'
    parts = {'frame': Mesh('frame'), 'handle': Mesh('handle'), 'cord': Mesh('cord')}
    F = parts['frame']
    bw, bs = P['bevel_w'], P['bevel_seg']
    rr = 0.007 if hi else 0.006

    # -- stand base: two rails and three cross tubes as one welded loop, rubber deck, feet --------
    ry = RAIL_Y
    loop = fillet(
        [Vector((-RAIL_X, ry, STAND_Z0 + 0.025)), Vector((RAIL_X, ry, STAND_Z0 + 0.025)), Vector((RAIL_X, ry, STAND_Z1 - 0.025)),
         Vector((-RAIL_X, ry, STAND_Z1 - 0.025)), Vector((-RAIL_X, ry, STAND_Z0 + 0.025)), Vector((RAIL_X, ry, STAND_Z0 + 0.025))],
        0.04, 5 if hi else 3,
    )
    loop = loop[len(loop) // 12:]
    sweep(F, Path(loop + [loop[0]]), rounded_rect(RAIL_W, RAIL_H, rr, P['rr_steps']), mat='steel_black', up=(0, 1, 0), caps=False)
    for z in (0.52,):
        sweep(F, Path([Vector((-RAIL_X, ry, z)), Vector((RAIL_X, ry, z))]), rounded_rect(0.04, 0.035, 0.005, P['rr_steps']), mat='steel_black', up=(0, 1, 0))
    deck_z0, deck_z1 = STAND_Z0 + 0.05, STAND_Z1 - 0.05
    box(F, (0, DECK_TOP - 0.004, (deck_z0 + deck_z1) / 2), (2 * RAIL_X - RAIL_W + 0.01, 0.008, deck_z1 - deck_z0), 'rubber_black', bw * 0.6, bs, skip=('-y',))
    if hi:
        rib = 0.0035
        for ix in range(-6, 7):
            for iz in range(0, 32):
                cx, cz = ix * 0.036, 0.20 + iz * 0.0295 + (0.0148 if ix % 2 else 0)
                if abs(cx) < 0.225 and 0.12 < cz < 0.98 + 0.0:
                    for ang in (45, -45):
                        r = Matrix.Rotation(math.radians(ang), 3, 'Y')
                        box(F, (cx, DECK_TOP + 0.0012, cz), (0.020, rib, 0.0045), 'rubber_black', 0.0008, 1, rot=r)
    for sx in (-1, 1):
        for z in (STAND_Z0 + 0.06, STAND_Z1 - 0.06):
            lathe(F, [(0, 0), (0.026, 0), (0.027, 0.003), (0.027, 0.012), (0, 0.012)], 12 if not hi else 28, centre=(sx * RAIL_X, 0, z), mat='rubber_black', closed=False)
        # cap on the rail ends
        box(F, (sx * RAIL_X, ry, STAND_Z1 + 0.003), (RAIL_W * 0.96, RAIL_H * 0.9, 0.006), 'rubber_black', 0.002, 1)

    # -- column ----------------------------------------------------------------------------------
    foot_y = RAIL_Y + RAIL_H / 2
    box(F, (0, foot_y + 0.006, 0.0), (0.17, 0.012, 0.15), 'steel_black', bw, bs, skip=('-y',))
    for dx in (-0.06, 0.06):
        for dz in (-0.05, 0.05):
            hex_bolt(F, (dx, foot_y + 0.012, dz), 0.0065, 0.005, 'steel_chrome', detail=hi)
    sweep(F, Path([Vector((0, foot_y + 0.012, 0)), Vector((0, 2.10, 0))]), rounded_rect(0.09, 0.07, 0.012, P['rr_steps']), mat='steel_black', up=(0, 0, 1))
    # collar where the column meets the foot plate and a slim front rib
    box(F, (0, foot_y + 0.07, 0.0), (0.108, 0.115, 0.088), 'steel_black', bw, bs)
    # rear diagonal braces from the column to the rail ends
    for sx in (-1, 1):
        a = Vector((sx * 0.02, 0.95, -0.036))
        b = Vector((sx * RAIL_X * 0.75, foot_y + 0.01, STAND_Z0 + 0.03))
        sweep(F, Path([a, b]), rounded_rect(0.032, 0.026, 0.005, P['rr_steps']), mat='steel_black', up=(0, 1, 0),
              start_ends=[(0.003, 0.9)], end_ends=[(0.003, 0.9)])

    # -- flywheel housing -----------------------------------------------------------------------
    hs = P['ring']
    prof = [(0, -0.095), (0.230, -0.095), (0.246, -0.084), (0.25, -0.068), (0.25, 0.060), (0.246, 0.080), (0.236, 0.090), (0.224, 0.090),
            (0.214, 0.080), (0.214, 0.035)]
    for r in (0.17, 0.12, 0.07):
        prof += [(r + 0.006, 0.035), (r + 0.006, 0.077), (r + 0.003, 0.082), (r - 0.003, 0.082), (r - 0.006, 0.077), (r - 0.006, 0.035)]
    prof += [(0.05, 0.035), (0.05, 0.090), (0.045, 0.098), (0, 0.098)]
    # drop the duplicate points where a floor segment would run backwards
    clean = [prof[0]]
    for p in prof[1:]:
        if abs(p[0] - clean[-1][0]) > 1e-9 or abs(p[1] - clean[-1][1]) > 1e-9:
            clean.append(p)
    lathe_axis(F, clean, hs, HOUSING_C, 'z', mat_fn=lambda j: 'housing')
    # radial spokes across the recessed floors
    nsp = 12
    for i in range(nsp):
        a = 2 * math.pi * (i + 0.5) / nsp
        rm = (0.05 + 0.214) / 2
        box(F, (HOUSING_C[0] + rm * math.cos(a), HOUSING_C[1] + rm * math.sin(a), HOUSING_C[2] + 0.052), (0.168, 0.011, 0.040), 'housing',
            0.0015 if hi else 0.0012, 1, rot=Matrix.Rotation(a, 3, 'Z'))
    # hub cap
    cyl(F, (HOUSING_C[0], HOUSING_C[1], HOUSING_C[2] + 0.1), 0.034, 0.012, 'z', 'steel_chrome', 24 if not hi else 64, 0.0025)
    if hi:
        # twelve screws round the front rim and a washer ring
        for i in range(12):
            a = 2 * math.pi * i / 12
            hex_bolt(F, (HOUSING_C[0] + 0.23 * math.cos(a), HOUSING_C[1] + 0.23 * math.sin(a), HOUSING_C[2] + 0.09), 0.0045, 0.003, 'steel_chrome', normal='z+')
    # neck from housing to the top beam and the beam itself
    box(F, (0, 2.315, 0.04), (0.16, 0.08, 0.08), 'steel_black', bw, bs)
    sweep(F, Path([Vector((-0.515, BAR_Y, BAR_Z)), Vector((0.515, BAR_Y, BAR_Z))]), rounded_rect(0.07, 0.065, 0.01, P['rr_steps']), mat='steel_black', up=(0, 1, 0),
          start_ends=[(0.004, 0.92)], end_ends=[(0.004, 0.92)])
    # cord pulleys: bracket with a chrome wheel whose lowest point is the cord exit (anchor)
    for sx in (-1, 1):
        px = sx * PULLEY_X
        box(F, (px, 2.335, 0.115), (0.07, 0.10, 0.09), 'steel_black', bw, bs)
        cyl(F, (px, PULLEY_Y + 0.04, PULLEY_Z), 0.04, 0.026, 'x', 'steel_chrome', 26 if not hi else 64, 0.003)
        # groove ring of the wheel and a retaining pin
        cyl(F, (px, PULLEY_Y + 0.04, PULLEY_Z), 0.016, 0.040, 'x', 'steel_black', 12 if not hi else 32, 0.002)
        hex_bolt(F, (px + sx * 0.035, 2.335, 0.115), 0.011, 0.005, 'steel_chrome', normal='x+' if sx > 0 else 'x-', detail=hi)

    # -- damper lever on the right side of the housing ------------------------------------------
    box(F, (0.253, 1.93, 0.0), (0.008, 0.075, 0.10), 'steel_black', 0.002, 1)
    cyl(F, (0.2635, 1.93, -0.005), 0.012, 0.012, 'x', 'steel_chrome', 12 if not hi else 28, 0.002)
    box(F, (0.268, 1.93 + 0.012, 0.027), (0.012, 0.016, 0.075), 'rubber_black', 0.003, 1, rot=Matrix.Rotation(math.radians(-18), 3, 'X'))
    if hi:
        for k in range(10):
            a = math.radians(-60 + k * 13)
            box(F, (0.2575, 1.93 + 0.034 * math.sin(a) * 0.6 - 0.006, 0.0 + 0.036 * math.cos(a)), (0.0025, 0.002, 0.005 + (k % 2) * 0.003), 'led_white', 0.0003, 1)

    # -- monitor on its arm ----------------------------------------------------------------------
    box(F, (0, MON_C[1], 0.1), (0.06, 0.07, 0.13), 'steel_black', bw, bs)
    box(F, MON_C, (0.21, 0.17, 0.05), 'plastic_monitor', bw, bs)
    sw, sh = 0.158, 0.098
    box(F, (0, MON_C[1] + 0.012, MON_FRONT + 0.0004), (sw, sh, 0.0036), 'screen', 0.0012, 1)
    if hi:
        sy = MON_C[1] + 0.012
        # generic pace bars and header ticks on the glass, dimmed in the source material
        for k in range(14):
            box(F, (-0.062 + k * 0.0095, sy - 0.036 + 0.0045 * ((k * 5) % 4), MON_FRONT + 0.0024), (0.0055, 0.006 + 0.0045 * ((k * 5) % 4), 0.0012), 'led_white', 0.0003, 1)
        for k in range(4):
            box(F, (-0.066 + k * 0.022, sy + 0.04, MON_FRONT + 0.0024), (0.015, 0.0035, 0.0012), 'led_white', 0.0003, 1)
    for k in range(5):
        box(F, (-0.072 + k * 0.036, MON_C[1] - 0.0725, MON_FRONT + 0.0025), (0.024, 0.0105, 0.0065), 'rubber_black', 0.0022 if hi else 0.002, 1)
    # small status LED
    box(F, (0.088, MON_C[1] + 0.062, MON_FRONT + 0.0016), (0.006, 0.006, 0.0026), 'led_white', 0.0005, 1)

    # -- handle: pivot mid-grip, axis along y, anchor handle.cord at the cord eye ---------------
    H = parts['handle']
    hsd = 16 if not hi else 56
    hp = [(0.0, -0.080), (0.020, -0.080), (0.024, -0.076), (0.024, -0.072), (0.0185, -0.070), (0.018, -0.066)]
    if hi:
        yy = -0.062
        while yy < 0.056:
            hp += [(0.0182, yy), (0.0172, yy + 0.003)]
            yy += 0.0075
    else:
        hp += [(0.0183, -0.02), (0.0183, 0.02)]
    hp += [(0.0175, 0.062), (0.021, 0.066), (0.021, 0.078), (0.0125, 0.084), (0.011, 0.090), (0.0, 0.090)]
    grip_lo, grip_hi = 4, len(hp) - 7
    # revolve about y: build with the generic lathe (closed loop)
    lathe(H, hp, hsd, centre=(0, 0, 0), mat_fn=lambda j: 'rubber_black' if 4 <= j <= len(hp) - 7 else 'steel_black', closed=True)
    ring_pts = arc_pts((0.0, 0.092, 0.0), 0.0155, 0, 2 * math.pi, 22 if hi else 10, plane='yz')
    sweep(H, Path(ring_pts + [ring_pts[0]]), circle(0.0035, 10 if hi else 6), mat='steel_chrome', up=(1, 0, 0), caps=False)

    # -- cord: unit length along +y ---------------------------------------------------------------
    C = parts['cord']
    if hi:
        for k in range(3):
            pts = []
            for i in range(0, 161):
                t = i / 160
                a = 2 * math.pi * (k / 3 + 6.0 * t)
                pts.append(Vector((0.0032 * math.cos(a), t, 0.0032 * math.sin(a))))
            sweep(C, Path(pts), circle(0.0034, 8), mat='nylon_grey', up=(0, 0, 1), start_ends=[(0.002, 0.6)], end_ends=[(0.002, 0.6)])
    else:
        sweep(C, Path([Vector((0, 0, 0)), Vector((0, 1, 0))]), circle(0.0048, 6), mat='nylon_grey', up=(0, 0, 1), caps=False)

    return parts


def anchors():
    return {
        'pulley_L': (-PULLEY_X, PULLEY_Y, PULLEY_Z),
        'pulley_R': (PULLEY_X, PULLEY_Y, PULLEY_Z),
        'counter': (0.0, 1.52, 0.2),
        'handle.cord': (0.0, 0.108, 0.0),
    }


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
