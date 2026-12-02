"""Geometry of the Roxzone and finish kit (Blender 5.x): gate with threshold mat, bench, supply table,
finish barrier and the finish arch with its timing mat, plus three flat 'face' parts (the sign
faces) that the renderer paints itself.

Game coordinates everywhere (x right, y up, +z toward the player, 1 unit = 1 m). Every part has its
own origin on the floor, centred on x, front toward +z. The renderer instances and merges them
(src/render/roxzone.js).

Parts of the game GLB (contract of tests/roxzone.test.js):
  gate, bench, table, barrier, arch, gate_face, table_face, arch_face.
The same builder runs twice: 'high' is the bake source (round tubes, bevels, bolts, pleats, cups,
checker tiles), 'low' is the hand budgeted game mesh.
"""

import math
from contextlib import contextmanager

import bpy  # noqa: F401
from mathutils import Matrix, Vector

from kit import *  # noqa: F401,F403
from kit import Mesh, Path, circle, hex_bolt, lathe, sweep, box  # noqa: F401

ALIAS = {}

ATLAS_PARTS = ('gate', 'bench', 'table', 'barrier', 'arch')
FACE_PARTS = ('gate_face', 'table_face', 'arch_face')
# keeps each part's high and low copy away from the neighbours while baking
BAKE_OFFSET = {
    'arch': (0, 3, 0),
    'gate': (12, 3, 0),
    'bench': (20, 3, 0),
    'table': (26, 3, 0),
    'barrier': (32, 3, 0),
}

LOD = {
    'high': dict(chord=24, diag=10, rr=4, bevel_w=0.004, bevel_seg=3, lathe=48, rod=14, detail=True),
    'low': dict(chord=6, diag=3, rr=2, bevel_w=0.0, bevel_seg=1, lathe=8, rod=6, detail=False),
}

# ---- dimensions (metres) ---------------------------------------------------------------------
GATE_W, GATE_POST, GATE_POST_H = 4.4, 0.18, 2.9
GATE_HEAD_H, GATE_HEAD_D = 0.62, 0.2
GATE_SIGN_W, GATE_SIGN_H = 4.18, 0.46
GATE_SIGN_Y = GATE_POST_H + GATE_HEAD_H / 2
MAT_W, MAT_D, MAT_T = 4.7, 1.1, 0.024
TABLE_W, TABLE_D, TABLE_H = 1.8, 0.7, 0.92
BENCH_L, BENCH_D, BENCH_H = 1.6, 0.34, 0.43
BARRIER_W, BARRIER_H = 2.4, 1.07
ARCH_LEG_X, ARCH_SEC, ARCH_HEAD_Y = 3.4, 0.5, 4.05
ARCH_SIGN_W, ARCH_SIGN_H, ARCH_SIGN_D, ARCH_SIGN_Y = 4.2, 1.15, 0.14, 2.95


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
    if not P['detail'] and rot is None and centre[1] - size[1] / 2 < 0.03 and '-y' not in skip:
        skip = tuple(skip) + ('-y',)
    box(mesh, centre, size, mat, P['bevel_w'] if bevel is None else bevel, P['bevel_seg'] if seg is None else seg, skip=skip, rot=rot)


def strut(M, a, b, r, sides, mat, caps=False, up=None):
    a, b = Vector(a), Vector(b)
    t = (b - a).normalized()
    U = Vector(up) if up is not None else (Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0)))
    sweep(M, Path([a, b]), circle(r, sides), mat=mat, up=U, caps=caps)


def quad(M, c, w, h, mat):
    """A single flat face centred at c, facing +z."""
    cx, cy, cz = c
    pts = [(cx - w / 2, cy - h / 2, cz), (cx + w / 2, cy - h / 2, cz), (cx + w / 2, cy + h / 2, cz), (cx - w / 2, cy + h / 2, cz)]
    M.face([M.bm.verts.new(p) for p in pts], mat)


def flat(M, pts, mat, thick=0.004):
    """A horizontal polygon given as (x, z, y) triples, built as a thin closed prism so the normals
    recalculated in Mesh.finish() cannot flip it face down."""
    top = [M.bm.verts.new((p[0], p[2] + thick, p[1])) for p in pts]
    bot = [M.bm.verts.new((p[0], p[2], p[1])) for p in pts]
    n = (top[1].co - top[0].co).cross(top[2].co - top[1].co)
    if n.y < 0:
        top.reverse()
        bot.reverse()
    M.face(top, mat)
    M.face(list(reversed(bot)), mat)
    k = len(top)
    for i in range(k):
        j = (i + 1) % k
        M.face([bot[i], bot[j], top[j], top[i]], mat)


def lathe_ball(M, centre, r, segs, mat):
    prof = [(0, -r), (r * 0.7, -r * 0.7), (r, 0), (r * 0.7, r * 0.7), (0, r)]
    lathe(M, prof, segs, centre=centre, mat=mat, closed=False)


def truss(M, origin, u, v, w, length, h, bays, faces, P, chord_r=0.024, diag_r=0.01, mat='steel_black'):
    """Box truss of half section h: four round chords along u and zig zag diagonals on the listed
    faces, ('w', +1) = the face at w = +h, and so on."""
    o = Vector(origin)
    u, v, w = Vector(u), Vector(v), Vector(w)
    axes = {'v': v, 'w': w}
    for sv in (-1, 1):
        for sw in (-1, 1):
            a = o + v * sv * h + w * sw * h
            strut(M, a, a + u * length, chord_r, P['chord'], mat)
    bay = length / bays
    for i in range(bays):
        ua, ub = bay * i, bay * (i + 1)
        up = i % 2 == 0
        for axis, sign in faces:
            fixed = axes[axis]
            free = axes['v' if axis == 'w' else 'w']
            a = o + u * ua + fixed * sign * h + free * (-h if up else h)
            b = o + u * ub + fixed * sign * h + free * (h if up else -h)
            strut(M, a, b, diag_r, P['diag'], mat)
    if P['detail']:
        # welded nodes where the diagonals meet the chords
        for i in range(1, bays):
            for sv in (-1, 1):
                for sw in (-1, 1):
                    lathe_ball(M, o + u * bay * i + v * sv * h + w * sw * h, chord_r * 0.8, 10, mat)


# ---- gate ------------------------------------------------------------------------------------


def build_gate(M, F, level):
    """Entry or exit gate: two posts on base plates, a sign cabinet across the top with knee braces,
    and the rubber threshold mat with three yellow chevrons pointing toward -z. The sign face is a
    separate flat part."""
    P = LOD[level]
    hi = P['detail']
    px = GATE_W / 2 - GATE_POST / 2
    for s in (-1, 1):
        x = s * px
        rbox(M, (x, GATE_POST_H / 2 + 0.03, 0), (GATE_POST, GATE_POST_H - 0.06, GATE_POST), 'steel_black', P, bevel=0.012 if hi else 0.0)
        rbox(M, (x, 0.0125, 0), (0.44, 0.025, 0.44), 'steel_chrome', P, bevel=0.005 if hi else 0.0)
        rbox(M, (x, 0.04, 0), (0.24, 0.03, 0.24), 'steel_black', P, bevel=0.006 if hi else 0.0)
        if hi:
            for dx in (-0.17, 0.17):
                for dz in (-0.17, 0.17):
                    hex_bolt(M, (x + dx, 0.025, dz), 0.016, 0.012, 'steel_chrome', normal='y')
            # cable slot and rubber grip band on the post
            rbox(M, (x, 1.1, GATE_POST / 2 + 0.002), (0.05, 1.5, 0.006), 'rubber_black', P, bevel=0.002)
            rbox(M, (x, 1.1, -GATE_POST / 2 - 0.002), (0.05, 1.5, 0.006), 'rubber_black', P, bevel=0.002)
    # sign cabinet: shell, face recess lip, end caps
    hy, hd = GATE_POST_H + GATE_HEAD_H / 2, GATE_HEAD_D
    rbox(M, (0, hy, 0), (GATE_W + 0.1, GATE_HEAD_H, hd), 'steel_black', P, bevel=0.02 if hi else 0.0)
    rbox(M, (0, hy + GATE_HEAD_H / 2 + 0.012, 0), (GATE_W - 0.2, 0.024, hd - 0.04), 'steel_chrome', P, bevel=0.004 if hi else 0.0)
    if hi:
        for s in (-1, 1):
            # lip around the face on both sides
            for zz in (hd / 2, -hd / 2):
                rbox(M, (s * (GATE_SIGN_W / 2 + 0.035), hy, zz + (0.003 if zz > 0 else -0.003)), (0.03, GATE_HEAD_H - 0.08, 0.006), 'steel_black', P, bevel=0.002)
        for k in range(8):
            x = -1.75 + k * 0.5
            rbox(M, (x, hy + GATE_HEAD_H / 2 + 0.004, 0), (0.18, 0.006, 0.06), 'rubber_black', P, bevel=0.002)
    # light bar under the cabinet, face frame and post collars: these carry the silhouette of the portal
    rbox(M, (0, GATE_POST_H - 0.012, 0.02), (GATE_W - 0.34, 0.03, 0.06), 'steel_chrome', P, bevel=0.006 if hi else 0.0)
    for s in (-1, 1):
        rbox(M, (s * px, GATE_POST_H - 0.05, 0), (GATE_POST + 0.07, 0.1, GATE_POST + 0.07), 'steel_chrome', P, bevel=0.008 if hi else 0.0)
        rbox(M, (s * px, 0.62, 0), (GATE_POST + 0.045, 0.07, GATE_POST + 0.045), 'steel_chrome', P, bevel=0.006 if hi else 0.0)
    for zz in ((hd / 2 + 0.012, -hd / 2 - 0.012) if hi else (hd / 2 + 0.012,)):
        for sy in (-1, 1):
            rbox(M, (0, hy + sy * (GATE_SIGN_H / 2 + 0.045), zz), (GATE_SIGN_W + 0.1, 0.05, 0.024), 'steel_black', P, bevel=0.004 if hi else 0.0)
        for sx in (-1, 1):
            rbox(M, (sx * (GATE_SIGN_W / 2 + 0.05), hy, zz), (0.05, GATE_SIGN_H + 0.14, 0.024), 'steel_black', P, bevel=0.004 if hi else 0.0)
    # knee braces inside the portal
    for s in (-1, 1):
        a = (s * (px - GATE_POST / 2), GATE_POST_H - 0.62, 0)
        b = (s * (px - GATE_POST / 2 - 0.46), GATE_POST_H, 0)
        strut(M, a, b, 0.021, P['rod'] if hi else 4, 'steel_black', caps=True, up=(0, 0, 1))
    # threshold mat: slab with sloped edges, chevrons on top
    c = 0.03
    top = MAT_T
    slab = [(-MAT_W / 2, MAT_D / 2, 0), (MAT_W / 2, MAT_D / 2, 0), (MAT_W / 2, -MAT_D / 2, 0), (-MAT_W / 2, -MAT_D / 2, 0)]
    rbox(M, (0, top / 2, 0), (MAT_W, top, MAT_D), 'rubber_black', P, bevel=0.009 if hi else 0.0, skip=('-y',))
    for z0 in (0.04, -0.14, -0.32) if hi else ():
        # a chevron is two parallelograms meeting on the centre line (baked into the low mat)
        zt = top
        for s in (-1, 1):
            flat(M, [(0, z0, zt), (s * 0.95, z0 + 0.22, zt), (s * 0.95, z0 + 0.34, zt), (0, z0 + 0.12, zt)], 'paint_yellow')
    quad(F, (0, GATE_SIGN_Y, hd / 2 + 0.002), GATE_SIGN_W, GATE_SIGN_H, 'plastic_monitor')


# ---- bench -----------------------------------------------------------------------------------


def build_bench(M, level):
    """Athlete bench: grey slatted seat on two chrome trestle frames with rubber feet."""
    P = LOD[level]
    hi = P['detail']
    L, D = BENCH_L, BENCH_D
    if hi:
        n = 4
        gap = 0.014
        w = (D - gap * (n - 1)) / n
        for i in range(n):
            z = -D / 2 + w / 2 + i * (w + gap)
            rbox(M, (0, BENCH_H, z), (L, 0.045, w), 'urethane_grey', P, bevel=0.009, seg=3)
    else:
        rbox(M, (0, BENCH_H, 0), (L, 0.045, D), 'urethane_grey', P, bevel=0.0)
    for s in (-1, 1):
        x = s * (L / 2 - 0.2)
        if hi:
            rbox(M, (x, BENCH_H - 0.045, 0), (0.05, 0.045, D - 0.04), 'steel_chrome', P, bevel=0.008)
        for sz in (-1, 1):
            strut(M, (x, BENCH_H - 0.05, sz * 0.095), (x, 0.03, sz * 0.19), 0.019, P['rod'] if hi else 4, 'steel_chrome', caps=hi)
            if hi:
                rbox(M, (x, 0.0125, sz * 0.19), (0.06, 0.025, 0.07), 'rubber_black', P, bevel=0.005)
        if not hi:
            rbox(M, (x, 0.0125, 0), (0.06, 0.025, 0.4), 'rubber_black', P)
        if hi:
            strut(M, (x, 0.2, -0.14), (x, 0.2, 0.14), 0.012, P['rod'], 'steel_chrome', caps=False)


# ---- supply table ----------------------------------------------------------------------------


def skirt(M, w, d, y0, y1, mat, P, pleats):
    """Table cloth: a rectangular tube around the table, with pleats in the high version."""
    hw, hd = w / 2, d / 2
    loop = []
    if pleats:
        step = 0.045
        for x in [-hw + i * step for i in range(int(w / step) + 1)]:
            loop.append((x, hd, 0, 1))
        for z in [hd - i * step for i in range(1, int(d / step) + 1)]:
            loop.append((hw, z, 1, 0))
        for x in [hw - i * step for i in range(1, int(w / step) + 1)]:
            loop.append((x, -hd, 0, -1))
        for z in [-hd + i * step for i in range(1, int(d / step))]:
            loop.append((-hw, z, -1, 0))
        rings = 6
    else:
        loop = [(-hw, hd, 0, 1), (hw, hd, 0, 1), (hw, -hd, 0, -1), (-hw, -hd, 0, -1)]
        rings = 1
    cols = []
    for k, (x, z, nx, nz) in enumerate(loop):
        col = []
        for r in range(rings + 1):
            t = r / rings
            y = y1 + (y0 - y1) * t
            amp = 0.0
            if pleats:
                amp = 0.011 * math.sin(k * 1.6) * (0.35 + 0.65 * t) + 0.006 * t
            col.append(M.bm.verts.new((x + nx * amp, y, z + nz * amp)))
        cols.append(col)
    n = len(loop)
    for k in range(n):
        a, b = cols[k], cols[(k + 1) % n]
        for r in range(rings):
            M.face([a[r], a[r + 1], b[r + 1], b[r]], mat)


def cooler(M, x, z, y0, P, mat_body='urethane_white', mat_cap='steel_chrome'):
    """Drink cooler: tapered body, shoulder, cap and a tap."""
    segs = P['lathe'] if P['detail'] else 6
    prof = [(0.0, 0.0), (0.095, 0.0), (0.105, 0.04), (0.105, 0.30), (0.082, 0.36), (0.045, 0.385), (0.0, 0.385)]
    if not P['detail']:
        prof = [(0.0, 0.0), (0.105, 0.0), (0.105, 0.3), (0.065, 0.36), (0.0, 0.385)]
    lathe(M, prof, segs, centre=(x, y0, z), mat=mat_body, closed=False)
    if P['detail']:
        lathe(M, [(0.0, 0.385), (0.05, 0.385), (0.052, 0.405), (0.04, 0.415), (0.0, 0.415)], segs, centre=(x, y0, z), mat=mat_cap, closed=False)
        rbox(M, (x, y0 + 0.07, z + 0.118), (0.026, 0.026, 0.05), 'steel_chrome', P, bevel=0.004)
        # moulded ribs
        for yy in (0.12, 0.2):
            lathe(M, [(0.1, yy), (0.108, yy + 0.008), (0.1, yy + 0.016)], segs, centre=(x, y0, z), mat=mat_body, closed=False)


def build_table(M, F, level):
    """Supply table: black cloth to the floor, two drink coolers, a tray of paper cups and two stacks
    of towels. Sign plate on the cloth is a separate flat part (front and back)."""
    P = LOD[level]
    hi = P['detail']
    skirt(M, TABLE_W, TABLE_D, 0.03, TABLE_H, 'nylon_black', P, hi)
    rbox(M, (0, TABLE_H + 0.008, 0), (TABLE_W + 0.03, 0.016, TABLE_D + 0.03), 'nylon_black', P, bevel=0.006 if hi else 0.0)
    y0 = TABLE_H + 0.016
    cooler(M, -0.68, 0.0, y0, P)
    cooler(M, -0.4, 0.0, y0, P)
    # cup tray: low version is a block whose cups are baked
    tx, tw, td = 0.04, 0.5, 0.34
    rbox(M, (tx, y0 + 0.01, 0), (tw, 0.02, td), 'urethane_grey', P, bevel=0.004 if hi else 0.0)
    if hi:
        for i in range(8):
            for j in range(5):
                cx = tx - tw / 2 + 0.036 + i * 0.0545
                cz = -td / 2 + 0.036 + j * 0.0675
                lathe(M, [(0.0, 0.0), (0.021, 0.0), (0.03, 0.085), (0.0325, 0.086), (0.03, 0.082), (0.0, 0.0)][:5] + [(0.0, 0.01)], 12, centre=(cx, y0 + 0.02, cz), mat='urethane_white', closed=False)
    else:
        rbox(M, (tx, y0 + 0.02 + 0.04, 0), (tw - 0.02, 0.08, td - 0.02), 'urethane_white', P, bevel=0.0)
    # towel stacks
    for k, x in enumerate((0.5, 0.78)):
        if hi:
            for i in range(9):
                jitter = ((i * 7) % 5 - 2) * 0.004
                rbox(M, (x + jitter, y0 + 0.012 + i * 0.026, 0.01 - jitter), (0.26, 0.024, 0.34), 'nylon_white', P, bevel=0.007, seg=3)
        else:
            rbox(M, (x, y0 + 0.12, 0), (0.26, 0.24, 0.34), 'nylon_white', P, bevel=0.0)
    quad(F, (0, 0.5, TABLE_D / 2 + 0.003), 0.8, 0.2, 'plastic_monitor')


# ---- finish barrier --------------------------------------------------------------------------


def build_barrier(M, level):
    """Finish chute barrier panel along x: black skirt panel on cross feet, three chrome rails and
    two round posts. Open above the skirt so the crowd behind it stays visible."""
    P = LOD[level]
    hi = P['detail']
    hw = BARRIER_W / 2
    for s in (-1, 1):
        x = s * hw
        strut(M, (x, 0.04, 0), (x, BARRIER_H, 0), 0.0225, P['rod'] if hi else 5, 'steel_chrome', caps=hi)
        rbox(M, (x, 0.02, 0), (0.05, 0.04, 0.6), 'steel_black', P, bevel=0.008 if hi else 0.0)
        if hi:
            for dz in (-0.28, 0.28):
                rbox(M, (x, 0.021, dz), (0.056, 0.042, 0.034), 'rubber_black', P, bevel=0.005)
    for y, r in ((BARRIER_H - 0.02, 0.0225), (0.9, 0.015), (0.76, 0.015)):
        strut(M, (-hw, y, 0), (hw, y, 0), r, P['rod'] if hi else 4, 'steel_chrome', caps=hi)
    # skirt: framed panel
    rbox(M, (0, 0.4, 0), (BARRIER_W - 0.06, 0.56, 0.03), 'steel_black', P, bevel=0.006 if hi else 0.0)
    if hi:
        # raised inner frame and the stiffeners on both faces
        for zz in (0.0185, -0.0185):
            for sy in (-1, 1):
                rbox(M, (0, 0.4 + sy * 0.225, zz), (BARRIER_W - 0.2, 0.022, 0.008), 'steel_black', P, bevel=0.002)
            for sx in (-1, 1):
                rbox(M, (sx * (hw - 0.11), 0.4, zz), (0.022, 0.43, 0.008), 'steel_black', P, bevel=0.002)
        for s in (-1, 1):
            lathe_ball(M, (s * hw, BARRIER_H, 0), 0.0225, 18, 'steel_chrome')
            for sy in (0.17, 0.63):
                for zz in (0.016, -0.016):
                    hex_bolt(M, (s * (hw - 0.09), sy, zz), 0.01, 0.006, 'steel_chrome', normal='z+' if zz > 0 else 'z-')
        # trim strip along the top edge of the skirt
        rbox(M, (0, 0.686, 0), (BARRIER_W - 0.06, 0.02, 0.04), 'steel_chrome', P, bevel=0.004)
    else:
        rbox(M, (0, 0.686, 0), (BARRIER_W - 0.06, 0.02, 0.04), 'steel_chrome', P, bevel=0.0)


# ---- finish arch -----------------------------------------------------------------------------


def build_arch(M, F, level):
    """Finish arch: two box truss legs in yellow collars, a box truss header, the FINISH sign hung
    on rods and the chequered timing mat on the floor. Spans x -3.65 .. 3.65, header top at 4.3 m."""
    P = LOD[level]
    hi = P['detail']
    h = ARCH_SEC / 2
    leg_h = ARCH_HEAD_Y - h
    bays_leg = 6
    for s in (-1, 1):
        x = s * ARCH_LEG_X
        inner = ('v', -s)  # the face looking into the finish lane
        truss(M, (x, 0.0, 0), (0, 1, 0), (1, 0, 0), (0, 0, 1), leg_h, h, bays_leg, [('w', 1), ('w', -1), inner], P)
        # base plate and yellow collar
        rbox(M, (x, 0.012, 0), (0.72, 0.024, 0.72), 'steel_black', P, bevel=0.005 if hi else 0.0)
        rbox(M, (x, 0.3, 0), (ARCH_SEC + 0.05, 0.5, ARCH_SEC + 0.05), 'paint_yellow', P, bevel=0.01 if hi else 0.0, skip=('-y',))
        if hi:
            for dx in (-0.3, 0.3):
                for dz in (-0.3, 0.3):
                    hex_bolt(M, (x + dx, 0.024, dz), 0.02, 0.014, 'steel_chrome', normal='y')
            for dz in (-0.265, 0.265):
                hex_bolt(M, (x, 0.3, dz), 0.016, 0.008, 'steel_chrome', normal='z+' if dz > 0 else 'z-')
    # header, bolted onto the legs
    span = 2 * ARCH_LEG_X + ARCH_SEC
    truss(M, (-span / 2, ARCH_HEAD_Y, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1), span, h, 10, [('w', 1), ('w', -1), ('v', -1)], P)
    for s in (-1, 1):
        rbox(M, (s * (span / 2 - 0.006), ARCH_HEAD_Y, 0), (0.012, ARCH_SEC + 0.04, ARCH_SEC + 0.04), 'steel_black', P, bevel=0.004 if hi else 0.0)
    # yellow accent bar along the header front
    rbox(M, (0, ARCH_HEAD_Y - h - 0.015, h + 0.012), (span - 0.2, 0.03, 0.024), 'paint_yellow', P, bevel=0.004 if hi else 0.0)
    # sign hung on two rods
    sy, sw, sh, sd = ARCH_SIGN_Y, ARCH_SIGN_W, ARCH_SIGN_H, ARCH_SIGN_D
    t = 0.07
    for dy in (-1, 1):
        rbox(M, (0, sy + dy * (sh / 2 - t / 2), 0), (sw, t, sd), 'steel_black', P, bevel=0.01 if hi else 0.0)
    for dx in (-1, 1):
        rbox(M, (dx * (sw / 2 - t / 2), sy, 0), (t, sh - 2 * t, sd), 'steel_black', P, bevel=0.01 if hi else 0.0)
    rbox(M, (0, sy, -sd / 2 + 0.01), (sw - 0.02, sh - 0.02, 0.02), 'steel_black', P, bevel=0.0)
    for x in (-1.6, 1.6):
        strut(M, (x, sy + sh / 2, 0), (x, ARCH_HEAD_Y - h, 0), 0.012, P['rod'] if hi else 4, 'steel_chrome')
        rbox(M, (x, sy + sh / 2 + 0.01, 0), (0.07, 0.03, 0.07), 'steel_chrome', P, bevel=0.004 if hi else 0.0)
    quad(F, (0, sy, sd / 2 - 0.028), sw - 2 * t, sh - 2 * t, 'plastic_monitor')
    # timing mat across the line: slab, two chrome sensor strips, chequered band
    mw, md, mt = 6.0, 0.8, 0.022
    rbox(M, (0, mt / 2, 0), (mw, mt, md), 'rubber_black', P, bevel=0.008 if hi else 0.0, skip=('-y',))
    if hi:
        for z in (-0.3, 0.3):
            rbox(M, (0, mt + 0.002, z), (mw - 0.3, 0.008, 0.03), 'steel_chrome', P, bevel=0.002)
        n, sq = 30, 0.2
        for i in range(n):
            for j in range(2):
                if (i + j) % 2 == 0:
                    x0 = -n * sq / 2 + i * sq
                    z0 = -sq + j * sq
                    flat(M, [(x0 + 0.004, z0 + 0.004, mt + 0.003), (x0 + sq - 0.004, z0 + 0.004, mt + 0.003), (x0 + sq - 0.004, z0 + sq - 0.004, mt + 0.003), (x0 + 0.004, z0 + sq - 0.004, mt + 0.003)], 'nylon_white')


# ---- assembly --------------------------------------------------------------------------------


def build(level):
    """Returns {part name: Mesh} for one level of detail."""
    parts = {n: Mesh(n) for n in ATLAS_PARTS + FACE_PARTS}
    build_gate(parts['gate'], parts['gate_face'], level)
    build_bench(parts['bench'], level)
    build_table(parts['table'], parts['table_face'], level)
    build_barrier(parts['barrier'], level)
    build_arch(parts['arch'], parts['arch_face'], level)
    return parts


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
