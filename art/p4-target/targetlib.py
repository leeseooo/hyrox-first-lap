"""Geometry kit for the P4 wall ball target board and rig (Blender 5.x).

Everything is modelled in GAME coordinates (x right, y up, +z toward the player, -z toward the
wall, 1 unit = 1 m) and converted to Blender axes (x, -z, y) when an object is created, so the
glTF export lands back in game axes. The pivot is the centre of the painted line mark on the
panel face (z = 0 is the face plane): the game places the model at [x, targetHeight, z - 0.64],
right in front of the hall wall (src/render/equipment.js), and the ball touches the face plane.

The same builder runs twice: level 'high' makes the bake source (rounded profiles, rivets,
hex sockets, raised print) and level 'low' makes the hand-budgeted game mesh (3 mm chamfers,
only the silhouette-relevant forms). Detail the low mesh leaves out comes back through the baked
atlas (colour times ambient occlusion).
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
    'urethane_white': 0.22,
}

# The target is one exported part, so nothing needs to be moved apart for baking.
BAKE_OFFSET = {'target': (0, 0, 0)}

LOD = {
    'high': dict(rr_steps=5, bevel_w=0.004, bevel_seg=4, lathe_seg=64, detail=True),
    'low': dict(rr_steps=1, bevel_w=0.003, bevel_seg=1, lathe_seg=24, detail=False),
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




# ---- profiles and revolved fasteners ----------------------------------------------------------


def fillet_var(points, radii, steps):
    """Like fillet(), with one radius per vertex (0 keeps the corner sharp)."""
    pts = [Vector(p) for p in points]
    out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        r = radii[i]
        if r <= 1e-9:
            out.append(b)
            continue
        d0, d1 = (a - b).normalized(), (c - b).normalized()
        ang = d0.angle(d1)
        t = r / math.tan(ang / 2)
        p0, p1 = b + d0 * t, b + d1 * t
        mid = (d0 + d1).normalized()
        centre = b + mid * (r / math.sin(ang / 2))
        v0, v1 = (p0 - centre).normalized(), (p1 - centre).normalized()
        sweep_a = v0.angle(v1)
        axis = v0.cross(v1).normalized()
        for k in range(steps + 1):
            q = Matrix.Rotation(sweep_a * k / steps, 3, axis)
            out.append(centre + (q @ v0) * r)
    out.append(pts[-1])
    return out


def rr_loop(hw, hh, r, steps, z):
    """Counter clockwise rounded rectangle loop (half sizes hw, hh, corner radius r) at depth z."""
    r = max(1e-4, min(r, hw, hh))
    out = []
    for cx, cy, a0 in ((hw - r, hh - r, 0), (-hw + r, hh - r, 90), (-hw + r, -hh + r, 180), (hw - r, -hh + r, 270)):
        for k in range(steps + 1):
            a = math.radians(a0 + 90 * k / steps)
            out.append((cx + r * math.cos(a), cy + r * math.sin(a), z))
    return out


def frame_ring(mesh, hw0, hh0, rc, ro, width, profile, steps, mat):
    """A closed rectangular ring: the (d, z) profile (d = distance outward from the window edge)
    swept round a rounded rectangle whose corner radius grows from rc to ro."""
    loops = []
    for d, z in profile:
        r = rc + (ro - rc) * min(1.0, d / width)
        loops.append([mesh.bm.verts.new(p) for p in rr_loop(hw0 + d, hh0 + d, r, steps, z)])
    n = len(loops[0])
    for i in range(len(loops)):
        a, b = loops[i], loops[(i + 1) % len(loops)]
        for j in range(n):
            mesh.face([a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]], mat)


def solid_z(mesh, centre, profile, segs, mat, rot=45.0):
    """A solid of revolution standing on +z at `centre` (profile is (radius, height) from the
    base up; radius 0 closes the ends)."""
    tmp = bmesh.new()
    lathe(_Tmp(tmp), profile, segs, closed=False)
    bmesh.ops.rotate(tmp, verts=tmp.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(rot), 3, 'Y'))
    bmesh.ops.rotate(tmp, verts=tmp.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    for v in tmp.verts:
        v.co += Vector(centre)
    mesh.absorb(tmp, mat)
    tmp.free()


def hex_head(mesh, centre, r, h, mat, hi):
    prof = [(0, 0), (r, 0), (r, h * 0.7), (r * 0.82, h), (0, h)] if hi else [(0, 0), (r, 0), (r * 0.9, h), (0, h)]
    solid_z(mesh, centre, prof, 6, mat, rot=0.0)


def washer(mesh, centre, r, t, mat, segs, bevel=0.0007):
    prof = [(0, 0), (r, 0), (r, t - bevel), (r - bevel, t), (0, t)] if bevel else [(0, 0), (r, 0), (r, t), (0, t)]
    solid_z(mesh, centre, prof, segs, mat)


def round_screw(mesh, centre, r, h, mat, hi):
    """A pan head screw: domed in the bake source, a low cone in the game mesh."""
    if hi:
        prof = [(0, 0), (r, 0)] + [(r * math.cos(a), h * math.sin(a)) for a in (math.radians(x) for x in (20, 40, 60, 80))] + [(0, h)]
        solid_z(mesh, centre, prof, 20, mat)
    else:
        solid_z(mesh, centre, [(0, 0), (r, 0), (r * 0.78, h), (0, h)], 8, mat)


# ---- the target board -------------------------------------------------------------------------

# Dimensions (metres). Sources and confirmation state are in docs/equipment-reference.md.
# Panel 29 x 62.7 cm: manufacturer figure from a search summary only (which side is the long one
# is unconfirmed, landscape here). Depth 24.4 cm, wall and rig width: unconfirmed; in the game
# the hall wall stands 2.75 cm behind the face plane, so only the visible part is modelled.
PANEL_W, PANEL_H = 0.627, 0.29
BEZEL_W = 0.055
BACK_W, BACK_H = 0.86, 0.50
BACK_Z0, BACK_Z1 = -0.05, -0.012  # the front 2.25 cm of this plate is what stands out of the wall
STEP_D = 0.022  # where the low inner step meets the high outer step
STEP_LOW, STEP_HIGH = 0.018, 0.032


def build(level):
    P = LOD[level]
    hi = level == 'high'
    bw, bs = P['bevel_w'], P['bevel_seg']
    T = Mesh('target')
    hw, hh = PANEL_W / 2, PANEL_H / 2

    # -- wall plate: a bevelled steel plate that stands 2 cm proud of the wall
    box(T, (0, 0, (BACK_Z0 + BACK_Z1) / 2), (BACK_W, BACK_H, BACK_Z1 - BACK_Z0), 'steel_black', bw, bs)

    # -- panel: white urethane face in the plane z = 0, where the ball touches
    box(T, (0, 0, -0.006), (PANEL_W, PANEL_H, 0.012), 'urethane_white', 0, 1)

    # -- bezel: two steps, the inner low one frames the panel, the outer high one carries bolts
    b = bw
    core = [(0, BACK_Z1), (0, STEP_LOW), (STEP_D, STEP_LOW), (STEP_D, STEP_HIGH), (BEZEL_W, STEP_HIGH), (BEZEL_W, BACK_Z1)]
    radii = [0, b, 0, b, b, 0]
    pts = fillet_var([Vector((d, z, 0)) for d, z in core], radii, P['rr_steps'])
    frame_ring(T, hw, hh, 0.006, 0.022, BEZEL_W, [(p.x, p.y) for p in pts], 3 if hi else 2, 'steel_black')

    # -- printed marks as single quads floating 2 mm and 3.5 mm over the face (a thinner offset
    # would flicker against the face in a 16 bit depth buffer): black border, yellow line with
    # black edges, aim ticks. Only the top face is kept, so they cost two triangles each.
    def decal(x, y, w, h, z, mat):
        box(T, (x, y, z - 0.0001), (w, h, 0.0002), mat, 0, 1, skip=('-x', '+x', '-y', '+y', '-z'))

    BLK, YEL = 0.0020, 0.0035
    bd = 0.010
    for sy in (-1, 1):
        decal(0, sy * (hh - bd / 2), PANEL_W, bd, BLK, 'rubber_black')
    for sx in (-1, 1):
        decal(sx * (hw - bd / 2), 0, bd, PANEL_H - 2 * bd, BLK, 'rubber_black')
    inner_w = PANEL_W - 2 * bd
    decal(0, 0, inner_w, 0.046, BLK, 'rubber_black')
    decal(0, 0, inner_w, 0.030, YEL, 'paint_yellow')
    for x, tall in ((0.0, 0.075), (0.1, 0.045), (-0.1, 0.045), (0.2, 0.045), (-0.2, 0.045)):
        for sy in (-1, 1):
            decal(x, sy * (0.023 + 0.012 + tall / 2), 0.008 if x == 0 else 0.006, tall, BLK, 'rubber_black')
    # the line continues over the bezel so it still reads when the panel is small
    for sx in (-1, 1):
        decal(sx * (hw + (STEP_D + BEZEL_W) / 2), 0, BEZEL_W - STEP_D - 0.006, 0.030, STEP_HIGH + 0.0015, 'paint_yellow')

    # -- fasteners
    seg = P['lathe_seg']
    bx, by = hw + (STEP_D + BEZEL_W) / 2, hh + (STEP_D + BEZEL_W) / 2  # bezel corner bolts
    for sx in (-1, 1):
        for sy in (-1, 1):
            washer(T, (sx * bx, sy * by, STEP_HIGH), 0.0125, 0.003, 'steel_chrome', 16 if not hi else 32)
            hex_head(T, (sx * bx, sy * by, STEP_HIGH + 0.003), 0.0085, 0.007, 'steel_chrome', hi)
            kx, ky = BACK_W / 2 - 0.030, BACK_H / 2 - 0.026  # wall plate bolts
            washer(T, (sx * kx, sy * ky, BACK_Z1), 0.0185, 0.003, 'steel_chrome', 20 if not hi else 48)
            hex_head(T, (sx * kx, sy * ky, BACK_Z1 + 0.003), 0.0115, 0.009, 'steel_chrome', hi)
    # eight pan head screws along the low step hold the panel
    sx_pos = [-0.2, 0.0, 0.2]
    sy_pos = hh + STEP_D / 2
    for x in sx_pos:
        for sy in (-1, 1):
            round_screw(T, (x, sy * sy_pos, STEP_LOW), 0.0042, 0.003, 'steel_chrome', hi)
    for sx in (-1, 1):
        round_screw(T, (sx * (hw + STEP_D / 2), 0.08, STEP_LOW), 0.0042, 0.003, 'steel_chrome', hi)
        round_screw(T, (sx * (hw + STEP_D / 2), -0.08, STEP_LOW), 0.0042, 0.003, 'steel_chrome', hi)
    if hi:
        # rivets along the wall plate edge, bake only
        for k in range(-3, 4):
            for sy in (-1, 1):
                if abs(k) >= 0:
                    p = (k * 0.11, sy * (BACK_H / 2 - 0.0095), BACK_Z1)
                    solid_z(T, p, [(0, 0), (0.0035, 0), (0.0033, 0.0012), (0.0026, 0.0022), (0.0012, 0.0028), (0, 0.003)], 16, 'steel_black')
    return {'target': T}


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
