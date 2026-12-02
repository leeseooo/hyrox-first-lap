"""Stage 1: the athlete body. Builds the high-poly source, the fine game mesh (body without arms)
and the coarse far mesh (with simple arms) on one skeleton.

  blender -b --python art/p4-people/01_body.py -- male|female

Saves art/p4-people/body_<sex>.blend with
  body_<sex>_low     the fine game mesh, skinned, COLOR_0 = (skin mask, roughness, 0)
  body_<sex>_coarse  the far mesh with arms, skinned, vertex colours only (colour in RGB, skin mask in A)
  <part>_hi_(C|L|R)  the high-poly source parts with procedural materials (bake only)
"""
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bodyspec as BS  # noqa: E402
import humanlib as H  # noqa: E402

sex = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)

MIRROR = {'skin_leg', 'shorts_leg', 'sock', 'shoe', 'sole', 'lace', 'ear', 'brow', 'eye', 'iris', 'arm',
          'sleeve'}
FLAT = {  # colour for the coarse mesh (sRGB hex)
    'skin': '#c08865', 'shirt': '#4a4d52', 'trim': '#ffed00', 'shorts': '#1e1e1e', 'sock': '#d9d9d6',
    'shoe': '#2b2d30', 'sole': '#d6d6d2', 'hair': '#2a1d16' if sex == 'male' else '#4a2f1f', 'lip': '#a8605a',
    'eye': '#e8e8e4',
}
HAIR = FLAT['hair']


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


def build_mesh(detail, name):
    parts, chains, pts = BS.build(sex, detail)
    items, weights = [], []
    for p in parts:
        sides = ('L', 'R') if p.name in MIRROR else ('C',)
        wl = weights_for(p, chains, 'L')
        for side in sides:
            if side == 'R':
                q = p.mirrored()
                weights.extend(top4({(k[:-2] + '_R') if k.endswith('_L') else k: v for k, v in w.items()}) for w in wl)
            else:
                q = p
                weights.extend(top4(w) for w in wl)
            items.append(q)
    joined = H.join_parts(items, name)
    obj = H.blender_object(joined, name)
    return obj, joined, weights, pts


bones_pos, parents, tails = BS.skeleton(sex)
bones = {}
for b, t in tails.items():
    if b in ('root',):
        continue
    bones[b] = (bones_pos[b], bones_pos[t])
bones['root'] = (np.array([0, 0.0, 0]), np.array([0, 0.3, 0]))
# the toe is a marker only
bones.pop('toe_L', None), bones.pop('toe_R', None)
bone_parents = {b: parents.get(b) for b in bones}
for b in list(bone_parents):
    if bone_parents[b] in ('toe_L', 'toe_R'):
        bone_parents[b] = None
rig = H.make_armature(f'body_{sex}_rig', {b: bones[b] for b in bones}, bone_parents)

# ---- fine and coarse game meshes ----------------------------------------------------------------
low, jl, wl, _ = build_mesh('low', f'body_{sex}_low')
low.data.materials.append(H.principled('body', '#c08865', 0.55))
H.set_color_attribute(low, 'mask', [(s, r, 0.0, 1.0) for s, r in zip(jl.skin_of, jl.rough_of)])
names = sorted(set(jl.part_of))
pid = low.data.attributes.new('partid', 'INT', 'POINT')
pid.data.foreach_set('value', [names.index(n) for n in jl.part_of])
low['part_names'] = names
H.skin_object(low, rig, wl)

coarse, jc, wc, _ = build_mesh('coarse', f'body_{sex}_coarse')
coarse.data.materials.append(H.principled('body_coarse', '#ffffff', 0.7))
cols = []
for mat, skin in zip(jc.mat_of, jc.skin_of):
    lin = H.hex_linear(FLAT.get(mat, '#808080'))
    cols.append((*lin, skin))
H.set_color_attribute(coarse, 'mask', cols)
H.skin_object(coarse, rig, wc)

# ---- high-poly source ---------------------------------------------------------------------------
hi_parts, _, _ = BS.build(sex, 'high')


def mat_node(name, base, rough, kind, bump=0.3, scale=200):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Base Color'].default_value = (*H.hex_linear(base), 1)
    tex = nt.nodes.new('ShaderNodeTexCoord')
    mapping = nt.nodes.new('ShaderNodeMapping')
    nt.links.new(tex.outputs['Object'], mapping.inputs['Vector'])

    def bump_from(height):
        b = nt.nodes.new('ShaderNodeBump')
        b.inputs['Strength'].default_value = bump
        b.inputs['Distance'].default_value = 0.001
        nt.links.new(height, b.inputs['Height'])
        nt.links.new(b.outputs['Normal'], bsdf.inputs['Normal'])

    if kind == 'skin':
        noise = nt.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 55
        noise.inputs['Detail'].default_value = 4
        nt.links.new(mapping.outputs['Vector'], noise.inputs['Vector'])
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].color = (*H.hex_linear('#b87b5c'), 1)
        ramp.color_ramp.elements[1].color = (*H.hex_linear('#cb9674'), 1)
        ramp.color_ramp.elements[0].position = 0.3
        ramp.color_ramp.elements[1].position = 0.7
        nt.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
        nt.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
        vor = nt.nodes.new('ShaderNodeTexVoronoi')
        vor.inputs['Scale'].default_value = 900
        nt.links.new(mapping.outputs['Vector'], vor.inputs['Vector'])
        bump_from(vor.outputs['Distance'])
    elif kind in ('knit', 'rib'):
        w = nt.nodes.new('ShaderNodeTexWave')
        w.wave_type = 'BANDS'
        w.inputs['Scale'].default_value = scale
        w.inputs['Distortion'].default_value = 0.8
        nt.links.new(mapping.outputs['Vector'], w.inputs['Vector'])
        bump_from(w.outputs['Fac'])
    elif kind == 'mesh':  # a fine dimple weave for the shirt and the shoe upper
        v = nt.nodes.new('ShaderNodeTexVoronoi')
        v.inputs['Scale'].default_value = scale
        nt.links.new(mapping.outputs['Vector'], v.inputs['Vector'])
        bump_from(v.outputs['Distance'])
    return m


MAT = {
    'skin': mat_node('hi_skin', '#c08865', 0.55, 'skin'),
    'shirt': mat_node('hi_shirt', '#4a4d52', 0.9, 'mesh', 0.35, 700),
    'trim': mat_node('hi_trim', '#ffed00', 0.85, 'rib', 0.5, 300),
    'shorts': mat_node('hi_shorts', '#1e1e1e', 0.82, 'mesh', 0.3, 500),
    'sock': mat_node('hi_sock', '#d9d9d6', 0.95, 'rib', 0.5, 420),
    'shoe': mat_node('hi_shoe', '#2b2d30', 0.7, 'mesh', 0.35, 600),
    'sole': mat_node('hi_sole', '#d6d6d2', 0.75, 'plain'),
    'hair': mat_node('hi_hair', HAIR, 0.62, 'rib', 0.4, 800),
    'lip': mat_node('hi_lip', '#a8605a', 0.5, 'plain'),
    'eye': mat_node('hi_eye', '#e8e8e4', 0.25, 'plain'),
    'iris': mat_node('hi_iris', '#2b1f19', 0.2, 'plain'),
}
for p in hi_parts:
    for side in (('L', 'R') if p.name in MIRROR else ('C',)):
        q = p.mirrored() if side == 'R' else p
        o = H.blender_object(q, f'{p.name}_hi_{side}')
        o.data.materials.append(MAT[p.material])
        o['hi'] = True

for o in bpy.data.objects:
    o.select_set(False)
out = os.path.join(HERE, f'body_{sex}.blend')
bpy.ops.wm.save_as_mainfile(filepath=out)
t = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
hi_t = sum(t(o) for o in bpy.data.objects if o.get('hi'))
print(f'FINE tris {t(low)} verts {len(low.data.vertices)}; COARSE tris {t(coarse)}; HIGH tris {hi_t}; wrote {out}')
