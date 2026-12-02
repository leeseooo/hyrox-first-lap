"""Stage 4: review renders from the exported game GLB (and the high-poly source).

  blender -b --python art/p3-sled/04_render.py -- OUTDIR [glb]

Writes turntable_00..315.png (8 directions), clay_*.png, game_cam.png, scale_dummy.png,
compare_low_high.png (low left, high right) into OUTDIR.
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sledlib as L  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
OUTDIR = args[0]
GLB = args[1] if len(args) > 1 else os.path.join(HERE, 'sled_game.glb')
os.makedirs(OUTDIR, exist_ok=True)
RES = 720

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.resolution_x = scene.render.resolution_y = RES
scene.render.film_transparent = False
try:
    scene.render.engine = 'BLENDER_EEVEE'
except TypeError:
    scene.render.engine = 'BLENDER_EEVEE_NEXT'

# ---- low (the GLB as the game gets it, game axes: blender y = -game z)
bpy.ops.import_scene.gltf(filepath=GLB)
low_objs = [o for o in bpy.context.scene.objects]
for o in low_objs:
    o['lvl'] = 'low'
# the game reads COLOR_0.r as shine: show it as metal/rough like the game does
for o in low_objs:
    if o.type == 'MESH':
        for m in o.data.materials:
            nt = m.node_tree
            bsdf = nt.nodes.get('Principled BSDF')
            # the glTF importer multiplies COLOR_0 into the base colour; the game only reads it as
            # shine, so feed the atlas straight in
            img_node = next(n for n in nt.nodes if n.bl_idname == 'ShaderNodeTexImage')
            nt.links.new(img_node.outputs['Color'], bsdf.inputs['Base Color'])
            attr = nt.nodes.new('ShaderNodeVertexColor')
            attr.layer_name = o.data.color_attributes[0].name if o.data.color_attributes else ''
            sep = nt.nodes.new('ShaderNodeSeparateColor')
            nt.links.new(attr.outputs['Color'], sep.inputs['Color'])
            rough = nt.nodes.new('ShaderNodeMapRange')
            rough.inputs['To Min'].default_value = 0.9
            rough.inputs['To Max'].default_value = 0.3
            nt.links.new(sep.outputs['Red'], rough.inputs['Value'])
            nt.links.new(rough.outputs['Result'], bsdf.inputs['Roughness'])
            met = nt.nodes.new('ShaderNodeMath')
            met.operation = 'MULTIPLY'
            met.inputs[1].default_value = 0.6
            nt.links.new(sep.outputs['Red'], met.inputs[0])
            nt.links.new(met.outputs['Value'], bsdf.inputs['Metallic'])

# ---- plates as the game stacks them: node 'plate' copied at the 'plates' anchor, 3 high
plate = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith('plate'))
for k in range(3):
    c = plate if k == 0 else plate.copy()
    if k:
        scene.collection.objects.link(c)
    c.location = Vector((0, 0, L.PLATE_Y + k * 0.062))
    c.rotation_euler = (0, 0, k * 0.7)

# ---- rope the way the game lays it: 12 unit tubes from rope_eye toward the hands, sagging
rope_lo = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name.startswith('rope'))
ROPE_PTS = []
EYE = (0.0, 0.09, 0.586)
HAND = (0.12, 0.62, 1.55)
for k in range(13):
    q = k / 12
    p = [EYE[i] + (HAND[i] - EYE[i]) * q for i in range(3)]
    p[1] -= math.sin(q * math.pi) * 0.12
    ROPE_PTS.append(p)


def lay_rope(src, tag):
    out = []
    for k in range(12):
        a, b = Vector(L.to_blender(ROPE_PTS[k])), Vector(L.to_blender(ROPE_PTS[k + 1]))
        c = src.copy()
        scene.collection.objects.link(c)
        d = b - a
        c.rotation_mode = 'QUATERNION'
        c.rotation_quaternion = d.to_track_quat('Z', 'Y')
        c.scale = (1, 1, d.length)
        c.location = a
        c.name = f'rope{k}_{tag}'
        out.append(c)
    return out


rope_segments_lo = lay_rope(rope_lo, 'low')
rope_lo.hide_render = True
rope_lo.name = 'ropesrc_low'

# ---- high source, shifted back to the origin and placed beside the low in the compare shot
hi = []
with bpy.data.libraries.load(os.path.join(HERE, 'sled.blend'), link=False) as (src, dst):
    dst.objects = [n for n in src.objects if n.endswith('_high')]
for o in dst.objects:
    ox, oy, oz = L.BAKE_OFFSET[o.name.split('_')[0]]
    o.data.transform(Matrix.Translation(Vector(L.to_blender((-ox, -oy, -oz)))))
    o.location = (0, 0, 0)
    scene.collection.objects.link(o)
    for p in o.data.polygons:
        p.use_smooth = True
    hi.append(o)
    o.hide_render = True
    if o.name.startswith('rope'):
        rope_hi_src = o
    if o.name.startswith('plate'):
        o.location.z += L.PLATE_Y
        for k in (1, 2):
            c = o.copy()
            scene.collection.objects.link(c)
            c.location.z += k * 0.062
            c.rotation_euler = (0, 0, k * 0.7)
            c.name = f'plate{k}_high'
            hi.append(c)
            c.hide_render = True

rope_segments_hi = lay_rope(rope_hi_src, 'high')
for c in rope_segments_hi:
    c.hide_render = True
rope_hi_src.name = 'ropesrc_high'

# ---- stage
def make_world(strength=1.0, col=(0.62, 0.66, 0.72)):
    w = bpy.data.worlds.new('W')
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (*col, 1)
    bg.inputs['Strength'].default_value = strength
    scene.world = w


make_world(0.55)
floor_mat = bpy.data.materials.new('floor')
floor_mat.use_nodes = True
floor_mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.2, 0.21, 0.23, 1)
floor_mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.9
bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, -0.001))
floor = bpy.context.object
floor.data.materials.append(floor_mat)

def light(name, kind, loc, energy, rot=None, size=None):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy
    if size:
        d.size = size
    o = bpy.data.objects.new(name, d)
    o.location = loc
    scene.collection.objects.link(o)
    if rot:
        o.rotation_euler = rot
    return o

light('key', 'AREA', (-2.5, -3.0, 3.5), 190, size=3.0).rotation_euler = (math.radians(55), 0, math.radians(-40))
light('fill', 'AREA', (3.0, 2.0, 2.0), 70, size=3.0).rotation_euler = (math.radians(60), 0, math.radians(130))
light('rim', 'AREA', (0.5, 3.5, 2.5), 110, size=2.0).rotation_euler = (math.radians(-55), 0, math.radians(180))

cam_d = bpy.data.cameras.new('cam')
cam = bpy.data.objects.new('cam', cam_d)
scene.collection.objects.link(cam)
scene.camera = cam


def aim(loc, target, lens=50):
    cam_d.lens = lens
    cam.location = loc
    d = Vector(target) - Vector(loc)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()


def show(level):
    for o in scene.objects:
        if o.type == 'MESH' and o != floor and not o.name.startswith('dummy'):
            o.hide_render = o.name.startswith('ropesrc') or (o.name.endswith('_high') != (level == 'high'))


def shoot(name):
    scene.render.filepath = os.path.join(OUTDIR, name)
    bpy.ops.render.render(write_still=True)


CENTER = (0.0, -0.0, 0.62)  # blender coords: x, -z, y -> sled centre at game (0, 0.62 high, 0)
CENTER = (0.0, 0.0, 0.62)
R = 3.2
# turntable: angle 0 = looking from the player side (+z game = -y blender)
show('low')
for k in range(8):
    a = math.radians(k * 45)
    aim((CENTER[0] + R * math.sin(a), CENTER[1] - R * math.cos(a), 1.35 + 0.0), CENTER, lens=52)
    shoot(f'turntable_{k * 45:03d}.png')

# clay: no textures, one grey material, same angles for four views
clay = bpy.data.materials.new('clay')
clay.use_nodes = True
clay.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.62, 0.6, 0.57, 1)
clay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.8
saved = {}
for o in scene.objects:
    if o.type == 'MESH' and o != floor:
        saved.setdefault(o.data, list(o.data.materials))
for me in saved:
    # swap slot by slot: clearing the slots would reset every polygon's material index to 0
    for i in range(len(me.materials)):
        me.materials[i] = clay
for k, name in ((0, 'front'), (1, '34'), (2, 'side'), (4, 'back')):
    a = math.radians(k * 45)
    aim((CENTER[0] + R * math.sin(a), CENTER[1] - R * math.cos(a), 1.35), CENTER, lens=52)
    shoot(f'clay_{name}.png')
for me, mats in saved.items():
    for i, m in enumerate(mats):
        me.materials[i] = m

# game camera: first person behind the posts, as the runner sees it
aim((0.0, 1.55, 1.58), (0.0, -0.1, 0.15), lens=24)
shoot('game_cam.png')
# the game's far view: a few metres back at head height
aim((0.0, 3.4, 1.7), (0.0, 0.0, 0.5), lens=30)
shoot('game_far.png')

# scale: 1.80 m stand-in athlete behind the sled
bpy.ops.mesh.primitive_cylinder_add(radius=0.2, depth=1.1, location=(0, 1.1, 1.0))
torso = bpy.context.object
torso.name = 'dummy_torso'
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.11, location=(0, 1.1, 1.67))
head = bpy.context.object
head.name = 'dummy_head'
bpy.ops.mesh.primitive_cylinder_add(radius=0.08, depth=0.8, location=(0.1, 1.1, 0.4))
leg = bpy.context.object
leg.name = 'dummy_leg'
bpy.ops.mesh.primitive_cylinder_add(radius=0.04, depth=0.62, location=(0.25, 0.9, 1.12), rotation=(math.radians(-90 + 25), 0, 0))
arm = bpy.context.object
arm.name = 'dummy_arm'
dm = bpy.data.materials.new('dummy')
dm.use_nodes = True
dm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.1, 0.25, 0.5, 1)
for o in (torso, head, leg, arm):
    o.data.materials.append(dm)
aim((3.8, 2.0, 1.2), (0.0, 0.4, 0.85), lens=45)
shoot('scale_dummy.png')
for o in (torso, head, leg, arm):
    bpy.data.objects.remove(o, do_unlink=True)

# compare low / high on one image: render both and stitch in numpy
import numpy as np  # noqa: E402

def grab(level, path):
    # Cycles for the comparison: the edge-wear AO nodes of the high source only mean the same there
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 48
    scene.cycles.use_denoising = False
    show(level)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(RES, RES, 4)
    bpy.data.images.remove(img)
    return px

aim((CENTER[0] + 2.4 * math.sin(math.radians(35)), CENTER[1] - 2.4 * math.cos(math.radians(35)), 1.0), (0, 0, 0.5), lens=50)
a = grab('low', os.path.join(OUTDIR, '_lo.png'))
b = grab('high', os.path.join(OUTDIR, '_hi.png'))
both = np.concatenate([a, b], axis=1)
img = bpy.data.images.new('cmp', RES * 2, RES, alpha=True)
img.pixels = both.ravel()
img.filepath_raw = os.path.join(OUTDIR, 'compare_low_high.png')
img.file_format = 'PNG'
img.save()
os.remove(os.path.join(OUTDIR, '_lo.png'))
os.remove(os.path.join(OUTDIR, '_hi.png'))
print('RENDERED', OUTDIR)
