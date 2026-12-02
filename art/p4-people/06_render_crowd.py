"""Review render of the crowd figures: blender -b crowd.blend --python 06_render_crowd.py -- outdir"""
import math
import os
import sys

import bpy
from mathutils import Vector

out = sys.argv[sys.argv.index('--') + 1]
os.makedirs(out, exist_ok=True)
sc = bpy.context.scene
objs = sorted([o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith('crowd_') and not o.hide_render],
              key=lambda o: o.name)
mat = bpy.data.materials.new('vc')
mat.use_nodes = True
nt = mat.node_tree
attr = nt.nodes.new('ShaderNodeAttribute')
attr.attribute_name = 'mask'
bsdf = nt.nodes['Principled BSDF']
nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = 0.85
for i, o in enumerate(objs):
    o.data.materials.clear()
    o.data.materials.append(mat)
    o.location = ((i % 3) * 0.9 - 0.9, 0, 0) if i < 3 else ((i % 3) * 0.9 - 0.9, 0, 0)
    if i >= 3:
        o.location.y = -1.4
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x, sc.render.resolution_y = 1400, 900
sc.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('W')
w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.42, 0.45, 0.5, 1)
sc.world = w
for n, loc, e in (('k', (1.8, -2.5, 2.8), 300), ('f', (-1.8, -1.5, 1.2), 120)):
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
cd.lens = 40
for name, loc in (('front', (0, -6.5, 1.1)), ('three', (4.6, -5.2, 1.6))):
    cam.location = loc
    cam.rotation_euler = (Vector((0, -0.7, 0.95)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(out, name + '.png')
    bpy.ops.render.render(write_still=True)
print('RENDERED')
