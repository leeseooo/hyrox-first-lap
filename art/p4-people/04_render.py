"""Stage 4: review renders of the arms. The game glb (textured) next to the high-poly source.

  blender -b art/p4-people/arms_male.blend --python art/p4-people/04_render.py -- art/p4-people/arms_male.glb outdir

Writes front, side, back, three_quarter, hand_palm, hand_back, hand_side, clay, compare_hands and
compare_full PNGs. The game camera view lives in the in-game screenshots (scripts/baseline.js).
"""
import math
import os
import sys

import bpy
from mathutils import Vector

glb, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
sc = bpy.context.scene
his = [o for o in bpy.data.objects if o.get('hi')]
low_src = [o for o in bpy.data.objects if o.name.endswith('_low')]
arm_src = [o for o in bpy.data.objects if o.type == 'ARMATURE']
for o in low_src + arm_src:
    bpy.data.objects.remove(o, do_unlink=True)

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=glb)
game = [o for o in bpy.data.objects if o not in before]
for o in game:
    if o.type == 'ARMATURE':
        o.hide_set(False)
game_meshes = [o for o in game if o.type == 'MESH']
for o in game_meshes:  # the game tints with COLOR_0 in its shader; Blender would multiply it in
    for m in o.data.materials:
        nt = m.node_tree
        bsdf = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
        for n in list(nt.nodes):
            if n.type == 'TEX_IMAGE' and n.image and n.image.colorspace_settings.name == 'sRGB':
                nt.links.new(n.outputs['Color'], bsdf.inputs['Base Color'])

sc.render.resolution_x, sc.render.resolution_y = 1100, 1100
try:
    sc.render.engine = 'BLENDER_EEVEE'
except TypeError:
    sc.render.engine = 'BLENDER_EEVEE_NEXT'
sc.view_settings.view_transform = 'Standard'

w = bpy.data.worlds.new('W')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.42, 0.45, 0.5, 1)
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
sc.world = w
for n, loc, e in (('k', (1.8, -2.5, 2.8), 300), ('f', (-1.8, -1.5, 1.2), 120), ('r', (0.0, 2.5, 2.0), 150)):
    d = bpy.data.lights.new(n, 'AREA')
    d.energy, d.size = e, 2.5
    o = bpy.data.objects.new(n, d)
    o.location = loc
    sc.collection.objects.link(o)
    o.rotation_euler = (Vector((0, 0, 1.1)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
cd = bpy.data.cameras.new('c')
cam = bpy.data.objects.new('c', cd)
sc.collection.objects.link(cam)
sc.camera = cam


def shoot(name, loc, tgt, lens=50, size=None):
    cd.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    if size:
        sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.filepath = os.path.join(out, name + '.png')
    bpy.ops.render.render(write_still=True)
    sc.render.resolution_x, sc.render.resolution_y = 1100, 1100


def g(p):  # game (x, y, z) to blender (x, -z, y)
    return (p[0], -p[2], p[1])


def show(objs, on):
    for o in objs:
        o.hide_render = not on
        o.hide_viewport = not on


mid = g((0.0, 1.0, 0.05))
show(his, False)
shoot('front', g((0.0, 1.0, 2.4)), mid, 55)
shoot('side', g((1.9, 1.0, 0.05)), mid, 55)
shoot('back', g((0.0, 1.0, -2.2)), mid, 55)
shoot('three_quarter', g((1.5, 1.3, 1.7)), mid, 55)
hand = g((0.27, 0.80, 0.02))
shoot('hand_palm', g((-0.32, 0.80, 0.02)), hand, 80)
shoot('hand_back', g((0.88, 0.80, 0.02)), hand, 80)
shoot('hand_side', g((0.27, 0.80, 0.50)), hand, 80)

# clay: the same mesh without the texture
clay = bpy.data.materials.new('clay')
clay.use_nodes = True
clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.09, 0.087, 0.083, 1)
clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
saved = [(o, list(o.data.materials)) for o in game_meshes]
for o, _ in saved:
    for i in range(len(o.data.materials)):
        o.data.materials[i] = clay
shoot('clay', g((0.0, 1.0, 2.4)), mid, 55)
shoot('clay_hand', g((-0.32, 0.80, 0.02)), hand, 80)
for o, mats in saved:
    for i, m in enumerate(mats):
        o.data.materials[i] = m

# low (left) against high (right): the same view, the high copy moved along the camera's right
show(his, True)
for o in his:
    o.location = (0.0, 0.0, 0.0)
for o in his:
    o.location = (0.0, 0.26, 0.0)  # blender +y = right of a camera on +x looking -x
shoot('compare_hands', (1.6, 0.13, 0.78), (0.27, 0.13, 0.78), 100, (1400, 800))
for o in his:
    o.location = (1.0, 0.0, 0.0)
shoot('compare_full', g((0.5, 1.0, 2.8)), g((0.5, 1.0, 0.0)), 55, (1500, 800))
print('RENDERED', out)
