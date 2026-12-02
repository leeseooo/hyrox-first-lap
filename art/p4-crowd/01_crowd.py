"""Stage 1 (crowd): the spectator figures of the stands, as rest-pose meshes the game animates in a vertex shader.

  blender -b --python art/p4-crowd/01_crowd.py -- [out.glb]

Per sex there is a source mesh (dense, bake/compare only), a near mesh (<= 480 triangles) and a far mesh
(<= 150). The game cannot skin instances, so the figure carries what its shader needs instead of bones:

  COLOR_0   rgb = flat colour, a = paint code  (1.0 skin, 0.8 shirt, 0.6 pants, 0.4 hair, 0.0 fixed colour)
  TEXCOORD_0 (aL, fL)   left  arm weight (upper arm) and forearm+hand weight
  TEXCOORD_1 (aR, fR)   right arm, same
  TEXCOORD_2 (armT, legT) position along the arm (0 shoulder, 1 wrist, >1 hand; -1 not an arm) and
                        along the leg (0 hip, 1 ankle; -1 not a leg); sleeve and trouser length are cut there
  extras.pivots         [shoulder xyz, elbow xyz] of the LEFT side in game space (the right mirrors in x)

Writes art/p4-crowd/crowd.blend (source + game meshes) and the glb (default public/models/crowd/crowd.glb).
The people's parametric body spec lives in art/p4-people (bodyspec.py, humanlib.py)."""
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
PEOPLE = os.path.join(os.path.dirname(HERE), 'p4-people')
sys.path.insert(0, PEOPLE)
import bodyspec as BS  # noqa: E402
import humanlib as H  # noqa: E402

REPO = os.path.dirname(os.path.dirname(HERE))
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.join(REPO, 'public/models/crowd/crowd.glb')
BUDGET = {'near': 480, 'far': 150}
bpy.ops.wm.read_factory_settings(use_empty=True)

# two more levels of detail on top of the people's spec: a dense source and a very coarse far one
BS.DETAIL['src'] = dict(torso=24, limb=16, head=20, small=10, dense=1.0)
BS.DETAIL['far'] = dict(torso=5, limb=3, head=5, small=3, dense=0.2)
BS.LITE = BS.LITE + ('far',)

MIRROR = {'skin_leg', 'shorts_leg', 'sock', 'shoe', 'sole', 'ear', 'brow', 'eye', 'iris', 'arm', 'sleeve'}
SKIN, SHIRT, PANTS, HAIR, FIXED = 1.0, 0.8, 0.6, 0.4, 0.0
PAINT = {  # part name -> (colour, paint code); the game recolours skin, shirt, pants and hair per spectator
    'skin': ('#c08865', SKIN), 'lip': ('#c08865', SKIN), 'arm': ('#c08865', SKIN),
    'shirt': ('#9a9a96', SHIRT), 'trim': ('#9a9a96', SHIRT), 'sleeve': ('#9a9a96', SHIRT),
    'shorts': ('#26292e', PANTS), 'skin_leg': ('#26292e', PANTS), 'shorts_leg': ('#26292e', PANTS),
    'sock': ('#26292e', PANTS), 'hair': ('#2a1d16', HAIR), 'ponytail': ('#2a1d16', HAIR),
    'shoe': ('#2b2d30', FIXED), 'eye': ('#e8e8e4', FIXED),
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


def figure(sex, detail):
    """The joined object (parts mirrored, vertex groups for the bones, paint codes) at a level of detail."""
    hair = '#2a1d16' if sex == 'male' else '#4a2f1f'
    paint = dict(PAINT, hair=(hair, HAIR), ponytail=(hair, HAIR))
    bones_pos, parents, tails = BS.skeleton(sex)
    bones = {b: (bones_pos[b], bones_pos[t]) for b, t in tails.items() if b != 'root'}
    bones['root'] = (np.array([0, 0.0, 0]), np.array([0, 0.3, 0]))
    bones.pop('toe_L', None), bones.pop('toe_R', None)
    bone_parents = {b: parents.get(b) for b in bones}
    for b in list(bone_parents):
        if bone_parents[b] in ('toe_L', 'toe_R'):
            bone_parents[b] = None
    rig = H.make_armature(f'rawrig_{sex}_{detail}', bones, bone_parents)
    parts, chains, pts = BS.build(sex, detail)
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
    joined = H.join_parts(items, f'crowd_{sex}_{detail}')
    obj = H.blender_object(joined, f'rawfig_{sex}_{detail}')
    cols = []
    for part_name, mat in zip(joined.part_of, joined.mat_of):
        key = part_name if part_name in paint else mat
        hexcol, code = paint.get(key, ('#808080', FIXED))
        cols.append((*H.hex_linear(hexcol), code))
    H.set_color_attribute(obj, 'paint', cols)
    H.skin_object(obj, rig, weights)
    return rig, obj, pts


def finish(obj, pts, budget, name):
    """Collapse the loft rings to the budget, then write the animation data the shader needs."""
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if budget and tris > budget:
        mod = obj.modifiers.new('Decimate', 'DECIMATE')
        mod.ratio = budget / tris
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_move_to_index(modifier='Decimate', index=0)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg))
    me.name = name
    me.validate(clean_customdata=False)
    groups = {g.index: g.name for g in obj.vertex_groups}
    S, E, W = (np.array(pts[k]) for k in ('S', 'E', 'W'))
    hip, ankle = np.array(pts['hip']), np.array(pts['ankle'])
    arm_axis = W - S
    n = len(me.vertices)
    uv0, uv1, uv2 = np.zeros((n, 2)), np.zeros((n, 2)), np.full((n, 2), -1.0)
    for v in me.vertices:
        w = {}
        for g in v.groups:
            w[groups[g.group]] = w.get(groups[g.group], 0.0) + g.weight
        total = sum(w.values()) or 1.0
        w = {k: x / total for k, x in w.items()}
        # Blender (x, y, z) is game (x, z, y)-ish: game = (x, z, -y)
        p = np.array([v.co.x, v.co.z, -v.co.y])
        left = w.get('arm_L', 0) + w.get('forearm_L', 0) + w.get('hand_L', 0)
        right = w.get('arm_R', 0) + w.get('forearm_R', 0) + w.get('hand_R', 0)
        uv0[v.index] = (w.get('arm_L', 0), w.get('forearm_L', 0) + w.get('hand_L', 0))
        uv1[v.index] = (w.get('arm_R', 0), w.get('forearm_R', 0) + w.get('hand_R', 0))
        if left > 0.5 or right > 0.5:
            q = np.array([abs(p[0]), p[1], p[2]])
            uv2[v.index][0] = float(np.clip(np.dot(q - S, arm_axis) / np.dot(arm_axis, arm_axis), 0.0, 1.5))
        leg = sum(w.get(k, 0) for k in ('thigh_L', 'shin_L', 'foot_L', 'thigh_R', 'shin_R', 'foot_R'))
        if leg > 0.5:
            uv2[v.index][1] = float(np.clip((hip[1] - p[1]) / (hip[1] - ankle[1]), 0.0, 1.0))
    for i, data in enumerate((uv0, uv1, uv2)):
        layer = me.uv_layers.new(name=f'anim{i}')
        flat = np.zeros((len(me.loops), 2), dtype=np.float32)
        for loop in me.loops:
            u, v = data[loop.vertex_index]
            flat[loop.index] = (u, 1.0 - v)  # the glTF exporter flips v
        layer.data.foreach_set('uv', flat.ravel())
    for poly in me.polygons:
        poly.use_smooth = True
    me.color_attributes.active_color = me.color_attributes['paint']
    me.color_attributes.render_color_index = me.color_attributes.find('paint')
    mat = bpy.data.materials.get('crowd') or bpy.data.materials.new('crowd')
    mat.use_nodes = True
    mat.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.85
    me.materials.clear()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o['pivots'] = [float(x) for x in (*S, *E)]
    return o


made, source = [], []
for sex in ('male', 'female'):
    for detail, budget, bucket in (('src', 0, source), ('crowd', BUDGET['near'], made), ('far', BUDGET['far'], made)):
        rig, obj, pts = figure(sex, detail)
        game = 'near' if detail == 'crowd' else detail
        o = finish(obj, pts, budget, f'crowd_{sex}_{game}')
        if detail == 'src':
            o.name = o.data.name = f'source_{sex}'
        bucket.append(o)
        obj.hide_viewport = obj.hide_render = True
        rig.hide_viewport = True

tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in made + source}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
for o in made:
    o.select_set(True)
bpy.context.view_layer.objects.active = made[0]
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_animations=False, export_skins=False, export_morph=False,
    export_extras=True, export_cameras=False, export_lights=False, use_selection=True, export_vertex_color='ACTIVE',
    export_apply=False,
)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'crowd.blend'))
print('CROWD', OUT, tris, 'bytes', os.path.getsize(OUT))
