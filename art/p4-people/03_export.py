"""Stage 3: the game GLB (skinned low mesh, 16 bones, one material with the baked atlas).

  blender -b art/p4-people/arms_male.blend --python art/p4-people/03_export.py -- out.glb
"""
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
objs = bpy.data.objects
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
low = [o for o in objs if o.name.endswith('_low')][0]
sex = low.name.split('_')[1]
OUT = args[0] if args else os.path.join(HERE, f'arms_{sex}.glb')
rig = [o for o in objs if o.type == 'ARMATURE'][0]

for o in list(objs):
    if o.get('hi'):
        bpy.data.objects.remove(o, do_unlink=True)

low.data.color_attributes.active_color = low.data.color_attributes['mask']
low.data.color_attributes.render_color_index = low.data.color_attributes.find('mask')
for p in low.data.polygons:
    p.use_smooth = True

base = bpy.data.images.load(os.path.join(HERE, 'tex', f'arms_{sex}_basecolor.png'))
base.name = f'arms_{sex}_basecolor'
base.pack()
nrm = bpy.data.images.load(os.path.join(HERE, 'tex', f'arms_{sex}_normal.png'))
nrm.name = f'arms_{sex}_normal'
nrm.colorspace_settings.name = 'Non-Color'
nrm.pack()
mat = bpy.data.materials.new('arms')
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes['Principled BSDF']
tb = nt.nodes.new('ShaderNodeTexImage')
tb.image = base
tn = nt.nodes.new('ShaderNodeTexImage')
tn.image = nrm
nm = nt.nodes.new('ShaderNodeNormalMap')
nm.inputs['Strength'].default_value = 1.0
nt.links.new(tb.outputs['Color'], bsdf.inputs['Base Color'])
nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
bsdf.inputs['Metallic'].default_value = 0.0
bsdf.inputs['Roughness'].default_value = 0.6
mat.use_backface_culling = False
low.data.materials.clear()
low.data.materials.append(mat)

bpy.ops.object.select_all(action='DESELECT')
low.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_animations=False, export_skins=True,
    export_morph=False, export_extras=False, export_cameras=False, export_lights=False,
    use_selection=True, export_vertex_color='ACTIVE', export_image_format='JPEG',
    export_image_quality=82, export_apply=False,
)
tris = sum(len(p.vertices) - 2 for p in low.data.polygons)
print('GAME', OUT, 'tris', tris, 'bytes', os.path.getsize(OUT))
