"""Stage 1: build the high-poly bake source and the low-poly game mesh, save rower.blend.

  blender -b --python art/p4-rower/01_model.py
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rowerlib as L  # noqa: E402
import rowermat as M  # noqa: E402

OUT = os.path.join(L.HERE, 'rower.blend')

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
        obj = mesh.finish(offset=L.BAKE_OFFSET[name])
        obj.name = f'{name}_{level}'
        obj.data.name = obj.name
        for slot in obj['mats']:
            obj.data.materials.append(M.source(slot) if level == 'high' else M.library(slot))
        col.objects.link(obj)
        tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        report[obj.name] = tris
        # Corner colour 'shine' (channel 0) as the game reads it: per face material.
        attr = obj.data.color_attributes.new('shine', 'FLOAT_COLOR', 'CORNER')
        vals = []
        for poly in obj.data.polygons:
            s = L.SHINE[obj['mats'][poly.material_index]]
            vals.extend([(s, s, s, 1.0)] * poly.loop_total)
        flat = [c for v in vals for c in v]
        attr.data.foreach_set('color', flat)

for name, p in L.anchors().items():
    e = bpy.data.objects.new(name, None)
    e.location = L.to_blender(p)
    e.empty_display_type = 'PLAIN_AXES'
    e.empty_display_size = 0.04
    lo_col.objects.link(e)

print('TRIS', report)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
