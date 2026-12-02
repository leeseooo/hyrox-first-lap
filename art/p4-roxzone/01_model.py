"""Stage 1: build the high-poly bake source and the low-poly game kit, save roxzone.blend.

  blender -b --python art/p4-roxzone/01_model.py
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import roxlib as L  # noqa: E402
import roxmat as M  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'roxzone.blend')

L.clear_scene()
scene = bpy.context.scene
hi_col = bpy.data.collections.new('HIGH')
lo_col = bpy.data.collections.new('LOW')
scene.collection.children.link(hi_col)
scene.collection.children.link(lo_col)

report = {}
for level, col in (('high', hi_col), ('low', lo_col)):
    parts = L.build(level)
    for name, mesh in parts.items():
        if level == 'high' and name in L.FACE_PARTS:
            mesh.bm.free()
            continue
        offset = L.BAKE_OFFSET.get(name, (0, 0, 0))
        obj = mesh.finish(offset=offset)
        obj.name = f'{name}_{level}'
        obj.data.name = obj.name
        for slot in obj['mats']:
            obj.data.materials.append(M.source(slot) if level == 'high' else M.library(slot))
        col.objects.link(obj)
        report[obj.name] = sum(len(p.vertices) - 2 for p in obj.data.polygons)

print('TRIS', report)
print('LOWTOTAL', sum(v for k, v in report.items() if k.endswith('_low')))
print('HIGHTOTAL', sum(v for k, v in report.items() if k.endswith('_high')))
bpy.ops.wm.save_as_mainfile(filepath=OUT)
