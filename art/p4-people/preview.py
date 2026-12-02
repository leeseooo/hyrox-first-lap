"""Quick look at a part list: blender -b --python art/p4-people/preview.py -- sex detail outdir"""
import math, os, sys
import bpy
from mathutils import Vector
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import humanlib as H
import armspec as AS

sex, detail, out = sys.argv[sys.argv.index('--') + 1:][:3]
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.resolution_x, sc.render.resolution_y = 900, 900
try: sc.render.engine = 'BLENDER_EEVEE'
except TypeError: sc.render.engine = 'BLENDER_EEVEE_NEXT'
parts, chains, bones, parents, info = AS.build(sex, detail)
COL = {'skin': '#c08865', 'nail': '#d9a898', 'sleeve': '#3a3d42', 'trim': '#ffed00', 'band': '#ffed00'}
tris = 0
for p in parts + [q.mirrored() for q in parts]:
    o = H.blender_object(p)
    m = H.principled(p.material + p.name, COL[p.material], 0.55)
    o.data.materials.append(m)
    tris += p.triangles()
print('TRIS', tris)
w = bpy.data.worlds.new('W'); w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.5, 0.52, 0.56, 1)
w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.8
sc.world = w
for n, loc, e in (('k', (1.5, -2.5, 2.8), 600), ('f', (-1.5, -1.5, 1.0), 200)):
    d = bpy.data.lights.new(n, 'AREA'); d.energy = e; d.size = 2
    o = bpy.data.objects.new(n, d); o.location = loc; sc.collection.objects.link(o)
    o.rotation_euler = (Vector((0, 0, 1.2)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam
def shoot(name, loc, tgt, lens=50):
    cd.lens = lens; cam.location = loc
    cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = os.path.join(out, name); bpy.ops.render.render(write_still=True)
S = info['S']
# game (x,y,z) -> blender (x,-z,y)
def g(p): return (p[0], -p[2], p[1])
mid = g((0.28, 1.12, 0.05))
shoot('front.png', g((0.28, 1.1, 1.6)), mid, 55)
shoot('side.png', g((1.3, 1.1, 0.05)), mid, 55)
shoot('back.png', g((0.28, 1.1, -1.3)), mid, 55)
W = info['W']; hand = g(tuple(W + info['A'] * 0.09))
shoot('hand_palm.png', g(tuple(W + info['A'] * 0.09 + info['P'] * 0.5)), hand, 85)
shoot('hand_back.png', g(tuple(W + info['A'] * 0.09 - info['P'] * 0.5)), hand, 85)
shoot('hand_top.png', g(tuple(W + info['A'] * 0.09 + info['C'] * 0.5)), hand, 85)
