"""Stage 4: review renders of the kit, low (the GLB as the game gets it) next to high (bake source).

  blender -b --python art/p4-hall/04_render.py -- art/p4-hall/preview [glb]

Per part: textured 3/4, clay 3/4; plus one textured row of all game parts.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import halllib as L  # noqa: E402
import hallmat as M  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
OUTDIR = args[0]
GLB = args[1] if len(args) > 1 else os.path.join(L.HERE, 'hall_kit.glb')
os.makedirs(OUTDIR, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.resolution_x, scene.render.resolution_y = 1280, 720
# Cycles: the high-poly source materials use Bevel (edge wear), which EEVEE shows as plain white.
scene.render.engine = 'CYCLES'
scene.cycles.samples = 28
scene.cycles.use_denoising = True
scene.cycles.device = 'CPU'

bpy.ops.import_scene.gltf(filepath=GLB)
low = {o.name.split('.')[0]: o for o in scene.objects if o.type == 'MESH'}
for o in low.values():
    for p in o.data.polygons:
        p.use_smooth = o.name not in L.FACE_PARTS
# hall.js gives the kit these shine values, so the preview does the same (the GLB carries none)
SHINE = {'barrier': (0.6, 0.38)}
for name, o in low.items():
    if name in L.FACE_PARTS:
        continue
    metal, rough = SHINE.get(name, (0.45, 0.5))
    for m in o.data.materials:
        node = m.node_tree.nodes.get('Principled BSDF')
        node.inputs['Metallic'].default_value = metal
        node.inputs['Roughness'].default_value = rough
face_mat = bpy.data.materials.new('face_prev')
face_mat.use_nodes = True
b = face_mat.node_tree.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (0.9, 0.78, 0.0, 1)
b.inputs['Emission Color'].default_value = (0.9, 0.78, 0.0, 1)
b.inputs['Emission Strength'].default_value = 0.6
for n in L.FACE_PARTS:
    low[n].data.materials.clear()
    low[n].data.materials.append(face_mat)

high = {}
for name, mesh in L.build('high').items():
    if name in L.FACE_PARTS:
        mesh.bm.free()
        continue
    obj = mesh.finish()
    obj.name = name + '_high'
    for slot in obj['mats']:
        obj.data.materials.append(M.source(slot))
    scene.collection.objects.link(obj)
    high[name] = obj
# faces are shared: copy the low faces next to the high parts
for n in L.FACE_PARTS:
    c = low[n].copy()
    c.data = low[n].data
    c.name = n + '_hc'
    scene.collection.objects.link(c)
    high[n] = c

# game position of each part (centre on the ground), and the camera aim height
BASE = {'truss': 0.9, 'fixture_body': 1.1, 'fixture_lens': 1.1, 'banner_frame': 0.8, 'banner_fabric': 0.8,
        'sign_body': 1.2, 'sign_face': 1.2, 'barrier': 0.0, 'marker_post': 0.0, 'marker_face': 0.0}
GROUP = {'truss': ('truss',), 'fixture': ('fixture_body', 'fixture_lens'), 'banner': ('banner_frame', 'banner_fabric'),
         'sign': ('sign_body', 'sign_face'), 'barrier': ('barrier',), 'marker': ('marker_post', 'marker_face')}
SPREAD = {'truss': 2.4, 'fixture': 0.45, 'banner': 2.4, 'sign': 2.5, 'barrier': 1.4, 'marker': 0.55}
AIM = {'truss': 0.9, 'fixture': 0.9, 'banner': 0.8, 'sign': 1.4, 'barrier': 0.5, 'marker': 0.8}
DIST = {'truss': 6.5, 'fixture': 1.7, 'banner': 6.5, 'sign': 7.5, 'barrier': 4.2, 'marker': 2.4}


def put(obj, x, y, z=0.0):
    obj.location = Vector((x, -z, y))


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
    return o


key = light('key', (-4, -5, 5), 900, (math.radians(55), 0, math.radians(-40)), 4)
light('fill', (5, 3, 3), 300, (math.radians(60), 0, math.radians(130)), 4)
light('rim', (0, 5, 4), 500, (math.radians(-55), 0, math.radians(180)), 3)
cam_d = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_d)
scene.collection.objects.link(cam)
scene.camera = cam


def aim(loc, target, lens=45):
    cam_d.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


SAVED = {}


# Materials are swapped slot by slot: materials.clear() would reset every face to slot 0.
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


# park everything away, then lay each group out in turn
for o in list(low.values()) + list(high.values()):
    put(o, 500, 0)
for g, members in GROUP.items():
    s = SPREAD[g]
    for n in members:
        put(low[n], -s, BASE[n])
        put(high[n], s, BASE[n])
    d = DIST[g]
    # azimuth 0 = from the front (+z); 90 = from the side (+x); 180 = from behind (the lens side)
    for tag, az in (('34', 31), ('front', 0), ('side', 90), ('back', 180)):
        r = math.radians(az)
        aim(Vector((d * math.sin(r), -d * math.cos(r), AIM[g] + d * 0.28)), (0, 0, AIM[g]), 40)
        shoot(f'{g}_{tag}.png')
    aim(Vector((d * 0.55, -d * 0.9, AIM[g] + d * 0.28)), (0, 0, AIM[g]), 40)
    clay_on()
    shoot(f'{g}_clay.png')
    clay_off()
    for n in members:
        put(low[n], 500, 0)
        put(high[n], 500, 0)

# one row with every game part, low poly, textured
ROW = {'truss': -10.5, 'fixture_body': -7.6, 'fixture_lens': -7.6, 'sign_body': -4.4, 'sign_face': -4.4,
       'banner_frame': 1.6, 'banner_fabric': 1.6, 'barrier': 6.2, 'marker_post': 9.2, 'marker_face': 9.2}
for n, x in ROW.items():
    put(low[n], x, BASE[n] if n not in ('truss', 'fixture_body', 'fixture_lens') else {'truss': 1.2, 'fixture_body': 1.9, 'fixture_lens': 1.9}[n])
scene.render.resolution_x, scene.render.resolution_y = 1920, 560
aim(Vector((0, -27, 3.2)), (0, 0, 1.3), 40)
shoot('row_all.png')
clay_on()
shoot('row_all_clay.png')
clay_off()
print('RENDERED')
