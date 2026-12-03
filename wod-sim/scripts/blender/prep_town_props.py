"""동네 소품 GLB 를 굽는다 (Quaternius 로우폴리 소품, CC0, Poly Pizza 에서 받음).

실행:
  /opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/prep_town_props.py -- <원본 폴더> <출력 glb>
  원본 폴더에는 lamp4.glb, signal1.glb, car1.glb, suv.glb 가 있어야 한다(받는 곳과 id 는 docs/assets/town-props.md).

만드는 개체(이름은 렌더러가 읽는다, src/render/real/kit.js):
  lamp           가로등. 기둥 높이 약 7 m, 밑동 중심이 원점.
  signal_red     신호등 기둥(차량 신호 머리). 빨간불 상태. 신호등이 바라보는 쪽이 지역 +x.
  signal_green   같은 기둥, 초록불 상태.
  car_sedan      승용차. 앞이 지역 +x, 길이 4.55 m. 차체는 정점 색 알파 1(차 색이 곱해진다), 유리, 바퀴, 등은 알파 0.
  car_suv        SUV. 길이 4.6 m. 같은 규칙.

처리:
  - 장면을 비우고 원본을 가져와 변환을 굽고 한 개체로 합친다. 면은 줄이기(collapse)로 예산에 맞춘다. 바퀴는 따로 더 많이 줄인다.
  - 원본 질감(아틀라스)과 재질 색은 정점 색으로 옮긴다(질감 없이 정점 색만 쓴다). 렌더러의 소품 재질이 정점 색만 읽기 때문이다.
  - 신호등 원본에 붙은 도로명 판 두 장(기둥 곁 가로 면)은 뗀다. 도로명은 코드가 따로 판으로 세운다.
  - 신호 램프(빨강, 노랑, 초록 원반)는 켜진 하나만 밝게 두고 나머지는 어둡게 칠한다.
  - 날카로운 모서리(35도 넘게 꺾임)만 각지고 나머지는 부드러운 법선.
  - 재질은 하나(props, 흰색)이고 이미지는 넣지 않는다.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
from common import export_glb, srgb_dec  # noqa: E402

LAMP_HEIGHT = 7.0
ARM_SHRINK = 0.6
SHARP_DEG = 35.0

# 신호 램프 원반의 원본 아틀라스 색(sRGB 값). 원본 파일이 바뀌면 이 값도 다시 잰다.
LAMP_RED = (0.71, 0.02, 0.09)
LAMP_AMBER = (0.71, 0.67, 0.02)
LAMP_GREEN = (0.37, 0.71, 0.0)
LAMP_DIM = 0.22

# 승용차: 원본 파일, 몸체 재질 이름, 목표 길이(m), 몸체와 바퀴 면 줄이기 비율
CARS = {
    "car_sedan": ("car1.glb", {"Blue", "LightBlue", "White"}, 4.55, 0.42, 0.22),
    "car_suv": ("suv.glb", {"Blue", "LightBlue", "White"}, 4.6, 0.38, 0.22),
}


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for d in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for b in list(d):
            d.remove(b)


def bake_world(o, mw):
    o.parent = None
    o.matrix_world = mw
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def load_meshes(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    mws = {o.name: o.matrix_world.copy() for o in meshes}
    for o in meshes:
        bake_world(o, mws[o.name])
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    return meshes


def weld(o, dist=1e-4):
    """겹친 꼭짓점을 합친다(법선 때문에 쪼개진 꼭짓점이 면 줄이기를 망친다). uv 는 면 모서리마다 따로라 남는다."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(o.data)
    bm.free()
    o.data.update()


def decimate(o, ratio):
    if ratio >= 0.999:
        return
    weld(o)
    bpy.context.view_layer.objects.active = o
    md = o.modifiers.new("dec", "DECIMATE")
    md.decimate_type = "COLLAPSE"
    md.ratio = ratio
    md.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=md.name)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.data.name = name
    return o


def mat_info(m):
    """재질의 (기본 색 rgb 선형, 이미지 또는 None)."""
    img = None
    base = (0.8, 0.8, 0.8)
    if m and m.use_nodes:
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                img = n.image
            if n.type == "BSDF_PRINCIPLED":
                c = n.inputs["Base Color"].default_value
                base = (c[0], c[1], c[2])
    return base, img


def srgb_triplet_to_linear(c):
    return tuple(float(srgb_dec(np.float32(x))) for x in c)


def paint(o, face_color):
    """면마다 face_color(face, mat_name, base_lin, img_rgb_srgb_or_None) -> (r,g,b,a) 선형 색을 정점 색으로 쓴다."""
    me = o.data
    mats = list(me.materials)
    infos = []
    for m in mats:
        base, img = mat_info(m)
        px = None
        if img is not None:
            w, h = img.size
            px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
        infos.append((m.name if m else "", base, px))
    bm = bmesh.new()
    bm.from_mesh(me)
    uvl = bm.loops.layers.uv.active
    col = bm.loops.layers.float_color.new("Col")
    for f in bm.faces:
        name, base, px = infos[f.material_index] if f.material_index < len(infos) else ("", (0.8,) * 3, None)
        srgb = None
        if px is not None and uvl is not None:
            h, w = px.shape[:2]
            u = sum(l[uvl].uv[0] for l in f.loops) / len(f.loops)
            v = sum(l[uvl].uv[1] for l in f.loops) / len(f.loops)
            srgb = tuple(float(x) for x in px[min(h - 1, max(0, int(v * h))), min(w - 1, max(0, int(u * w))), :3])
        c = face_color(f, name, base, srgb)
        for l in f.loops:
            l[col] = c
    bm.to_mesh(me)
    bm.free()
    # 질감 없는 하나의 재질로 바꾼다
    me.materials.clear()
    me.materials.append(make_mat())
    for p in me.polygons:
        p.material_index = 0
    me.color_attributes.active_color = me.color_attributes["Col"]
    me.color_attributes.render_color_index = 0
    for uvname in [u.name for u in me.uv_layers]:
        me.uv_layers.remove(me.uv_layers[uvname])


_MAT = None


def make_mat():
    global _MAT
    if _MAT is None:
        _MAT = bpy.data.materials.new("props")
        _MAT.use_nodes = True
        bsdf = _MAT.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
        bsdf.inputs["Roughness"].default_value = 1.0
        bsdf.inputs["Metallic"].default_value = 0.0
    return _MAT


def finish_normals(o):
    """각진 모서리만 날카롭게, 나머지는 부드럽게."""
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    lim = math.radians(SHARP_DEG)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2:
            e.smooth = e.calc_face_angle(0.0) < lim
        else:
            e.smooth = False
    bm.to_mesh(me)
    bm.free()
    me.update()


def bbox(o):
    vs = [v.co for v in o.data.vertices]
    mn = [min(v[i] for v in vs) for i in range(3)]
    mx = [max(v[i] for v in vs) for i in range(3)]
    return mn, mx


def transform(o, scale=1.0, rot_z_deg=0.0, ground=True, center_xy=True):
    """회전 -> 배율 -> 바닥을 z=0 에, xy 중심을 원점에 둔다(정점에 굽는다)."""
    me = o.data
    me.transform(Matrix.Rotation(math.radians(rot_z_deg), 4, "Z") @ Matrix.Scale(scale, 4))
    mn, mx = bbox(o)
    off = [0.0, 0.0, 0.0]
    if center_xy:
        off[0] = -(mn[0] + mx[0]) / 2
        off[1] = -(mn[1] + mx[1]) / 2
    if ground:
        off[2] = -mn[2]
    me.transform(Matrix.Translation(off))
    me.update()


def near(c, ref, tol=0.04):
    return all(abs(a - b) <= tol for a, b in zip(c, ref))


# ---------------------------------------------------------------- 개체별
def build_lamp(src):
    (o,) = [join(load_meshes(os.path.join(src, "lamp4.glb")), "lamp")]
    decimate(o, 0.55)
    paint(o, lambda f, n, base, srgb: (*(srgb_triplet_to_linear(srgb) if srgb else base), 0.0))
    # 원본 팔(-y 쪽)이 3 m 라 길 쪽으로 너무 멀다. 팔 끝(y < -0.35 m)만 0.6 배로 줄인다.
    o.data.transform(Matrix.Identity(4))
    for v in o.data.vertices:
        if v.co.y < -0.35:
            v.co.y = -0.35 + (v.co.y + 0.35) * ARM_SHRINK
    o.data.update()
    mn, mx = bbox(o)
    # 원본 팔은 -y 로 뻗는다. 팔이 지역 +x 가 되도록 z 로 +90도 돌린다.
    transform(o, scale=LAMP_HEIGHT / (mx[2] - mn[2]), rot_z_deg=90.0, center_xy=False)
    finish_normals(o)
    return o


def strip_name_boards(o):
    """기둥에서 옆으로 뻗은 도로명 판(높이 2.8 ~ 3.6 m, 기둥 축에서 0.2 m 넘게 떨어진 면)을 뗀다."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    kill = []
    for f in bm.faces:
        c = f.calc_center_median()
        if 2.8 <= c.z <= 3.6 and math.hypot(c.x, c.y) > 0.2:
            kill.append(f)
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bm.to_mesh(o.data)
    bm.free()


def build_signal(src, lit):
    o = join(load_meshes(os.path.join(src, "signal1.glb")), f"signal_{lit}")
    strip_name_boards(o)
    decimate(o, 0.7)

    def color(f, n, base, srgb):
        rgb = srgb if srgb else (*base,)
        lin = srgb_triplet_to_linear(rgb)
        k = 1.0
        if srgb:
            if near(srgb, LAMP_RED):
                k = 1.0 if lit == "red" else LAMP_DIM
            elif near(srgb, LAMP_GREEN):
                k = 1.0 if lit == "green" else LAMP_DIM
            elif near(srgb, LAMP_AMBER, 0.03):
                k = LAMP_DIM
        return (lin[0] * k, lin[1] * k, lin[2] * k, 0.0)

    paint(o, color)
    # 원본은 -y 쪽이 앞(Blender). 앞이 +x 가 되도록 z 로 +90도 돌린다.
    # 기둥 축이 원점이라 xy 는 맞추지 않는다(머리가 한쪽으로 쏠려 있다).
    transform(o, scale=1.0, rot_z_deg=90.0, center_xy=False)
    finish_normals(o)
    return o


def build_car(src, name):
    fname, body_mats, length, body_ratio, wheel_ratio = CARS[name]
    meshes = load_meshes(os.path.join(src, fname))
    body = [m for m in meshes if "Wheel" not in m.name]
    wheels = [m for m in meshes if "Wheel" in m.name]
    for m in body:
        decimate(m, body_ratio)
    for m in wheels:
        decimate(m, wheel_ratio)
    o = join(body + wheels, name)
    mn, mx = bbox(o)
    zspan = max(1e-6, mx[2] - mn[2])

    def color(f, n, base, srgb):
        if n in body_mats:
            # 차체: 아래쪽을 어둡게(0.72), 지붕 쪽을 밝게(1.04). 차 색은 렌더러가 곱한다.
            z = f.calc_center_median().z
            k = 0.72 + 0.32 * (z - mn[2]) / zspan
            return (k, k, k, 1.0)
        return (*base, 0.0)

    paint(o, color)
    # 원본은 -y 쪽이 앞. 앞이 +x 가 되도록 돌리고 길이를 맞춘다.
    ln = mx[1] - mn[1]
    transform(o, scale=length / ln, rot_z_deg=90.0)
    finish_normals(o)
    return o


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    src, out = argv[0], argv[1]
    clear_scene()
    made = [
        build_lamp(src),
        build_signal(src, "red"),
        build_signal(src, "green"),
        build_car(src, "car_sedan"),
        build_car(src, "car_suv"),
    ]
    for o in made:
        mn, mx = bbox(o)
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        print("PART", o.name, "tris", tris, "size", [round(b - a, 2) for a, b in zip(mn, mx)], "min", [round(v, 2) for v in mn])
    export_glb(made, out, quality=88, export_vertex_color="ACTIVE", export_all_vertex_colors=False)


main()
