"""Stage 5: the crowd figures. A very light copy of the athlete (about 500 triangles), posed three
ways (idle, cheerA, cheerB) and baked to static meshes with vertex colours only.

  blender -b --python art/p4-people/05_crowd.py -- out.glb

Vertex colour: rgb = flat colour, a = tint code (1.0 skin, 0.5 shirt, 0.0 none). The game shades the
skin with a per-instance tone and the shirt with the instance colour (see src/render/crowd.js).
Writes art/p4-people/crowd.blend next to the script and the glb to the given path.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bodyspec as BS  # noqa: E402
import humanlib as H  # noqa: E402

BUDGET = 560
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(HERE, 'crowd.glb')
bpy.ops.wm.read_factory_settings(use_empty=True)

MIRROR = {'skin_leg', 'shorts_leg', 'sock', 'shoe', 'sole', 'ear', 'brow', 'eye', 'iris', 'arm', 'sleeve'}
FLAT = {  # (colour, tint code)
    'skin': ('#c08865', 1.0), 'shirt': ('#9a9a96', 0.5), 'trim': ('#9a9a96', 0.5), 'shorts': ('#26292e', 0.0),
    'skin_leg': ('#26292e', 0.0), 'shorts_leg': ('#26292e', 0.0), 'sock': ('#26292e', 0.0),
    'shoe': ('#2b2d30', 0.0), 'sole': ('#d6d6d2', 0.0), 'lip': ('#c08865', 1.0), 'eye': ('#e8e8e4', 0.0),
}


def top4(w):
    items = sorted(w.items(), key=lambda kv: -kv[1])[:4]
    total = sum(v for _, v in items) or 1.0
    return {k: v / total for k, v in items}


def sm(x):
    x = min(max(x, 0.0), 1.0)
    return x * x * (3 - 2 * x)


def weights_for(part, chains, side):
    tag = '_' + side
    out = []
    for q in part.v:
        if part.chain == 'pelvis':
            wt = 0.95 * sm((0.93 - q[1]) / 0.13)
            s = 1.0 if abs(q[0]) < 0.02 else (1.0 if q[0] > 0 else -1.0)
            w = {'hips': 1.0 - wt}
            if abs(q[0]) < 0.02:
                w['thigh_L'], w['thigh_R'] = wt / 2, wt / 2
            else:
                w['thigh_L' if s > 0 else 'thigh_R'] = wt
            out.append(w)
        elif part.chain == 'head':
            out.append({'head': 1.0})
        elif part.chain == 'foot':
            out.append({'foot' + tag: 1.0})
        elif part.chain == 'spine':
            out.append(chains['spine'].weights(q))
        else:
            w = chains[part.chain].weights(q)
            out.append({k + tag: v for k, v in w.items()})
    return out


def figure(sex):
    hair = '#2a1d16' if sex == 'male' else '#4a2f1f'
    flat = dict(FLAT, hair=(hair, 0.0), ponytail=(hair, 0.0))
    bones_pos, parents, tails = BS.skeleton(sex)
    bones = {b: (bones_pos[b], bones_pos[t]) for b, t in tails.items() if b != 'root'}
    bones['root'] = (np.array([0, 0.0, 0]), np.array([0, 0.3, 0]))
    bones.pop('toe_L', None), bones.pop('toe_R', None)
    bone_parents = {b: parents.get(b) for b in bones}
    for b in list(bone_parents):
        if bone_parents[b] in ('toe_L', 'toe_R'):
            bone_parents[b] = None
    rig = H.make_armature(f'crowd_{sex}_rig', bones, bone_parents)
    parts, chains, _ = BS.build(sex, 'crowd')
    parts = [p for p in parts if p.name not in ('shorts_leg', 'nose', 'sole')]
    items, weights = [], []
    for p in parts:
        wl = weights_for(p, chains, 'L')
        for side in (('L', 'R') if p.name in MIRROR else ('C',)):
            if side == 'R':
                items.append(p.mirrored())
                weights.extend(top4({(k[:-2] + '_R') if k.endswith('_L') else k: v for k, v in w.items()}) for w in wl)
            else:
                items.append(p)
                weights.extend(top4(w) for w in wl)
    joined = H.join_parts(items, f'crowd_{sex}')
    obj = H.blender_object(joined, f'crowd_{sex}')
    cols = []
    for part_name, mat in zip(joined.part_of, joined.mat_of):
        key = part_name if part_name in flat else mat
        hexcol, code = flat.get(key, ('#808080', 0.0))
        cols.append((*H.hex_linear(hexcol), code))
    H.set_color_attribute(obj, 'mask', cols)
    H.skin_object(obj, rig, weights)
    # a crowd figure is judged by its silhouette from several metres: collapse the loft rings to the
    # triangle budget before the pose, keeping the vertex groups and colours
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    dec = obj.modifiers.new('Decimate', 'DECIMATE')
    dec.ratio = min(1.0, BUDGET / tris)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_move_to_index(modifier='Decimate', index=0)
    return rig, obj


def raise_arm(rig, side, angle, fold=0.0):
    """Swing the arm about the forward axis (game z = blender -y) by angle degrees, then bend the elbow."""
    sign = 1.0 if side == 'L' else -1.0
    for name, a in (('arm_' + side, angle), ('forearm_' + side, fold)):
        if not a:
            continue
        pb = rig.pose.bones[name]
        head = rig.matrix_world @ pb.head
        rot = Matrix.Rotation(math.radians(a) * sign, 4, Vector((0, -1, 0)))
        pb.matrix = Matrix.Translation(head) @ rot @ Matrix.Translation(-head) @ pb.matrix
        bpy.context.view_layer.update()


POSES = {
    'idle': dict(L=(-14, 0), R=(-14, 0), lean=0),
    'cheerA': dict(L=(158, 0), R=(158, 0), lean=0),
    'cheerB': dict(L=(172, 10), R=(95, 70), lean=0),
}

made = []
for sex in ('male', 'female'):
    rig, obj = figure(sex)
    for pose, spec in POSES.items():
        for pb in rig.pose.bones:
            pb.matrix_basis = Matrix()
        bpy.context.view_layer.update()
        for side in ('L', 'R'):
            raise_arm(rig, side, *spec[side])
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
        me.name = f'crowd_{sex}_{pose}'
        o = bpy.data.objects.new(me.name, me)
        bpy.context.scene.collection.objects.link(o)
        for p in me.polygons:
            p.use_smooth = True
        me.color_attributes.active_color = me.color_attributes['mask']
        me.color_attributes.render_color_index = me.color_attributes.find('mask')
        mat = bpy.data.materials.get('crowd') or bpy.data.materials.new('crowd')
        mat.use_nodes = True
        mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.85
        me.materials.clear()
        me.materials.append(mat)
        made.append(o)
    # the working rig and mesh stay in the blend, hidden from the export
    obj.hide_viewport = obj.hide_render = True

tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in made}
bpy.ops.object.select_all(action='DESELECT')
for o in made:
    o.select_set(True)
bpy.context.view_layer.objects.active = made[0]
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_animations=False, export_skins=False, export_morph=False,
    export_extras=False, export_cameras=False, export_lights=False, use_selection=True, export_vertex_color='ACTIVE',
    export_apply=False,
)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'crowd.blend'))
print('CROWD', OUT, tris, 'bytes', os.path.getsize(OUT))
