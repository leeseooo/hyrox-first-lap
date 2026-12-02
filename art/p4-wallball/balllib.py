"""Geometry kit for the P4 wall ball (Blender 5.x).

An 8 panel soft ball (three great-circle seams, so four panels meet at each of the six poles),
built in GAME coordinates (x right, y up, +z toward the player, 1 unit = 1 m) around the ball
centre, which is the node pivot (the game places the ball by its centre). Converted to Blender
axes (x, -z, y) only when the object is created, so the glTF export lands back in game axes.

Each panel is a stack of rings (concentric spherical triangles, ring contour = constant angle to
the nearest seam plane), dense near the seam so the groove and the pillowed shoulder stay round
with few triangles. Neighbouring panels share the seam ring, so the mesh welds into one skin.

The same builder runs for 'high' (bake source: fine rings, 480 lock stitches, fill plug, printed
generic text) and 'low' (hand-budgeted game mesh: skin only; the stitches and print come back
through the baked atlas).
"""

import bmesh
import bpy
import json
import math
import os
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
LIBRARY = json.load(open(os.path.join(HERE, '..', 'materials', 'materials.json')))['materials']

R = 0.1761          # shell radius; panels puff to 0.1775 (35.5 cm ball, equipment-reference.md, 2nd source)
GROOVE = 0.0022     # seam groove depth
SHOULDER = 0.0070   # groove half-width on the surface
PILLOW = 0.0014     # how much a panel puffs up between seams
SHINE = {'urethane_grey': 0.25, 'rubber_black': 0.08, 'print': 0.3}
ALPHA_MAX = math.asin(1 / math.sqrt(3))  # angle from a seam plane to the panel centre

# Panel (1,1,1) faces the player (+z) in the held pose: a plug and a triangle of seams, not the
# plus-shaped crossing of four seams.
_n = Vector((1, 1, 1)).normalized()
ORIENT = _n.rotation_difference(Vector((0, 0, 1))).to_matrix().to_4x4()

LOD = {
    'high': dict(q=36, rings=44, p=1.7, stitches=True, extras=True),
    'low': dict(q=8, rings=None, p=None, stitches=False, extras=False),
}
# explicit ring distances (mm along the surface from the seam) for the game mesh
LOW_RINGS_MM = [0.0, 1.6, 3.6, 6.8, 11.0, 17.0, 25.0, 35.0, 47.0, 61.0, 76.0, 92.0]


def to_blender(p):
    return (p[0], -p[2], p[1])


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_linear(h):
    h = h.lstrip('#')
    return tuple(srgb_to_linear(int(h[i : i + 2], 16) / 255) for i in (0, 2, 4))


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def radius_at(e):
    """Surface radius at arc distance e (m) from the nearest seam: V groove, round shoulder, pillow."""
    t = min(e / SHOULDER, 1.0)
    dip = GROOVE * (1 - t) ** 2
    bump = PILLOW * smooth((e - SHOULDER) / 0.04)
    return R - dip + bump


def orient(v):
    return ORIENT @ Vector(v)


class Mesh:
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

    def finish(self, weld=1e-6):
        bm = self.bm
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for f in bm.faces:
            f.smooth = True
        for v in bm.verts:
            v.co = Vector(to_blender(v.co))
        mesh = bpy.data.meshes.new(self.name)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        obj['mats'] = self.mats
        return obj


def ring_alphas(cfg):
    if cfg['rings'] is None:
        out = [mm / 1000 / R for mm in LOW_RINGS_MM] + [ALPHA_MAX]
        return out
    n = cfg['rings']
    return [ALPHA_MAX * (m / n) ** cfg['p'] for m in range(n + 1)]


def ring_dirs(alpha, q):
    """3q unit directions of the contour 'smallest coordinate = sin(alpha)' of the (+,+,+) octant."""
    c = math.sin(alpha)
    s = math.sqrt(1 - c * c)
    psi0 = math.asin(min(1.0, c / s))
    pts = []
    for k in (0, 2, 1):
        i, j = (k + 1) % 3, (k + 2) % 3
        for n in range(q):
            psi = psi0 + (math.pi / 2 - 2 * psi0) * n / q
            v = [0.0, 0.0, 0.0]
            v[k] = c
            v[i] = s * math.sin(psi)
            v[j] = s * math.cos(psi)
            pts.append(Vector(v))
    return pts


def octant_signs():
    return [(sx, sy, sz) for sx in (1, -1) for sy in (1, -1) for sz in (1, -1)]


def panel_frame(sg):
    n = Vector(sg).normalized()
    a = Vector((sg[0], 0, 0))
    t1 = (a - n * n.dot(a)).normalized()
    t2 = n.cross(t1)
    return n, t1, t2


def build_skin(mesh, cfg, uv_layer=False):
    alphas = ring_alphas(cfg)
    q = cfg['q']
    M = len(alphas) - 1
    bm = mesh.bm
    uv = bm.loops.layers.uv.new('atlas') if uv_layer else None
    for pi, sg in enumerate(octant_signs()):
        n, t1, t2 = panel_frame(sg)
        rings = []
        for m in range(M):
            e = alphas[m] * R
            r = radius_at(e)
            rings.append([bm.verts.new(orient((d.x * sg[0], d.y * sg[1], d.z * sg[2])) * r) for d in ring_dirs(alphas[m], q)])
        centre = bm.verts.new(orient(n) * radius_at(ALPHA_MAX * R))
        dirs = [[Vector((d.x * sg[0], d.y * sg[1], d.z * sg[2])) for d in ring_dirs(alphas[m], q)] for m in range(M)]
        cdir = n
        faces = []
        for m in range(M - 1):
            for s in range(3 * q):
                s2 = (s + 1) % (3 * q)
                f = mesh.face([rings[m][s], rings[m][s2], rings[m + 1][s2], rings[m + 1][s]], 'urethane_grey')
                if f:
                    faces.append((f, [dirs[m][s], dirs[m][s2], dirs[m + 1][s2], dirs[m + 1][s]]))
        for s in range(3 * q):
            s2 = (s + 1) % (3 * q)
            f = mesh.face([rings[M - 1][s], rings[M - 1][s2], centre], 'urethane_grey')
            if f:
                faces.append((f, [dirs[M - 1][s], dirs[M - 1][s2], cdir]))
        if uv is not None:
            # Lambert azimuthal equal-area about the panel centre, islands spread out for the packer
            ox, oy = (pi % 4) * 0.5, (pi // 4) * 0.5
            for f, ds in faces:
                # recalc_face_normals may flip the face later; UVs follow the loop's vertex
                for lp, d in zip(f.loops, ds):
                    cos_t = max(-1.0, min(1.0, d.dot(n)))
                    th = math.acos(cos_t)
                    w = d - n * cos_t
                    ln = w.length
                    rho = 2 * R * math.sin(th / 2)
                    if ln < 1e-9:
                        lp[uv].uv = (ox, oy)
                    else:
                        lp[uv].uv = (ox + rho * w.dot(t1) / ln, oy + rho * w.dot(t2) / ln)
    return alphas


def surface_point(phi, alpha, k, extra=0.0):
    """Point of seam circle k (plane 'coordinate k = 0'), at angle phi round it and alpha off the seam."""
    i, j = (k + 1) % 3, (k + 2) % 3
    d = [0.0, 0.0, 0.0]
    d[i] = math.cos(phi) * math.cos(alpha)
    d[j] = math.sin(phi) * math.cos(alpha)
    d[k] = math.sin(alpha)
    return Vector(d) * (radius_at(abs(alpha) * R) + extra)


def tube(mesh, pts, radius, sides, mat, taper_ends=True):
    """A thin closed tube along pts (capsule-ish ends)."""
    bm = mesh.bm
    rings = []
    for idx, p in enumerate(pts):
        if idx == 0:
            tan = pts[1] - pts[0]
        elif idx == len(pts) - 1:
            tan = pts[-1] - pts[-2]
        else:
            tan = pts[idx + 1] - pts[idx - 1]
        tan.normalize()
        nrm = p.normalized()
        side = tan.cross(nrm).normalized()
        up = side.cross(tan).normalized()
        k = 0.55 if (taper_ends and idx in (0, len(pts) - 1)) else 1.0
        rings.append([bm.verts.new(p + (side * math.cos(a) + up * math.sin(a)) * radius * k) for a in [2 * math.pi * s / sides for s in range(sides)]])
    for a, b in zip(rings, rings[1:]):
        for s in range(sides):
            s2 = (s + 1) % sides
            mesh.face([a[s], a[s2], b[s2], b[s]], mat)
    for ring, tip in ((rings[0], pts[0] - (pts[1] - pts[0]).normalized() * radius * 0.4), (rings[-1], pts[-1] + (pts[-1] - pts[-2]).normalized() * radius * 0.4)):
        c = bm.verts.new(tip)
        for s in range(sides):
            mesh.face([ring[s], ring[(s + 1) % sides], c], mat)


def build_stitches(mesh):
    """Lock stitches lacing each seam: a thread diagonal across the groove every 7 mm."""
    pitch = 0.0070
    count = round(2 * math.pi * R / pitch)
    half = 0.0034 / R  # thread reaches 3.4 mm to either side of the seam
    skip = 0.012 / R   # keep the four-seam crossings clear
    for k in range(3):
        for n in range(count):
            phi = 2 * math.pi * (n + 0.5) / count
            quarter = (phi / (math.pi / 2)) % 1.0
            if min(quarter, 1 - quarter) * (math.pi / 2) < skip:
                continue
            slant = 0.8 * pitch / R
            pts = []
            for u in range(-3, 4):
                a = half * u / 3
                pts.append(orient(surface_point(phi + slant * u / 3, a, k, extra=0.00045)))
            tube(mesh, [Vector(p) for p in pts], 0.00062, 6, 'thread')


def build_plug(mesh):
    """Fill plug on the panel that faces the player: dark disc inside a raised rim ring."""
    n = Vector((1, 1, 1)).normalized()
    t1 = Vector((1, -1, 0)).normalized()
    t2 = n.cross(t1)
    base = radius_at(ALPHA_MAX * R)

    def ringpts(rad, h, steps=40):
        out = []
        for s in range(steps):
            a = 2 * math.pi * s / steps
            d = (n * math.cos(rad / R) + (t1 * math.cos(a) + t2 * math.sin(a)) * math.sin(rad / R))
            out.append(orient(d.normalized() * (base + h)))
        return out

    profile = [(0.0, 0.0003), (0.0060, 0.0003), (0.0068, 0.0013), (0.0085, 0.0015), (0.0100, 0.0013), (0.0112, 0.0005), (0.0125, 0.0001)]
    rings = [ringpts(r, h) for r, h in profile]
    steps = len(rings[0])
    centre = mesh.bm.verts.new(orient(n * (base + profile[0][1])))
    bm = mesh.bm
    verts = [[bm.verts.new(p) for p in ring] for ring in rings[1:]]
    first = [bm.verts.new(p) for p in rings[0]]
    # disc and the first wall in plug material, the raised lip in plug material, outer blend in skin
    for s in range(steps):
        s2 = (s + 1) % steps
        mesh.face([first[s], first[s2], centre], 'rubber_black')
    lvl = [first] + verts
    for i in range(len(lvl) - 1):
        for s in range(steps):
            s2 = (s + 1) % steps
            mesh.face([lvl[i][s], lvl[i][s2], lvl[i + 1][s2], lvl[i + 1][s]], 'rubber_black')


def build_text(mesh):
    """Generic print (no logo): WALL BALL under the plug on the player-facing panel, and again on
    the opposite panel. Flat text is triangulated, subdivided and wrapped onto the ball with an
    azimuthal projection around each panel centre; the ink sits 0.35 mm proud of the skin."""
    centres = [
        (Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((0, 1, 0)), (0.0, -0.052), 0.086),
        (Vector((0, 0, -1)), Vector((-1, 0, 0)), Vector((0, 1, 0)), (0.0, 0.040), 0.090),
    ]
    for n, t1, t2, (ox, oy), width in centres:
        bpy.ops.object.text_add()
        obj = bpy.context.object
        obj.data.body = 'WALL BALL'
        obj.data.align_x = 'CENTER'
        obj.data.align_y = 'CENTER'
        obj.data.extrude = 0
        obj.data.offset = 0.035  # fatten the thin default font into a printed block face
        bpy.ops.object.convert(target='MESH')
        me = obj.data
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=3, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        xs = [v.co.x for v in bm.verts]
        scale = width / (max(xs) - min(xs))
        cx = (max(xs) + min(xs)) / 2
        lookup = {}
        for v in bm.verts:
            x, y = (v.co.x - cx) * scale + ox, v.co.y * scale + oy
            rho = math.hypot(x, y)
            ang = rho / R
            d = n * math.cos(ang) + ((t1 * x + t2 * y) / rho if rho > 1e-9 else Vector((0, 0, 0))) * math.sin(ang)
            dc = ORIENT.inverted() @ d
            e = min(abs(dc.x), abs(dc.y), abs(dc.z))
            # distance from the nearest seam plane (in canonical octant terms)
            ang_e = math.asin(min(1.0, e))
            lookup[v] = mesh.bm.verts.new(d.normalized() * (radius_at(ang_e * R) + 0.00035))
        for f in bm.faces:
            mesh.face([lookup[v] for v in f.verts], 'print')
        bm.free()
        bpy.data.objects.remove(obj, do_unlink=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for coll in list(bpy.data.collections):
        bpy.data.collections.remove(coll)


def build(level):
    cfg = LOD[level]
    skin = Mesh('ball')
    skin_alphas = build_skin(skin, cfg, uv_layer=(level == 'low'))
    parts = {'ball': skin}
    if cfg['stitches']:
        st = Mesh('stitch')
        build_stitches(st)
        parts['stitch'] = st
    if cfg['extras']:
        pl = Mesh('plug')
        build_plug(pl)
        parts['plug'] = pl
        tx = Mesh('text')
        build_text(tx)
        parts['text'] = tx
    return parts
