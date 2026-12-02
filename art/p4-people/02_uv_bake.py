"""Stage 2: unwrap the low arms into one 1024 atlas and bake the high-poly detail into it.

  blender -b art/p4-people/<kind>_<sex>.blend --python art/p4-people/02_uv_bake.py

Writes tex/<kind>_<sex>_basecolor.png (colour x ambient occlusion) and tex/<kind>_<sex>_normal.png
(tangent space), then saves the .blend with the UVs.
"""
import math
import os
import struct
import sys
import zlib

import bmesh
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ATLAS = 1024
TEX = os.path.join(HERE, 'tex')
os.makedirs(TEX, exist_ok=True)
scene = bpy.context.scene
objs = bpy.data.objects
low = [o for o in objs if o.name.endswith('_low')][0]
kind, sex = low.name.split('_')[:2]
his = [o for o in objs if o.get('hi')]

# texel share per part: the hand and wrist are what the camera sees up close
WEIGHT = {
    'skin_arm': 1.25, 'skin_index': 1.5, 'skin_middle': 1.5, 'skin_ring': 1.5, 'skin_pinky': 1.4,
    'skin_thumb': 1.5, 'sleeve': 0.55, 'sleeve_lip': 0.35, 'sleeve_trim': 0.45, 'wristband': 0.9,
    # the athlete body: the face is what a teammate shows up close
    'head': 1.7, 'nose': 1.7, 'ear': 1.3, 'brow': 1.7, 'lips': 1.7, 'eye': 1.7, 'iris': 1.7, 'hair': 1.15,
    'neck': 0.8, 'shirt': 0.95, 'shirt_trim': 0.5, 'shorts': 0.75, 'shorts_leg': 0.8, 'skin_leg': 0.95,
    'sock': 0.7, 'shoe': 1.0, 'sole': 0.6, 'lace': 0.6, 'ponytail': 1.0, 'hairband': 0.5,
}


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
for layer in list(low.data.uv_layers):
    low.data.uv_layers.remove(layer)
low.data.uv_layers.new(name='atlas')
bpy.ops.object.select_all(action='DESELECT')
low.select_set(True)
bpy.context.view_layer.objects.active = low
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.0, scale_to_bounds=False)
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')

names = list(low['part_names'])
pid = np.empty(len(low.data.vertices), dtype=np.int32)
low.data.attributes['partid'].data.foreach_get('value', pid)
uvl = low.data.uv_layers['atlas']
buf = np.empty(len(uvl.data) * 2, dtype=np.float32)
uvl.data.foreach_get('uv', buf)
buf = buf.reshape(-1, 2)
loop_vert = np.empty(len(low.data.loops), dtype=np.int32)
low.data.loops.foreach_get('vertex_index', loop_vert)
factor = np.array([WEIGHT.get(names[i], 1.0) for i in pid], dtype=np.float32)[loop_vert]
uvl.data.foreach_set('uv', (buf * factor[:, None]).ravel())
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
bpy.ops.object.mode_set(mode='OBJECT')

bm = bmesh.new()
bm.from_mesh(low.data)
uv = bm.loops.layers.uv['atlas']
dens = []
for f in bm.faces:
    a3 = f.calc_area()
    loops = [l[uv].uv for l in f.loops]
    a2 = sum(abs((loops[i] - loops[0]).cross(loops[i + 1] - loops[0])) / 2 for i in range(1, len(loops) - 1))
    if a3 > 1e-9 and a2 > 0:
        dens.append(math.sqrt(a2 * ATLAS * ATLAS / a3))
bm.free()
dens = np.array(dens)
print('DENSITY px/m min %.0f median %.0f max %.0f' % (dens.min(), np.median(dens), dens.max()))

# ---- bake ---------------------------------------------------------------------------------------
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.use_denoising = False
world = scene.world or bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
world.light_settings.distance = 0.2

BAKE_ARGS = dict(
    use_selected_to_active=True, cage_extrusion=0.006 if kind == 'arms' else 0.010,
    max_ray_distance=0.02 if kind == 'arms' else 0.03, margin=3,
    margin_type='EXTEND', use_clear=False, target='IMAGE_TEXTURES',
)


def fresh(name, fill):
    img = bpy.data.images.new(name, ATLAS, ATLAS, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    img.pixels = np.tile(np.array(fill, dtype=np.float32), ATLAS * ATLAS)
    return img


def bake_pass(kind, image, **opts):
    bpy.ops.object.select_all(action='DESELECT')
    for h in his:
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
scene.cycles.samples = 24
bake_pass('DIFFUSE', color, pass_filter={'COLOR'})
scene.cycles.samples = 128
bake_pass('AO', ao)
scene.cycles.samples = 8
bake_pass('NORMAL', normal, normal_space='TANGENT')


def grab(img):
    return np.array(img.pixels[:], dtype=np.float32).reshape(ATLAS, ATLAS, 4)[..., :3]


c, a, n = grab(color), grab(ao), grab(normal)
valid = c[..., 0] >= 0
print('COVERAGE %.1f%% of the atlas' % (100 * valid.mean()))
c = np.where(valid[..., None], c, c[valid].mean(axis=0))
a = np.where(valid[..., None], a, 1.0)
n = np.where(valid[..., None], n, np.array([0.5, 0.5, 1.0]))

AO_STRENGTH = 0.45
final_lin = c * (1 - AO_STRENGTH + AO_STRENGTH * a)
# Blender pixel row 0 is the bottom; image files run top to bottom
rgb = lambda arr: (np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)[::-1]
for name, data in (
    (f'{kind}_{sex}_basecolor', rgb(srgb_encode(final_lin))),
    (f'{kind}_{sex}_normal', rgb(n)),
    (f'{kind}_{sex}_albedo_nao', rgb(srgb_encode(c))),
    (f'{kind}_{sex}_ao', rgb(srgb_encode(a))),
):
    save_png(os.path.join(TEX, name + '.png'), data)

for img in (color, ao, normal):
    bpy.data.images.remove(img)
for m in bpy.data.materials:
    if m.node_tree and m.node_tree.nodes.get('bake'):
        m.node_tree.nodes.remove(m.node_tree.nodes['bake'])
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, f'{kind}_{sex}.blend'))
print('BAKED')
