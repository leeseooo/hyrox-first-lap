"""Stage 20: review renders. High poly source next to the game mesh (low), textured and clay.

  blender -b --python art/p4-crowd/20_preview.py -- art/p4-crowd/preview [boards.glb] [crowd.glb]

Writes boards_compare.png (high / low of every kit part), boards_clay.png, crowd_lod.png (source, near,
far, male and female, clay and painted), crowd_front.png and crowd_pose.png (the cheering poses the shader
makes, rebuilt here with the same two bone blend for a look at the deformation).
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]
REPO = os.path.dirname(os.path.dirname(HERE))
BOARDS = args[1] if len(args) > 1 else os.path.join(REPO, 'public/models/boards/boards.glb')
CROWD = args[2] if len(args) > 2 else os.path.join(REPO, 'public/models/crowd/crowd.glb')
os.makedirs(OUT, exist_ok=True)

import boardslib as BL  # noqa: E402
import boardsmat  # noqa: E402,F401
import hallmat  # noqa: E402


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 24
    sc.cycles.use_denoising = True
    sc.cycles.device = 'CPU'
    sc.render.resolution_x, sc.render.resolution_y = 1400, 700
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.5, 0.52, 0.56, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
    sc.world = w
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.002))
    fm = bpy.data.materials.new('floor')
    fm.use_nodes = True
    fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.12, 0.125, 0.14, 1)
    bpy.context.object.data.materials.append(fm)
    for name, loc, energy, rot in (
        ('key', (-4, -6, 6), 1100, (math.radians(55), 0, math.radians(-35))),
        ('fill', (6, 3, 3), 350, (math.radians(60), 0, math.radians(130))),
        ('rim', (0, 6, 4), 500, (math.radians(-55), 0, math.radians(180))),
    ):
        d = bpy.data.lights.new(name, 'AREA')
        d.energy, d.size = energy, 4
        o = bpy.data.objects.new(name, d)
        o.location, o.rotation_euler = loc, rot
        sc.collection.objects.link(o)
    cd = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    return sc, cam, cd


def aim(cam, cd, loc, target, lens=50):
    cd.lens = lens
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def clay_mat():
    m = bpy.data.materials.new('clay')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0.62, 0.62, 0.6, 1)
    b.inputs['Roughness'].default_value = 0.7
    return m


def to_clay(objs, clay):
    for o in objs:
        for i in range(len(o.data.materials)):
            o.data.materials[i] = clay
        if not o.data.materials:
            o.data.materials.append(clay)


def render(sc, name):
    sc.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    print('RENDER', name)


# ---- boards: high above, low below, in a row; then clay -----------------------------------------
sc, cam, cd = fresh()
bpy.ops.import_scene.gltf(filepath=BOARDS)
low = {o.name.split('.')[0]: o for o in sc.objects if o.type == 'MESH' and o.name.split('.')[0] in BL.ATLAS_PARTS}
for o in low.values():
    for p in o.data.polygons:
        p.use_smooth = True
    for m in o.data.materials:
        b = m.node_tree.nodes.get('Principled BSDF')
        if b:
            b.inputs['Metallic'].default_value = 0.35
            b.inputs['Roughness'].default_value = 0.5
high = {}
for name, mesh in BL.build('high').items():
    obj = mesh.finish()
    obj.name = name + '_high'
    for slot in obj['mats']:
        obj.data.materials.append(hallmat.source(slot))
    sc.collection.objects.link(obj)
    high[name] = obj
X = {'stand': -9.0, 'fence': -4.6, 'ad_frame': -1.6, 'mat': 2.0, 'led_frame': 9.5}
for name, o in low.items():
    o.location = Vector((X[name], 0, 0))
    high[name].location = Vector((X[name], 3.8 if name != 'led_frame' else 4.6, 0))
    if name == 'stand':
        for o2 in (o, high[name]):
            o2.rotation_euler = (0, 0, math.radians(-35))
    if name == 'led_frame':
        low[name].location.x = X[name]
        low[name].location.y = 0
aim(cam, cd, (1, -22, 5.2), (1, 0, 1.6), 34)
render(sc, 'boards_compare.png')
clay = clay_mat()
to_clay(list(low.values()) + list(high.values()), clay)
render(sc, 'boards_clay.png')

# ---- crowd: source, near and far, then the posed figures -----------------------------------------
sc, cam, cd = fresh()
bpy.ops.import_scene.gltf(filepath=CROWD)
game = {o.name.split('.')[0]: o for o in sc.objects if o.type == 'MESH'}
crowd_blend = os.path.join(HERE, 'crowd.blend')
with bpy.data.libraries.load(crowd_blend) as (src, dst):
    dst.objects = [n for n in src.objects if n.startswith('source_')]
sources = {}
for o in dst.objects:
    sc.collection.objects.link(o)
    sources[o.name] = o
paint = bpy.data.materials.new('paint')
paint.use_nodes = True
nt = paint.node_tree
attr = nt.nodes.new('ShaderNodeAttribute')
attr.attribute_name = 'Col'
nt.links.new(attr.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
nt.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8


def attr_name(o):
    me = o.data
    return me.color_attributes[0].name if me.color_attributes else None


layout = []  # (object, x)
x = -3.2
for sex in ('male', 'female'):
    for kind in ('src', 'near', 'far'):
        o = sources[f'source_{sex}'] if kind == 'src' else game[f'crowd_{sex}_{kind}']
        layout.append((o, x, kind))
        x += 1.1
    x += 0.3
for o, x, kind in layout:
    o.location = Vector((x, 0, 0))
    o.rotation_euler = (0, 0, 0)
    name = attr_name(o)
    pm = paint.copy()  # one material per figure, each reads its own colour attribute
    if name:
        [n for n in pm.node_tree.nodes if n.type == 'ATTRIBUTE'][0].attribute_name = name
    o.data.materials.clear()
    o.data.materials.append(pm)
    for p in o.data.polygons:
        p.use_smooth = True
aim(cam, cd, (0, -9.5, 1.2), (0, 0, 0.95), 42)
for o, _, kind in layout:
    o.rotation_euler = (0, 0, math.radians(-20))
render(sc, 'crowd_lod.png')
to_clay([o for o, _, _ in layout], clay_mat())
render(sc, 'crowd_lod_clay.png')
tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o, _, _ in layout}
print('CROWDTRIS', tris)
