"""Geometry of the hall dressing kit (Blender 5.x): stepped stand module, advertising board frame, fence
panel, LED screen frame and the burpee lane mat module.

Game coordinates, every part at its own origin (stand: front-bottom centre, tiers rise toward -z, front
faces +z; ad_frame, fence, led_frame: bottom centre, face toward +z; mat: centre of the top face, long
side along z). The renderer instances them (src/render/boards.js). Built twice, like the hall kit:
'high' is the bake source (bevels, bolts, anti slip ribs), 'low' is the hand budgeted game mesh.

Parts of the game GLB (contract of tests/anchors.test.js): stand, ad_frame, fence, led_frame, mat.
Built on art/p4-hall (kit.py, halllib.py, hallmat.py): same helpers, same bake pipeline.
"""
import math
import os
import sys

import bpy  # noqa: F401
from mathutils import Matrix, Vector  # noqa: F401

HERE = os.path.dirname(os.path.abspath(__file__))
HALL = os.path.join(os.path.dirname(HERE), 'p4-hall')
sys.path.insert(0, HALL)

from kit import Mesh, to_blender  # noqa: E402,F401
from halllib import clear_scene, lathe_ball, local, quad, rbox, strut  # noqa: E402,F401
from kit import hex_bolt  # noqa: E402,F401

ALIAS = {}
ATLAS_PARTS = ('stand', 'ad_frame', 'fence', 'led_frame', 'mat')
FACE_PARTS = ()
BAKE_OFFSET = {'stand': (0, 3, 0), 'ad_frame': (10, 3, 0), 'fence': (20, 3, 0), 'led_frame': (30, 3, 0), 'mat': (40, 3, 0)}
LOD = {
    'high': dict(chord=24, diag=10, rr=4, bevel_w=0.004, bevel_seg=3, lathe=64, rod=14, detail=True),
    'low': dict(chord=6, diag=3, rr=2, bevel_w=0.0, bevel_seg=1, lathe=14, rod=6, detail=False),
}

# ---- dimensions (metres), shared with src/render/boards.js ------------------------------------
STAND_L, TIER_D, TIER_H, TIERS = 2.4, 0.9, 0.42, 3
AD_W, AD_H, AD_D = 2.4, 0.9, 0.07
AD_BAR = 0.04
FENCE_W, FENCE_H = 2.4, 1.1
LED_W, LED_H, LED_D = 8.0, 3.2, 0.22
LED_BAR = 0.14
MAT_L, MAT_W, MAT_T = 2.35, 1.6, 0.03


def build_stand(M, level):
    """Three steps of solid block, side plates, light nosing and a guard rail at the back."""
    P = LOD[level]
    hi = P['detail']
    L = STAND_L - 0.1
    for k in range(TIERS):
        h = TIER_H * (k + 1)
        zc = -TIER_D * (k + 0.5)
        rbox(M, (0, h / 2, zc), (L, h, TIER_D), 'urethane_grey', P, bevel=0.012 if hi else 0.0, skip=('-y',))
        # nosing: a light strip along the front edge of the tread
        rbox(M, (0, h + 0.004, zc + TIER_D / 2 - 0.05), (L - 0.04, 0.012, 0.08), 'nylon_white', P, bevel=0.003 if hi else 0.0, skip=('-y',))
        if hi:  # anti slip ribs on the tread
            for i in range(14):
                rbox(M, (0, h + 0.003, zc - 0.34 + i * 0.045), (L - 0.12, 0.008, 0.016), 'urethane_grey', P, bevel=0.002)
        for sx in (-1, 1):
            rbox(M, (sx * (STAND_L / 2 - 0.025), (h + 0.06) / 2, zc), (0.05, h + 0.06, TIER_D), 'steel_black', P, bevel=0.006 if hi else 0.0, skip=('-y',))
            if hi:
                hex_bolt(M, (sx * (STAND_L / 2 + 0.0), h * 0.5, zc + 0.2), 0.016, 0.01, 'steel_chrome', normal='x+' if sx > 0 else 'x-')
    top = TIER_H * TIERS
    zb = -TIER_D * TIERS + 0.05
    for sx in (-1, 1):
        x = sx * (STAND_L / 2 - 0.1)
        rbox(M, (x, top + 0.5, zb), (0.05, 1.0, 0.05), 'steel_black', P, bevel=0.005 if hi else 0.0, skip=('-y',))
    for y in (top + 0.97, top + 0.55):
        rbox(M, (0, y, zb), (STAND_L - 0.2, 0.04, 0.04), 'steel_chrome', P, bevel=0.006 if hi else 0.0)
    if hi:
        for sx in (-1, 1):
            for y in (top + 0.97, top + 0.55):
                hex_bolt(M, (sx * (STAND_L / 2 - 0.1), y, zb + 0.025), 0.011, 0.008, 'steel_chrome', normal='z+')


def build_ad_frame(M, level):
    """Advertising board: black frame round a recess for the printed face, back plate, two feet."""
    P = LOD[level]
    hi = P['detail']
    w, h, d, t = AD_W, AD_H, AD_D, AD_BAR
    y0 = 0.16  # the board stands on short feet
    cy = y0 + h / 2
    for sy in (-1, 1):
        rbox(M, (0, cy + sy * (h / 2 - t / 2), 0), (w, t, d), 'steel_black', P, bevel=0.007 if hi else 0.0)
    for sx in (-1, 1):
        rbox(M, (sx * (w / 2 - t / 2), cy, 0), (t, h - 2 * t, d), 'steel_black', P, bevel=0.007 if hi else 0.0)
    rbox(M, (0, cy, -d / 2 + 0.008), (w - 0.02, h - 0.02, 0.016), 'plastic_monitor', P, bevel=0.0)
    for sx in (-1, 1):
        x = sx * (w / 2 - 0.35)
        rbox(M, (x, y0 / 2, 0), (0.07, y0, d + 0.04), 'steel_black', P, bevel=0.006 if hi else 0.0, skip=('-y',))
        rbox(M, (x, 0.012, 0.0), (0.09, 0.024, d + 0.28), 'steel_black', P, bevel=0.005 if hi else 0.0, skip=('-y',))
        if hi:
            hex_bolt(M, (x, 0.024, d / 2 + 0.07), 0.014, 0.008, 'steel_chrome', normal='y')
            hex_bolt(M, (x, 0.024, -d / 2 - 0.07), 0.014, 0.008, 'steel_chrome', normal='y')
    if hi:
        for sx in (-1, 1):
            for sy in (-1, 1):
                hex_bolt(M, (sx * (w / 2 - t / 2), cy + sy * (h / 2 - t / 2), d / 2), 0.009, 0.006, 'steel_chrome', normal='z+')
    # a thin yellow rule under the face (a lane graphic: the one accent of the board)
    rbox(M, (0, y0 + t + 0.004, d / 2 - 0.001), (w - 2 * t, 0.012, 0.004), 'paint_yellow', P, bevel=0.0)


def build_fence(M, level):
    """Crowd fence panel: three posts, top rail and mid rail, slats, a rubber kick plate."""
    P = LOD[level]
    hi = P['detail']
    hw, H = FENCE_W / 2, FENCE_H
    for x in (-hw + 0.03, 0.0, hw - 0.03):
        rbox(M, (x, H / 2, 0), (0.05, H, 0.05), 'steel_black', P, bevel=0.006 if hi else 0.0, skip=('-y',))
    for y, t in ((H - 0.03, 0.045), (0.55, 0.03)):
        rbox(M, (0, y, 0.0), (FENCE_W - 0.04, t, 0.045 if y > 1 else 0.035), 'steel_chrome', P, bevel=0.007 if hi else 0.0)
    rbox(M, (0, 0.09, 0.0), (FENCE_W - 0.04, 0.16, 0.02), 'rubber_black', P, bevel=0.004 if hi else 0.0)
    n = 9
    for i in range(n):
        x = -hw + 0.18 + i * ((FENCE_W - 0.36) / (n - 1))
        rbox(M, (x, 0.58, 0.0), (0.016, 0.9, 0.016), 'steel_black', P, bevel=0.0, skip=('-y', '+y'))
    if hi:
        for x in (-hw + 0.03, 0.0, hw - 0.03):
            hex_bolt(M, (x, 0.0, 0.0), 0.02, 0.01, 'steel_chrome', normal='y')
            lathe_ball(M, (x, H, 0.0), 0.028, 14, 'steel_chrome')
    for sx in (-1, 1):
        rbox(M, (sx * (hw - 0.03), 0.012, 0.0), (0.09, 0.024, 0.3), 'steel_black', P, bevel=0.005 if hi else 0.0, skip=('-y',))


def build_led_frame(M, level):
    """Bezel of the LED wall, a back box and four standoffs. The lit face is drawn by the renderer."""
    P = LOD[level]
    hi = P['detail']
    w, h, d, t = LED_W, LED_H, LED_D, LED_BAR
    cy = h / 2
    for sy in (-1, 1):
        rbox(M, (0, cy + sy * (h / 2 - t / 2), 0), (w, t, d), 'steel_black', P, bevel=0.012 if hi else 0.0, skip=('-z',))
    for sx in (-1, 1):
        rbox(M, (sx * (w / 2 - t / 2), cy, 0), (t, h - 2 * t, d), 'steel_black', P, bevel=0.012 if hi else 0.0, skip=('-z',))
    rbox(M, (0, cy, -d / 2 + 0.01), (w - 2 * t + 0.04, h - 2 * t + 0.04, 0.02), 'plastic_monitor', P, bevel=0.0, skip=('-z',))
    # cabinet seams: the wall is built from panels
    for i in range(1, 8):
        x = -w / 2 + i * (w / 8)
        rbox(M, (x, cy, d / 2 - 0.045), (0.008, h - 2 * t, 0.008), 'plastic_monitor', P, bevel=0.0)
    if hi:
        for sx in (-1, 1):
            for sy in (-1, 1):
                hex_bolt(M, (sx * (w / 2 - t / 2), cy + sy * (h / 2 - t / 2), d / 2), 0.02, 0.012, 'steel_chrome', normal='z+')
        for i in range(14):  # vent slots on the lower bar
            rbox(M, (-w / 2 + 0.7 + i * 0.5, t / 2, d / 2), (0.28, 0.02, 0.004), 'plastic_monitor', P, bevel=0.0)
    # a yellow underlight rule along the bottom bezel (a graphic, not a lamp)
    rbox(M, (0, t + 0.004, d / 2 - 0.001), (w - 2 * t, 0.014, 0.004), 'paint_yellow', P, bevel=0.0)


def build_mat(M, level):
    """One rubber lane mat module, edge stripes in lane yellow. Top face at y 0."""
    P = LOD[level]
    hi = P['detail']
    rbox(M, (0, -MAT_T / 2, 0), (MAT_W, MAT_T, MAT_L), 'urethane_grey', P, bevel=0.01 if hi else 0.0, seg=2, skip=('-y',))
    for sx in (-1, 1):
        rbox(M, (sx * (MAT_W / 2 - 0.06), 0.002, 0), (0.07, 0.004, MAT_L - 0.01), 'paint_yellow', P, bevel=0.0, skip=('-y',))
    if hi:
        for i in range(30):  # shallow transverse ribs
            rbox(M, (0, 0.002, -MAT_L / 2 + 0.06 + i * ((MAT_L - 0.12) / 29)), (MAT_W - 0.3, 0.004, 0.02), 'urethane_grey', P, bevel=0.001)


def build(level):
    parts = {n: Mesh(n) for n in ATLAS_PARTS}
    build_stand(parts['stand'], level)
    build_ad_frame(parts['ad_frame'], level)
    build_fence(parts['fence'], level)
    build_led_frame(parts['led_frame'], level)
    build_mat(parts['mat'], level)
    return parts
