"""Stage 3: game GLB (one atlas, COLOR_0 shine, contract node names) plus the split-material GLB.

  blender -b art/p4-skierg/skierg.blend --python art/p4-skierg/03_export.py -- [out.glb]

Outputs: skierg_game.glb (the file copied to public/models/props/skierg.glb after the tests pass)
and skierg_split_materials.glb (same low mesh, one library material per surface, for engines
that honour glTF material values; the three.js renderer ignores them).
"""
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skilib as L  # noqa: E402
import skimat as M  # noqa: E402

PARTS = ('frame', 'handle', 'cord')
objs = bpy.data.objects
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else os.path.join(L.HERE, 'skierg_game.glb')

# the high collection is bake source only
for o in list(objs):
    if o.name.endswith('_high'):
        bpy.data.objects.remove(o, do_unlink=True)

# undo the bake offsets so every part sits at the sled origin
for name in PARTS:
    o = objs[f'{name}_low']
    ox, oy, oz = L.BAKE_OFFSET[name]
    shift = np.array(L.to_blender((-ox, -oy, -oz)), dtype=np.float32)
    co = np.empty(len(o.data.vertices) * 3, dtype=np.float32)
    o.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3) + shift
    o.data.vertices.foreach_set('co', co.ravel())
    o.data.update()

low_names = {n: objs[f'{n}_low'] for n in PARTS}
for n, o in low_names.items():
    o.name = n
    o.data.name = n
    o.data.color_attributes.active_color = o.data.color_attributes['shine']
    o.data.color_attributes.render_color_index = o.data.color_attributes.find('shine')
    o.data.polygons.foreach_set('use_smooth', [True] * len(o.data.polygons))

atlas = bpy.data.images.load(os.path.join(L.HERE, 'tex', 'skierg_basecolor.png'))
atlas.name = 'skierg_atlas'
atlas.pack()
mat = bpy.data.materials.new('skierg_atlas')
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

slot_mats = {n: [m for m in o.data.materials] for n, o in low_names.items()}
slot_idx = {n: [p.material_index for p in o.data.polygons] for n, o in low_names.items()}

# ---- game glb: one material, one atlas
for n, o in low_names.items():
    o.data.materials.clear()
    o.data.materials.append(mat)
    o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons))
bpy.ops.object.select_all(action='DESELECT')
for o in list(low_names.values()) + [e for e in objs if e.type == 'EMPTY']:
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_image_format='JPEG', export_jpeg_quality=72, **GLTF)
import glbpack
glbpack.pack_colors(OUT)
tris = sum(len(p.vertices) - 2 for o in low_names.values() for p in o.data.polygons)
print('GAME', OUT, 'tris', tris, 'bytes', os.path.getsize(OUT))

# ---- split-material glb (reference deliverable): library materials back on, no atlas
for n, o in low_names.items():
    o.data.materials.clear()
    for m in slot_mats[n]:
        o.data.materials.append(m)
    o.data.polygons.foreach_set('material_index', slot_idx[n])
    o.data.update()
split = os.path.join(L.HERE, 'skierg_split_materials.glb')
bpy.ops.export_scene.gltf(filepath=split, export_vertex_color='NONE', **{k: v for k, v in GLTF.items() if k != 'export_vertex_color'}, export_image_format='AUTO')
print('SPLIT', split, os.path.getsize(split), [m.name for m in {m for n in slot_mats.values() for m in n}])
