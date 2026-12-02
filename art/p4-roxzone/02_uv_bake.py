"""Stage 2: unwrap the five low parts into one 1024 atlas and bake the high-poly detail into it.

  blender -b art/p4-roxzone/roxzone.blend --python art/p4-roxzone/02_uv_bake.py

Writes tex/rox_kit_basecolor.png (material colour x ambient occlusion), tex/rox_kit_normal.png and
tex/rox_kit_orm.png (G roughness, B metalness, R unused 1), then saves roxzone.blend with the UVs.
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
import roxlib as L  # noqa: E402
import roxmat as RM  # noqa: E402

ATLAS = 1024
HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, 'tex')
os.makedirs(TEX, exist_ok=True)
PARTS = L.ATLAS_PARTS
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
bpy.ops.uv.smart_project(angle_limit=math.radians(80), island_margin=0.0, scale_to_bounds=False)
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')
# gate cabinet and table cloth fill the screen at the lane head; the bench is small and low
WEIGHT = {'gate': 1.3, 'bench': 0.8, 'table': 1.1, 'barrier': 0.9, 'arch': 1.2}
for name in PARTS:
    uvl = objs[f'{name}_low'].data.uv_layers['atlas']
    buf = np.empty(len(uvl.data) * 2, dtype=np.float32)
    uvl.data.foreach_get('uv', buf)
    uvl.data.foreach_set('uv', buf * WEIGHT[name])
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
bpy.ops.object.mode_set(mode='OBJECT')


def density(name):
    """Texel density (px per metre) of every polygon of a low part."""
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
world.light_settings.distance = 0.5

BAKE_ARGS = dict(use_selected_to_active=True, cage_extrusion=0.02, max_ray_distance=0.045, margin=3, margin_type='EXTEND', use_clear=False, target='IMAGE_TEXTURES')


def fresh(name, fill):
    img = bpy.data.images.new(name, ATLAS, ATLAS, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels = np.tile(np.array(fill, dtype=np.float32), ATLAS * ATLAS)
    return img


def hide_extra(name):
    for p in PARTS:
        for lvl in ('high', 'low'):
            objs[f'{p}_{lvl}'].hide_set(False)


def bake_pass(kind, image, orm=False, **opts):
    for name in PARTS:
        low, highs = objs[f'{name}_low'], [objs[f'{name}_high']]
        if orm:
            # the high part shows its roughness and metalness as emission colour
            for h in highs:
                if 'src_mats' not in h.keys():
                    h['src_mats'] = [m.name for m in h.data.materials]
                for i, mname in enumerate(h['mats']):
                    h.data.materials[i] = RM.orm(mname)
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
        if orm:
            for h in highs:
                for i, mn in enumerate(h['src_mats']):
                    h.data.materials[i] = bpy.data.materials[mn]


color = fresh('bake_color', (-1, -1, -1, 1))
ao = fresh('bake_ao', (-1, -1, -1, 1))
normal = fresh('bake_normal', (-1, -1, -1, 1))
ormimg = fresh('bake_orm', (-1, -1, -1, 1))
scene.cycles.samples = 24
bake_pass('DIFFUSE', color, pass_filter={'COLOR'})
scene.cycles.samples = 160
bake_pass('AO', ao)
scene.cycles.samples = 8
bake_pass('NORMAL', normal, normal_space='TANGENT')
scene.cycles.samples = 1
bake_pass('EMIT', ormimg, orm=True)


def grab(img):
    return np.array(img.pixels[:], dtype=np.float32).reshape(ATLAS, ATLAS, 4)[..., :3]


c, a, n, o = grab(color), grab(ao), grab(normal), grab(ormimg)
valid = c[..., 0] >= 0
print('COVERAGE %.1f%% of the atlas' % (100 * valid.mean()))
fill_c = c[valid].mean(axis=0)
c = np.where(valid[..., None], c, fill_c)
a = np.where(valid[..., None], a, 1.0)
n = np.where(valid[..., None], n, np.array([0.5, 0.5, 1.0]))
o = np.where(valid[..., None], o, np.array([0.0, 0.5, 0.2]))
o[..., 0] = 1.0

AO_STRENGTH = 0.62
final_lin = c * (1 - AO_STRENGTH + AO_STRENGTH * a)
# image row 0 of Blender pixels is the bottom; PNG rows run top to bottom
save_png(os.path.join(TEX, 'rox_kit_basecolor.png'), (srgb_encode(final_lin) * 255 + 0.5).astype(np.uint8)[::-1])
save_png(os.path.join(TEX, 'rox_kit_normal.png'), (np.clip(n, 0, 1) * 255 + 0.5).astype(np.uint8)[::-1])
# orm holds data, not colour: no sRGB curve
save_png(os.path.join(TEX, 'rox_kit_orm.png'), (np.clip(o, 0, 1) * 255 + 0.5).astype(np.uint8)[::-1])
save_png(os.path.join(TEX, 'rox_kit_ao.png'), (srgb_encode(a) * 255 + 0.5).astype(np.uint8)[::-1])
save_png(os.path.join(TEX, 'rox_kit_albedo_nao.png'), (srgb_encode(c) * 255 + 0.5).astype(np.uint8)[::-1])

for img in (color, ao, normal, ormimg):
    bpy.data.images.remove(img)
for m in bpy.data.materials:
    if m.node_tree and m.node_tree.nodes.get('bake'):
        m.node_tree.nodes.remove(m.node_tree.nodes['bake'])
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'roxzone.blend'))
print('BAKED')
