"""Stage 2: pack the low mesh's equal-area panel islands into one 1024 atlas and bake the
high-poly detail (stitches, plug, groove occlusion, mottling) into it.

  blender -b art/p4-wallball/ball.blend --python art/p4-wallball/02_uv_bake.py

Writes tex/ball_basecolor.png (material colour x ambient occlusion, what the game samples),
tex/ball_normal.png, tex/ball_ao.png, tex/ball_albedo_nao.png; saves ball.blend with packed UVs.
"""
import math
import os
import struct
import sys
import zlib

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import balllib as L  # noqa: E402

ATLAS = 1024
TEX = os.path.join(L.HERE, 'tex')
scene = bpy.context.scene
objs = bpy.data.objects
low = objs['ball_low']
highs = [objs[n] for n in ('ball_high', 'stitch_high', 'plug_high') if n in objs]
if 'text_high' in objs:
    highs.append(objs['text_high'])


def save_png(path, rgb8):
    h, w = rgb8.shape[:2]
    raw = b''.join(b'\x00' + rgb8[y].tobytes() for y in range(h))

    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(png)


def srgb_encode(lin):
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)


# ---- pack the analytic islands -------------------------------------------------------------------
bpy.ops.object.select_all(action='DESELECT')
low.select_set(True)
bpy.context.view_layer.objects.active = low
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(margin=0.012, rotate=True, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')

bm = bmesh.new()
bm.from_mesh(low.data)
uvl = bm.loops.layers.uv['atlas']
us = [l[uvl].uv for f in bm.faces for l in f.loops]
print('UV bounds', min(u[0] for u in us), max(u[0] for u in us), min(u[1] for u in us), max(u[1] for u in us))
dens = []
for f in bm.faces:
    a3 = f.calc_area()
    loops = [l[uvl].uv for l in f.loops]
    a2 = sum(abs((loops[i] - loops[0]).cross(loops[i + 1] - loops[0])) / 2 for i in range(1, len(loops) - 1))
    if a3 > 1e-9 and a2 > 0:
        dens.append(math.sqrt(a2 * ATLAS * ATLAS / a3))
bm.free()
dens = np.array(dens)
print('DENSITY min %.0f median %.0f max %.0f px/m' % (dens.min(), np.median(dens), dens.max()))

# ---- bake -----------------------------------------------------------------------------------------
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.use_denoising = False
world = scene.world or bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
world.light_settings.distance = 0.05

BAKE_ARGS = dict(use_selected_to_active=True, cage_extrusion=0.006, max_ray_distance=0.012, margin=8, margin_type='EXTEND', use_clear=False, target='IMAGE_TEXTURES')


def fresh(name, fill):
    img = bpy.data.images.new(name, ATLAS, ATLAS, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels = np.tile(np.array(fill, dtype=np.float32), ATLAS * ATLAS)
    return img


def bake_pass(kind, image, **opts):
    bpy.ops.object.select_all(action='DESELECT')
    for h in highs:
        h.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    for slot in low.material_slots:
        tree = slot.material.node_tree
        node = tree.nodes.get('bake') or tree.nodes.new('ShaderNodeTexImage')
        node.name, node.image = 'bake', image
        tree.nodes.active = node
    bpy.ops.object.bake(type=kind, **BAKE_ARGS, **opts)


color = fresh('bake_color', (-1, -1, -1, 1))
ao = fresh('bake_ao', (-1, -1, -1, 1))
normal = fresh('bake_normal', (-1, -1, -1, 1))
scene.cycles.samples = 32
bake_pass('DIFFUSE', color, pass_filter={'COLOR'})
scene.cycles.samples = 192
bake_pass('AO', ao)
scene.cycles.samples = 8
bake_pass('NORMAL', normal, normal_space='TANGENT')


def grab(img):
    return np.array(img.pixels[:], dtype=np.float32).reshape(ATLAS, ATLAS, 4)[..., :3]


c, a, n = grab(color), grab(ao), grab(normal)
valid = c[..., 0] >= 0
print('COVERAGE %.1f%% of the atlas' % (100 * valid.mean()))
fill_c = c[valid].mean(axis=0)
c = np.where(valid[..., None], c, fill_c)
a = np.where(valid[..., None], a, 1.0)
n = np.where(valid[..., None], n, np.array([0.5, 0.5, 1.0]))

AO_STRENGTH = 0.7
final_lin = c * (1 - AO_STRENGTH + AO_STRENGTH * a)
save_png(os.path.join(TEX, 'ball_basecolor.png'), (srgb_encode(final_lin) * 255 + 0.5).astype(np.uint8)[::-1])
save_png(os.path.join(TEX, 'ball_normal.png'), (np.clip(n, 0, 1) * 255 + 0.5).astype(np.uint8)[::-1])
save_png(os.path.join(TEX, 'ball_ao.png'), (srgb_encode(a) * 255 + 0.5).astype(np.uint8)[::-1])
save_png(os.path.join(TEX, 'ball_albedo_nao.png'), (srgb_encode(c) * 255 + 0.5).astype(np.uint8)[::-1])

for img in (color, ao, normal):
    bpy.data.images.remove(img)
for m in bpy.data.materials:
    if m.node_tree and m.node_tree.nodes.get('bake'):
        m.node_tree.nodes.remove(m.node_tree.nodes['bake'])
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(L.HERE, 'ball.blend'))
print('BAKED')
