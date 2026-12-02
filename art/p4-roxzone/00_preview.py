"""Form review before the bake: low (library materials) next to high (bake source), from the .blend.

  blender -b art/p4-roxzone/roxzone.blend --python art/p4-roxzone/00_preview.py -- art/p4-roxzone/review/form [part ...]
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import roxlib as L  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
OUTDIR = args[0]
ONLY = args[1:] or list(L.ATLAS_PARTS)
os.makedirs(OUTDIR, exist_ok=True)
scene = bpy.context.scene
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.render.engine = 'CYCLES'
scene.cycles.samples = 20
scene.cycles.use_denoising = True
scene.cycles.device = 'CPU'
objs = bpy.data.objects

w = bpy.data.worlds.new('W')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.5, 0.52, 0.56, 1)
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
scene.world = w
fm = bpy.data.materials.new('floor')
fm.use_nodes = True
fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.2, 0.21, 0.23, 1)
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.001))
bpy.context.object.data.materials.append(fm)


def light(name, loc, energy, rot, size):
    d = bpy.data.lights.new(name, 'AREA')
    d.energy, d.size = energy, size
    o = bpy.data.objects.new(name, d)
    o.location = loc
    o.rotation_euler = rot
    scene.collection.objects.link(o)


light('key', (-4, -5, 5), 900, (math.radians(55), 0, math.radians(-40)), 4)
light('fill', (5, 3, 3), 300, (math.radians(60), 0, math.radians(130)), 4)
light('rim', (0, 5, 4), 500, (math.radians(-55), 0, math.radians(180)), 3)
cam_d = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_d)
scene.collection.objects.link(cam)
scene.camera = cam

SPREAD = {'gate': 2.9, 'bench': 1.2, 'table': 1.5, 'barrier': 1.8, 'arch': 4.6}
AIM = {'gate': 1.6, 'bench': 0.3, 'table': 0.6, 'barrier': 0.5, 'arch': 2.2}
DIST = {'gate': 9, 'bench': 3.6, 'table': 5.2, 'barrier': 5.5, 'arch': 14}
FACES = {'gate': 'gate_face', 'table': 'table_face', 'arch': 'arch_face'}

face_mat = bpy.data.materials.new('face_prev')
face_mat.use_nodes = True
b = face_mat.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (0.9, 0.78, 0.0, 1)
b.inputs['Emission Color'].default_value = (0.9, 0.78, 0.0, 1)
b.inputs['Emission Strength'].default_value = 0.6
clay = bpy.data.materials.new('clay')
clay.use_nodes = True
clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.62, 0.62, 0.6, 1)
clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.7


def home(o, name, x):
    ox, oy, oz = L.BAKE_OFFSET.get(name, (0, 0, 0))
    o.location = Vector((x - ox, oz, -oy))


def aim(loc, target, lens=40):
    cam_d.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


for o in objs:
    if o.type == 'MESH' and o.name != 'Plane':
        o.location = Vector((500, 0, 0))
for name in ONLY:
    s = SPREAD[name]
    shown = [objs[f'{name}_low'], objs[f'{name}_high']]
    home(shown[0], name, -s)
    home(shown[1], name, s)
    if name in FACES:
        f = objs[f'{FACES[name]}_low']
        f.data.materials.clear()
        f.data.materials.append(face_mat)
        home(f, name, -s)
    d = DIST[name]
    for tag, az in (('34', 31), ('front', 0), ('side', 90), ('back', 180)):
        r = math.radians(az)
        aim(Vector((d * math.sin(r), -d * math.cos(r), AIM[name] + d * 0.28)), (0, 0, AIM[name]), 40)
        scene.render.filepath = os.path.join(OUTDIR, f'{name}_{tag}.png')
        bpy.ops.render.render(write_still=True)
    # clay
    saved = []
    for o in shown:
        saved.append((o.data, list(o.data.materials)))
        for i in range(len(o.data.materials)):
            o.data.materials[i] = clay
    aim(Vector((d * 0.55, -d * 0.9, AIM[name] + d * 0.28)), (0, 0, AIM[name]), 40)
    scene.render.filepath = os.path.join(OUTDIR, f'{name}_clay.png')
    bpy.ops.render.render(write_still=True)
    for data, mats in saved:
        for i, m in enumerate(mats):
            data.materials[i] = m
    for o in shown:
        o.location = Vector((500, 0, 0))
    if name in FACES:
        objs[f'{FACES[name]}_low'].location = Vector((500, 0, 0))
print('RENDERED')
