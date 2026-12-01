"""Materials for the P3 sled: library-exact Principled materials (game and multi-material GLB)
and the procedural 'source' versions the bake reads (edge wear, dirt, brushing)."""

import bpy

from skilib import ALIAS, LIBRARY, hex_linear


def _principled(mat):
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return nodes, links, bsdf


def library(name):
    """The plain material exactly as written in art/materials/materials.json."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    d = LIBRARY[ALIAS.get(name, name)]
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
    if isinstance(a, tuple):
        n.inputs[6].default_value = (*a, 1)
    else:
        links.new(a, n.inputs[6])
    if isinstance(b, tuple):
        n.inputs[7].default_value = (*b, 1)
    else:
        links.new(b, n.inputs[7])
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
    """1 on convex edges, 0 on flats (ambient occlusion node run 'inside')."""
    ao = nodes.new('ShaderNodeAmbientOcclusion')
    ao.inside = True
    ao.samples = 12
    ao.inputs['Distance'].default_value = distance
    inv = nodes.new('ShaderNodeMath')
    inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    links.new(ao.outputs['AO'], inv.inputs[1])
    return inv.outputs['Value']


# per material: (edge colour, edge width m, noise scale, noise amount, brushed stretch)
RECIPES = {
    'steel_black': dict(edge=(0.2, 0.205, 0.215), width=0.0045, grain=60, amt=0.3, scuff=(0.085, 0.087, 0.092)),
    'housing': dict(edge=(0.3, 0.305, 0.32), width=0.004, grain=90, amt=0.22, scuff=(0.15, 0.153, 0.16), tint=2.0),
    'steel_chrome': dict(edge=(0.9, 0.9, 0.9), width=0.003, grain=40, amt=0.18, brushed=(1, 1, 55), scuff=(0.45, 0.46, 0.48)),
    'plastic_monitor': dict(edge=(0.12, 0.12, 0.125), width=0.003, grain=120, amt=0.2, scuff=(0.05, 0.05, 0.052), tint=3.2),
    'rubber_black': dict(edge=(0.05, 0.05, 0.053), width=0.003, grain=140, amt=0.25, scuff=(0.03, 0.03, 0.032), tint=1.5),
    'nylon_grey': dict(edge=(0.3, 0.3, 0.3), width=0.002, grain=300, amt=0.2, scuff=(0.12, 0.12, 0.13), tint=0.6),
    'screen': dict(edge=(0.06, 0.06, 0.065), width=0.002, grain=200, amt=0.12, scuff=(0.04, 0.04, 0.045), tint=1.0),
    'led_white': dict(edge=(0.5, 0.5, 0.5), width=0.002, grain=200, amt=0.1, scuff=(0.3, 0.3, 0.3), tint=0.28),
}


def source(name):
    """Bake source: the library colour broken up by edge wear, scuffs and grain."""
    key = f'src_{name}'
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    d, rec = LIBRARY[ALIAS.get(name, name)], RECIPES[name]
    mat = bpy.data.materials.new(key)
    nodes, links, bsdf = _principled(mat)
    base = tuple(c * rec.get('tint', 1.0) for c in hex_linear(d['color']))
    # The colour bake must see the true base colour: a metallic Principled bakes a black diffuse
    # colour, so chrome would go black. Metal and gloss reach the game through the shine channel.
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = d['roughness']
    grain = _noise(nodes, links, rec['grain'], 5, rec.get('brushed', (1, 1, 1)))
    # grain: darken/brighten the base by +-amt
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
    # large soft scuffs
    big = _noise(nodes, links, 7.0, 4)
    scuff = _ramp(nodes, links, big, 0.58, 0.78, 0.0, 0.5)
    colour = _mix(nodes, links, colour, rec['scuff'], scuff)
    # worn edges
    edge = _edges(nodes, links, rec['width'])
    wear = _ramp(nodes, links, edge, 0.35, 0.9, 0.0, 1.0)
    # break the wear up so it chips instead of outlining
    chip = _noise(nodes, links, 120.0, 3)
    chipped = nodes.new('ShaderNodeMath')
    chipped.operation = 'MULTIPLY'
    links.new(wear, chipped.inputs[0])
    links.new(_ramp(nodes, links, chip, 0.35, 0.65, 0.35, 1.0), chipped.inputs[1])
    colour = _mix(nodes, links, colour, rec['edge'], chipped.outputs['Value'])
    links.new(colour, bsdf.inputs['Base Color'])
    return mat
