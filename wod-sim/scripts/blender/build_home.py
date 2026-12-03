"""집 안 가구 GLB(home.glb)를 Kenney Furniture Kit(CC0)에서 골라 굽는 스크립트.

실행:
  blender -b --factory-startup -P scripts/blender/build_home.py -- --src <Models 폴더> --out public/models/home.glb

가구마다 노드 하나(이름 = ITEMS 의 키)로 내보낸다. 코드(render/home.js)가 이름으로 찾아 복제해 놓는다.
- 단위 미터, Y 위, 앞면이 +Z. 원점은 바닥(y=0)이고, pivot 이 "back" 이면 뒷면 가운데(벽에 붙여 놓기 쉽게),
  "center" 면 발자국 가운데다.
- 재질은 색 이름별로 하나씩 합친다(원본 mtl 의 Kd 는 sRGB 값이라 선형으로 바꿔 쓴다). 텍스처는 없다.
"""
import argparse
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import common as C  # noqa: E402

KIT_SCALE = 0.2  # 원본 1 칸 = 0.2 m (문 높이 10.1 칸 = 2.02 m, 벽 12.9 칸 = 2.6 m)

# 이름: (파일, 배율, pivot, 색 바꾸기). 배율은 숫자 하나 또는 (x, y, z) — 숫자는 KIT_SCALE 에 곱하지 않는 최종 배율이다.
ITEMS = {
    "Bed": ("bedDouble", KIT_SCALE, "back", {"carpet": "#3f9aa6"}),
    "Sofa": ("loungeSofa", KIT_SCALE * 1.05, "back", {"carpet": "#7fa6d6"}),
    "Fridge": ("kitchenFridge", KIT_SCALE, "back", {}),
    "KitchenCabinet": ("kitchenCabinet", KIT_SCALE, "back", {}),
    "KitchenSink": ("kitchenSink", KIT_SCALE, "back", {}),
    "KitchenStove": ("kitchenStoveElectric", KIT_SCALE, "back", {}),
    "Dresser": ("cabinetTelevision", KIT_SCALE * 0.95, "back", {}),
    # 러그는 발자국 1 x 1 m, 두께 0.02 m 로 맞춘다. 코드가 가로세로를 늘린다.
    "Rug": ("rugRectangle", (1 / 15.7, 0.02 / 0.1, 1 / 9.2), "center", {}),
    "Plant": ("pottedPlant", KIT_SCALE * 0.85, "center", {}),
    "TableLamp": ("lampRoundTable", KIT_SCALE, "center", {}),
    "Books": ("books", KIT_SCALE, "center", {}),
    "Pillow": ("pillow", KIT_SCALE, "center", {"carpet": "#f0b84a"}),
    "CoatRack": ("coatRackStanding", KIT_SCALE, "center", {}),
}

# mtl 재질 이름별 거칠기와 금속성(원본은 전부 같은 값이라 보기 좋게 고른다)
ROUGH = {"metal": 0.5, "metalLight": 0.5, "metalMedium": 0.5, "metalDark": 0.6, "glass": 0.15, "lamp": 0.8}


def hex_to_lin(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(float(x) for x in C.srgb_dec(c))


_mats = {}


def shared_mat(base, kd, override):
    """색 이름(과 바꾼 색)별로 하나만 만든다."""
    key = (base, override)
    if key not in _mats:
        col = hex_to_lin(override) if override else tuple(float(x) for x in C.srgb_dec(list(kd[:3])))
        name = f"M_{base}" + (f"_{override.lstrip('#')}" if override else "")
        _mats[key] = C.mat_simple(name, col, ROUGH.get(base, 0.85), 0.0)
    return _mats[key]


def build(name, spec, src):
    obj_file, scale, pivot, recolor = spec
    before = set(bpy.data.objects)
    bpy.ops.wm.obj_import(filepath=os.path.join(src, obj_file + ".obj"))
    new = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    for o in bpy.data.objects:  # 가져오기가 만든 빈 객체는 지운다
        if o not in before and o.type != "MESH":
            bpy.data.objects.remove(o)
    # 재질 합치기
    for o in new:
        for i, slot in enumerate(o.material_slots):
            old = slot.material
            base = old.name.split(".")[0]
            kd = old.diffuse_color if old.node_tree is None else old.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value
            # 원본 Kd(sRGB 값)는 가져오기가 그대로 base color 에 넣는다
            slot.material = shared_mat(base, tuple(kd), recolor.get(base))
    from mathutils import Matrix
    for o in new:  # 가져오기가 준 축 회전을 꼭짓점에 굽는다(그러면 Blender Z 위, 앞면 -Y 가 된다)
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
    o = C.join_objects(new, name) if len(new) > 1 else new[0]
    o.name = name
    o.data.name = name
    sx, sy, sz = scale if isinstance(scale, tuple) else (scale, scale, scale)
    me = o.data
    # Blender 좌표(Z 위, 앞면 -Y)로 이미 와 있다. 배율을 굽고 pivot 을 옮긴다.
    for v in me.vertices:
        v.co.x *= sx
        v.co.y *= sz
        v.co.z *= sy
    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    cx = (min(xs) + max(xs)) / 2
    cy = (min(ys) + max(ys)) / 2 if pivot == "center" else max(ys)  # Blender +Y = 뒤(glTF -Z)
    for v in me.vertices:
        v.co.x -= cx
        v.co.y -= cy
        v.co.z -= min(zs)
    o.location = (0, 0, 0)
    o.rotation_euler = (0, 0, 0)
    o.scale = (1, 1, 1)
    me.update()
    for p in me.polygons:
        p.use_smooth = False
    return o, (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    objs = []
    for name, spec in ITEMS.items():
        o, (w, d, h) = build(name, spec, a.src)
        objs.append(o)
        print(f"ITEM {name}: 폭 {w:.2f} 깊이 {d:.2f} 높이 {h:.2f} m, 삼각형 {C.tri_count(o.data)}")
    C.export_glb(objs, a.out)


main()
