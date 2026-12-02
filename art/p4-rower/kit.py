"""Geometry kit shared by the rower scripts (copied from art/p3-sled/sledlib.py: bmesh container,
path sweep, lathe, bevelled box). Game coordinates in, Blender axes out (x, -z, y)."""

import bmesh
import bpy
import json
import math
import os
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
LIBRARY = json.load(open(os.path.join(HERE, '..', 'materials', 'materials.json')))['materials']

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


