"""Materials for the P4 kettlebell (same recipes as the P3 sled, tuned for cast iron and urethane): library-exact Principled materials (game and multi-material GLB)
and the procedural 'source' versions the bake reads (edge wear, dirt, brushing)."""

import bpy

from kblib import LIBRARY, hex_linear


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
    'steel_black': dict(edge=(0.16, 0.165, 0.175), width=0.0045, grain=90, amt=0.22, scuff=(0.1, 0.102, 0.108)),
    # bare worn grip: the paint is polished off where hands hold the bar, so a dark bare steel
    'steel_chrome': dict(edge=(0.3, 0.305, 0.315), width=0.003, grain=40, amt=0.16, brushed=(1, 55, 1), scuff=(0.12, 0.122, 0.128), tint=0.1),
    'rubber_black': dict(edge=(0.07, 0.07, 0.073), width=0.0009, grain=420, amt=0.1, scuff=(0.03, 0.03, 0.032)),
    'urethane_grey': dict(edge=(0.14, 0.145, 0.15), width=0.004, wear_low=True, grain=260, amt=0.1, scuff=(0.075, 0.077, 0.08), tint=0.66,
                          dirt=(0.035, 0.036, 0.038)),
}


def source(name):
    """Bake source: the library colour broken up by edge wear, scuffs and grain."""
    key = f'src_{name}'
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    d, rec = LIBRARY[name], RECIPES[name]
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
    if rec.get('wear_low'):
        # only the foot chamfer and the plaque ring wear; the handle joint stays clean
        tc2 = nodes.new('ShaderNodeTexCoord')
        sep2 = nodes.new('ShaderNodeSeparateXYZ')
        links.new(tc2.outputs['Object'], sep2.inputs['Vector'])
        zr = _ramp(nodes, links, sep2.outputs['Z'], -0.20, -0.27, 0.0, 1.0)
        ax = nodes.new('ShaderNodeMath')
        ax.operation = 'ABSOLUTE'
        links.new(sep2.outputs['X'], ax.inputs[0])
        xr = _ramp(nodes, links, ax.outputs['Value'], 0.092, 0.1, 0.0, 1.0)
        mk = nodes.new('ShaderNodeMath')
        mk.operation = 'MAXIMUM'
        links.new(zr, mk.inputs[0])
        links.new(xr, mk.inputs[1])
        w2 = nodes.new('ShaderNodeMath')
        w2.operation = 'MULTIPLY'
        links.new(wear, w2.inputs[0])
        links.new(mk.outputs['Value'], w2.inputs[1])
        wear = w2.outputs['Value']
    # break the wear up so it chips instead of outlining
    chip = _noise(nodes, links, 120.0, 3)
    chipped = nodes.new('ShaderNodeMath')
    chipped.operation = 'MULTIPLY'
    links.new(wear, chipped.inputs[0])
    links.new(_ramp(nodes, links, chip, 0.35, 0.65, 0.35, 1.0), chipped.inputs[1])
    colour = _mix(nodes, links, colour, rec['edge'], chipped.outputs['Value'])
    if 'dirt' in rec:
        # floor grime: the lower third darkens toward the base
        tc = nodes.new('ShaderNodeTexCoord')
        sep = nodes.new('ShaderNodeSeparateXYZ')
        links.new(tc.outputs['Object'], sep.inputs['Vector'])
        low = _ramp(nodes, links, sep.outputs['Z'], -0.20, -0.335, 0.0, 0.7)
        patchy = _ramp(nodes, links, _noise(nodes, links, 9.0, 4), 0.3, 0.7, 0.55, 1.0)
        amt = nodes.new('ShaderNodeMath')
        amt.operation = 'MULTIPLY'
        links.new(low, amt.inputs[0])
        links.new(patchy, amt.inputs[1])
        colour = _mix(nodes, links, colour, rec['dirt'], amt.outputs['Value'])
    links.new(colour, bsdf.inputs['Base Color'])
    return mat
