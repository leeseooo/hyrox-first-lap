"""Stage 4: review renders from the exported game GLB (and the high-poly source).

  blender -b --python art/p4-kettlebell/04_render.py -- OUTDIR [glb]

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
import kblib as L  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
OUTDIR = args[0]
GLB = args[1] if len(args) > 1 else os.path.join(HERE, 'kettlebell_game.glb')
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

# ---- high source in the same spot, hidden until the compare shot
hi = []
with bpy.data.libraries.load(os.path.join(HERE, 'kettlebell.blend'), link=False) as (src, dst):
    dst.objects = [n for n in src.objects if n.endswith('_high')]
for o in dst.objects:
    scene.collection.objects.link(o)
    for p in o.data.polygons:
        p.use_smooth = True
    o.hide_render = True
    hi.append(o)

# ---- rest the base on the floor (the GLB origin is the grip, the base is 0.34 m below)
for o in scene.objects:
    if o.type == 'MESH':
        o.location.z = 0.34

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
bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, -0.001))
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

light('key', 'AREA', (-1.2, -1.6, 1.8), 60, size=1.2).rotation_euler = (math.radians(55), 0, math.radians(-40))
light('fill', 'AREA', (1.6, 1.0, 1.0), 22, size=1.2).rotation_euler = (math.radians(60), 0, math.radians(130))
light('rim', 'AREA', (0.3, 1.8, 1.4), 35, size=1.0).rotation_euler = (math.radians(-55), 0, math.radians(180))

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
        if o.type == 'MESH' and o != floor and not o.name.startswith('dummy'):
            o.hide_render = o.name.startswith('ropesrc') or (o.name.endswith('_high') != (level == 'high'))


def shoot(name):
    scene.render.filepath = os.path.join(OUTDIR, name)
    bpy.ops.render.render(write_still=True)


CENTER = (0.0, 0.0, 0.17)
R = 1.05
# turntable: angle 0 = looking from the player side (+z game = -y blender)
show('low')
for k in range(8):
    a = math.radians(k * 45)
    aim((CENTER[0] + R * math.sin(a), CENTER[1] - R * math.cos(a), 0.42), CENTER, lens=50)
    shoot(f'turntable_{k * 45:03d}.png')

# close-ups of the parts seen from the player's eye: the base, the plaque, the grip
a = math.radians(30)
aim((0.55 * math.sin(a), -0.55 * math.cos(a), 0.2), (0.0, 0.0, 0.07), lens=60)
shoot('closeup_base.png')
a = math.radians(60)
aim((0.5 * math.sin(a), -0.5 * math.cos(a), 0.3), (0.0, 0.0, 0.2), lens=60)
shoot('closeup_plaque.png')
a = math.radians(25)
aim((0.5 * math.sin(a), -0.5 * math.cos(a), 0.62), (0.0, 0.0, 0.34), lens=60)
shoot('closeup_grip.png')

# clay: no textures, one grey material, four views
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
    aim((CENTER[0] + R * math.sin(a), CENTER[1] - R * math.cos(a), 0.42), CENTER, lens=50)
    shoot(f'clay_{name}.png')
for me, mats in saved.items():
    for i, m in enumerate(mats):
        me.materials[i] = m

# game view: first person, bell hanging at hip height seen from above and behind (grip at 0.78 m)
aim((0.0, 0.55, 1.1), (0.0, -0.05, 0.4), lens=30)
shoot('game_cam.png')
# the far look: three metres back at eye height
aim((0.3, 3.0, 1.1), (0.0, 0.0, 0.3), lens=35)
shoot('game_far.png')
# scale: grip at 0.80 m beside a leg of a 1.8 m stand-in
bpy.ops.mesh.primitive_cylinder_add(radius=0.07, depth=0.95, location=(-0.2, 0.0, 0.475))
leg = bpy.context.object
leg.name = 'dummy_leg'
bpy.ops.mesh.primitive_cylinder_add(radius=0.2, depth=0.6, location=(-0.2, 0.0, 1.2))
torso = bpy.context.object
torso.name = 'dummy_torso'
dm = bpy.data.materials.new('dummy')
dm.use_nodes = True
dm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.1, 0.25, 0.5, 1)
for o in (leg, torso):
    o.data.materials.append(dm)
# lift the bell to hang at the hand: grip 0.8 m
for o in list(scene.objects):
    if o.type == 'MESH' and o not in (leg, torso, floor) and not o.name.endswith('_high'):
        o.location.z += 0.46
aim((2.6, 1.6, 1.0), (0.0, 0.0, 0.85), lens=40)
shoot('scale_dummy.png')
for o in list(scene.objects):
    if o.type == 'MESH' and o not in (leg, torso, floor) and not o.name.endswith('_high'):
        o.location.z -= 0.46
for o in (leg, torso):
    bpy.data.objects.remove(o, do_unlink=True)

# compare low / high on one image
import numpy as np  # noqa: E402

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

aim((CENTER[0] + 0.8 * math.sin(math.radians(35)), CENTER[1] - 0.8 * math.cos(math.radians(35)), 0.35), CENTER, lens=50)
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
