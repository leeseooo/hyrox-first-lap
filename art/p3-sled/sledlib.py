"""Geometry kit for the P3 push sled (Blender 5.x).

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
    'steel_black': 0.8,
    'steel_chrome': 1.0,
    'paint_yellow': 0.45,
    'rubber_black': 0.08,
    'urethane_grey': 0.22,
    'nylon_grey': 0.0,
}

# Where the three exported parts sit while baking, so their rays never see each other.
BAKE_OFFSET = {'sled': (0, 0, 0), 'plate': (3, 0, 0), 'rope': (6, 0, 0)}

LOD = {
    'high': dict(
        tube_sides=32, rr_steps=4, bevel_w=0.004, bevel_seg=3, arc_steps=14, lathe_seg=120,
        detail=True,
    ),
    'low': dict(
        tube_sides=14, rr_steps=2, bevel_w=0.003, bevel_seg=1, arc_steps=6, lathe_seg=36,
        detail=False,
    ),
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


# ---- the sled --------------------------------------------------------------------------------

# Dimensions (metres). Sources and confirmation state are in docs/equipment-reference.md.
RUNNER_X = 0.25
RUNNER_W, RUNNER_H = 0.070, 0.050
RAIL_W, RAIL_H = 0.045, 0.045
REAR_Z, FRONT_Z = 0.50, -0.30
POST_Z, POST_X = 0.45, 0.25
BAR_Y = 1.26
POST_R = 0.0235
DECK_Y = 0.080
PLATE_Y = 0.12


def build(level):
    P = LOD[level]
    hi = level == 'high'
    parts = {'sled': Mesh('sled'), 'plate': Mesh('plate'), 'rope': Mesh('rope')}
    S = parts['sled']
    sides = P['tube_sides']
    bw, bs = P['bevel_w'], P['bevel_seg']

    # -- runners: bent flat bar with a rubber shoe, rounded yellow nose --------------------
    nose_r = 0.22
    nose_a = math.radians(64)
    cy = RUNNER_H / 2
    for side in (-1, 1):
        x = side * RUNNER_X
        pts = [Vector((x, cy, REAR_Z))]
        # arc in the yz plane: centre above the end of the straight, rotating toward -z
        steps = P['arc_steps']
        for i in range(steps + 1):
            a = nose_a * i / steps
            pts.append(Vector((x, cy + nose_r * (1 - math.cos(a)), FRONT_Z - nose_r * math.sin(a))))
        # a short straight lead-out so the tip finishes cleanly
        d = (pts[-1] - pts[-2]).normalized()
        pts.append(pts[-1] + d * 0.03)
        path = Path(pts)
        prof = rounded_rect(RUNNER_W, RUNNER_H, 0.007 if hi else 0.006, P['rr_steps'])
        nose_s = path.cum[-1] - 0.17

        def runner_mat(s, j, prof=prof, nose_s=nose_s):
            a, b = prof[j]
            a2, b2 = prof[(j + 1) % len(prof)]
            if s > nose_s:
                return 'paint_yellow'
            return 'rubber_black' if (b + b2) / 2 < -0.002 else 'steel_black'

        sweep(
            S, path, prof, mat_fn=runner_mat, up=(0, 1, 0),
            stations=[(0, 1.0), (nose_s, 1.0)],
            start_ends=[(0.003, 0.9)],
            end_ends=[(0.006, 0.85), (0.011, 0.6), (0.014, 0.3)],
        )
        # chrome bolt heads through the runner side
        if hi:
            for z in (0.40, 0.0, -0.20):
                hex_bolt(S, (x + side * RUNNER_W / 2, 0.03, z), 0.008, 0.004, 'steel_chrome', 'x+' if side > 0 else 'x-')

    # -- frame: one welded rectangular tube loop and the deck plate ---------------------------
    rail_y = RUNNER_H + RAIL_H / 2
    z_rear, z_front = REAR_Z - RAIL_W / 2, FRONT_Z
    loop_pts = fillet(
        [Vector((-POST_X, rail_y, z_front)), Vector((POST_X, rail_y, z_front)), Vector((POST_X, rail_y, z_rear)), Vector((-POST_X, rail_y, z_rear)), Vector((-POST_X, rail_y, z_front)), Vector((POST_X, rail_y, z_front))],
        0.035, P['arc_steps'] // 2,
    )
    # the polyline starts and ends mid-edge so the closing seam sits on a straight run
    loop_pts = loop_pts[len(loop_pts) // 10 :]
    sweep(S, Path(loop_pts + [loop_pts[0]]), rounded_rect(RAIL_W, RAIL_H, 0.008 if hi else 0.006, P['rr_steps']), mat='steel_black', up=(0, 1, 0), caps=False)
    box(S, (0, DECK_Y - 0.004, 0.0888), (2 * POST_X - RAIL_W, 0.008, z_rear - z_front - RAIL_W), 'steel_black', bw * 0.6, bs, skip=('-y',))
    if hi:
        # diamond tread: crossed low ribs on the deck, left out of the low mesh (baked instead)
        rib = 0.0035
        for ix in range(-5, 6):
            for iz in range(-9, 10):
                cx, cz = ix * 0.036, 0.08 + iz * 0.036 + (0.018 if ix % 2 else 0)
                if abs(cx) < 0.215 and -0.255 < cz < 0.43:
                    for ang in (45, -45):
                        r = Matrix.Rotation(math.radians(ang), 3, 'Y')
                        box(S, (cx, DECK_Y + 0.0012, cz), (0.020, rib, 0.0045), 'steel_black', 0.0008, 1, rot=r)

    # -- plate horn on a pedestal ------------------------------------------------------------
    ped = [(0, DECK_Y), (0.098, DECK_Y), (0.103, DECK_Y + 0.004), (0.103, PLATE_Y - 0.012), (0.095, PLATE_Y - 0.004), (0.085, PLATE_Y), (0, PLATE_Y)]
    lathe(S, ped, P['lathe_seg'] // 2, centre=(0, 0, 0), mat='steel_black', closed=False)
    horn = [(0.0215, PLATE_Y), (0.0215, 0.395), (0.0225, 0.398), (0.0225, 0.412), (0.0215, 0.415), (0.0215, 0.43), (0.019, 0.4385), (0.012, 0.445), (0, 0.447)]
    lathe(S, horn, 28 if hi else 14, mat_fn=lambda j: 'paint_yellow' if 2 <= j <= 3 else 'steel_chrome', closed=False)
    if hi:
        # screw thread rings low on the horn and a cross hole pin
        pass

    # -- push frame: two posts and the handle bar as one bent tube ---------------------------
    corner = 0.07
    raw = [Vector((-POST_X, RAIL_H + RUNNER_H, POST_Z)), Vector((-POST_X, BAR_Y, POST_Z)), Vector((POST_X, BAR_Y, POST_Z)), Vector((POST_X, RAIL_H + RUNNER_H, POST_Z))]
    path = Path(fillet(raw, corner, P['arc_steps'] // 2 + 2))
    base_y = RAIL_H + RUNNER_H
    def yl(y):
        return y - base_y

    joints = [path.cum[i] for i, p in enumerate(path.pts) if abs(p.y - BAR_Y) < 1e-6]
    s_total = path.length
    sleeve_lo, sleeve_hi = 0.792, 1.158
    collar = 0.012
    stations = [(0.0, 1.0)]
    r_sleeve = 1.13  # rubber sleeve radius scale
    r_collar = 1.22

    def add_sleeve(s0, s1, ridges):
        stations.extend([(s0 - collar, 1.0), (s0 - collar, r_collar), (s0, r_collar), (s0, r_sleeve)])
        if ridges:
            n = int((s1 - s0) / 0.006)
            for k in range(1, n):
                s = s0 + (s1 - s0) * k / n
                stations.append((s, r_sleeve * (1.0 + 0.012 * math.cos(k * math.pi))))
        stations.extend([(s1, r_sleeve), (s1, r_collar), (s1 + collar, r_collar), (s1 + collar, 1.0)])

    # left post
    add_sleeve(yl(sleeve_lo), yl(sleeve_hi), hi)
    bar_l, bar_r = joints[0], joints[-1]
    mid = (bar_l + bar_r) / 2
    grip_half = 0.135
    stations.extend([(mid - grip_half - collar, 1.0), (mid - grip_half - collar, r_collar), (mid - grip_half, r_collar), (mid - grip_half, r_sleeve)])
    yb = 0.045  # yellow tape band half width
    stations.extend([(mid - yb, r_sleeve), (mid - yb, r_sleeve * 1.02), (mid + yb, r_sleeve * 1.02), (mid + yb, r_sleeve)])
    stations.extend([(mid + grip_half, r_sleeve), (mid + grip_half, r_collar), (mid + grip_half + collar, r_collar), (mid + grip_half + collar, 1.0)])
    # right post (descending): s runs from s_total down in y
    s_r_top = s_total - yl(sleeve_hi)
    s_r_bot = s_total - yl(sleeve_lo)
    add_sleeve(s_r_top, s_r_bot, hi)
    stations.append((s_total, 1.0))

    spans = [
        (yl(sleeve_lo) - collar, yl(sleeve_lo), 'paint_yellow'),
        (yl(sleeve_lo), yl(sleeve_hi), 'rubber_black'),
        (yl(sleeve_hi), yl(sleeve_hi) + collar, 'paint_yellow'),
        (mid - grip_half - collar, mid - grip_half, 'paint_yellow'),
        (mid - grip_half, mid - yb, 'rubber_black'),
        (mid - yb, mid + yb, 'paint_yellow'),
        (mid + yb, mid + grip_half, 'rubber_black'),
        (mid + grip_half, mid + grip_half + collar, 'paint_yellow'),
        (s_r_top - collar, s_r_top, 'paint_yellow'),
        (s_r_top, s_r_bot, 'rubber_black'),
        (s_r_bot, s_r_bot + collar, 'paint_yellow'),
    ]

    def frame_mat(s, j):
        for a, b, m in spans:
            if a - 1e-6 <= s <= b + 1e-6:
                return m
        return 'steel_black'

    # drop unsorted ordering issues: sort stations by s, stable
    stations = sorted(stations, key=lambda t: t[0])
    # the steel segment between sleeve ends uses the base radius; fix up step ordering
    sweep(S, path, circle(POST_R, sides), stations=stations, mat_fn=frame_mat, up=(0, 0, 1),
          start_ends=[(0.003, 0.9)], end_ends=[(0.003, 0.9)])

    # post base plates with four bolts each
    for side in (-1, 1):
        box(S, (side * POST_X, RUNNER_H + RAIL_H + 0.006, POST_Z), (0.085, 0.012, 0.115), 'steel_black', bw, bs, skip=('-y',))
        for dx in (-0.027, 0.027):
            for dz in (-0.04, 0.04):
                hex_bolt(S, (side * POST_X + dx, RUNNER_H + RAIL_H + 0.012, POST_Z + dz), 0.0065, 0.005, 'steel_chrome', detail=hi)

    # diagonal braces to the frame
    for side in (-1, 1):
        a = Vector((side * POST_X, 0.60, POST_Z - 0.01))
        b = Vector((side * POST_X, RUNNER_H + RAIL_H - 0.004, 0.06))
        sweep(S, Path([a, b]), circle(0.0165, max(10, sides // 2)), mat='steel_black', up=(1, 0, 0),
              start_ends=[(0.003, 0.9)], end_ends=[(0.003, 0.9)])
        box(S, (side * POST_X, RUNNER_H + RAIL_H + 0.004, 0.06), (0.05, 0.008, 0.06), 'steel_black', bw * 0.6, bs, skip=('-y',))

    # -- front bumper: a yellow tube through both runner noses -------------------------------
    a_b = math.radians(46)
    by = cy + nose_r * (1 - math.cos(a_b))
    bz = FRONT_Z - nose_r * math.sin(a_b)
    sweep(S, Path([Vector((-RUNNER_X - 0.025, by + 0.012, bz)), Vector((RUNNER_X + 0.025, by + 0.012, bz))]), circle(0.0155, sides // 2 + 2), mat='paint_yellow', up=(0, 1, 0),
          start_ends=[(0.004, 0.8)], end_ends=[(0.004, 0.8)])

    # -- tow tab, D-ring and the rope loop ---------------------------------------------------
    box(S, (0, 0.062, 0.525), (0.012, 0.05, 0.075), 'steel_black', bw * 0.7, bs)
    ring_c = (0, 0.088, 0.552)
    ring_pts = arc_pts(ring_c, 0.032, 0, 2 * math.pi, 28 if hi else 16, plane='xy')
    ring_pts = [Vector((p.x, p.y, ring_c[2] + (p.z - ring_c[2]))) for p in ring_pts]
    # arc_pts 'xy' uses centre z; the ring plane is XY (axis along z)
    ring_path = Path(ring_pts)
    sweep(S, ring_path, circle(0.0065, 10 if hi else 6), mat='steel_chrome', up=(0, 0, 1), caps=False)
    # rope loop hanging through the ring, lying out on the floor
    loop_w, loop_r = 0.036, 0.0145
    l0, l1 = Vector((0, 0.058, 0.556)), Vector((0, 0.020, 0.745))
    ax = (l1 - l0).normalized()
    side_v = Vector((1, 0, 0))
    loop = []
    n = 10 if hi else 6
    for i in range(n + 1):  # far semicircle
        a = math.pi * i / n
        loop.append(l1 + side_v * math.cos(a) * loop_w + ax * math.sin(a) * loop_w * 0.9)
    for i in range(n + 1):  # near semicircle
        a = math.pi + math.pi * i / n
        loop.append(l0 + side_v * math.cos(a) * loop_w + ax * math.sin(a) * loop_w * 0.9)
    loop.append(loop[0])
    sweep(S, Path(loop), circle(loop_r, 8 if hi else 6), mat='nylon_grey', up=(0, 1, 0), caps=False)

    # -- plate (one, the game stacks it) ----------------------------------------------------
    PL = parts['plate']
    seg = P['lathe_seg']
    if hi:
        body = [(0.056, 0.0), (0.075, 0.0), (0.082, 0.0035), (0.165, 0.0035), (0.172, 0.0), (0.2145, 0.0)]
        for k in range(1, 7):
            a = math.pi / 2 * k / 6
            body.append((0.2145 + 0.0105 * math.sin(a), 0.0105 * (1 - math.cos(a))))
        top = [(r, 0.060 - y) for r, y in reversed(body)]
        body = body + top
        # fix: the outer wall is covered by the arcs meeting at r=0.225
    else:
        body = [(0.056, 0.0), (0.2165, 0.0), (0.2225, 0.002), (0.225, 0.0075), (0.225, 0.0525), (0.2225, 0.058), (0.2165, 0.060), (0.056, 0.060)]
    lathe(PL, body, seg, mat='urethane_grey', closed=True)
    hub = [(0.0245, 0.0), (0.054, 0.0), (0.057, 0.003), (0.057, 0.057), (0.054, 0.06), (0.0245, 0.06)]
    lathe(PL, hub, seg // 2 if not hi else 64, mat='steel_chrome', closed=True)

    # -- rope: a unit length along +y, thin plain tube in the game, three strands in the source -
    R = parts['rope']
    if hi:
        r_strand = 0.0088
        for k in range(3):
            pts = []
            turns = 4.2
            for i in range(0, 161):
                t = i / 160
                a = 2 * math.pi * (k / 3 + turns * t)
                pts.append(Vector((0.0075 * math.cos(a), t, 0.0075 * math.sin(a))))
            sweep(R, Path(pts), circle(r_strand, 10), mat='nylon_grey', up=(0, 0, 1), start_ends=[(0.004, 0.6)], end_ends=[(0.004, 0.6)])
    else:
        sweep(R, Path([Vector((0, 0, 0)), Vector((0, 1, 0))]), circle(0.016, 8), mat='nylon_grey', up=(0, 0, 1), caps=False)

    return parts


def anchors():
    return {
        'grip_L': (-POST_X, 1.12, POST_Z),
        'grip_R': (POST_X, 1.12, POST_Z),
        'rope_eye': (0, 0.09, 0.586),
        'plates': (0, PLATE_Y, 0),
    }


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
