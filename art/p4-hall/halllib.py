"""Geometry of the P4 hall kit (Blender 5.x): truss module, light fixture, banner frame, sign body,
crowd barrier and lane marker post, plus four flat 'face' parts the renderer textures itself.

Game coordinates everywhere (x right, y up, +z toward the player, 1 unit = 1 m). Every part sits at
its own origin: truss is centred, fixture and sign hang from y 0, barrier, marker and floor parts
stand on y 0. The renderer instances them (src/render/hall.js).

Parts of the game GLB (contract of tests/anchors.test.js):
  truss, fixture_body, fixture_lens, banner_frame, banner_fabric, sign_body, sign_face, barrier,
  marker_post, marker_face.
The same builder runs twice: 'high' is the bake source (round tubes, bevels, bolts, vents), 'low' is
the hand budgeted game mesh.
"""

import math
from contextlib import contextmanager

import bpy  # noqa: F401
from mathutils import Matrix, Vector

from kit import *  # noqa: F401,F403
from kit import Mesh, Path, circle, hex_bolt, lathe, sweep, box  # noqa: F401

ALIAS = {}

# Parts that carry the baked atlas, and flat parts the renderer textures (no atlas).
ATLAS_PARTS = ('truss', 'fixture_body', 'banner_frame', 'sign_body', 'barrier', 'marker_post')
FACE_PARTS = ('fixture_lens', 'banner_fabric', 'sign_face', 'marker_face')
BAKE_OFFSET = {
    'truss': (0, 3, 0),
    'fixture_body': (10, 3, 0),
    'banner_frame': (20, 3, 0),
    'sign_body': (0, 3, 10),
    'barrier': (10, 3, 10),
    'marker_post': (20, 3, 10),
}

LOD = {
    'high': dict(chord=24, diag=10, rr=4, bevel_w=0.004, bevel_seg=3, lathe=64, rod=14, detail=True),
    'low': dict(chord=6, diag=3, rr=2, bevel_w=0.0, bevel_seg=1, lathe=14, rod=6, detail=False),
}

# ---- dimensions (metres) ---------------------------------------------------------------------
TRUSS_L = 4.0
TRUSS_H = 0.20  # half of the 0.40 square section
SIGN_W, SIGN_H, SIGN_D = 4.2, 1.15, 0.14
BANNER_W, BANNER_H, BANNER_D = 6.0, 0.85, 0.06
BARRIER_W, BARRIER_H = 2.4, 1.05
MARK_W, MARK_H = 0.7, 0.7
MARK_CY = 1.35
CAN_PITCH = math.radians(48)


@contextmanager
def local(mesh, R=None, T=(0, 0, 0)):
    """Everything built inside the block is rotated by R (3x3) then moved by T afterwards."""
    bm = mesh.bm
    bm.verts.ensure_lookup_table()
    n = len(bm.verts)
    yield
    bm.verts.ensure_lookup_table()
    T = Vector(T)
    for i in range(n, len(bm.verts)):
        v = bm.verts[i]
        p = Vector(v.co)
        if R is not None:
            p = R @ p
        v.co = p + T


def rbox(mesh, centre, size, mat, P, rot=None, bevel=None, skip=(), seg=None):
    if not P['detail'] and bevel is None:
        bevel = 0.0
    box(mesh, centre, size, mat, P['bevel_w'] if bevel is None else bevel, P['bevel_seg'] if seg is None else seg, skip=skip, rot=rot)


def strut(M, a, b, r, sides, mat, caps=False, up=None):
    a, b = Vector(a), Vector(b)
    t = (b - a).normalized()
    U = Vector(up) if up is not None else (Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0)))
    sweep(M, Path([a, b]), circle(r, sides), mat=mat, up=U, caps=caps)


def quad(M, c, w, h, mat, normal='z'):
    """A single flat face centred at c, facing +z (or +y / -y for 'y' / '-y')."""
    cx, cy, cz = c
    if normal == 'z':
        pts = [(cx - w / 2, cy - h / 2, cz), (cx + w / 2, cy - h / 2, cz), (cx + w / 2, cy + h / 2, cz), (cx - w / 2, cy + h / 2, cz)]
    else:
        pts = [(cx - w / 2, cy, cz + h / 2), (cx + w / 2, cy, cz + h / 2), (cx + w / 2, cy, cz - h / 2), (cx - w / 2, cy, cz - h / 2)]
    M.face([M.bm.verts.new(p) for p in pts], mat)


# ---- truss -----------------------------------------------------------------------------------


def build_truss(M, level):
    """4 m box truss: four round chords, zig zag diagonals on the two sides and the underside (the
    top is never seen), flange plates with bolts at both ends so modules butt together."""
    P = LOD[level]
    hi = P['detail']
    h, L = TRUSS_H, TRUSS_L
    x0, x1 = -L / 2 + 0.012, L / 2 - 0.012
    for sy in (-1, 1):
        for sz in (-1, 1):
            strut(M, (x0, sy * h, sz * h), (x1, sy * h, sz * h), 0.026, P['chord'], 'steel_black')
    n = 10
    bay = (x1 - x0) / n
    for i in range(n):
        xa, xb = x0 + i * bay, x0 + (i + 1) * bay
        up = i % 2 == 0
        ya, yb = (-h, h) if up else (h, -h)
        za, zb = (-h, h) if up else (h, -h)
        for sz in (-1, 1):
            strut(M, (xa, ya, sz * h), (xb, yb, sz * h), 0.011, P['diag'], 'steel_black')
        strut(M, (xa, -h, za), (xb, -h, zb), 0.011, P['diag'], 'steel_black')
    for sx in (-1, 1):
        rbox(M, (sx * (L / 2 - 0.006), 0, 0), (0.012, 0.46, 0.46), 'steel_black', P, bevel=0.004 if hi else 0.0)
        if hi:
            for dy in (-0.19, 0.19):
                for dz in (-0.19, 0.19):
                    hex_bolt(M, (sx * (L / 2), dy, dz), 0.016, 0.011, 'steel_chrome', normal='x+' if sx > 0 else 'x-')
            # welded nodes where the diagonals meet the chords
            for i in range(n + 1):
                x = x0 + i * bay
                for sz in (-1, 1):
                    for sy in (-1, 1):
                        if i not in (0, n):
                            lathe_ball(M, (x, sy * h, sz * h), 0.019, 10, 'steel_black')


def lathe_ball(M, centre, r, segs, mat):
    prof = [(0, -r), (r * 0.7, -r * 0.7), (r, 0), (r * 0.7, r * 0.7), (0, r)]
    lathe(M, prof, segs, centre=centre, mat=mat, closed=False)


# ---- fixture ---------------------------------------------------------------------------------


def build_fixture(M, L_, level):
    """A par can on a yoke, hung from a half coupler. Hangs from y 0 (the truss underside), the can
    aims down and toward -z. The lens is a separate part so the renderer can make it glow."""
    P = LOD[level]
    hi = P['detail']
    # half coupler clamp
    rbox(M, (0, -0.024, 0), (0.15, 0.048, 0.11), 'steel_chrome', P, bevel=0.006 if hi else 0.0)
    for s in (-1, 1):
        rbox(M, (s * 0.058, 0.0, 0), (0.026, 0.016, 0.13), 'steel_chrome', P)  # clamp jaw over the chord
    if hi:
        hex_bolt(M, (0, -0.048, 0.0), 0.02, 0.02, 'steel_chrome', normal='y')
    pivot = Vector((0, -0.31, 0))
    # yoke: bar under the clamp, two arms, knobs on the pivot
    rbox(M, (0, -0.062, 0), (0.37, 0.028, 0.06), 'steel_black', P, bevel=0.006 if hi else 0.0)
    for s in (-1, 1):
        rbox(M, (s * 0.178, -0.186, 0), (0.024, 0.26, 0.06), 'steel_black', P, bevel=0.006 if hi else 0.0)
        if hi:
            hex_bolt(M, (s * 0.19, pivot.y, 0), 0.022, 0.016, 'steel_chrome', normal='x+' if s > 0 else 'x-')
        else:
            rbox(M, (s * 0.196, pivot.y, 0), (0.014, 0.04, 0.04), 'steel_chrome', P)
    # the can: revolved profile (radius, height along the can axis, 0 = rear)
    prof = [(0.0, 0.0), (0.085, 0.0), (0.118, 0.025), (0.13, 0.09), (0.13, 0.29), (0.142, 0.295), (0.142, 0.325), (0.124, 0.325), (0.118, 0.315), (0.118, 0.298), (0.0, 0.298)]
    R = Matrix.Rotation(-(CAN_PITCH + math.pi / 2), 3, 'X')
    with local(M, R, pivot):
        lathe(M, prof, P['lathe'], centre=(0, -0.15, 0), mat='steel_black', closed=False)
        if hi:
            for k in range(14):
                a = 2 * math.pi * k / 14
                rbox(M, (0.134 * math.cos(a), -0.15 + 0.1, 0.134 * math.sin(a)), (0.016, 0.14, 0.02), 'steel_black', P, rot=Matrix.Rotation(-a, 3, 'Y'), bevel=0.003)
            # barn door tabs on the bezel
            for k in range(4):
                a = math.pi / 2 * k + math.pi / 4
                rbox(M, (0.15 * math.cos(a), -0.15 + 0.31, 0.15 * math.sin(a)), (0.02, 0.02, 0.014), 'steel_black', P, rot=Matrix.Rotation(-a, 3, 'Y'), bevel=0.002)
    # lens
    lens = [(0.0, 0.302), (0.058, 0.3), (0.114, 0.294)]
    with local(L_, R, pivot):
        lathe(L_, lens, 18, centre=(0, -0.15, 0), mat='led_white', closed=False)


# ---- banner and sign -------------------------------------------------------------------------


def bars(M, w, h, t, d, mat, P, bevel):
    """Four bars of a flat frame centred on the origin: top and bottom full width, sides between."""
    for sy in (-1, 1):
        rbox(M, (0, sy * (h / 2 - t / 2), 0), (w, t, d), mat, P, bevel=bevel)
    for sx in (-1, 1):
        rbox(M, (sx * (w / 2 - t / 2), 0, 0), (t, h - 2 * t, d), mat, P, bevel=bevel)


def build_banner(M, F, level):
    """Slim aluminium frame for a wall banner, face toward +z. The fabric is a separate flat part."""
    P = LOD[level]
    hi = P['detail']
    bars(M, BANNER_W, BANNER_H, 0.05, BANNER_D, 'steel_black', P, 0.006 if hi else 0.0)
    # inner lip that holds the fabric
    t = 0.05
    for sy in (-1, 1):
        rbox(M, (0, sy * (BANNER_H / 2 - t - 0.006), BANNER_D / 2 - 0.012), (BANNER_W - 2 * t, 0.012, 0.024), 'steel_black', P, bevel=0.002 if hi else 0.0)
    for sx in (-1, 1):
        rbox(M, (sx * (BANNER_W / 2 - t - 0.006), 0, BANNER_D / 2 - 0.012), (0.012, BANNER_H - 2 * t - 0.024, 0.024), 'steel_black', P, bevel=0.002 if hi else 0.0)
    # back plate closes the frame
    rbox(M, (0, 0, -BANNER_D / 2 + 0.006), (BANNER_W - 0.02, BANNER_H - 0.02, 0.012), 'steel_black', P, bevel=0.0)
    if hi:
        for sx in (-1, 1):
            for sy in (-1, 1):
                hex_bolt(M, (sx * (BANNER_W / 2 - 0.025), sy * (BANNER_H / 2 - 0.025), BANNER_D / 2), 0.009, 0.006, 'steel_chrome', normal='z+')
    quad(F, (0, 0, BANNER_D / 2 - 0.012), BANNER_W - 2 * t, BANNER_H - 2 * t, 'plastic_monitor')


def build_sign(M, F, level):
    """Light box sign hung from two rods. Face toward +z is a separate part (emissive in game)."""
    P = LOD[level]
    hi = P['detail']
    t, d = 0.07, SIGN_D
    bars(M, SIGN_W, SIGN_H, t, d, 'steel_black', P, 0.01 if hi else 0.0)
    rbox(M, (0, 0, -d / 2 + 0.01), (SIGN_W - 0.02, SIGN_H - 0.02, 0.02), 'steel_black', P, bevel=0.0)
    rbox(M, (0, -SIGN_H / 2 + t / 2, d / 2 + 0.002), (SIGN_W - 0.3, 0.03, 0.004), 'paint_yellow', P, bevel=0.0)
    for s in (-1, 1):
        x = s * 1.6
        strut(M, (x, SIGN_H / 2, 0), (x, SIGN_H / 2 + 0.95, 0), 0.012, P['rod'], 'steel_chrome')
        rbox(M, (x, SIGN_H / 2 + 0.01, 0), (0.07, 0.03, 0.07), 'steel_chrome', P, bevel=0.004 if hi else 0.0)
        rbox(M, (x, SIGN_H / 2 + 0.95, 0), (0.09, 0.05, 0.09), 'steel_black', P, bevel=0.006 if hi else 0.0)
        if hi:
            lathe_ball(M, (x, SIGN_H / 2 + 0.34, 0), 0.02, 12, 'steel_chrome')
    quad(F, (0, 0, d / 2 - 0.028), SIGN_W - 2 * t, SIGN_H - 2 * t, 'plastic_monitor')


# ---- barrier ---------------------------------------------------------------------------------


def build_barrier(M, level):
    """Crowd barrier panel: round rails, balusters, two end posts on cross feet."""
    P = LOD[level]
    hi = P['detail']
    hw, H = BARRIER_W / 2, BARRIER_H
    for s in (-1, 1):
        x = s * hw
        strut(M, (x, 0.04, 0), (x, H, 0), 0.0215, P['rod'], 'steel_chrome', caps=hi)
        rbox(M, (x, 0.02, 0), (0.05, 0.04, 0.56), 'steel_black', P, bevel=0.008 if hi else 0.0)
        for dz in (-0.27, 0.27):
            rbox(M, (x, 0.021, dz), (0.054, 0.042, 0.03), 'rubber_black', P, bevel=0.005 if hi else 0.0)
    for y, r in ((H - 0.02, 0.0215), (0.58, 0.015), (0.14, 0.015)):
        strut(M, (-hw, y, 0), (hw, y, 0), r, P['rod'], 'steel_chrome', caps=hi)
    n = 22
    for i in range(1, n):
        x = -hw + i * (BARRIER_W / n)
        strut(M, (x, 0.14, 0), (x, H - 0.02, 0), 0.0085, P['diag'] + (1 if not hi else 0), 'steel_chrome')
    if hi:
        for s in (-1, 1):
            lathe_ball(M, (s * hw, H, 0), 0.0215, 18, 'steel_chrome')


# ---- marker post -----------------------------------------------------------------------------


def build_marker(M, F, level):
    """Post with a framed square plate at 1.0 to 1.7 m, face toward +z, standing on a bolted base."""
    P = LOD[level]
    hi = P['detail']
    rbox(M, (0, 0.007, -0.07), (0.3, 0.014, 0.3), 'steel_black', P, bevel=0.003 if hi else 0.0)
    if hi:
        for sx in (-1, 1):
            for sz in (-1, 1):
                hex_bolt(M, (sx * 0.12, 0.014, -0.07 + sz * 0.12), 0.014, 0.01, 'steel_chrome', normal='y')
    rbox(M, (0, 0.7, -0.07), (0.07, 1.4, 0.07), 'steel_black', P, bevel=0.009 if hi else 0.0)
    fw, fh, ft, fd = MARK_W + 0.06, MARK_H + 0.06, 0.03, 0.03
    cy = MARK_CY
    for sy in (-1, 1):
        rbox(M, (0, cy + sy * (fh / 2 - ft / 2), -0.03), (fw, ft, fd), 'steel_black', P, bevel=0.005 if hi else 0.0)
    for sx in (-1, 1):
        rbox(M, (sx * (fw / 2 - ft / 2), cy, -0.03), (ft, fh - 2 * ft, fd), 'steel_black', P, bevel=0.005 if hi else 0.0)
    rbox(M, (0, cy, -0.0455), (fw - 0.02, fh - 0.02, 0.01), 'steel_black', P, bevel=0.0)
    quad(F, (0, cy, -0.02), MARK_W, MARK_H, 'plastic_monitor')


# ---- assembly --------------------------------------------------------------------------------


def build(level):
    """Returns {part name: Mesh} for one level of detail."""
    parts = {n: Mesh(n) for n in ATLAS_PARTS + FACE_PARTS}
    build_truss(parts['truss'], level)
    build_fixture(parts['fixture_body'], parts['fixture_lens'], level)
    build_banner(parts['banner_frame'], parts['banner_fabric'], level)
    build_sign(parts['sign_body'], parts['sign_face'], level)
    build_barrier(parts['barrier'], level)
    build_marker(parts['marker_post'], parts['marker_face'], level)
    return parts


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
