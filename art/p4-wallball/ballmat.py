"""Materials for the P4 wall ball: library-exact Principled materials (game) and the procedural
'source' versions the bake reads (mottling, dust on the shoulders, scuffs)."""

import bpy

from balllib import LIBRARY, hex_linear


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


def _mix(nodes, links, a, b, fac):
    n = nodes.new('ShaderNodeMix')
    n.data_type = 'RGBA'
    n.blend_type = 'MIX'
    links.new(fac, n.inputs['Factor'])
    for idx, v in ((6, a), (7, b)):
        if isinstance(v, tuple):
            n.inputs[idx].default_value = (*v, 1)
        else:
            links.new(v, n.inputs[idx])
    return n.outputs[2]


def _noise(nodes, links, scale, detail=6):
    tc = nodes.new('ShaderNodeTexCoord')
    n = nodes.new('ShaderNodeTexNoise')
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    links.new(tc.outputs['Object'], n.inputs['Vector'])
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
    ao = nodes.new('ShaderNodeAmbientOcclusion')
    ao.inside = True
    ao.samples = 12
    ao.inputs['Distance'].default_value = distance
    inv = nodes.new('ShaderNodeMath')
    inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    links.new(ao.outputs['AO'], inv.inputs[1])
    return inv.outputs['Value']


# per material: (base tint, grain scale, grain amount, dust colour, thread tint)
RECIPES = {
    'urethane_grey': dict(tint=0.92, grain=420, amt=0.10, scuff=(0.26, 0.265, 0.27), dark=(0.1, 0.103, 0.107), dust=(0.25, 0.255, 0.26), width=0.0035),
    'print': dict(tint=1.0, grain=500, amt=0.12, scuff=(0.07, 0.07, 0.075), dust=(0.1, 0.1, 0.105), width=0.0015, base=(0.035, 0.036, 0.04)),
    'rubber_black': dict(tint=1.0, grain=300, amt=0.2, scuff=(0.03, 0.03, 0.032), dust=(0.06, 0.06, 0.065), width=0.002),
    'thread': dict(tint=1.0, grain=900, amt=0.15, scuff=(0.35, 0.35, 0.33), dust=(0.4, 0.4, 0.38), width=0.001,
                   base=(0.42, 0.42, 0.40)),
}


def source(name):
    key = f'src_{name}'
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    rec = RECIPES[name]
    lib_name = 'rubber_black' if name in ('thread', 'print') else name
    d = LIBRARY[lib_name]
    mat = bpy.data.materials.new(key)
    nodes, links, bsdf = _principled(mat)
    base = rec.get('base') or tuple(c * rec['tint'] for c in hex_linear(d['color']))
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = d['roughness']
    grain = _noise(nodes, links, rec['grain'], 5)
    jitter = nodes.new('ShaderNodeMix')
    jitter.data_type = 'RGBA'
    jitter.blend_type = 'MULTIPLY'
    jitter.inputs['Factor'].default_value = 1.0
    jitter.inputs[6].default_value = (*base, 1)
    tone = _ramp(nodes, links, grain, 0.3, 0.7, 1 - rec['amt'], 1 + rec['amt'] * 0.6)
    tone_col = nodes.new('ShaderNodeCombineColor')
    for k in ('Red', 'Green', 'Blue'):
        links.new(tone, tone_col.inputs[k])
    links.new(tone_col.outputs['Color'], jitter.inputs[7])
    colour = jitter.outputs[2]
    # large soft scuffs and handling marks
    big = _noise(nodes, links, 9.0, 4)
    colour = _mix(nodes, links, colour, rec['scuff'], _ramp(nodes, links, big, 0.58, 0.8, 0.0, 0.32))
    if 'dark' in rec:
        marks = _noise(nodes, links, 5.0, 3)
        colour = _mix(nodes, links, colour, rec['dark'], _ramp(nodes, links, marks, 0.62, 0.8, 0.0, 0.5))
    # dust on the convex shoulders beside the seams
    edge = _edges(nodes, links, rec['width'])
    wear = _ramp(nodes, links, edge, 0.3, 0.9, 0.0, 1.0)
    chip = _noise(nodes, links, 160.0, 3)
    chipped = nodes.new('ShaderNodeMath')
    chipped.operation = 'MULTIPLY'
    links.new(wear, chipped.inputs[0])
    links.new(_ramp(nodes, links, chip, 0.35, 0.65, 0.3, 1.0), chipped.inputs[1])
    colour = _mix(nodes, links, colour, rec['dust'], chipped.outputs['Value'])
    links.new(colour, bsdf.inputs['Base Color'])
    return mat
