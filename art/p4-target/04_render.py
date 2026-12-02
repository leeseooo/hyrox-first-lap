"""Stage 4: review renders from the exported game GLB (and the high-poly source).

  blender -b --python art/p4-target/04_render.py -- OUTDIR [glb]

Writes turntable_00..315.png (8 directions), clay_*.png, game_cam.png, scale_dummy.png,
compare_low_high.png (low left, high right) into OUTDIR.
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import targetlib as L  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
OUTDIR = args[0]
GLB = args[1] if len(args) > 1 else os.path.join(HERE, 'target_game.glb')
os.makedirs(OUTDIR, exist_ok=True)
RES = 720

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.resolution_x = scene.render.resolution_y = RES
scene.render.film_transparent = False
try:
    scene.render.engine = 'BLENDER_EEVEE'
except TypeError:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'

# ---- low (the GLB as the game gets it, game axes: blender y = -game z)
bpy.ops.import_scene.gltf(filepath=GLB)
low_objs = [o for o in bpy.context.scene.objects]
for o in low_objs:
    o['lvl'] = 'low'
# the game reads COLOR_0.r as shine: show it as metal/rough like the game does
for o in low_objs:
    if o.type == 'MESH':
        for m in o.data.materials:
            nt = m.node_tree
            bsdf = nt.nodes.get('Principled BSDF')
            # the glTF importer multiplies COLOR_0 into the base colour; the game only reads it as
            # shine, so feed the atlas straight in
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

# ---- high source (single part, no bake offset)
hi = []
with bpy.data.libraries.load(os.path.join(HERE, 'target.blend'), link=False) as (src, dst):
    dst.objects = [n for n in src.objects if n.endswith('_high')]
for o in dst.objects:
    o.location = (0, 0, 0)
    scene.collection.objects.link(o)
    for p in o.data.polygons:
        p.use_smooth = True
    hi.append(o)
    o.hide_render = True

# ---- stage
def make_world(strength=1.0, col=(0.62, 0.66, 0.72)):
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*col, 1)
    bg.inputs['Strength'].default_value = strength
    scene.world = w


make_world(0.55)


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


key = light('key', 'AREA', (-1.6, -2.4, 1.8), 120, size=2.0)
key.rotation_euler = (math.radians(65), 0, math.radians(-35))
fill = light('fill', 'AREA', (2.2, -1.2, 0.8), 45, size=2.0)
fill.rotation_euler = (math.radians(80), 0, math.radians(60))
rim = light('rim', 'AREA', (0.3, 2.4, 1.6), 70, size=1.5)
rim.rotation_euler = (math.radians(-60), 0, math.radians(180))

cam_d = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_d)
scene.collection.objects.link(cam)
scene.camera = cam


def aim(loc, target, lens=50):
    cam_d.lens = lens
    cam.location = loc
    d = Vector(target) - Vector(loc)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def show(level):
    for o in scene.objects:
        if o.type == 'MESH' and not o.name.startswith(('dummy', 'wall', 'ball')):
            o.hide_render = o.name.endswith('_high') != (level == 'high')


def shoot(name):
    scene.render.filepath = os.path.join(OUTDIR, name)
    bpy.ops.render.render(write_still=True)


CENTER = (0.0, 0.0, 0.0)  # the line mark centre is the origin
R = 1.45
# turntable: angle 0 = looking from the player side (+z game = -y blender)
show('low')
for k in range(8):
    a = math.radians(k * 45)
    aim((CENTER[0] + R * math.sin(a), CENTER[1] - R * math.cos(a), 0.35), CENTER, lens=50)
    shoot(f'turntable_{k * 45:03d}.png')

# clay: no textures, one grey material, same angles for four views
clay = bpy.data.materials.new('clay')
clay.use_nodes = True
clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.62, 0.6, 0.57, 1)
clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
saved = {}
for o in scene.objects:
    if o.type == 'MESH':
        saved.setdefault(o.data, list(o.data.materials))
for me in saved:
    for i in range(len(me.materials)):
        me.materials[i] = clay
for k, name in ((0, 'front'), (1, '34'), (2, 'side'), (7, '34r')):
    a = math.radians(k * 45)
    aim((CENTER[0] + R * math.sin(a), CENTER[1] - R * math.cos(a), 0.35), CENTER, lens=50)
    shoot(f'clay_{name}.png')
for me, mats in saved.items():
    for i, m in enumerate(mats):
        me.materials[i] = m

# close up on the panel and a corner (bolts, steps)
aim((0.12, -0.75, 0.12), (0.1, 0, 0.02), lens=50)
shoot('closeup_panel.png')
aim((0.62, -0.5, 0.32), (0.34, 0, 0.17), lens=50)
shoot('closeup_corner.png')

# ---- in the hall: wall slab 2.75 cm behind the face plane (hall.js), a 35 cm ball touching the
# face, and the player's eye 3.59 m from the wall, 1.32 m below the target (3.00 m height)
wall_mat = bpy.data.materials.new('wall')
wall_mat.use_nodes = True
wall_mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.012, 0.012, 0.014, 1)
wall_mat.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 0.65
wall_mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.42
bpy.ops.mesh.primitive_cube_add(size=1)
wall = bpy.context.object
wall.name = 'wall'
wall.scale = (4.4, 0.065, 4.5)
wall.location = (0, 0.0275 + 0.0325, -0.75)  # blender y = -game z: front face at game z = -0.0275
wall.data.materials.append(wall_mat)
ball_mat = bpy.data.materials.new('ballm')
ball_mat.use_nodes = True
ball_mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.1, 0.1, 0.11, 1)
ball_mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.55
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.175, location=(0.03, -(0.005 + 0.175), 0.0))
ball = bpy.context.object
ball.name = 'ball'
ball.data.materials.append(ball_mat)
ball.hide_render = True
make_world(0.18, (0.5, 0.52, 0.56))
for l in (key, fill, rim):
    l.data.energy *= 0.8
spot = light('spot', 'SPOT', (0.0, -3.0, 6.5), 4500)
spot.data.spot_size = math.radians(40)
spot.data.spot_blend = 0.9
spot.rotation_euler = Vector((0, 3.0, -6.5)).to_track_quat('-Z', 'Y').to_euler()
spot.rotation_euler = (math.radians(180 - 25), 0, 0)
show('low')
aim((0.0, -3.59, -1.32), (0.0, 0.0, -0.05), lens=24)
ball.hide_render = False
shoot('game_cam.png')
aim((0.0, -3.59, -1.32), (0.0, 0.0, -0.05), lens=24)
ball.hide_render = True
shoot('game_cam_noball.png')
# the game's far view: a few metres back at head height, wider
aim((0.4, -6.5, -1.32), (0.0, 0.0, -0.1), lens=24)
shoot('game_far.png')

# scale: 1.80 m stand-in athlete, board at 3.00 m
bpy.ops.mesh.primitive_cylinder_add(radius=0.2, depth=0.7, location=(-1.0, -1.5, -3.0 + 1.2))
torso = bpy.context.object
torso.name = 'dummy_torso'
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.11, location=(-1.0, -1.5, -3.0 + 1.67))
head = bpy.context.object
head.name = 'dummy_head'
bpy.ops.mesh.primitive_cylinder_add(radius=0.09, depth=0.85, location=(-1.0, -1.5, -3.0 + 0.425))
leg = bpy.context.object
leg.name = 'dummy_leg'
dm = bpy.data.materials.new('dummy')
dm.use_nodes = True
dm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.1, 0.25, 0.5, 1)
for o in (torso, head, leg):
    o.data.materials.append(dm)
aim((0.2, -5.2, -1.4), (-0.3, 0.0, -1.4), lens=35)
shoot('scale_dummy.png')
for o in (torso, head, leg):
    bpy.data.objects.remove(o, do_unlink=True)

# compare low / high on one image: render both and stitch in numpy
import numpy as np  # noqa: E402

wall.hide_render = True
ball.hide_render = True
spot.hide_render = True
make_world(0.55)
for l in (key, fill, rim):
    l.data.energy /= 0.8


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


aim((0.55, -0.8, 0.28), (0.12, 0, 0.0), lens=50)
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
