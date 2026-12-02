"""Bake first-person athlete arms from a rigged base character.

Source models (CC0, no login): Grab3D "Man Base Mesh" and "Woman Base Mesh", rigged GLB.
  https://grab3d.com/dl/man-base-character-rigged/man-base-character-rigged.glb
  https://grab3d.com/dl/woman-base-character-rigged/woman-base-character-rigged.glb

Usage:
  blender -b --python scripts/bake-arms.py -- <in.glb> <out.glb> [triangles] [texture px]

Keeps only the vertices driven by the arm bones, adds finger and thumb bones per hand so the
game can wrap the hands around equipment (the source rig has none), decimates to the triangle
budget, shrinks the textures and exports a skinned GLB in the rest (A) pose without animations.
"""

import sys

import bpy
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1 :]
SOURCE, TARGET = ARGS[0], ARGS[1]
TRIANGLES = int(ARGS[2]) if len(ARGS) > 2 else 6000
TEXTURE = int(ARGS[3]) if len(ARGS) > 3 else 1024
ARM_BONES = {
    f'{side}{part}'
    for side in ('Left', 'Right')
    for part in ('Arm', 'ForeArm', 'Hand', 'Fingers', 'FingerMid', 'FingerTips', 'Thumb', 'ThumbTip')
}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SOURCE)
armature = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH' and o.vertex_groups)
for o in list(bpy.data.objects):
    if o not in (armature, mesh):
        bpy.data.objects.remove(o)
armature.animation_data_clear()
for action in list(bpy.data.actions):
    bpy.data.actions.remove(action)
for bone in armature.pose.bones:
    bone.matrix_basis.identity()

# Drop every vertex whose strongest bone is not an arm bone.
names = {g.index: g.name for g in mesh.vertex_groups}
drop = [
    v.index
    for v in mesh.data.vertices
    if not v.groups or names[max(v.groups, key=lambda g: g.weight).group] not in ARM_BONES
]
bpy.context.view_layer.objects.active = mesh
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.object.mode_set(mode='OBJECT')
for i in drop:
    mesh.data.vertices[i].select = True
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.delete(type='VERT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.0001)
bpy.ops.object.mode_set(mode='OBJECT')



def smooth(edge0, edge1, x):
    k = min(max((x - edge0) / (edge1 - edge0), 0), 1)
    return k * k * (3 - 2 * k)


def add_fingers(side, sign):
    """Three bones curl the four fingers together and two bend the thumb.

    Hand frame: a runs from the wrist to the fingertips, n is the palm normal (the palms face
    the thighs in the A-pose) and s = a x n runs across the knuckles, thumb on the sign side.
    Needs the seams merged first so the mesh connectivity shows where the thumb splits off.
    """
    names = {g.index: g.name for g in mesh.vertex_groups}
    world = armature.matrix_world
    wrist = world @ armature.data.bones[side + 'Hand'].head_local
    points = {
        v.index: mesh.matrix_world @ v.co
        for v in mesh.data.vertices
        if v.groups and names[max(v.groups, key=lambda g: g.weight).group] == side + 'Hand'
    }
    centre = sum(points.values(), Vector()) / len(points)
    a = (centre - wrist).normalized()
    inward = Vector((sign, 0, 0))
    n = (inward - a * inward.dot(a)).normalized()
    s = a.cross(n)
    frame = {
        i: ((p - wrist).dot(a), sign * (p - wrist).dot(s), (p - wrist).dot(n))
        for i, p in points.items()
    }
    tip = max(f[0] for f in frame.values())
    links = {i: [] for i in points}
    for edge in mesh.data.edges:
        x, y = edge.vertices
        if x in links and y in links:
            links[x].append(y)
            links[y].append(x)

    def pieces(level):
        keep = {i for i, f in frame.items() if f[0] > level}
        seen, found = set(), []
        for i in keep:
            if i in seen:
                continue
            stack, piece = [i], []
            seen.add(i)
            while stack:
                j = stack.pop()
                piece.append(j)
                for k in links[j]:
                    if k in keep and k not in seen:
                        seen.add(k)
                        stack.append(k)
            found.append(piece)
        return sorted(found, key=len, reverse=True)

    # Cut the hand higher and higher until the thumb comes off as its own piece on the
    # thumb side of the palm; the fingers bend from that height.
    thumb, cut = set(), 0.5
    while cut < 0.75 and not thumb:
        for piece in pieces(cut * tip)[1:]:
            side_mean = sum(frame[j][1] for j in piece) / len(piece)
            palm_mean = sum(frame[j][2] for j in piece) / len(piece)
            if side_mean > 0.02 and palm_mean > 0:
                thumb = set(piece)
                break
        else:
            cut += 0.025
    if not thumb:
        raise SystemExit(f'No thumb found on the {side} hand')
    knuckle = cut * tip
    # Finger joints at typical phalanx proportions: proximal 46 %, middle 29 %, distal 25 %.
    middle = knuckle + 0.46 * (tip - knuckle)
    distal = knuckle + 0.75 * (tip - knuckle)

    def is_thumb(i):
        return i in thumb

    def centre_at(level):
        near = [points[i] for i, f in frame.items() if abs(f[0] - level) < 0.006 and not is_thumb(i)]
        return sum(near, Vector()) / len(near)

    # The thumb bends where it leaves the palm and again half way to its tip.
    root = [points[i] for i in thumb if frame[i][0] < knuckle + 0.008]
    thumb_base = sum(root, Vector()) / len(root)
    thumb_tip = max((points[i] for i in thumb), key=lambda p: (p - thumb_base).length)
    thumb_axis = (thumb_tip - thumb_base).normalized()
    thumb_length = (thumb_tip - thumb_base).length
    thumb_joint = thumb_base + thumb_axis * (0.5 * thumb_length)

    to_local = world.inverted()
    bpy.context.view_layer.objects.active = armature
    bpy.ops.object.mode_set(mode='EDIT')
    bones = armature.data.edit_bones

    def bone(name, at, direction, parent):
        b = bones.new(side + name)
        b.head = to_local @ at
        b.tail = to_local @ (at + direction * 0.02)
        b.parent = parent
        return b

    parent = bones[side + 'Hand']
    for name, level in (('Fingers', knuckle), ('FingerMid', middle), ('FingerTips', distal)):
        parent = bone(name, centre_at(level), a, parent)
    thumb_bone = bone('Thumb', thumb_base, thumb_axis, bones[side + 'Hand'])
    bone('ThumbTip', thumb_joint, thumb_axis, thumb_bone)
    bpy.ops.object.mode_set(mode='OBJECT')

    hand = mesh.vertex_groups[side + 'Hand']
    groups = [
        mesh.vertex_groups.new(name=side + name)
        for name in ('Fingers', 'FingerMid', 'FingerTips', 'Thumb', 'ThumbTip')
    ]
    for i, (t, _, _) in frame.items():
        if is_thumb(i):
            along = (points[i] - thumb_base).dot(thumb_axis)
            joint = 0.5 * thumb_length
            ramps = [smooth(-0.004, 0.008, along), smooth(joint - 0.006, joint + 0.006, along)]
            chain = groups[3:]
        else:
            ramps = [smooth(level - 0.012, level + 0.012, t) for level in (knuckle, middle, distal)]
            chain = groups[:3]
        if ramps[0] <= 0:
            continue
        # Each ramp hands the vertex on from one bone to the next one along the digit.
        weight = hand.weight(i)
        hand.add([i], weight * (1 - ramps[0]), 'REPLACE')
        for k, group in enumerate(chain):
            share = ramps[k] - (ramps[k + 1] if k + 1 < len(ramps) else 0)
            group.add([i], weight * share, 'REPLACE')
    print(
        f'FINGERS {side} tip={tip:.3f} knuckle={knuckle:.3f} thumb={len(thumb)} '
        f'thumb_length={thumb_length:.3f}'
    )


add_fingers('Left', -1)
add_fingers('Right', 1)
bpy.context.view_layer.objects.active = mesh

triangles = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
if triangles > TRIANGLES:
    decimate = mesh.modifiers.new('decimate', 'DECIMATE')
    decimate.ratio = TRIANGLES / triangles
    decimate.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=decimate.name)
for group in list(mesh.vertex_groups):
    if group.name not in ARM_BONES:
        mesh.vertex_groups.remove(group)

# The game lights the arms itself, so only the base colour texture ships.
for material in bpy.data.materials:
    if not material.node_tree:
        continue
    for link in list(material.node_tree.links):
        if link.to_node.type == 'BSDF_PRINCIPLED' and link.to_socket.name != 'Base Color':
            material.node_tree.links.remove(link)

for image in bpy.data.images:
    if image.size[0] > TEXTURE:
        image.scale(TEXTURE, TEXTURE)

bpy.ops.export_scene.gltf(
    filepath=TARGET,
    export_format='GLB',
    export_skins=True,
    export_animations=False,
    export_morph=False,
    export_tangents=False,
    export_image_format='JPEG',
    export_jpeg_quality=82,
    export_yup=True,
)
final = sum(len(p.vertices) - 2 for p in mesh.data.polygons)
print(f'BAKED {TARGET} triangles={final} from={triangles} texture={TEXTURE}')
