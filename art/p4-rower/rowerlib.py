"""Geometry of the P4 indoor rower (air rower on a monorail). Blender 5.x.

Game coordinates everywhere (x right, y up, +z toward the player, -z toward the flywheel, 1 unit
= 1 m). The pivot is the floor under the flywheel front, like the file it replaces, because the
renderer places the frame there and slides the seat, handle and chain by hand (see
src/render/equipment.js, j === 4).

Parts (the contract of tests/anchors.test.js): frame, seat, handle, chain.
Anchors: chain_exit, counter, handle.chain.

The same builder runs twice. 'high' is the bake source (real slots in the flywheel grille, 3 segment
bevels, ribbed grips, seat ribs, tick marks). 'low' is the hand budgeted game mesh. What the low mesh
leaves out comes back through the baked atlas (colour times ambient occlusion).
"""

import math
from contextlib import contextmanager

import bmesh  # noqa: F401
import bpy  # noqa: F401
from mathutils import Matrix, Vector

from kit import *  # noqa: F401,F403
from kit import Mesh, Path, box, circle, fillet, lathe, rounded_rect, sweep, to_blender  # noqa: F401

# ---- shading ------------------------------------------------------------------------------------
# Slot name -> library material of art/materials/materials.json. Slots that share a library entry
# differ only in how shiny the game shows them (vertex colour channel 0, see src/race/props.js).
ALIAS = {
    'housing': 'steel_black',  # moulded flywheel cage and leg plastic: same black, more matte
    'screen': 'plastic_monitor',  # monitor glass
    'void': 'plastic_monitor',  # bake only: the dark inside of the flywheel cage
    'vane': 'steel_black',  # bake only: the lighter vanes of the grille
}
SHINE = {
    'steel_black': 0.72,
    'housing': 0.42,
    'steel_chrome': 1.0,
    'rubber_black': 0.08,
    'plastic_monitor': 0.5,
    'screen': 0.92,
    'nylon_black': 0.0,
    'void': 0.0,
    'vane': 0.5,
}

# Where the parts sit while baking, so their rays never see each other.
BAKE_OFFSET = {'frame': (0, 0, 0), 'seat': (4, 0, 0), 'handle': (-4, 1, 0), 'chain': (6, 0, 0)}

LOD = {
    'high': dict(tube_sides=32, rr_steps=4, bevel_w=0.004, bevel_seg=3, lathe_seg=120, detail=True),
    'low': dict(tube_sides=12, rr_steps=2, bevel_w=0.003, bevel_seg=1, lathe_seg=28, detail=False),
}

# ---- dimensions (metres). Sources and what is unconfirmed: art/p4-rower/qa.md ---------------------
RAIL_W, RAIL_H = 0.070, 0.075
RAIL_TOP = 0.36  # the seat origin is placed at y 0.46 by the renderer: 0.10 of cushion and carriage
RAIL_Y = RAIL_TOP - RAIL_H / 2
RAIL_Z0, RAIL_Z1 = 0.0, 2.44
CAGE_C = (0.0, 0.46, -0.10)
CAGE_R = 0.235
CAGE_HW = 0.105  # half width of the flywheel cage
FOOT_Z_FRONT = -0.20
FOOT_Z_REAR = 2.36
MON_C = Vector((0.0, 1.165, 0.0))
MON_TILT = math.radians(-8)  # top leans back toward the flywheel
PLATE_C = (0.122, 0.43, 0.43)
PLATE_TILT = math.radians(42)  # heel (toward the player) goes down


# ---- builders -----------------------------------------------------------------------------------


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


def rot_x(deg_or_rad):
    return Matrix.Rotation(deg_or_rad, 3, 'X')


def tube(mesh, a, b, r, mat, sides, up=None, cap=0.003, ends=True):
    a, b = Vector(a), Vector(b)
    t = (b - a).normalized()
    U = Vector(up) if up is not None else (Vector((0, 1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0)))
    kw = {}
    if ends:
        kw = dict(start_ends=[(cap, 0.86)], end_ends=[(cap, 0.86)])
    sweep(mesh, Path([a, b]), circle(r, sides), mat=mat, up=U, **kw)


def beam(mesh, a, b, w, h, mat, r, steps, up, cap=0.003, mat_fn=None):
    """Rounded rectangle bar between a and b. w runs along t x up, h along up."""
    a, b = Vector(a), Vector(b)
    sweep(
        mesh, Path([a, b]), rounded_rect(w, h, r, steps), mat=mat, mat_fn=mat_fn, up=Vector(up),
        start_ends=[(cap, 0.9)], end_ends=[(cap, 0.9)],
    )


def lathe_x(mesh, profile, segs, centre, mat=None, mat_fn=None, closed=False):
    """Revolve (radius, axial) about the x axis through `centre`."""
    R = Matrix.Rotation(-math.pi / 2, 3, 'Z')  # lathe's y (axial) becomes x
    with local(mesh, R, centre):
        lathe(mesh, [(r, a) for r, a in profile], segs, centre=(0, 0, 0), mat=mat, mat_fn=mat_fn, closed=closed)


def rbox(mesh, centre, size, mat, P, rot=None, bevel=None, skip=(), seg=None):
    if not P['detail'] and min(size) < 0.012:
        bevel = 0.0  # small parts of the game mesh stay plain boxes, the bake carries the bevel
    box(mesh, centre, size, mat, P['bevel_w'] if bevel is None else bevel, P['bevel_seg'] if seg is None else seg, skip=skip, rot=rot)


def hex_nut(mesh, centre, r, h, mat, segs=6):
    """A hex nut standing on +x (axis along x) at centre."""
    lathe_x(mesh, [(r, 0), (r, h), (r * 0.7, h * 1.25), (0, h * 1.25)], segs, centre, mat=mat)


# ---- the rower -----------------------------------------------------------------------------------


def build_frame(F, level):
    P = LOD[level]
    hi = P['detail']
    sides = P['tube_sides']
    rs = P['rr_steps']

    # -- monorail: chrome top and sides, black underside -------------------------------------------
    prof = rounded_rect(RAIL_W, RAIL_H, 0.008, rs)

    def rail_mat(s, j):
        b = (prof[j][1] + prof[(j + 1) % len(prof)][1]) / 2
        return 'steel_chrome' if b > -0.018 else 'steel_black'

    sweep(F, Path([Vector((0, RAIL_Y, RAIL_Z0)), Vector((0, RAIL_Y, RAIL_Z1))]), prof, mat_fn=rail_mat, up=(0, 1, 0))
    if hi:
        # the ribbed track the seat wheels run on: two shallow dark strips
        for x in (-0.021, 0.021):
            rbox(F, (x, RAIL_TOP + 0.0008, 1.2), (0.012, 0.0016, 2.3), 'rubber_black', P, bevel=0.0004, seg=1)
    # end cap and the seat stop
    rbox(F, (0, RAIL_Y, RAIL_Z1 + 0.012), (0.074, 0.079, 0.026), 'rubber_black', P)
    rbox(F, (0, RAIL_TOP + 0.011, RAIL_Z1 - 0.045), (0.058, 0.022, 0.05), 'rubber_black', P, bevel=0.004)

    # -- rear support: post and a wide foot with rubber end caps ---------------------------------
    post_top = RAIL_Y - RAIL_H / 2
    rbox(F, (0, (post_top + 0.045) / 2, FOOT_Z_REAR), (0.060, post_top - 0.045, 0.07), 'housing', P)
    rbox(F, (0, post_top - 0.006, FOOT_Z_REAR), (0.092, 0.012, 0.09), 'housing', P, skip=())
    rbox(F, (0, 0.0225, FOOT_Z_REAR), (0.47, 0.045, 0.07), 'housing', P)
    for s in (-1, 1):
        rbox(F, (s * 0.26, 0.0225, FOOT_Z_REAR), (0.04, 0.045, 0.078), 'rubber_black', P, bevel=0.0035)

    # -- front stand: cross foot 0.61 wide, two legs up to the cage sides --------------------------
    rbox(F, (0, 0.0225, FOOT_Z_FRONT), (0.53, 0.045, 0.075), 'housing', P)
    for s in (-1, 1):
        rbox(F, (s * 0.285, 0.0225, FOOT_Z_FRONT), (0.04, 0.045, 0.083), 'rubber_black', P, bevel=0.0035)
        a = Vector((s * 0.235, 0.040, FOOT_Z_FRONT))
        b = Vector((s * 0.122, 0.37, -0.10))
        beam(F, a, b, 0.05, 0.042, 'housing', 0.008, rs, up=(0, 0, 1), cap=0.003)
        # mounting plate where the leg meets the cage side
        rbox(F, (s * (CAGE_HW + 0.008), 0.385, -0.10), (0.016, 0.15, 0.17), 'housing', P, bevel=0.003)
        for dz in (-0.05, 0.05):
            for dy in (-0.04, 0.04):
                # hex screw heads on the outside of the plate (the low mesh gets them from the bake)
                if hi:
                    lathe_x(F, [(0.007, 0), (0.007, 0.004 * s), (0.005, 0.005 * s), (0, 0.005 * s)], 6, (s * (CAGE_HW + 0.016), 0.385 + dy, -0.10 + dz), mat='steel_chrome')

    # -- flywheel cage -----------------------------------------------------------------------------
    # One revolved profile. The grille recess floor is a 'void' (dark) surface; the hi mesh adds the
    # radial vanes standing on it, the low mesh keeps a shallow flat floor and gets the vanes by bake.
    cy, cz = CAGE_C[1], CAGE_C[2]
    hw, R = CAGE_HW, CAGE_R
    rim_in = R - 0.006
    ring_r, hub_r = 0.200, 0.066
    d = 0.028 if hi else 0.014  # recess depth below the rim face
    half = [  # (radius, x, material of the segment that starts here), side x < 0
        (0.0, -hw - 0.010, 'housing'), (0.052, -hw - 0.010, 'housing'), (0.056, -hw - 0.006, 'housing'),
        (0.056, -hw, 'housing'), (hub_r, -hw, 'housing'), (hub_r, -hw + d, 'void'), (ring_r, -hw + d, 'housing'),
        (ring_r, -hw, 'housing'), (rim_in, -hw, 'housing'), (R, -hw + 0.008, 'housing'), (R, 0.0, 'housing'),
    ]
    n_half = len(half)
    prof_cage = [(r, x) for r, x, _ in half] + [(r, -x) for r, x, _ in reversed(half[:-1])]
    seg_mats = [half[i][2] for i in range(n_half - 1)] + ['housing'] + [half[n_half - 3 - k][2] for k in range(n_half - 2)]
    lathe_x(F, prof_cage, P['lathe_seg'], (0, cy, cz), mat_fn=lambda j: seg_mats[j], closed=False)
    if hi:
        for side in (-1, 1):
            for k in range(36):
                ang = 2 * math.pi * k / 36
                mid_r = 0.1335
                cx = side * (hw - d / 2 - 0.0025)
                centre = (cx, cy + mid_r * math.sin(ang), cz + mid_r * math.cos(ang))
                rbox(F, centre, (d - 0.005, 0.1335, 0.0075), 'vane', P, rot=rot_x(math.pi / 2 - ang), bevel=0.0007, seg=1)
            for rr in (0.105, 0.165):
                top = side * (hw - 0.005)
                bot = side * (hw - d)
                lathe_x(F, [(rr - 0.0035, bot), (rr - 0.0035, top), (rr + 0.0035, top), (rr + 0.0035, bot)], 96, (0, cy, cz), mat='vane', closed=False)
    # hub nuts
    for s in ((-1, 1) if hi else ()):
        lathe_x(F, [(0.014, 0), (0.014, 0.004 * s), (0.010, 0.006 * s), (0, 0.006 * s)], 6, (s * (hw + 0.010), cy, cz), mat='steel_chrome')

    # -- chain nose: a fairing in front of the cage with the chain eyelet ---------------------------
    rbox(F, (0, 0.60, 0.056), (0.13, 0.12, 0.138), 'housing', P, bevel=0.006)
    rbox(F, (0, 0.62, 0.1255), (0.04, 0.04, 0.003), 'plastic_monitor', P, bevel=0.001, seg=1)
    ring_pts = []
    for i in range(0, (20 if hi else 10) + 1):
        a = 2 * math.pi * i / (20 if hi else 10)
        ring_pts.append(Vector((0.0185 * math.cos(a), 0.62 + 0.0185 * math.sin(a), 0.1285)))
    sweep(F, Path(ring_pts), circle(0.0065, 8 if hi else 6), mat='rubber_black', up=(0, 0, 1), caps=False)

    # -- damper: a sector housing on the right side with the lever ---------------------------------
    ang = math.radians(45)  # up and forward from the hub
    dc = (0.0, cy + 0.15 * math.sin(ang), cz + 0.15 * math.cos(ang))
    with local(F, rot_x(-ang + math.pi / 2), (hw + 0.016, dc[1], dc[2])):
        # built flat along local y (radial), rotated so local +y points up and forward
        rbox(F, (0.0, 0.0, 0.0), (0.012, 0.12, 0.075), 'housing', P, bevel=0.003)
        if hi:
            for k in range(11):
                a = math.radians(-35 + k * 7)
                rbox(F, (0.0075, 0.04 * math.cos(a) + 0.0, 0.04 * math.sin(a)), (0.002, 0.012, 0.002), 'steel_chrome', P, bevel=0.0003, seg=1)
        # lever
        rbox(F, (0.014, 0.03, 0.0), (0.012, 0.085, 0.022), 'steel_black', P, bevel=0.003)
        lathe_x(F, [(0.016, 0.0), (0.016, 0.014), (0.012, 0.018), (0, 0.018)], 12 if not hi else 24, (0.02, 0.07, 0.0), mat='rubber_black')

    # -- monitor arm and the monitor ------------------------------------------------------------------
    beam(F, (0, 0.668, -0.15), (0, 1.108, -0.056), 0.032, 0.042, 'housing', 0.008, rs, up=(1, 0, 0), cap=0.003)
    rbox(F, (0, 0.68, -0.155), (0.085, 0.034, 0.075), 'housing', P, bevel=0.004)
    Rm = rot_x(MON_TILT)
    with local(F, Rm, MON_C):
        rbox(F, (0, 0, 0), (0.218, 0.168, 0.046), 'plastic_monitor', P, bevel=0.004)
        rbox(F, (0, 0, -0.032), (0.190, 0.14, 0.03), 'plastic_monitor', P, bevel=0.004)
        # bracket on the back where the arm meets the monitor
        rbox(F, (0, -0.035, -0.058), (0.07, 0.07, 0.03), 'housing', P, bevel=0.004)
        # glass, a little above centre
        rbox(F, (0, 0.012, 0.0245), (0.182, 0.108, 0.004), 'screen', P, bevel=0.0012, seg=1)
        # rubber keys under the glass
        for i in range(5):
            rbox(F, (-0.072 + i * 0.036, -0.058, 0.0235), (0.028, 0.014, 0.004), 'rubber_black', P, bevel=0.0012, seg=1)

    # -- foot rests -----------------------------------------------------------------------------------
    clamp_z = 0.54
    rbox(F, (0, RAIL_Y, clamp_z), (0.096, 0.11, 0.09), 'housing', P, bevel=0.004)
    for s in (-1, 1):
        Rp = rot_x(PLATE_TILT)
        with local(F, Rp, (s * PLATE_C[0], PLATE_C[1], PLATE_C[2])):
            rbox(F, (0, 0, 0), (0.128, 0.016, 0.34), 'housing', P, bevel=0.003)
            # rubber tread, side lips and the heel cup
            rbox(F, (0, 0.010, 0.0), (0.100, 0.006, 0.30), 'rubber_black', P, bevel=0.0025, seg=1)
            for t in (-1, 1):
                rbox(F, (t * 0.060, 0.014, 0.0), (0.010, 0.020, 0.34), 'housing', P, bevel=0.003)
            rbox(F, (0, 0.018, 0.168), (0.128, 0.034, 0.014), 'rubber_black', P, bevel=0.004)
            # strap: a nylon arch across the forefoot
            arch = []
            n = 12 if hi else 6
            for i in range(n + 1):
                a = math.pi * i / n
                arch.append(Vector((0.058 * math.cos(a), 0.012 + 0.064 * math.sin(a), -0.07)))
            sweep(F, Path(arch), rounded_rect(0.005, 0.06, 0.0015, 1), mat='nylon_black', up=(0, 0, 1), caps=True)
            # buckle plate on the top of the arch
            rbox(F, (0.0, 0.080, -0.07), (0.034, 0.006, 0.07), 'steel_chrome', P, bevel=0.0015, seg=1)
            if hi:
                for i in range(6):
                    rbox(F, (-0.04 + i * 0.016, 0.0148, 0.0), (0.004, 0.0014, 0.29), 'rubber_black', P, bevel=0.0003, seg=1)
        # outriggers carry the plate to the clamp on the rail
        heel = Vector((s * 0.122, 0.33, 0.52))
        tube(F, heel, Vector((s * 0.045, RAIL_Y, clamp_z)), 0.0135, 'housing', max(8, sides // 2))
        toe = Vector((s * 0.122, 0.47, 0.34))
        beam(F, toe, Vector((s * 0.05, RAIL_Y + 0.02, clamp_z - 0.02)), 0.026, 0.020, 'housing', 0.004, rs, up=(1, 0, 0) if False else (0, 0, 1))


def build_seat(S, level):
    P = LOD[level]
    hi = P['detail']
    rs = P['rr_steps']
    # cushion: rounded planform, domed edge, 45 mm thick; origin = centre of the top
    planform = rounded_rect(0.330, 0.300, 0.07, 3 if hi else 2)
    sweep(
        S, Path([Vector((0, 0, 0)), Vector((0, -0.045, 0))]), planform, mat='rubber_black', up=(0, 0, 1),
        start_ends=[(0.003, 0.97), (0.006, 0.93), (0.009, 0.85)] if hi else [(0.004, 0.94)],
        end_ends=[(0.003, 0.93)],
    )
    if hi:
        # anti-slip ribs on the top
        for i in range(-6, 7):
            rbox(S, (i * 0.0215, 0.0092, 0.0), (0.0075, 0.0022, 0.20), 'rubber_black', P, bevel=0.0006, seg=1)
    # carriage: top plate and two side plates hugging the rail
    rbox(S, (0, -0.057, 0), (0.17, 0.024, 0.24), 'housing', P, bevel=0.003)
    for s in (-1, 1):
        rbox(S, (s * 0.0475, -0.117, 0), (0.012, 0.096, 0.22), 'housing', P, bevel=0.003)
    # four wheels on the rail top (rail top is 0.10 below the seat top)
    for z in (-0.085, 0.085):
        for x in (-0.026, 0.026):
            sweep(S, Path([Vector((x - 0.009, -0.078, z)), Vector((x + 0.009, -0.078, z))]), circle(0.022, 16 if hi else 12), mat='rubber_black', up=(0, 1, 0))
        if hi:
            for x in (-0.026, 0.026):
                for sgn in (-1, 1):
                    sweep(S, Path([Vector((x + sgn * 0.0091, -0.078, z)), Vector((x + sgn * 0.0115, -0.078, z))]), circle(0.01, 12), mat='steel_chrome', up=(0, 1, 0))


def build_handle(H, level):
    P = LOD[level]
    hi = P['detail']
    sides = max(12, P['tube_sides'] // 2 + 4)
    # bar: bowed so the grips (hands at x = +-0.22) sit at z 0 and the middle is 35 mm toward the flywheel
    raw = [Vector((-0.315, 0, 0.016)), Vector((-0.150, 0, 0.0)), Vector((-0.075, 0, -0.035)), Vector((0.075, 0, -0.035)), Vector((0.150, 0, 0.0)), Vector((0.315, 0, 0.016))]
    path = Path(fillet(raw, 0.04, 4 if hi else 2))
    sweep(H, path, circle(0.0115, sides), mat='steel_chrome', up=(0, 1, 0), start_ends=[(0.002, 0.8)], end_ends=[(0.002, 0.8)])
    # grips: rubber sleeves on the angled ends, with a ring at each end of the sleeve
    for s in (-1, 1):
        a = Vector((s * 0.1455, 0, 0.0))
        b = Vector((s * 0.2955, 0, 0.0145))
        # the straight end segment direction
        d = (Vector((s * 0.315, 0, 0.016)) - Vector((s * 0.150, 0, 0.0))).normalized()
        a = Vector((s * 0.150, 0, 0.0)) + d * 0.012
        b = a + d * 0.150
        stations = [(0, 1.0)]
        L = (b - a).length
        if hi:
            n = int(L / 0.007)
            for k in range(1, n):
                stations.append((L * k / n, 1.0 + 0.04 * (k % 2)))
        stations.append((L, 1.0))
        sweep(
            H, Path([a, b]), circle(0.0175, sides + (8 if hi else 0)), stations=stations, mat='rubber_black', up=(0, 1, 0),
            start_ends=[(0.003, 0.92), (0.005, 0.7)], end_ends=[(0.003, 0.92), (0.005, 0.7)],
        )
        # steel end cap beyond the sleeve
        c = b + d * 0.01
        sweep(H, Path([b + d * 0.004, c]), circle(0.0165, sides), mat='steel_chrome', up=(0, 1, 0), end_ends=[(0.002, 0.8)])
    # chain hook: a clevis plate below the middle of the bar and the ring the chain hangs on
    rbox(H, (0, 0, -0.049), (0.03, 0.026, 0.024), 'steel_black', P, bevel=0.003)
    ring = []
    for i in range(0, (18 if hi else 10) + 1):
        a = 2 * math.pi * i / (18 if hi else 10)
        ring.append(Vector((0.0, 0.009 * math.sin(a), -0.066 + 0.009 * math.cos(a))))
    sweep(H, Path(ring), circle(0.0035, 8 if hi else 6), mat='steel_chrome', up=(1, 0, 0), caps=False)


def build_chain(C, level):
    P = LOD[level]
    # a unit length along +y; the renderer stretches it between the cage and the handle
    sweep(C, Path([Vector((0, 0, 0)), Vector((0, 1, 0))]), circle(0.0055, 8 if level == 'low' else 16), mat='steel_black', up=(0, 0, 1), caps=False)


def build(level):
    parts = {n: Mesh(n) for n in ('frame', 'seat', 'handle', 'chain')}
    build_frame(parts['frame'], level)
    build_seat(parts['seat'], level)
    build_handle(parts['handle'], level)
    build_chain(parts['chain'], level)
    # faces that point straight down are never seen (the camera is always above the floor props)
    for m in parts.values():
        bmesh.ops.recalc_face_normals(m.bm, faces=m.bm.faces)
        drop = [f for f in m.bm.faces if f.normal.y < -0.97]
        if drop:
            bmesh.ops.delete(m.bm, geom=drop, context='FACES')
    return parts


def anchors():
    return {
        'chain_exit': (0.0, 0.62, 0.135),
        'counter': (0.0, 1.18, 0.022),
        'handle.chain': (0.0, 0.0, -0.058),
    }


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
