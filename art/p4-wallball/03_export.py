"""Stage 3: game GLB (one node 'ball' at the ball centre, one atlas, COLOR_0 shine, no anchors).

  blender -b art/p4-wallball/ball.blend --python art/p4-wallball/03_export.py -- [out.glb]

Output: ball_game.glb (the file copied to public/models/props/wallball.glb after the tests pass).
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import balllib as L  # noqa: E402

objs = bpy.data.objects
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else os.path.join(L.HERE, 'ball_game.glb')

for o in list(objs):
    if o.name.endswith('_high'):
        bpy.data.objects.remove(o, do_unlink=True)

ball = objs['ball_low']
ball.name = 'ball'
ball.data.name = 'ball'
ball.data.color_attributes.active_color = ball.data.color_attributes['shine']
ball.data.color_attributes.render_color_index = ball.data.color_attributes.find('shine')
ball.data.polygons.foreach_set('use_smooth', [True] * len(ball.data.polygons))

atlas = bpy.data.images.load(os.path.join(L.HERE, 'tex', 'ball_basecolor.png'))
atlas.name = 'ball_atlas'
atlas.pack()
mat = bpy.data.materials.new('ball_atlas')
mat.use_nodes = True
tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
tex.image = atlas
bsdf = mat.node_tree.nodes['Principled BSDF']
mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
bsdf.inputs['Metallic'].default_value = 0.0
bsdf.inputs['Roughness'].default_value = 0.5
mat.use_backface_culling = False

ball.data.materials.clear()
ball.data.materials.append(mat)
ball.data.polygons.foreach_set('material_index', [0] * len(ball.data.polygons))
bpy.ops.object.select_all(action='DESELECT')
ball.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_animations=False, export_skins=False, export_morph=False,
    export_extras=False, export_cameras=False, export_lights=False, use_selection=True,
    export_vertex_color='ACTIVE', export_image_format='JPEG', export_jpeg_quality=86,
)
tris = sum(len(p.vertices) - 2 for p in ball.data.polygons)
print('GAME', OUT, 'tris', tris, 'bytes', os.path.getsize(OUT))
