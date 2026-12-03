"""박스 운동 기구(CC0 원본)를 한 GLB 로 굽는다. 모양은 원본 그대로 쓰고 색과 자리만 정한다.

원본은 저장소 밖에 둔다(docs/assets/box-gear.md 에 받는 곳과 라이선스가 있다).
  blender -b --factory-startup -P prep_box_gear.py -- <polytoon/fbx> <polytoon/tex.png> <polypizza 폴더> <out.glb>
Polytoon 은 색을 재질이 아니라 색표 그림의 UV 위치로 고르므로, 면마다 그 자리의 밝기를 읽어
어두움 / 중간 / 밝음 세 칸으로 나눠 우리 재질에 짝지어 준다.
"""
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Euler, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
FBX_DIR, TEX, PP_DIR, OUT = argv[:4]


def lin(c):
    """#rrggbb 를 선형 RGBA 로."""
    c = c.lstrip("#")
    v = [int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in v) + (1,)


bpy.ops.wm.read_factory_settings(use_empty=True)

# 재질: 이름 -> (색, 거칠기, 금속)
MATS = {
    "GearBlack": ("#26272b", 0.55, 0.55),
    "GearSteel": ("#8a8d93", 0.4, 0.8),
    "GearYellow": ("#e8a91c", 0.5, 0.1),
    "GearRed": ("#a8342a", 0.55, 0.3),
    "GearPly": ("#d9b98a", 0.75, 0.0),
    "GearPad": ("#1f2024", 0.8, 0.0),
    "GearBall": ("#c8472f", 0.7, 0.0),
    "GearRubber": ("#18181a", 0.9, 0.0),
}
M = {}
for name, (col, rough, metal) in MATS.items():
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin(col)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    M[name] = m

# 항목: 노드 이름, 원본, 목표 크기(축, m), 자리(게임 x, z), 방향(rad), 어두움/중간/밝음 재질
# 게임 좌표는 위가 -z. Blender 로는 y = -z 다(내보내면 three 의 z 로 돌아온다).
ITEMS = [
    ("SquatRig", "Squat_Station.FBX", ("z", 2.5), (-3.2, 0.45), math.pi / 2, ("GearRed", "GearSteel", "GearYellow")),
    ("PlyoBoxA", "Plyo Box.FBX", ("z", 0.6), (-1.7, 3.85), 0.12, ("GearPly", "GearPly", "GearPly")),
    ("PlyoBoxB", "Plyo Box.FBX", ("z", 0.5), (-0.95, 3.9), -0.1, ("GearPly", "GearPly", "GearPly")),
    ("Bench", "Bench.FBX", ("y", 1.5), (4.05, 1.15), 0.0, ("GearBlack", "GearSteel", "GearPad")),
    ("WallBall", "Ball.FBX", ("z", 0.34), (3.55, 2.15), 0.0, ("GearBall", "GearBall", "GearBall")),
]
PP_ITEMS = [
    ("Tires", "mmq7GmG1AK.glb", ("x", 1.1), (-3.2, 3.9), 0.4),
    ("DumbbellA", "PW9q10xh5g.glb", ("x", 0.4), (3.75, 2.55), 0.5),
    ("DumbbellB", "PW9q10xh5g.glb", ("x", 0.4), (3.85, 2.85), -0.3),
]

img = bpy.data.images.load(TEX)
TW, TH = img.size
px = np.array(img.pixels[:]).reshape(TH, TW, 4)
root = bpy.data.objects.new("Gear", None)
bpy.context.scene.collection.objects.link(root)


def imported(call):
    before = set(bpy.data.objects)
    call()
    return [o for o in bpy.data.objects if o not in before]


def bake_transform(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def world_bbox(objs):
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def place(name, objs, axis, size, at, yaw):
    """바닥 가운데를 원점으로 옮기고, 한 축 길이를 맞춘 뒤 자리와 방향을 준다."""
    holder = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(holder)
    for o in objs:
        if o.parent is not None:
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw
    meshes = [o for o in objs if o.type == "MESH"]
    for o in objs:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    bake_transform(meshes)
    lo, hi = world_bbox(meshes)
    k = size / (hi["xyz".index(axis)] - lo["xyz".index(axis)])
    c = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for o in meshes:
        o.parent = holder
        o.location = (o.location - c) * k
        o.scale = (k, k, k)
    holder.rotation_euler = Euler((0, 0, yaw))
    holder.location = (at[0], -at[1], 0)
    holder.parent = root
    bake_transform(meshes)
    return meshes


def recolor(me, mats):
    """색표에서 면마다 밝기를 읽어 세 칸(어두움 < 0.4, 중간 < 0.7, 밝음)으로 나눈다."""
    me.materials.clear()
    for n in mats:
        me.materials.append(M[n])
    uv = me.uv_layers.active.data
    for p in me.polygons:
        u = np.mean([uv[i].uv[0] for i in p.loop_indices])
        v = np.mean([uv[i].uv[1] for i in p.loop_indices])
        c = px[min(TH - 1, max(0, int(v * TH))), min(TW - 1, max(0, int(u * TW)))][:3]
        y = float(np.mean(c) ** (1 / 2.2))
        p.material_index = 0 if y < 0.5 else (1 if y < 0.78 else 2)


for name, f, (axis, size), at, yaw, mats in ITEMS:
    objs = imported(lambda f=f: bpy.ops.import_scene.fbx(filepath=os.path.join(FBX_DIR, f)))
    for o in objs:
        if o.type == "MESH":
            recolor(o.data, mats)
    place(name, objs, axis, size, at, yaw)

for name, f, (axis, size), at, yaw in PP_ITEMS:
    objs = imported(lambda f=f: bpy.ops.import_scene.gltf(filepath=os.path.join(PP_DIR, f)))
    place(name, objs, axis, size, at, yaw)

bpy.ops.object.select_all(action="DESELECT")
bpy.data.images.remove(img)

bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", export_apply=True, export_yup=True,
    export_image_format="WEBP", use_selection=False,
)
print("OK", OUT, os.path.getsize(OUT))
