"""Stage 2: unwrap the low mesh into one 1024 atlas and bake the high-poly detail into it.

  blender -b art/p4-sandbag/sandbag.blend --python art/p4-sandbag/02_uv_bake.py

Writes tex/sandbag_basecolor.png (material colour x ambient occlusion, what the game samples),
tex/sandbag_normal.png and tex/sandbag_ao.png, then saves sandbag.blend with UVs.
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
import baglib as L  # noqa: E402

ATLAS = 1024
TEX = os.path.join(L.HERE, 'tex')
PARTS = ('shell', 'handles')
HIGHS = {'shell': ('shell', 'details', 'handles'), 'handles': ('handles',)}
scene = bpy.context.scene
objs = bpy.data.objects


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


# ---- UV -----------------------------------------------------------------------------------------
for name in PARTS:
    o = objs[f'{name}_low']
    for layer in list(o.data.uv_layers):
        o.data.uv_layers.remove(layer)
    o.data.uv_layers.new(name='atlas')

bpy.ops.object.select_all(action='DESELECT')
lows = [objs[f'{n}_low'] for n in PARTS]
for o in lows:
    o.select_set(True)
bpy.context.view_layer.objects.active = lows[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.0, use_subsurf_data=False)
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(margin=0.0075, rotate=True)
bpy.ops.object.mode_set(mode='OBJECT')


def density(name):
    o = objs[f'{name}_low']
    bm = bmesh.new()
    bm.from_mesh(o.data)
    uv = bm.loops.layers.uv['atlas']
    out = []
    for f in bm.faces:
        a3 = f.calc_area()
        a2 = 0.0
        loops = [l[uv].uv for l in f.loops]
        for i in range(1, len(loops) - 1):
            a2 += abs((loops[i] - loops[0]).cross(loops[i + 1] - loops[0])) / 2
        if a3 > 1e-9 and a2 > 0:
            out.append(math.sqrt(a2 * ATLAS * ATLAS / a3))
    bm.free()
    return np.array(out)


for n in PARTS:
    d = density(n)
    print('DENSITY', n, 'min %.0f median %.0f max %.0f px/m' % (d.min(), np.median(d), d.max()))

# ---- bake ---------------------------------------------------------------------------------------
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.use_denoising = False
world = scene.world or bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
world.light_settings.distance = 0.10
AO_SHORT, AO_LONG = 0.025, 0.10

BAKE_ARGS = dict(use_selected_to_active=True, cage_extrusion=0.012, max_ray_distance=0.03, margin=6, margin_type='EXTEND', use_clear=False, target='IMAGE_TEXTURES')


def fresh(name, fill):
    img = bpy.data.images.new(name, ATLAS, ATLAS, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels = np.tile(np.array(fill, dtype=np.float32), ATLAS * ATLAS)
    return img


def bake_pass(kind, image, **opts):
    for name in PARTS:
        low = objs[f'{name}_low']
        bpy.ops.object.select_all(action='DESELECT')
        for h in HIGHS[name]:
            objs[f'{h}_high'].select_set(True)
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
ao_s = fresh('bake_ao_short', (-1, -1, -1, 1))
normal = fresh('bake_normal', (-1, -1, -1, 1))
nobj = fresh('bake_normal_object', (-1, -1, -1, 1))
scene.cycles.samples = 24
bake_pass('DIFFUSE', color, pass_filter={'COLOR'})
scene.cycles.samples = 160
world.light_settings.distance = AO_LONG
bake_pass('AO', ao)
world.light_settings.distance = AO_SHORT
bake_pass('AO', ao_s)
scene.cycles.samples = 8
bake_pass('NORMAL', normal, normal_space='TANGENT')
bake_pass('NORMAL', nobj, normal_space='OBJECT')


def grab(img):
    return np.array(img.pixels[:], dtype=np.float32).reshape(ATLAS, ATLAS, 4)[..., :3]


np.savez_compressed(os.path.join(TEX, '_raw.npz'), colour=grab(color), ao=grab(ao), ao_short=grab(ao_s),
                    normal=grab(normal), normal_object=grab(nobj))
import compose  # noqa: E402
compose.compose()

for img in (color, ao, ao_s, normal, nobj):
    bpy.data.images.remove(img)
for m in bpy.data.materials:
    if m.node_tree and m.node_tree.nodes.get('bake'):
        m.node_tree.nodes.remove(m.node_tree.nodes['bake'])
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(L.HERE, 'sandbag.blend'))
print('BAKED')
