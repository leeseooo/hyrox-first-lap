"""Quick look at the body source: blender -b body_male.blend --python preview_body.py -- outdir [lod]
lod = hi (default, the high-poly parts with their materials) or coarse."""
import math, os, sys
import bpy
from mathutils import Vector

out = sys.argv[sys.argv.index('--') + 1]
lod = sys.argv[sys.argv.index('--') + 2] if len(sys.argv) > sys.argv.index('--') + 2 else 'hi'
os.makedirs(out, exist_ok=True)
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y = 800, 1000
try: sc.render.engine = 'BLENDER_EEVEE'
except TypeError: sc.render.engine = 'BLENDER_EEVEE_NEXT'
sc.view_settings.view_transform = 'Standard'
for o in bpy.data.objects:
    if o.type == 'MESH':
        show = o.get('hi') if lod == 'hi' else o.name.endswith('_' + lod)
        o.hide_render = not show
        o.hide_viewport = not show
        if lod != 'hi' and show:  # the vertex colour carries the shade
            m = o.data.materials[0]
            nt = m.node_tree
            attr = nt.nodes.new('ShaderNodeVertexColor'); attr.layer_name = 'mask'
            nt.links.new(attr.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
w = bpy.data.worlds.new('W'); w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.42, 0.45, 0.5, 1)
sc.world = w
for n, loc, e in (('k', (1.8, -2.5, 2.8), 300), ('f', (-1.8, -1.5, 1.2), 120), ('r', (0.0, 2.5, 2.0), 150)):
    d = bpy.data.lights.new(n, 'AREA'); d.energy, d.size = e, 2.5
    o = bpy.data.objects.new(n, d); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector((0, 0, 1.0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
def g(p): return (p[0], -p[2], p[1])
def shoot(name, loc, tgt, lens=50, size=(800, 1000)):
    cd.lens = lens; cam.location = g(loc)
    cam.rotation_euler = (Vector(g(tgt)) - Vector(g(loc))).to_track_quat('-Z', 'Y').to_euler()
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.filepath = os.path.join(out, name + '.png'); bpy.ops.render.render(write_still=True)
mid = (0, 0.92, 0)
shoot('front', (0, 0.95, 4.2), mid, 55)
shoot('side', (4.2, 0.95, 0), mid, 55)
shoot('back', (0, 0.95, -4.2), mid, 55)
shoot('three_quarter', (3.0, 1.3, 3.2), mid, 55)
shoot('head', (0.5, 1.68, 1.2), (0, 1.66, 0), 80, (800, 800))
shoot('feet', (1.0, 0.3, 1.2), (0.1, 0.12, 0.05), 60, (800, 700))
