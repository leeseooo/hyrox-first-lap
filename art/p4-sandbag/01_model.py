"""Stage 1: build the high-poly bake source and the low-poly game mesh, save sandbag.blend.

  blender -b --python art/p4-sandbag/01_model.py
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import baglib as L  # noqa: E402
import bagmat as M  # noqa: E402

OUT = os.path.join(L.HERE, 'sandbag.blend')

L.clear_scene()
scene = bpy.context.scene
hi_col = bpy.data.collections.new('HIGH')
lo_col = bpy.data.collections.new('LOW')
scene.collection.children.link(hi_col)
scene.collection.children.link(lo_col)


def add(mesh, name, col, level):
    obj = mesh.finish()
    obj.name = f'{name}_{level}'
    obj.data.name = obj.name
    for slot in obj['mats']:
        obj.data.materials.append(M.source(slot) if level == 'high' else M.library(slot))
    col.objects.link(obj)
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if level == 'low':
        # corner colour 'shine' (channel 0) as the game reads it, per face material
        attr = obj.data.color_attributes.new('shine', 'FLOAT_COLOR', 'CORNER')
        flat = []
        for poly in obj.data.polygons:
            s = L.SHINE[obj['mats'][poly.material_index]]
            flat.extend([s, s, s, 1.0] * poly.loop_total)
        attr.data.foreach_set('color', flat)
    return obj, tris


report = {}
for level, col in (('high', hi_col), ('low', lo_col)):
    for name, mesh in (('shell', L.build_shell(level)), ('handles', L.build_handles(level))):
        obj, t = add(mesh, name, col, level)
        report[obj.name] = t
    if level == 'high':
        obj, t = add(L.build_details(), 'details', col, level)
        report[obj.name] = t

print('TRIS', report)
print('LOW_TOTAL', report['shell_low'] + report['handles_low'])
bpy.ops.wm.save_as_mainfile(filepath=OUT)
