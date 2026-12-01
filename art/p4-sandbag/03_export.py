"""Stage 3: game GLB (one node 'sandbag', one atlas, COLOR_0 shine) plus the split-material GLB.

  blender -b art/p4-sandbag/sandbag.blend --python art/p4-sandbag/03_export.py -- [out.glb]

Outputs: sandbag_game.glb (copied to public/models/props/sandbag.glb after the tests pass) and
sandbag_split_materials.glb (same low mesh with one library material per surface, no atlas).
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import baglib as L  # noqa: E402

PARTS = ('shell', 'handles')
objs = bpy.data.objects
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else os.path.join(L.HERE, 'sandbag_game.glb')

for o in list(objs):
    if o.name.endswith('_high'):
        bpy.data.objects.remove(o, do_unlink=True)

lows = [objs[f'{n}_low'] for n in PARTS]
bpy.ops.object.select_all(action='DESELECT')
for o in lows:
    o.select_set(True)
bpy.context.view_layer.objects.active = lows[0]
bpy.ops.object.join()
bag = bpy.context.view_layer.objects.active
bag.name = 'sandbag'
bag.data.name = 'sandbag'
bag.location = (0, 0, 0)
bag.data.color_attributes.active_color = bag.data.color_attributes['shine']
bag.data.color_attributes.render_color_index = bag.data.color_attributes.find('shine')
bag.data.polygons.foreach_set('use_smooth', [True] * len(bag.data.polygons))

atlas = bpy.data.images.load(os.path.join(L.HERE, 'tex', 'sandbag_basecolor.png'))
atlas.name = 'sandbag_atlas'
atlas.pack()
mat = bpy.data.materials.new('sandbag_atlas')
mat.use_nodes = True
tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
tex.image = atlas
bsdf = mat.node_tree.nodes['Principled BSDF']
mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Metallic'].default_value = 0.0
bsdf.inputs['Roughness'].default_value = 0.5
mat.use_backface_culling = False

GLTF = dict(
    export_format='GLB', export_animations=False, export_skins=False, export_morph=False,
    export_extras=False, export_cameras=False, export_lights=False, use_selection=True,
    export_vertex_color='ACTIVE',
)
slot_mats = list(bag.data.materials)
slot_idx = [p.material_index for p in bag.data.polygons]

bag.data.materials.clear()
bag.data.materials.append(mat)
bag.data.polygons.foreach_set('material_index', [0] * len(bag.data.polygons))
bpy.ops.object.select_all(action='DESELECT')
bag.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_image_format='JPEG', export_jpeg_quality=86, **GLTF)
tris = sum(len(p.vertices) - 2 for p in bag.data.polygons)
print('GAME', OUT, 'tris', tris, 'bytes', os.path.getsize(OUT))

bag.data.materials.clear()
for m in slot_mats:
    bag.data.materials.append(m)
bag.data.polygons.foreach_set('material_index', slot_idx)
bag.data.update()
split = os.path.join(L.HERE, 'sandbag_split_materials.glb')
bpy.ops.export_scene.gltf(filepath=split, export_vertex_color='NONE', **{k: v for k, v in GLTF.items() if k != 'export_vertex_color'}, export_image_format='AUTO')
print('SPLIT', split, os.path.getsize(split), [m.name for m in slot_mats])
