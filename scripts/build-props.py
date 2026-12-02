"""Build the station props (SkiErg, rower, sled, kettlebell, sandbag, wall ball, target) as GLBs.

Textures: ambientCG CC0 1K JPG sets (no login), unpacked as <textures>/<AssetId>/<AssetId>_1K-JPG_Color.jpg.
  https://ambientcg.com/get?file=<AssetId>_1K-JPG.zip

Usage:
  blender -b --python scripts/build-props.py -- <textures dir> <out dir> [prop ...]

Every prop is modelled at real size in game coordinates once exported (x right, y up, the athlete
stands on +z looking down -z). Each one bakes to a single texture: the material colour times
ambient occlusion. Moving parts are separate nodes modelled around their own pivot, so the game
can place them every frame; empties mark the anchors the game reads (pulleys, rope ends, grips).
Per-vertex shine (0 matte .. 1 polished) goes out as COLOR_0.
"""

import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1 :]
TEXTURES, OUT = ARGS[0], ARGS[1]
ONLY = set(ARGS[2:])
ATLAS = 1024

# name: (ambientCG set, tint multiplied into the colour, shine, texture scale in metres)
MATERIALS = {
    'frame': ('Metal046B', (0.55, 0.55, 0.58), 0.45, 0.6),
    'steel': ('Metal055A', (1, 1, 1), 0.9, 0.5),
    'alloy': ('Metal032', (1, 1, 1), 0.8, 0.8),
    'plastic': ('Plastic012B', (0.7, 0.7, 0.72), 0.35, 0.5),
    'rubber': ('Rubber004', (0.8, 0.8, 0.8), 0.1, 0.4),
    'plate': ('Rubber001', (0.85, 0.85, 0.85), 0.12, 0.5),
    'fabric': ('Fabric030', (0.22, 0.22, 0.24), 0.05, 0.25),
    'strap': ('Leather027', (0.9, 0.9, 0.9), 0.15, 0.3),
    'ball': ('Leather026', (0.9, 0.9, 0.9), 0.25, 0.25),
    'rope': ('Rope002', (0.7, 0.7, 0.7), 0.05, 0.08),
    'white': ('Plastic013A', (0.95, 0.95, 0.93), 0.3, 0.5),
    'yellow': ('Plastic013A', (1.0, 0.93, 0.0), 0.35, 0.5),
    'screen': ('Plastic012B', (0.32, 0.38, 0.34), 0.7, 0.5),
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 64
    world = bpy.data.worlds.new('World')
    world.color = (1, 1, 1)
    scene.world = world


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    asset, tint, _, size = MATERIALS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes['Principled BSDF']
    coords = nodes.new('ShaderNodeTexCoord')
    mapping = nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (1 / size, 1 / size, 1 / size)
    image = nodes.new('ShaderNodeTexImage')
    image.image = bpy.data.images.load(
        os.path.join(TEXTURES, asset, f'{asset}_1K-JPG_Color.jpg'), check_existing=True
    )
    image.projection = 'BOX'
    image.projection_blend = 0.3
    mix = nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 1
    mix.inputs[7].default_value = (*tint, 1)
    links.new(coords.outputs['Object'], mapping.inputs['Vector'])
    links.new(mapping.outputs['Vector'], image.inputs['Vector'])
    links.new(image.outputs['Color'], mix.inputs[6])
    links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    return mat


class Part:
    """One exported node: primitives joined into a single mesh."""

    def __init__(self, name, moving=False):
        self.name, self.moving, self.pieces = name, moving, []

    def add(self, obj, mat, bevel=0.0):
        obj.data.materials.append(material(mat))
        shine = MATERIALS[mat][2]
        colors = obj.data.color_attributes.new('shine', 'BYTE_COLOR', 'POINT')
        for c in colors.data:
            c.color = (shine, shine, shine, 1)
        if bevel:
            mod = obj.modifiers.new('bevel', 'BEVEL')
            mod.width, mod.segments, mod.limit_method = bevel, 2, 'ANGLE'
        self.pieces.append(obj)
        return obj

    def box(self, size, at, mat, bevel=0.006, rot=(0, 0, 0)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=to_blender(at), rotation=rot)
        obj = bpy.context.object
        obj.scale = (size[0], size[2], size[1])
        bpy.ops.object.transform_apply(scale=True)
        return self.add(obj, mat, bevel)

    def cylinder(self, radius, length, at, axis, mat, sides=32, bevel=0.004):
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=sides, radius=radius, depth=length, location=to_blender(at)
        )
        obj = bpy.context.object
        obj.rotation_euler = AXES[axis]
        bpy.ops.object.transform_apply(rotation=True)
        return self.add(obj, mat, bevel)

    def sphere(self, radius, at, mat, scale=(1, 1, 1)):
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=40, ring_count=20, radius=radius, location=to_blender(at)
        )
        obj = bpy.context.object
        obj.scale = (scale[0], scale[2], scale[1])
        bpy.ops.object.transform_apply(scale=True)
        bpy.ops.object.shade_smooth()
        return self.add(obj, mat)

    def torus(self, major, minor, at, axis, mat):
        bpy.ops.mesh.primitive_torus_add(
            major_radius=major,
            minor_radius=minor,
            # Small and thin rings read the same with fewer sides.
            major_segments=max(24, min(40, round(major * 160))),
            minor_segments=6 if minor <= 0.01 else 12,
            location=to_blender(at),
        )
        obj = bpy.context.object
        obj.rotation_euler = TORUS_AXES[axis]
        bpy.ops.object.transform_apply(rotation=True)
        bpy.ops.object.shade_smooth()
        return self.add(obj, mat)

    def build(self):
        for obj in self.pieces:
            bpy.context.view_layer.objects.active = obj
            for mod in list(obj.modifiers):
                bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.ops.object.select_all(action='DESELECT')
        for obj in self.pieces:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = self.pieces[0]
        bpy.ops.object.join()
        obj = bpy.context.object
        obj.name = obj.data.name = self.name
        # Origin at the scene origin: static parts sit where they were modelled, moving parts
        # turn about the pivot they were modelled around.
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        # Smooth curved surfaces, keep hard edges crisp.
        bpy.ops.object.shade_auto_smooth(angle=math.radians(40))
        return obj


def to_blender(p):
    """Game (x, y, z) to Blender (x, -z, y), so the glTF export lands back in game axes."""
    return (p[0], -p[2], p[1])


# Cylinders and tori are built along Blender Z; these turn them onto a game axis.
AXES = {'x': (0, math.pi / 2, 0), 'y': (0, 0, 0), 'z': (math.pi / 2, 0, 0)}
TORUS_AXES = {'x': (0, math.pi / 2, 0), 'y': (0, 0, 0), 'z': (math.pi / 2, 0, 0)}


def anchor(name, at):
    empty = bpy.data.objects.new(name, None)
    empty.location = to_blender(at)
    bpy.context.scene.collection.objects.link(empty)
    return empty


def bake_and_export(name, parts):
    objects = [part.build() for part in parts]
    # Moving parts bake away from the frame so they pick up no stray occlusion.
    for k, (part, obj) in enumerate(zip(parts, objects)):
        if part.moving:
            obj.location.x += 20 + k * 5
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
        obj.data.uv_layers.new(name='atlas')
        obj.data.uv_layers.active = obj.data.uv_layers['atlas']
        obj.data.color_attributes.active_color = obj.data.color_attributes['shine']
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01)
    bpy.ops.uv.pack_islands(margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')

    def bake(kind, **options):
        image = bpy.data.images.new(f'{name}-{kind}', ATLAS, ATLAS)
        for mat in bpy.data.materials:
            node = mat.node_tree.nodes.get('bake') or mat.node_tree.nodes.new('ShaderNodeTexImage')
            node.name, node.image = 'bake', image
            mat.node_tree.nodes.active = node
        bpy.ops.object.bake(type=kind, margin=6, use_clear=True, **options)
        return np.array(image.pixels[:]).reshape(ATLAS, ATLAS, 4)

    color = bake('DIFFUSE', pass_filter={'COLOR'})
    occlusion = bake('AO')
    pixels = color.copy()
    pixels[..., :3] = color[..., :3] * (0.45 + 0.55 * occlusion[..., :3])
    pixels[..., 3] = 1
    atlas = bpy.data.images.new(name, ATLAS, ATLAS)
    atlas.pixels = pixels.ravel()
    atlas.file_format = 'JPEG'

    for part, obj in zip(parts, objects):
        if part.moving:
            obj.location = (0, 0, 0)
    final = bpy.data.materials.new(name)
    final.use_nodes = True
    texture = final.node_tree.nodes.new('ShaderNodeTexImage')
    texture.image = atlas
    final.node_tree.links.new(
        texture.outputs['Color'], final.node_tree.nodes['Principled BSDF'].inputs['Base Color']
    )
    for obj in objects:
        obj.data.materials.clear()
        obj.data.materials.append(final)
        for layer in [layer for layer in obj.data.uv_layers if layer.name != 'atlas']:
            obj.data.uv_layers.remove(layer)
    triangles = sum(sum(len(p.vertices) - 2 for p in obj.data.polygons) for obj in objects)
    path = os.path.join(OUT, f'{name}.glb')
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_image_format='JPEG',
        export_jpeg_quality=82,
        export_vertex_color='ACTIVE',
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_extras=False,
        export_cameras=False,
        export_lights=False,
    )
    print('PROP', name, 'triangles', triangles, 'bytes', os.path.getsize(path))


# ---- props -------------------------------------------------------------------------------


def wallball():
    """A 6 kg soft medicine ball (about 35 cm) with stitched seams, pivot at its centre."""
    ball = Part('ball', moving=True)
    ball.sphere(0.175, (0, 0, 0), 'ball')
    for axis in ('x', 'y', 'z'):
        ball.torus(0.1755, 0.0035, (0, 0, 0), axis, 'strap')
    return [ball]


def target():
    """A round wall-ball target, 50 cm across, facing the athlete; pivot at its centre."""
    face = Part('target', moving=True)
    face.box((0.56, 0.56, 0.015), (0, 0, -0.02), 'frame', bevel=0.01)
    face.cylinder(0.25, 0.02, (0, 0, 0), 'z', 'white', sides=48)
    face.torus(0.24, 0.012, (0, 0, 0.012), 'z', 'yellow')
    face.cylinder(0.1, 0.024, (0, 0, 0), 'z', 'yellow', sides=40)
    return [face]


def skierg():
    """A SkiErg on its floor stand. Origin on the floor under the column."""
    frame = Part('frame')
    frame.box((1.0, 0.04, 1.25), (0, 0.02, 0.45), 'frame')
    frame.box((0.94, 0.012, 1.17), (0, 0.046, 0.47), 'rubber', bevel=0.004)
    for side in (-1, 1):
        frame.box((0.06, 0.05, 1.32), (side * 0.47, 0.025, 0.45), 'frame')
        frame.box((0.05, 0.06, 0.12), (side * 0.48, 2.34, 0.08), 'frame')
        frame.cylinder(0.055, 0.05, (side * 0.48, 2.3, 0.13), 'x', 'plastic')
        frame.cylinder(0.04, 0.056, (side * 0.48, 2.3, 0.13), 'x', 'steel', sides=24)
    frame.box((0.2, 0.25, 0.14), (0, 0.17, 0), 'frame')
    frame.box((0.09, 2.32, 0.07), (0, 1.2, 0), 'frame', bevel=0.01)
    frame.cylinder(0.25, 0.17, (0, 2.05, 0.02), 'z', 'plastic', sides=48)
    for radius in (0.21, 0.15, 0.09):
        frame.torus(radius, 0.006, (0, 2.05, 0.108), 'z', 'frame')
    frame.cylinder(0.04, 0.03, (0, 2.05, 0.115), 'z', 'steel')
    frame.box((1.02, 0.07, 0.07), (0, 2.36, 0.04), 'frame')
    frame.box((0.04, 0.04, 0.12), (0, 1.52, 0.08), 'frame')
    frame.box((0.21, 0.18, 0.05), (0, 1.52, 0.165), 'plastic', bevel=0.01)
    frame.box((0.15, 0.1, 0.004), (0, 1.535, 0.192), 'screen', bevel=0)
    # The handles hang in line with their cords, gripped like ski poles; pivot mid-grip.
    handle = Part('handle', moving=True)
    handle.cylinder(0.018, 0.13, (0, 0, 0), 'y', 'rubber', sides=20)
    for end in (-1, 1):
        handle.cylinder(0.023, 0.012, (0, end * 0.071, 0), 'y', 'plastic', sides=20)
    handle.torus(0.016, 0.005, (0, 0.093, 0), 'x', 'plastic')
    cord = Part('cord', moving=True)
    cord.cylinder(0.0045, 1, (0, 0.5, 0), 'y', 'rope', sides=8, bevel=0)
    for side, name in ((-1, 'pulley_L'), (1, 'pulley_R')):
        anchor(name, (side * 0.48, 2.27, 0.15))
    anchor('counter', (0, 1.52, 0.2))
    anchor('handle.cord', (0, 0.108, 0))
    return [frame, handle, cord]


def rower():
    """An air rower. Origin on the floor under the flywheel front; the rail runs to +z."""
    frame = Part('frame')
    frame.box((0.6, 0.05, 0.08), (0, 0.03, -0.25), 'frame')
    for side in (-1, 1):
        frame.box((0.06, 0.04, 0.09), (side * 0.3, 0.02, -0.25), 'rubber')
        frame.cylinder(0.045, 0.24, (side * 0.001, 0.55, -0.1), 'x', 'steel')
        for radius in (0.25, 0.14):
            frame.torus(radius, 0.006, (side * 0.113, 0.55, -0.1), 'x', 'frame')
        frame.box((0.12, 0.3, 0.02), (side * 0.11, 0.42, 0.42), 'plastic', rot=(-math.pi / 4, 0, 0))
        frame.box((0.13, 0.04, 0.025), (side * 0.11, 0.46, 0.45), 'strap', rot=(-math.pi / 4, 0, 0))
    frame.box((0.12, 0.42, 0.18), (0, 0.27, -0.12), 'frame', bevel=0.012)
    frame.cylinder(0.3, 0.22, (0, 0.55, -0.1), 'x', 'plastic', sides=48)
    frame.box((0.075, 0.07, 2.5), (0, 0.325, 1.2), 'alloy', bevel=0.008)
    frame.box((0.32, 0.05, 0.2), (0, 0.33, 0.38), 'frame')
    frame.box((0.5, 0.05, 0.07), (0, 0.03, 2.4), 'frame')
    frame.box((0.07, 0.27, 0.07), (0, 0.16, 2.4), 'frame')
    frame.box((0.035, 0.42, 0.035), (0, 0.93, -0.06), 'frame', rot=(0.25, 0, 0))
    frame.box((0.21, 0.18, 0.06), (0, 1.15, -0.01), 'plastic', bevel=0.01)
    frame.box((0.15, 0.1, 0.004), (0, 1.165, 0.022), 'screen', bevel=0)
    frame.box((0.1, 0.05, 0.04), (0, 0.62, 0.06), 'plastic')
    seat = Part('seat', moving=True)
    seat.box((0.3, 0.05, 0.3), (0, -0.025, 0), 'plastic', bevel=0.02)
    seat.box((0.14, 0.05, 0.22), (0, -0.07, 0), 'frame')
    for side in (-1, 1):
        for end in (-1, 1):
            seat.cylinder(0.022, 0.02, (side * 0.05, -0.085, end * 0.08), 'x', 'rubber', sides=16)
    handle = Part('handle', moving=True)
    handle.cylinder(0.016, 0.32, (0, 0, 0), 'x', 'alloy', sides=20)
    for side in (-1, 1):
        handle.cylinder(0.02, 0.13, (side * 0.225, 0, 0), 'x', 'rubber', sides=20)
        handle.cylinder(0.024, 0.01, (side * 0.295, 0, 0), 'x', 'plastic', sides=20)
    handle.box((0.02, 0.02, 0.03), (0, 0, -0.025), 'steel', bevel=0.003)
    chain = Part('chain', moving=True)
    chain.cylinder(0.005, 1, (0, 0.5, 0), 'y', 'steel', sides=8, bevel=0)
    anchor('chain_exit', (0, 0.62, 0.09))
    anchor('counter', (0, 1.165, 0.03))
    anchor('handle.chain', (0, 0, -0.04))
    return [frame, seat, handle, chain]


def sled():
    """A push sled with two poles on the athlete side. Origin on the floor at its centre."""
    frame = Part('sled')
    for side in (-1, 1):
        frame.box((0.08, 0.05, 1.4), (side * 0.45, 0.025, 0), 'steel', bevel=0.01)
        frame.box((0.08, 0.05, 0.2), (side * 0.45, 0.07, -0.76), 'steel', rot=(0.5, 0, 0))
        frame.box((0.08, 0.1, 0.08), (side * 0.43, 0.12, 0.45), 'frame')
        frame.cylinder(0.02, 1.3, (side * 0.43, 0.72, 0.45), 'y', 'frame', sides=20)
        frame.cylinder(0.024, 0.3, (side * 0.43, 1.12, 0.45), 'y', 'rubber', sides=20)
    frame.box((1.0, 0.04, 1.1), (0, 0.075, 0), 'frame')
    frame.box((0.92, 0.01, 1.0), (0, 0.1, 0), 'rubber', bevel=0.003)
    frame.cylinder(0.025, 0.55, (0, 0.37, 0), 'y', 'steel', sides=20)
    frame.cylinder(0.045, 0.06, (0, 0.12, 0), 'y', 'frame', sides=20)
    frame.cylinder(0.018, 0.86, (0, 1.33, 0.45), 'x', 'frame', sides=16)
    frame.torus(0.03, 0.008, (0, 0.16, 0.6), 'x', 'steel')
    plate = Part('plate', moving=True)
    plate.cylinder(0.225, 0.06, (0, 0.03, 0), 'y', 'plate', sides=48, bevel=0.006)
    plate.cylinder(0.06, 0.062, (0, 0.03, 0), 'y', 'steel', sides=24)
    rope = Part('rope', moving=True)
    rope.cylinder(0.016, 1, (0, 0.5, 0), 'y', 'rope', sides=10, bevel=0)
    anchor('grip_L', (-0.43, 1.12, 0.45))
    anchor('grip_R', (0.43, 1.12, 0.45))
    anchor('rope_eye', (0, 0.16, 0.63))
    anchor('plates', (0, 0.12, 0))
    return [frame, plate, rope]


def sandbag():
    """A 20 kg competition sandbag, 70 cm long across the shoulders; pivot at its centre."""
    bag = Part('sandbag', moving=True)
    bag.cylinder(0.15, 0.7, (0, 0, 0), 'x', 'fabric', sides=32, bevel=0.05)
    for x in (-0.21, 0, 0.21):
        bag.torus(0.152, 0.01, (x, 0, 0), 'x', 'strap')
    for side in (-1, 1):
        bag.cylinder(0.11, 0.012, (side * 0.35, 0, 0), 'x', 'strap', sides=32, bevel=0.003)
        bag.torus(0.045, 0.01, (side * 0.11, 0.16, 0), 'x', 'strap')
    return [bag]


def kettlebell():
    """A 24 kg cast kettlebell; pivot in the middle of the handle bar where the hand holds it."""
    bell = Part('kettlebell', moving=True)
    bell.sphere(0.11, (0, -0.215, 0), 'frame', scale=(1, 1.05, 1))
    bell.cylinder(0.075, 0.02, (0, -0.33, 0), 'y', 'frame', sides=32, bevel=0.004)
    bell.torus(0.075, 0.018, (0, -0.075, 0), 'z', 'frame')
    return [bell]


PROPS = {
    'wallball': wallball,
    'target': target,
    'skierg': skierg,
    'rower': rower,
    'sled': sled,
    'sandbag': sandbag,
    'kettlebell': kettlebell,
}

for name, build in PROPS.items():
    if ONLY and name not in ONLY:
        continue
    reset()
    bake_and_export(name, build())
