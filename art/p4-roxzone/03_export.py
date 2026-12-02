"""Stage 3: game GLB. One atlas material (base colour, normal, roughness and metal) for the five baked
parts, one plain material for the three flat face parts the renderer textures itself.

  blender -b art/p4-roxzone/roxzone.blend --python art/p4-roxzone/03_export.py -- [out.glb]

Material names are rox_kit and rox_face (the hall kit uses hall_kit and hall_face).
"""
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import roxlib as L  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..'))
objs = bpy.data.objects
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else os.path.join(REPO, 'public', 'models', 'roxzone', 'roxzone_kit.glb')
os.makedirs(os.path.dirname(OUT), exist_ok=True)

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
    o.data.polygons.foreach_set('use_smooth', [n in L.ATLAS_PARTS] * len(o.data.polygons))
    if 'mats' in o.keys():
        del o['mats']

# a face part is one quad that must look toward game +z (Blender -y); recalculated normals of a lone
# quad can point either way, so the winding is fixed here and the quad gets 0..1 UVs the renderer remaps
for n in L.FACE_PARTS:
    o = objs[n]
    m = o.data
    if m.polygons[0].normal.y > 0:
        import bmesh
        bm = bmesh.new()
        bm.from_mesh(m)
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(m)
        bm.free()
    m.update()
    assert m.polygons[0].normal.y < 0, n
    for layer in list(m.uv_layers):
        m.uv_layers.remove(layer)
    uvl = m.uv_layers.new(name='face')
    xs = [v.co.x for v in m.vertices]
    zs = [v.co.z for v in m.vertices]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    for li, loop in enumerate(m.loops):
        v = m.vertices[loop.vertex_index].co
        uvl.data[li].uv = ((v.x - x0) / (x1 - x0), (v.z - z0) / (z1 - z0))

tex = os.path.join(HERE, 'tex')


def load(name, path, data=False):
    img = bpy.data.images.load(path)
    img.name = name
    if data:
        img.colorspace_settings.name = 'Non-Color'
    img.pack()
    return img


col = load('rox_kit_basecolor', os.path.join(tex, 'rox_kit_basecolor.png'))
nor = load('rox_kit_normal', os.path.join(tex, 'rox_kit_normal.png'), True)
orm = load('rox_kit_orm', os.path.join(tex, 'rox_kit_orm.png'), True)

mat = bpy.data.materials.new('rox_kit')
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes['Principled BSDF']
t1 = nt.nodes.new('ShaderNodeTexImage')
t1.image = col
t2 = nt.nodes.new('ShaderNodeTexImage')
t2.image = nor
t3 = nt.nodes.new('ShaderNodeTexImage')
t3.image = orm
nm = nt.nodes.new('ShaderNodeNormalMap')
sep = nt.nodes.new('ShaderNodeSeparateColor')
nt.links.new(t1.outputs['Color'], bsdf.inputs['Base Color'])
nt.links.new(t2.outputs['Color'], nm.inputs['Color'])
nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
nt.links.new(t3.outputs['Color'], sep.inputs['Color'])
nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])

flat = bpy.data.materials.new('rox_face')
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
