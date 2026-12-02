"""Stage 4: review renders from the exported game GLB (and the high-poly source).

  blender -b --python art/p4-sandbag/04_render.py -- OUTDIR [glb] [quick]

Writes turntable_000..315.png (8 directions, bag resting on the floor), clay_*.png, detail_*.png
(handle and end cap close-ups), scale_dummy.png (bag on the shoulders of a 1.80 m stand-in),
game_far.png (watch view) and compare_low_high.png (low left, high right). `quick` skips compare.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import baglib as L  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
OUTDIR = args[0]
GLB = args[1] if len(args) > 1 and args[1] != 'quick' else os.path.join(HERE, 'sandbag_game.glb')
QUICK = 'quick' in args
os.makedirs(OUTDIR, exist_ok=True)
RES = 720

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.resolution_x = scene.render.resolution_y = RES
try:
    scene.render.engine = 'BLENDER_EEVEE'
except TypeError:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'

# ---- low: the GLB as the game gets it
bpy.ops.import_scene.gltf(filepath=GLB)
lows = [o for o in scene.objects if o.type == 'MESH']
for o in lows:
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
low = lows[0]
low.name = 'bag_low'

# ---- high source
his = []
with bpy.data.libraries.load(os.path.join(HERE, 'sandbag.blend'), link=False) as (src, dst):
    dst.objects = [n for n in src.objects if n.endswith('_high')]
for o in dst.objects:
    scene.collection.objects.link(o)
    for p in o.data.polygons:
        p.use_smooth = True
    his.append(o)

REST = (0.0, 0.0, 0.15)   # idle pose: centre 0.15 m above the floor (game y)


def place(rest):
    for o in [low] + his:
        o.location = rest


place(REST)


def show(level):
    for o in scene.objects:
        if o.type == 'MESH' and not o.name.startswith(('floor', 'dummy')):
            o.hide_render = (o.name.endswith('_high') != (level == 'high'))


def make_world(strength=0.55, col=(0.62, 0.66, 0.72)):
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*col, 1)
    bg.inputs['Strength'].default_value = strength
    scene.world = w


make_world()
floor_mat = bpy.data.materials.new('floor')
floor_mat.use_nodes = True
floor_mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.2, 0.21, 0.23, 1)
floor_mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, -0.001))
floor = bpy.context.object
floor.name = 'floor'
floor.data.materials.append(floor_mat)


def light(name, kind, loc, energy, rot, size):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy
    d.size = size
    o = bpy.data.objects.new(name, d)
    o.location = loc
    o.rotation_euler = rot
    scene.collection.objects.link(o)


light('key', 'AREA', (-2.5, -3.0, 3.5), 190, (math.radians(55), 0, math.radians(-40)), 3.0)
light('fill', 'AREA', (3.0, 2.0, 2.0), 70, (math.radians(60), 0, math.radians(130)), 3.0)
light('rim', 'AREA', (0.5, 3.5, 2.5), 110, (math.radians(-55), 0, math.radians(180)), 2.0)

cam_d = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_d)
scene.collection.objects.link(cam)
scene.camera = cam


def aim(loc, target, lens=50):
    cam_d.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def shoot(name):
    scene.render.filepath = os.path.join(OUTDIR, name)
    bpy.ops.render.render(write_still=True)


C = Vector(REST)
R = 1.15
show('low')
for k in range(8):
    a = math.radians(k * 45)
    aim((C.x + R * math.sin(a), C.y - R * math.cos(a), C.z + 0.38), C, lens=50)
    shoot(f'turntable_{k * 45:03d}.png')

# close-ups of what the camera reaches: a top handle with its bar tacks, and an end cap
aim((0.18, -0.52, 0.55), (0.12, 0.0, 0.29), lens=60)
shoot('detail_handle.png')
aim((0.95, -0.55, 0.50), (0.35, 0.0, 0.17), lens=50)
shoot('detail_end.png')

# clay
clay = bpy.data.materials.new('clay')
clay.use_nodes = True
clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.62, 0.6, 0.57, 1)
clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
saved = {}
for o in scene.objects:
    if o.type == 'MESH' and o != floor:
        saved.setdefault(o.data, list(o.data.materials))
for me in saved:
    for i in range(len(me.materials)):
        me.materials[i] = clay
for k, name in ((0, 'front'), (1, '34'), (2, 'side'), (4, 'back')):
    a = math.radians(k * 45)
    aim((C.x + R * math.sin(a), C.y - R * math.cos(a), C.z + 0.38), C, lens=50)
    shoot(f'clay_{name}.png')
for me, mats in saved.items():
    for i, m in enumerate(mats):
        me.materials[i] = m

# scale: the bag on the shoulders (game: centre y = shoulderY + 0.15 = 1.56, 0.16 behind the body)
SHOULDER = (0.0, -0.16, 1.56)
place(SHOULDER)
dm = bpy.data.materials.new('dummy')
dm.use_nodes = True
dm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.1, 0.25, 0.5, 1)
parts = []
for kind, loc, dims in (
    ('cyl', (0, 0.0, 1.0), (0.2, 0.9)),
    ('sph', (0, 0.0, 1.66), (0.11,)),
    ('cyl', (0.1, 0.0, 0.4), (0.08, 0.8)),
    ('cyl', (-0.1, 0.0, 0.4), (0.08, 0.8)),
):
    if kind == 'cyl':
        bpy.ops.mesh.primitive_cylinder_add(radius=dims[0], depth=dims[1], location=loc)
    else:
        bpy.ops.mesh.primitive_uv_sphere_add(radius=dims[0], location=loc)
    o = bpy.context.object
    o.name = 'dummy_' + str(len(parts))
    o.data.materials.append(dm)
    parts.append(o)
aim((2.6, -2.4, 1.45), (0.0, 0.0, 1.0), lens=40)
shoot('scale_dummy.png')
aim((0.0, -3.4, 1.75), (0.0, 0.0, 1.3), lens=30)   # the watch view: from +z, the athlete's back
shoot('game_far.png')
place(REST)
for o in parts:
    bpy.data.objects.remove(o, do_unlink=True)

if not QUICK:
    def grab(level, path):
        scene.render.engine = 'CYCLES'
        scene.cycles.device = 'CPU'
        scene.cycles.samples = 48
        scene.cycles.use_denoising = False
        show(level)
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path)
        px = np.array(img.pixels[:], dtype=np.float32).reshape(RES, RES, 4)
        bpy.data.images.remove(img)
        return px

    a = math.radians(30)
    aim((C.x + 1.3 * math.sin(a), C.y - 1.3 * math.cos(a), C.z + 0.45), C, lens=50)
    lo_px = grab('low', os.path.join(OUTDIR, '_lo.png'))
    hi_px = grab('high', os.path.join(OUTDIR, '_hi.png'))
    img = bpy.data.images.new('cmp', RES * 2, RES, alpha=True)
    img.pixels = np.concatenate([lo_px, hi_px], axis=1).ravel()
    img.filepath_raw = os.path.join(OUTDIR, 'compare_low_high.png')
    img.file_format = 'PNG'
    img.save()
    os.remove(os.path.join(OUTDIR, '_lo.png'))
    os.remove(os.path.join(OUTDIR, '_hi.png'))
print('RENDERED', OUTDIR)
