"""Stage 1: the first-person arms. Builds the high-poly source and the low-poly game mesh.

  blender -b --python art/p4-people/01_arms.py -- male|female

Saves art/p4-people/arms_<sex>.blend with
  arms_<sex>_low    both arms in one skinned mesh, 16 bones (Left|Right + Arm ... ThumbTip),
                    COLOR_0 = (skin mask, roughness, 0): the game tints the skin from the mask
  <part>_hi_L/R     the high-poly source parts with their procedural materials (bake only)
"""
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import armspec as AS  # noqa: E402
import humanlib as H  # noqa: E402

sex = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---- low game mesh ------------------------------------------------------------------------------
parts, chains, bones, parents, info = AS.build(sex, 'low')
weights_left = {}
for p in parts:
    if p.chain is None:
        continue
    chain = chains[p.chain]
    weights_left[p.name] = [chain.weights(q) for q in p.v]


def top4(w):
    items = sorted(w.items(), key=lambda kv: -kv[1])[:4]
    total = sum(v for _, v in items) or 1.0
    return {k: v / total for k, v in items}


low_parts, low_weights = [], []
for side, prefix in (('L', 'Left'), ('R', 'Right')):
    for p in parts:
        q = p if side == 'L' else p.mirrored()
        low_parts.append(q)
        low_weights.extend(top4({prefix + k: v for k, v in wl.items()}) for wl in weights_left[p.name])

joined = H.join_parts(low_parts, f'arms_{sex}_low')
low = H.blender_object(joined, f'arms_{sex}_low')
low.data.materials.append(H.principled('arms', '#c08865', 0.55))

# colour attribute: R = skin mask (the tinted share), G = roughness
rgba = [(skin, rough, 0.0, 1.0) for skin, rough in zip(joined.skin_of, joined.rough_of)]
H.set_color_attribute(low, 'mask', rgba)

names = sorted(set(joined.part_of))
pid = low.data.attributes.new('partid', 'INT', 'POINT')
pid.data.foreach_set('value', [names.index(n) for n in joined.part_of])
low['part_names'] = names

# ---- skeleton -----------------------------------------------------------------------------------
all_bones, all_parents = {}, {}
for side, prefix, sign in (('L', 'Left', 1.0), ('R', 'Right', -1.0)):
    for name, (head, tail) in bones.items():
        h = np.array([head[0] * sign, head[1], head[2]])
        t = np.array([tail[0] * sign, tail[1], tail[2]])
        all_bones[prefix + name] = (h, t)
        par = parents[name]
        all_parents[prefix + name] = (prefix + par) if par else None
arm = H.make_armature(f'arms_{sex}_rig', all_bones, all_parents)
H.skin_object(low, arm, low_weights)

# ---- high-poly source ---------------------------------------------------------------------------
hi_parts, _, _, _, hinfo = AS.build(sex, 'high')


def node_tree_material(name, base, rough, bump, scale, kind):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = rough
    tex = nt.nodes.new('ShaderNodeTexCoord')
    mapping = nt.nodes.new('ShaderNodeMapping')
    nt.links.new(tex.outputs['Object'], mapping.inputs['Vector'])
    if kind == 'skin':
        # soft colour mottling plus fine pores
        noise = nt.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 70
        noise.inputs['Detail'].default_value = 4
        noise.inputs['Roughness'].default_value = 0.6
        nt.links.new(mapping.outputs['Vector'], noise.inputs['Vector'])
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].color = (*H.hex_linear('#b57c5e'), 1)
        ramp.color_ramp.elements[1].color = (*H.hex_linear('#c99372'), 1)
        ramp.color_ramp.elements[0].position = 0.30
        ramp.color_ramp.elements[1].position = 0.70
        nt.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
        nt.links.new(ramp.outputs['Color'], bsdf.inputs['Base Color'])
        vor = nt.nodes.new('ShaderNodeTexVoronoi')
        vor.inputs['Scale'].default_value = 1300
        nt.links.new(mapping.outputs['Vector'], vor.inputs['Vector'])
        bumpn = nt.nodes.new('ShaderNodeBump')
        bumpn.inputs['Strength'].default_value = bump
        bumpn.inputs['Distance'].default_value = 0.001
        nt.links.new(vor.outputs['Distance'], bumpn.inputs['Height'])
        nt.links.new(bumpn.outputs['Normal'], bsdf.inputs['Normal'])
        bsdf.inputs['Subsurface Weight'].default_value = 0.0
    else:
        bsdf.inputs['Base Color'].default_value = (*H.hex_linear(base), 1)
        if kind in ('knit', 'rib'):
            # two crossing wave textures = a woven or ribbed fabric
            heights = []
            for axis in ((0, 1), (1, 0)) if kind == 'knit' else ((1, 0),):
                w = nt.nodes.new('ShaderNodeTexWave')
                w.wave_type = 'BANDS'
                w.inputs['Scale'].default_value = scale
                w.inputs['Distortion'].default_value = 0.8
                w.inputs['Detail'].default_value = 1.0
                sep = nt.nodes.new('ShaderNodeMapping')
                sep.inputs['Rotation'].default_value = (0, 0, axis[0] * 1.5708)
                nt.links.new(tex.outputs['Object'], sep.inputs['Vector'])
                nt.links.new(sep.outputs['Vector'], w.inputs['Vector'])
                heights.append(w)
            if len(heights) == 2:
                add = nt.nodes.new('ShaderNodeMath')
                add.operation = 'MULTIPLY'
                nt.links.new(heights[0].outputs['Fac'], add.inputs[0])
                nt.links.new(heights[1].outputs['Fac'], add.inputs[1])
                height = add.outputs['Value']
            else:
                height = heights[0].outputs['Fac']
            bumpn = nt.nodes.new('ShaderNodeBump')
            bumpn.inputs['Strength'].default_value = bump
            bumpn.inputs['Distance'].default_value = 0.001
            nt.links.new(height, bumpn.inputs['Height'])
            nt.links.new(bumpn.outputs['Normal'], bsdf.inputs['Normal'])
    return m


MAT = {
    'skin': node_tree_material('hi_skin', '#c08865', 0.55, 0.25, 0, 'skin'),
    'nail': node_tree_material('hi_nail', '#d8a493', 0.28, 0, 0, 'plain'),
    'sleeve': node_tree_material('hi_sleeve', '#3a3d42', 0.9, 0.55, 240, 'knit'),
    'trim': node_tree_material('hi_trim', '#ffed00', 0.85, 0.5, 300, 'rib'),
    'band': node_tree_material('hi_band', '#ffed00', 0.93, 0.6, 300, 'rib'),
}
for side, sign in (('L', 1.0), ('R', -1.0)):
    for p in hi_parts:
        q = p if side == 'L' else p.mirrored()
        o = H.blender_object(q, f'{p.name}_hi_{side}')
        o.data.materials.append(MAT[p.material])
        o['hi'] = True

for o in bpy.data.objects:
    if o.type == 'MESH':
        o.select_set(False)
out = os.path.join(HERE, f'arms_{sex}.blend')
bpy.ops.wm.save_as_mainfile(filepath=out)
tris = sum(len(p.vertices) - 2 for p in low.data.polygons)
print(f'LOW tris {tris} verts {len(low.data.vertices)}; wrote {out}')
