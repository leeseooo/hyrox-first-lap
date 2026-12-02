"""Stage 4: review renders of the athlete body. The game glb (textured) next to the high-poly source.

  blender -b art/p4-people/body_male.blend --python art/p4-people/04_render_body.py -- body-male.glb outdir

Writes front, side, back, three_quarter, head, game (the teammate seen from the player's height),
clay, coarse, compare_full and compare_head PNGs.
"""
import os
import sys

import bpy
from mathutils import Vector

glb, out = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(out, exist_ok=True)
sc = bpy.context.scene
his = [o for o in bpy.data.objects if o.get('hi')]
for o in [o for o in bpy.data.objects if o.name.endswith('_low') or o.name.endswith('_coarse') or o.type == 'ARMATURE']:
    bpy.data.objects.remove(o, do_unlink=True)

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=glb)
game = [o for o in bpy.data.objects if o not in before]
for o in list(game):
    if o.name.startswith('Icosphere'):  # the importer's bone shape
        game.remove(o)
        bpy.data.objects.remove(o, do_unlink=True)
meshes = [o for o in game if o.type == 'MESH']
for o in game:
    if o.type == 'ARMATURE':
        o.hide_set(False)
fine = [o for o in meshes if 'coarse' not in o.name.lower() and 'far' not in o.name.lower()
        and not any('far' in (m.name if m else '') for m in o.data.materials)]
far = [o for o in meshes if o not in fine]
for o in fine:
    for m in o.data.materials:
        nt = m.node_tree
        bsdf = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
        for n in list(nt.nodes):
            if n.type == 'TEX_IMAGE' and n.image and n.image.colorspace_settings.name == 'sRGB':
                nt.links.new(n.outputs['Color'], bsdf.inputs['Base Color'])
for o in far:  # colour from COLOR_0 (alpha is the skin mask, ignored here)
    for m in o.data.materials:
        nt = m.node_tree
        bsdf = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]
        for l in list(nt.links):
            if l.to_node == bsdf and l.to_socket.name == 'Base Color':
                nt.links.remove(l)
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Col'
        for a in o.data.color_attributes:
            vc.layer_name = a.name
        nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
print('FINE', [o.name for o in fine], 'FAR', [o.name for o in far])

sc.render.resolution_x, sc.render.resolution_y = 800, 1000
try:
    sc.render.engine = 'BLENDER_EEVEE'
except TypeError:
    sc.render.engine = 'BLENDER_EEVEE_NEXT'
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('W')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.42, 0.45, 0.5, 1)
sc.world = w
for n, loc, e in (('k', (1.8, -2.5, 2.8), 300), ('f', (-1.8, -1.5, 1.2), 120), ('r', (0.0, 2.5, 2.0), 150)):
    d = bpy.data.lights.new(n, 'AREA')
    d.energy, d.size = e, 2.5
    o = bpy.data.objects.new(n, d)
    o.location = loc
    sc.collection.objects.link(o)
    o.rotation_euler = (Vector((0, 0, 1.0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
cd = bpy.data.cameras.new('c')
cam = bpy.data.objects.new('c', cd)
sc.collection.objects.link(cam)
sc.camera = cam


def g(p):
    return (p[0], -p[2], p[1])


def shoot(name, loc, tgt, lens=55, size=(800, 1000)):
    cd.lens = lens
    cam.location = g(loc)
    cam.rotation_euler = (Vector(g(tgt)) - Vector(g(loc))).to_track_quat('-Z', 'Y').to_euler()
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.filepath = os.path.join(out, name + '.png')
    bpy.ops.render.render(write_still=True)


def show(objs, on):
    for o in objs:
        o.hide_render = not on
        o.hide_viewport = not on


mid = (0, 0.92, 0)
show(his, False)
show(far, False)
shoot('front', (0, 0.95, 4.2), mid)
shoot('side', (4.2, 0.95, 0), mid)
shoot('back', (0, 0.95, -4.2), mid)
shoot('three_quarter', (3.0, 1.3, 3.2), mid)
shoot('head', (0.5, 1.68, 1.2), (0, 1.66, 0), 80, (800, 800))
shoot('head_side', (1.2, 1.68, 0.3), (0, 1.66, 0), 80, (800, 800))
shoot('game', (1.2, 1.68, 2.6), (0, 1.0, 0), 50, (1000, 760))
clay = bpy.data.materials.new('clay')
clay.use_nodes = True
clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.09, 0.087, 0.083, 1)
clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
saved = [(o, list(o.data.materials)) for o in fine]
for o, _ in saved:
    for i in range(len(o.data.materials)):
        o.data.materials[i] = clay
shoot('clay', (0, 0.95, 4.2), mid)
shoot('clay_three_quarter', (3.0, 1.3, 3.2), mid)
for o, mats in saved:
    for i, m in enumerate(mats):
        o.data.materials[i] = m
# low (left) against high (right)
show(his, True)
for o in his:
    o.location = (0.0, 0.0, 0.0)
for o in fine + far:
    o.location = (0, 0, 0)
for o in his:
    o.location = (0.55, 0, 0)
for o in fine:
    o.location = (-0.55, 0, 0)
shoot('compare_full', (0, 0.95, 4.2), mid, 55, (1100, 1000))
shoot('compare_head', (0.0, 1.68, 1.5), (0, 1.66, 0), 80, (1400, 800))
show(his, False)
for o in fine:
    o.location = (0.0, 0, 0)
show(fine, False)
show(far, True)
shoot('coarse_front', (0, 0.95, 4.2), mid)
shoot('coarse_three_quarter', (3.0, 1.3, 3.2), mid)
print('RENDERED', out)
