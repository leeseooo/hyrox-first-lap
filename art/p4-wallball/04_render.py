"""Stage 4: review renders from the exported game GLB (and the high-poly source).

  blender -b --python art/p4-wallball/04_render.py -- OUTDIR [glb]

Writes turntable_000..315.png (8 directions around the ball, camera on the player side at 000),
clay_*.png, game_cam.png (first person, ball held at the chest), scale_dummy.png and
compare_low_high.png (low left, high right).
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import balllib as L  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
OUTDIR = args[0]
GLB = args[1] if len(args) > 1 else os.path.join(HERE, 'ball_game.glb')
os.makedirs(OUTDIR, exist_ok=True)
RES = 720

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.resolution_x = scene.render.resolution_y = RES
try:
    scene.render.engine = 'BLENDER_EEVEE'
except TypeError:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'

bpy.ops.import_scene.gltf(filepath=GLB)
low_objs = [o for o in scene.objects]
ball = next(o for o in low_objs if o.type == 'MESH')
# the game reads COLOR_0.r as shine (roughness 0.9..0.3, metalness 0..0.6); feed the atlas straight in
for m in ball.data.materials:
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    img_node = next(n for n in nt.nodes if n.bl_idname == 'ShaderNodeTexImage')
    nt.links.new(img_node.outputs['Color'], bsdf.inputs['Base Color'])
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = ball.data.color_attributes[0].name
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

# the high-poly source beside it for the comparison (same centre, game axes)
hi = []
with bpy.data.libraries.load(os.path.join(HERE, 'ball.blend'), link=False) as (src, dst):
    dst.objects = [n for n in src.objects if n.endswith('_high')]
for o in dst.objects:
    scene.collection.objects.link(o)
    for p in o.data.polygons:
        p.use_smooth = True
    o.hide_render = True
    hi.append(o)

CENTER = Vector((0, 0, 0))


def make_world(strength=0.55, col=(0.62, 0.66, 0.72)):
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
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.3))
floor = bpy.context.object
floor.data.materials.append(floor_mat)


def light(name, kind, loc, energy, size=None):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy
    if size:
        d.size = size
    o = bpy.data.objects.new(name, d)
    o.location = loc
    scene.collection.objects.link(o)
    return o


light('key', 'AREA', (-2.5, -3.0, 3.0), 190, 3.0).rotation_euler = (math.radians(55), 0, math.radians(-40))
light('fill', 'AREA', (3.0, 2.0, 1.5), 70, 3.0).rotation_euler = (math.radians(60), 0, math.radians(130))
light('rim', 'AREA', (0.5, 3.5, 2.0), 110, 2.0).rotation_euler = (math.radians(-55), 0, math.radians(180))

cam_d = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_d)
scene.collection.objects.link(cam)
scene.camera = cam


def aim(loc, target, lens=50):
    cam_d.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def show(level):
    for o in scene.objects:
        if o.type == 'MESH' and o != floor and not o.name.startswith('dummy'):
            o.hide_render = o.name.endswith('_high') != (level == 'high')


def shoot(name):
    scene.render.filepath = os.path.join(OUTDIR, name)
    bpy.ops.render.render(write_still=True)


R = 0.95
EL = math.radians(14)
show('low')
for k in range(8):
    a = math.radians(k * 45)
    aim(CENTER + Vector((R * math.sin(a) * math.cos(EL), -R * math.cos(a) * math.cos(EL), R * math.sin(EL))), CENTER, lens=62)
    shoot(f'turntable_{k * 45:03d}.png')

clay = bpy.data.materials.new('clay')
clay.use_nodes = True
clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.62, 0.6, 0.57, 1)
clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
saved = list(ball.data.materials)
ball.data.materials[0] = clay
for k, name in ((0, 'front'), (1, '34'), (2, 'side'), (4, 'back')):
    a = math.radians(k * 45)
    aim(CENTER + Vector((R * math.sin(a) * math.cos(EL), -R * math.cos(a) * math.cos(EL), R * math.sin(EL))), CENTER, lens=62)
    shoot(f'clay_{name}.png')
ball.data.materials[0] = saved[0]

# first person: eye 1.68 m, ball held at the chest (game y 1.25, 0.45 ahead of the eyes)
HELD = Vector((0, -(-0.45), 0))
ball.location = Vector((0, -0.45 + 0.0, 1.25 - 1.68 + 0.0)) * 0  # keep at origin; camera moves instead
aim(CENTER + Vector((0, 0.5, 0.43)), CENTER + Vector((0, 0, -0.02)), lens=26)
shoot('game_cam.png')
aim(CENTER + Vector((0.0, 1.4, 0.3)), CENTER, lens=40)
shoot('game_far.png')

# scale: 1.80 m stand-in athlete holding the ball at the chest (ball centre = world origin lifted)
ball.location = Vector((0, 0, 1.25))
for o in hi:
    o.location = Vector((0, 0, 1.25))
bpy.ops.mesh.primitive_cylinder_add(radius=0.2, depth=0.62, location=(0, 0.5, 1.15))
torso = bpy.context.object
torso.name = 'dummy_torso'
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.11, location=(0, 0.5, 1.67))
head = bpy.context.object
head.name = 'dummy_head'
bpy.ops.mesh.primitive_cylinder_add(radius=0.1, depth=0.85, location=(0, 0.5, 0.45))
leg = bpy.context.object
leg.name = 'dummy_leg'
dm = bpy.data.materials.new('dummy')
dm.use_nodes = True
dm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.1, 0.25, 0.5, 1)
for o in (torso, head, leg):
    o.data.materials.append(dm)
floor.location.z = 0.0
aim(Vector((1.7, -2.6, 1.3)), Vector((0, 0.1, 1.0)), lens=42)
shoot('scale_dummy.png')
for o in (torso, head, leg):
    bpy.data.objects.remove(o, do_unlink=True)
ball.location = CENTER
for o in hi:
    o.location = CENTER
floor.location.z = -0.3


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


aim(CENTER + Vector((0.6 * math.sin(math.radians(25)), -0.6 * math.cos(math.radians(25)), 0.18)), CENTER, lens=50)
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
