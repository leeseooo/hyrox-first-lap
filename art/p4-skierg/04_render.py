"""Stage 4: review renders from the exported game GLB (and the high-poly source).

  blender -b --python art/p4-skierg/04_render.py -- OUTDIR [glb]

Writes turntable_000..315.png (8 directions), clay_*.png, pull_*.png (handles drawn in as the game
poses them), game_cam.png, scale_dummy.png and compare_low_high.png (low left, high right).
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import skilib as L  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
OUTDIR = args[0]
GLB = args[1] if len(args) > 1 else os.path.join(HERE, 'skierg_game.glb')
os.makedirs(OUTDIR, exist_ok=True)
RES = 720

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.resolution_x = scene.render.resolution_y = RES
try:
    scene.render.engine = 'BLENDER_EEVEE'
except TypeError:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'

C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))  # game (x, y, z) -> blender (x, -z, y)


def blender_matrix(cols, origin):
    """Game-space frame (three axis vectors as columns, origin) as a Blender world matrix."""
    g = Matrix(((cols[0][0], cols[1][0], cols[2][0]), (cols[0][1], cols[1][1], cols[2][1]), (cols[0][2], cols[1][2], cols[2][2])))
    m = (C @ g @ C.transposed()).to_4x4()
    m.translation = C @ Vector(origin)
    return m


# ---- low (the GLB as the game gets it)
bpy.ops.import_scene.gltf(filepath=GLB)
lows = {}
for o in list(bpy.context.scene.objects):
    if o.type == 'MESH':
        lows[o.name.split('.')[0].split('_')[0]] = o
        for m in o.data.materials:
            nt = m.node_tree
            bsdf = nt.nodes.get('Principled BSDF')
            img_node = next(n for n in nt.nodes if n.bl_idname == 'ShaderNodeTexImage')
            nt.links.new(img_node.outputs['Color'], bsdf.inputs['Base Color'])
            attr = nt.nodes.new('ShaderNodeVertexColor')
            attr.layer_name = o.data.color_attributes[0].name if o.data.color_attributes else ''
            sep = nt.nodes.new('ShaderNodeSeparateColor')
            nt.links.new(attr.outputs['Color'], sep.inputs['Color'])
            rough = nt.nodes.new('ShaderNodeMapRange')
            rough.inputs['To Min'].default_value = 0.9
            rough.inputs['To Max'].default_value = 0.3
            nt.links.new(sep.outputs['Red'], rough.inputs['Value'])
            nt.links.new(rough.outputs['Result'], bsdf.inputs['Roughness'])
            met = nt.nodes.new('ShaderNodeMath')
            met.operation = 'MULTIPLY'
            met.inputs[1].default_value = 0.6
            nt.links.new(sep.outputs['Red'], met.inputs[0])
            nt.links.new(met.outputs['Value'], bsdf.inputs['Metallic'])
frame_lo, handle_lo, cord_lo = lows['frame'], lows['handle'], lows['cord']
handle_src, cord_src = handle_lo, cord_lo


def v3(a):
    return Vector(a)


def unit(a):
    return Vector(a).normalized()


def place_handles(poses, level, store):
    """poses: list of (pulley, hand). Copies of the handle and cord as the game poses them."""
    objs = []
    for k, (pulley, hand) in enumerate(poses):
        pulley, hand = v3(pulley), v3(hand)
        up = unit(pulley - hand)
        right = Vector((1, 0, 0))
        x = (right - up * right.dot(up)).normalized()
        z = x.cross(up)
        hm = blender_matrix((x, up, z), hand)
        h = store['handle'].copy()
        h.data = store['handle'].data
        scene.collection.objects.link(h)
        h.matrix_world = hm
        h.name = f'handle{k}_{level}'
        top = hand + up * 0.108
        d = pulley - top
        y = d
        helper = Vector((0, 1, 0)) if abs(d.normalized().y) < 0.9 else Vector((1, 0, 0))
        xx = helper.cross(y).normalized()
        zz = xx.cross(y.normalized()) * 1.0
        # cord unit part: local y spans the whole segment, x and z keep their unit size
        cm = blender_matrix((xx, y, zz.normalized()), top)
        c = store['cord'].copy()
        c.data = store['cord'].data
        scene.collection.objects.link(c)
        c.matrix_world = cm
        c.name = f'cord{k}_{level}'
        objs += [h, c]
    return objs


PUL = [(-L.PULLEY_X, L.PULLEY_Y, L.PULLEY_Z), (L.PULLEY_X, L.PULLEY_Y, L.PULLEY_Z)]
IDLE = [((p[0], p[1], p[2]), (p[0], p[1] - 0.42, p[2] + 0.03)) for p in PUL]
PULL = [(PUL[0], (-0.20, 1.40, 0.62)), (PUL[1], (0.20, 1.40, 0.62))]
UP = [(PUL[0], (-0.22, 1.55, 0.50)), (PUL[1], (0.22, 1.55, 0.50))]
store_lo = {'handle': handle_lo, 'cord': cord_lo}
idle_lo = place_handles(IDLE, 'low', store_lo)
handle_lo.hide_render = cord_lo.hide_render = True

# ---- high source beside, shifted back to the origin
hi_store = {}
hi = []
with bpy.data.libraries.load(os.path.join(HERE, 'skierg.blend'), link=False) as (src, dst):
    dst.objects = [n for n in src.objects if n.endswith('_high')]
for o in dst.objects:
    ox, oy, oz = L.BAKE_OFFSET[o.name.split('_')[0]]
    o.data.transform(Matrix.Translation(Vector(L.to_blender((-ox, -oy, -oz)))))
    o.location = (0, 0, 0)
    scene.collection.objects.link(o)
    for p in o.data.polygons:
        p.use_smooth = True
    o.hide_render = True
    hi.append(o)
    hi_store[o.name.split('_')[0]] = o
idle_hi = place_handles(IDLE, 'high', hi_store)
for o in idle_hi:
    o.hide_render = True
hi_store['handle'].hide_render = hi_store['cord'].hide_render = True
frame_hi = hi_store['frame']

# ---- stage
def make_world(strength=1.0, col=(0.62, 0.66, 0.72)):
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*col, 1)
    bg.inputs['Strength'].default_value = strength
    scene.world = w


make_world(0.55)
floor_mat = bpy.data.materials.new('floor')
floor_mat.use_nodes = True
floor_mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.2, 0.21, 0.23, 1)
floor_mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, -0.001))
floor = bpy.context.object
floor.data.materials.append(floor_mat)


def light(name, kind, loc, energy, rot=None, size=None):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy
    if size:
        d.size = size
    o = bpy.data.objects.new(name, d)
    o.location = loc
    scene.collection.objects.link(o)
    if rot:
        o.rotation_euler = rot
    return o


light('key', 'AREA', (-2.5, -3.0, 4.5), 330, size=3.0).rotation_euler = (math.radians(55), 0, math.radians(-40))
light('fill', 'AREA', (3.0, 2.0, 2.5), 110, size=3.0).rotation_euler = (math.radians(60), 0, math.radians(130))
light('rim', 'AREA', (0.5, 3.5, 3.5), 170, size=2.0).rotation_euler = (math.radians(-55), 0, math.radians(180))

cam_d = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_d)
scene.collection.objects.link(cam)
scene.camera = cam


def aim(loc, target, lens=50):
    cam_d.lens = lens
    cam.location = loc
    d = Vector(target) - Vector(loc)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def vis(level, extra=()):
    groups = {'low': [frame_lo] + idle_lo, 'high': [frame_hi] + idle_hi}
    for o in scene.objects:
        if o.type == 'MESH' and o != floor and not o.name.startswith('dummy'):
            o.hide_render = True
    for o in groups[level]:
        o.hide_render = False


def shoot(name):
    scene.render.filepath = os.path.join(OUTDIR, name)
    bpy.ops.render.render(write_still=True)


CENTER = (0.0, -0.3, 1.2)
R = 6.4
vis('low')
for k in range(8):
    a = math.radians(k * 45)
    aim((CENTER[0] + R * math.sin(a), CENTER[1] - R * math.cos(a), 1.7), CENTER, lens=52)
    shoot(f'turntable_{k * 45:03d}.png')

# close views of the details
CL = (0.0, 0.0, 2.05)
aim((1.2, -1.6, 2.3), CL, lens=50)
shoot('detail_housing.png')
aim((0.7, -1.4, 1.6), (0.0, 0.0, 1.5), lens=50)
shoot('detail_monitor.png')
aim((1.3, -0.9, 2.5), (0.45, 0.0, 2.3), lens=50)
shoot('detail_pulley.png')

# clay
clay = bpy.data.materials.new('clay')
clay.use_nodes = True
clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.62, 0.6, 0.57, 1)
clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
saved = {}
for o in scene.objects:
    if o.type == 'MESH' and o != floor and not o.hide_render:
        saved.setdefault(o.data, list(o.data.materials))
for me in saved:
    for i in range(len(me.materials)):
        me.materials[i] = clay
for k, name in ((0, 'front'), (1, '34'), (2, 'side'), (4, 'back')):
    a = math.radians(k * 45)
    aim((CENTER[0] + R * math.sin(a), CENTER[1] - R * math.cos(a), 1.7), CENTER, lens=52)
    shoot(f'clay_{name}.png')
for me, mats in saved.items():
    for i, m in enumerate(mats):
        me.materials[i] = m

# pulled handles, then the first person camera of the game
for o in idle_lo:
    bpy.data.objects.remove(o, do_unlink=True)
idle_lo = place_handles(PULL, 'low', store_lo)
vis('low')
aim((0.0, -1.3, 1.62), (0.0, 0.0, 1.55), lens=26)
shoot('game_cam.png')
aim((2.4, -2.3, 1.5), (0.0, -0.1, 1.3), lens=40)
shoot('pull_side.png')
aim((0.0, -3.4, 1.5), (0.0, 0.0, 1.45), lens=30)
shoot('pull_front.png')

# scale: 1.80 m stand-in athlete on the deck
dm = bpy.data.materials.new('dummy')
dm.use_nodes = True
dm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.1, 0.25, 0.5, 1)
parts = []
bpy.ops.mesh.primitive_cylinder_add(radius=0.2, depth=0.62, location=(0, -0.72, 1.28))
parts.append(bpy.context.object)
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.11, location=(0, -0.7, 1.68))
parts.append(bpy.context.object)
for sx in (-1, 1):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.08, depth=0.95, location=(sx * 0.1, -0.72, 0.5))
    parts.append(bpy.context.object)
for o in parts:
    o.name = 'dummy_' + o.name
    o.data.materials.append(dm)
aim((3.8, -2.2, 1.4), (0.0, -0.2, 1.1), lens=40)
shoot('scale_dummy.png')
for o in parts:
    bpy.data.objects.remove(o, do_unlink=True)

# compare low / high on one image
idle_lo2 = idle_lo
def grab(level, path):
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 40
    scene.cycles.use_denoising = False
    vis(level)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(RES, RES, 4)
    bpy.data.images.remove(img)
    return px

for o in idle_hi:
    bpy.data.objects.remove(o, do_unlink=True)
idle_hi = place_handles(PULL, 'high', hi_store)
aim((1.3, -1.9, 1.9), (0.0, 0.0, 1.75), lens=50)
a = grab('low', os.path.join(OUTDIR, '_lo.png'))
b = grab('high', os.path.join(OUTDIR, '_hi.png'))
both = np.concatenate([a, b], axis=1)
img = bpy.data.images.new('cmp', RES * 2, RES, alpha=True)
img.pixels = both.ravel()
img.filepath_raw = os.path.join(OUTDIR, 'compare_low_high.png')
img.file_format = 'PNG'
img.save()
os.remove(os.path.join(OUTDIR, '_lo.png'))
os.remove(os.path.join(OUTDIR, '_hi.png'))
print('RENDERED', OUTDIR)
