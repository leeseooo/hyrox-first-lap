"""Materials for the P4 sandbag: library-exact Principled materials (game and split GLB) and the
procedural bake sources (weave grain, soft scuffs, edge wear, crease dirt, bottom dirt)."""

import bpy

from baglib import LIBRARY, hex_linear


def _principled(mat):
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return nodes, links, bsdf


def library(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    d = LIBRARY[name]
    mat = bpy.data.materials.new(name)
    nodes, links, bsdf = _principled(mat)
    bsdf.inputs['Base Color'].default_value = (*hex_linear(d['color']), 1)
    bsdf.inputs['Metallic'].default_value = d['metalness']
    bsdf.inputs['Roughness'].default_value = d['roughness']
    return mat


def _mix(nodes, links, a, b, fac, blend='MIX'):
    n = nodes.new('ShaderNodeMix')
    n.data_type = 'RGBA'
    n.blend_type = blend
    if isinstance(fac, (int, float)):
        n.inputs['Factor'].default_value = fac
    else:
        links.new(fac, n.inputs['Factor'])
    for idx, v in ((6, a), (7, b)):
        if isinstance(v, tuple):
            n.inputs[idx].default_value = (*v, 1)
        else:
            links.new(v, n.inputs[idx])
    return n.outputs[2]


def _noise(nodes, links, scale, detail=6, stretch=(1, 1, 1)):
    tc = nodes.new('ShaderNodeTexCoord')
    mp = nodes.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = stretch
    links.new(tc.outputs['Object'], mp.inputs['Vector'])
    n = nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    links.new(mp.outputs['Vector'], n.inputs['Vector'])
    return n.outputs['Fac']


def _ramp(nodes, links, fac, lo, hi, out_lo=0.0, out_hi=1.0):
    r = nodes.new('ShaderNodeMapRange')
    r.inputs['From Min'].default_value = lo
    r.inputs['From Max'].default_value = hi
    r.inputs['To Min'].default_value = out_lo
    r.inputs['To Max'].default_value = out_hi
    r.clamp = True
    links.new(fac, r.inputs['Value'])
    return r.outputs['Result']


def _edges(nodes, links, distance):
    """1 on convex edges, 0 on flats (ambient occlusion run 'inside')."""
    ao = nodes.new('ShaderNodeAmbientOcclusion')
    ao.inside = True
    ao.samples = 12
    ao.inputs['Distance'].default_value = distance
    inv = nodes.new('ShaderNodeMath')
    inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    links.new(ao.outputs['AO'], inv.inputs[1])
    return inv.outputs['Value']


def _bottom(nodes, links):
    """1 near the underside of the bag (object-space z of the blender object, bag axis along x)."""
    tc = nodes.new('ShaderNodeTexCoord')
    sep = nodes.new('ShaderNodeSeparateXYZ')
    links.new(tc.outputs['Object'], sep.inputs['Vector'])
    return _ramp(nodes, links, sep.outputs['Z'], -0.02, -0.14, 0.0, 1.0)


# edge colour, edge width (m), grain scale, grain amount, scuff colour, bottom dirt colour
RECIPES = {
    'nylon_grey': dict(edge=(0.30, 0.31, 0.32), width=0.0030, grain=420, amt=0.17, scuff=(0.10, 0.105, 0.11), dirt=(0.05, 0.05, 0.05), dirt_amt=0.55, crease=0.55),
    'nylon_black': dict(edge=(0.075, 0.078, 0.082), width=0.0030, grain=420, amt=0.22, scuff=(0.02, 0.02, 0.022), dirt=(0.012, 0.012, 0.012), dirt_amt=0.45, crease=0.5),
    'rubber_black': dict(edge=(0.05, 0.05, 0.052), width=0.0025, grain=160, amt=0.25, scuff=(0.025, 0.025, 0.027), dirt=(0.02, 0.02, 0.02), dirt_amt=0.2, crease=0.4),
}


def source(name):
    """Bake source: the library colour broken up by weave grain, scuffs, edge wear and dirt."""
    key = f'src_{name}'
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    d, rec = LIBRARY[name], RECIPES[name]
    mat = bpy.data.materials.new(key)
    nodes, links, bsdf = _principled(mat)
    base = hex_linear(d['color'])
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = d['roughness']
    grain = _noise(nodes, links, rec['grain'], 5)
    tone = _ramp(nodes, links, grain, 0.3, 0.7, 1 - rec['amt'], 1 + rec['amt'] * 0.6)
    tone_col = nodes.new('ShaderNodeCombineColor')
    for k in ('Red', 'Green', 'Blue'):
        links.new(tone, tone_col.inputs[k])
    colour = _mix(nodes, links, base, tone_col.outputs['Color'], 1.0, 'MULTIPLY')
    # the stuffed fabric is uneven: soft large mottling, then worn scuffs
    mottle = _noise(nodes, links, 8.0, 4)
    soft = _ramp(nodes, links, mottle, 0.35, 0.75, 0.0, 0.2)
    colour = _mix(nodes, links, colour, rec['scuff'], soft)
    big = _noise(nodes, links, 11.0, 4)
    scuff = _ramp(nodes, links, big, 0.60, 0.80, 0.0, 0.45)
    colour = _mix(nodes, links, colour, rec['scuff'], scuff)
    # dirt where the bag rests on the floor
    dirt = _ramp(nodes, links, _bottom(nodes, links), 0.0, 1.0, 0.0, rec['dirt_amt'])
    dirt_noise = _noise(nodes, links, 18.0, 4)
    breakup = _ramp(nodes, links, dirt_noise, 0.3, 0.7, 0.5, 1.0)
    dm = nodes.new('ShaderNodeMath')
    dm.operation = 'MULTIPLY'
    links.new(dirt, dm.inputs[0])
    links.new(breakup, dm.inputs[1])
    colour = _mix(nodes, links, colour, rec['dirt'], dm.outputs['Value'])
    # dirt packed into the creases of the folds
    cr = nodes.new('ShaderNodeAmbientOcclusion')
    cr.samples = 10
    cr.inputs['Distance'].default_value = 0.02
    crease = _ramp(nodes, links, cr.outputs['AO'], 0.35, 1.0, rec['crease'], 0.0)
    colour = _mix(nodes, links, colour, rec['dirt'], crease)
    # worn, fuzzed edges
    edge = _edges(nodes, links, rec['width'])
    wear = _ramp(nodes, links, edge, 0.35, 0.9, 0.0, 1.0)
    chip = _noise(nodes, links, 140.0, 3)
    chipped = nodes.new('ShaderNodeMath')
    chipped.operation = 'MULTIPLY'
    links.new(wear, chipped.inputs[0])
    links.new(_ramp(nodes, links, chip, 0.35, 0.65, 0.25, 0.85), chipped.inputs[1])
    colour = _mix(nodes, links, colour, rec['edge'], chipped.outputs['Value'])
    links.new(colour, bsdf.inputs['Base Color'])
    return mat
