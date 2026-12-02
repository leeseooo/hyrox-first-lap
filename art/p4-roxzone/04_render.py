"""Stage 4: review renders of the game GLB (low) next to the bake source (high).

  blender -b art/p4-roxzone/roxzone.blend --python art/p4-roxzone/04_render.py -- art/p4-roxzone/preview [glb] [parts]

Per part: 3/4, front, side, back and a clay 3/4; plus one row with every low part. The face parts get a
flat yellow preview material (the renderer paints the real signs).
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import roxlib as L  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
args = sys.argv[sys.argv.index('--') + 1:]
OUTDIR = args[0]
GLB = args[1] if len(args) > 1 and args[1].endswith('.glb') else os.path.join(REPO, 'public', 'models', 'roxzone', 'roxzone_kit.glb')
ONLY = [a for a in args[1:] if not a.endswith('.glb')]
os.makedirs(OUTDIR, exist_ok=True)

scene = bpy.context.scene
objs = bpy.data.objects
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
scene.render.engine = 'CYCLES'
scene.cycles.samples = 28
scene.cycles.use_denoising = True
scene.cycles.device = 'CPU'

# the bake source from the .blend, moved back to the part origin
high = {}
for n in L.ATLAS_PARTS:
    o = objs[f'{n}_high']
    high[n] = (o, Vector(L.to_blender(tuple(-c for c in L.BAKE_OFFSET.get(n, (0, 0, 0))))))
for o in list(objs):
    if o.name.endswith('_low'):
        objs.remove(o, do_unlink=True)

before = set(objs)
bpy.ops.import_scene.gltf(filepath=GLB)
low = {o.name.split('.')[0]: o for o in objs if o not in before and o.type == 'MESH'}
face_mat = bpy.data.materials.new('face_prev')
face_mat.use_nodes = True
b = face_mat.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (0.9, 0.78, 0.0, 1)
b.inputs['Emission Color'].default_value = (0.9, 0.78, 0.0, 1)
b.inputs['Emission Strength'].default_value = 0.6
for n in L.FACE_PARTS:
    low[n].data.materials.clear()
    low[n].data.materials.append(face_mat)
for n in L.ATLAS_PARTS:
    for p in low[n].data.polygons:
        p.use_smooth = True
# a high part carries its bake offset in its geometry; compensate with the object location
HOME = {n: high[n][1] for n in L.ATLAS_PARTS}

GROUP = {'gate': ('gate', 'gate_face'), 'bench': ('bench',), 'table': ('table', 'table_face'),
         'barrier': ('barrier',), 'arch': ('arch', 'arch_face')}
SPREAD = {'gate': 2.7, 'bench': 1.2, 'table': 1.4, 'barrier': 1.6, 'arch': 4.6}
AIM = {'gate': 1.8, 'bench': 0.3, 'table': 0.6, 'barrier': 0.6, 'arch': 2.2}
DIST = {'gate': 9.5, 'bench': 3.4, 'table': 4.4, 'barrier': 4.6, 'arch': 12.5}


def put(obj, x, y, z=0.0, extra=Vector((0, 0, 0))):
    obj.location = Vector((x, -z, y)) + extra


w = bpy.data.worlds.new('W')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.5, 0.52, 0.56, 1)
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.5
scene.world = w
floor_mat = bpy.data.materials.new('floor')
floor_mat.use_nodes = True
floor_mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.2, 0.21, 0.23, 1)
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.001))
floor = bpy.context.object
floor.data.materials.append(floor_mat)
clay = bpy.data.materials.new('clay')
clay.use_nodes = True
clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.62, 0.62, 0.6, 1)
clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.7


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


def aim(loc, target, lens=40):
    cam_d.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


SAVED = {}


def clay_on():
    for o in scene.objects:
        if o.type == 'MESH' and o is not floor and o.data.name not in SAVED:
            SAVED[o.data.name] = (o.data, list(o.data.materials))
            for i in range(len(o.data.materials)):
                o.data.materials[i] = clay


def clay_off():
    for data, mats in SAVED.values():
        for i, m in enumerate(mats):
            data.materials[i] = m
    SAVED.clear()


def shoot(name):
    scene.render.filepath = os.path.join(OUTDIR, name)
    bpy.ops.render.render(write_still=True)


for n in L.ATLAS_PARTS:
    put(high[n][0], 500, 0)
for o in low.values():
    put(o, 500, 0)
for g, members in GROUP.items():
    if ONLY and g not in ONLY:
        continue
    s = SPREAD[g]
    for n in members:
        put(low[n], -s, 0)
    put(high[g][0], s, 0, extra=HOME[g])
    d = DIST[g]
    for tag, az in (('34', 31), ('front', 0), ('side', 90), ('back', 180)):
        r = math.radians(az)
        aim(Vector((d * math.sin(r), -d * math.cos(r), AIM[g] + d * 0.28)), (0, 0, AIM[g]))
        shoot(f'{g}_{tag}.png')
    aim(Vector((d * 0.55, -d * 0.9, AIM[g] + d * 0.28)), (0, 0, AIM[g]))
    clay_on()
    shoot(f'{g}_clay.png')
    clay_off()
    for n in members:
        put(low[n], 500, 0)
    put(high[g][0], 500, 0)

if not ONLY:
    ROW = {'gate': -9.0, 'gate_face': -9.0, 'bench': -4.4, 'table': -1.8, 'table_face': -1.8, 'barrier': 1.8, 'arch': 7.5, 'arch_face': 7.5}
    for n, x in ROW.items():
        put(low[n], x, 0)
    scene.render.resolution_x, scene.render.resolution_y = 1920, 640
    aim(Vector((1.5, -21, 4.4)), (0, 0, 1.6), 40)
    shoot('row_all.png')
    clay_on()
    shoot('row_all_clay.png')
    clay_off()
print('RENDERED')
