"""Stage 3: game GLB. One atlas material (base colour and normal map) for the six baked parts, one
plain material for the four flat face parts the renderer textures itself.

  blender -b art/p4-crowd/boards.blend --python art/p4-crowd/03_export.py -- [out.glb]
"""
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import boardslib as L  # noqa: E402

objs = bpy.data.objects
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else os.path.join(L.HERE, 'boards_kit.glb')

for o in list(objs):
    if o.name.endswith('_high'):
        bpy.data.objects.remove(o, do_unlink=True)

names = L.ATLAS_PARTS + L.FACE_PARTS
for n in names:
    o = objs[f'{n}_low']
    ox, oy, oz = L.BAKE_OFFSET.get(n, (0, 0, 0))
    shift = np.array(L.to_blender((-ox, -oy, -oz)), dtype=np.float32)
    co = np.empty(len(o.data.vertices) * 3, dtype=np.float32)
    o.data.vertices.foreach_get('co', co)
    o.data.vertices.foreach_set('co', (co.reshape(-1, 3) + shift).ravel())
    o.data.update()
    o.name = n
    o.data.name = n
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))
    if 'mats' in o.keys():
        del o['mats']

# flat faces get a single quad normal pointing +z, smooth shading off
for n in L.FACE_PARTS:
    objs[n].data.polygons.foreach_set('use_smooth', [False] * len(objs[n].data.polygons))

col = bpy.data.images.load(os.path.join(L.HERE, 'tex', 'boards_kit_basecolor.png'))
col.name = 'boards_kit_basecolor'
col.pack()
nor = bpy.data.images.load(os.path.join(L.HERE, 'tex', 'boards_kit_normal.png'))
nor.name = 'boards_kit_normal'
nor.colorspace_settings.name = 'Non-Color'
nor.pack()

mat = bpy.data.materials.new('boards_kit')
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes['Principled BSDF']
t1 = nt.nodes.new('ShaderNodeTexImage')
t1.image = col
t2 = nt.nodes.new('ShaderNodeTexImage')
t2.image = nor
nm = nt.nodes.new('ShaderNodeNormalMap')
nt.links.new(t1.outputs['Color'], bsdf.inputs['Base Color'])
nt.links.new(t2.outputs['Color'], nm.inputs['Color'])
nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
bsdf.inputs['Metallic'].default_value = 0.0
bsdf.inputs['Roughness'].default_value = 0.5

flat = bpy.data.materials.new('boards_face')
flat.use_nodes = True
flat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (1, 1, 1, 1)
flat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.6

for n in names:
    o = objs[n]
    o.data.materials.clear()
    o.data.materials.append(mat if n in L.ATLAS_PARTS else flat)
    o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons))
    for layer in list(o.data.color_attributes):
        o.data.color_attributes.remove(layer)

bpy.ops.object.select_all(action='DESELECT')
for n in names:
    objs[n].select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_animations=False, export_skins=False, export_morph=False,
    export_extras=False, export_cameras=False, export_lights=False, use_selection=True,
    export_vertex_color='NONE', export_image_format='JPEG', export_image_quality=82,
)
tris = {n: sum(len(p.vertices) - 2 for p in objs[n].data.polygons) for n in names}
print('GAME', OUT, 'tris', sum(tris.values()), tris, 'bytes', os.path.getsize(OUT))
