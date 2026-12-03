"""머리카락 GLB 를 굽는다 (Quaternius Universal Base Characters 무료판, CC0).

실행:
  /opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/prep_hair.py -- <Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal) 폴더> <출력 glb>

처리:
  - 머리 뼈에 묶인 원본 6종 중 Buzzed, SimpleParted, Long, Buns 와 눈썹(Eyebrows_Regular)을 쓴다.
  - 가져온 메시는 몸이 묶는 자세(T 포즈)의 월드 위치에 있다. 아마추어는 버리고 그 위치를 메시에 굽는다.
    코드가 머리 뼈 로컬로 옮겨 머리 뼈에 붙인다(스키닝 없는 단단한 메시).
  - Long 과 Buns 는 여자 머리 높이에 맞춰져 있어 남자 머리 높이로 올린다(FEMALE_FIT).
  - 단발(bob)은 Long 을 턱 높이 평면으로 잘라 만든다(자른 단면은 양면 재질이라 속이 비어 보이지 않는다).
  - 모든 머리 모양에 눈썹을 합친다(드로우콜 하나). 'none' 은 눈썹만이다.
  - 머리 텍스처는 회색 줄기 무늬라 재질 색(material.color)을 곱해 머리 색을 낸다. 어두워지지 않게 평균 밝기를 끌어올리고
    파랗게 치우친 색은 회색으로 만든다. 1024x1024 로 줄이고 노멀 맵은 쓰지 않는다.
  - 노드 이름은 Hair_<style>, 재질은 Hair1(buzz, short, none) 과 Hair2(bob, long, buns).
  - GLB 는 이미지를 WEBP 로 넣는다(EXT_texture_webp).
"""
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

TEX_SIZE = 1024
WEBP_QUALITY = 85
# 텍스처 평균 밝기(감마 값). 재질 색을 곱하므로 높게 둔다.
TEX_MEAN = 0.88
# 여자 머리에 맞춘 원본을 남자 머리로 옮기는 값(m). Buzzed 와 BuzzedFemale 의 높이 차이에서 쟀다.
FEMALE_FIT = Vector((0.0, 0.0, 0.043))  # Blender 는 z 가 위
BOB_CUT_Y = 1.62  # 단발을 자르는 높이(m, 월드 위)

# 머리 모양 이름 -> (원본 파일, 재질, 옮김, 자를 높이)
STYLES = {
    "buzz": ("Hair_Buzzed", "Hair1", None, None),
    "short": ("Hair_SimpleParted", "Hair1", None, None),
    "bob": ("Hair_Long", "Hair2", FEMALE_FIT, BOB_CUT_Y),
    "long": ("Hair_Long", "Hair2", FEMALE_FIT, None),
    "buns": ("Hair_Buns", "Hair2", FEMALE_FIT, None),
    "none": (None, "Hair1", None, None),
}
EYEBROWS = "Eyebrows_Regular"
TEXTURES = {"Hair1": "T_Hair_1_BaseColor", "Hair2": "T_Hair_2_BaseColor"}


def parse_args():
    argv = sys.argv
    if "--" not in argv or len(argv) < argv.index("--") + 3:
        raise SystemExit("사용법: blender -b --factory-startup -P prep_hair.py -- <원본 폴더> <출력 glb>")
    i = argv.index("--")
    return argv[i + 1], argv[i + 2]


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.armatures):
        for item in list(coll):
            coll.remove(item)


def import_mesh(folder, name):
    """원본 gltf 하나를 가져와 월드 위치를 메시에 굽고 메시 오브젝트만 돌려준다."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(folder, name + ".gltf"))
    new = [o for o in bpy.data.objects if o not in before]
    mesh = next(o for o in new if o.type == "MESH")
    world = mesh.matrix_world.copy()
    mesh.data.transform(world)
    mesh.parent = None
    mesh.matrix_world.identity()
    mesh.vertex_groups.clear()
    for mod in list(mesh.modifiers):
        mesh.modifiers.remove(mod)
    for o in new:
        if o is not mesh:
            bpy.data.objects.remove(o, do_unlink=True)
    return mesh


def bounds(obj):
    pts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    lo = Vector((min(p[i] for p in pts) for i in range(3)))
    hi = Vector((max(p[i] for p in pts) for i in range(3)))
    return lo, hi


def cut_below(obj, height):
    """월드 위(y 위, Blender z) height 보다 아래를 잘라 낸다."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(
        bm,
        geom=geom,
        plane_co=(0, 0, height),
        plane_no=(0, 0, 1),
        clear_inner=True,
        clear_outer=False,
    )
    bm.to_mesh(obj.data)
    bm.free()


def normalize_texture(image):
    """회색 줄기 무늬로 바꾸고 평균 밝기를 TEX_MEAN 으로 맞춘다."""
    w, h = image.size
    px = np.array(image.pixels[:], dtype=np.float32).reshape(-1, 4)
    lum = px[:, 0] * 0.2126 + px[:, 1] * 0.7152 + px[:, 2] * 0.0722
    lum = np.clip(lum * (TEX_MEAN / max(lum.mean(), 1e-4)), 0.0, 1.0)
    px[:, 0] = lum
    px[:, 1] = lum
    px[:, 2] = lum
    px[:, 3] = 1.0
    image.pixels = px.ravel().tolist()
    if w > TEX_SIZE or h > TEX_SIZE:
        image.scale(TEX_SIZE, TEX_SIZE)
    image.pack()


def make_material(name, texture_path):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    nt = mat.node_tree
    for n in list(nt.nodes):
        if n.type != "OUTPUT_MATERIAL":
            nt.nodes.remove(n)
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.55
    tex = nt.nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(texture_path)
    img.colorspace_settings.name = "sRGB"
    normalize_texture(img)
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def main():
    folder, dst = parse_args()
    clear_scene()
    mats = {k: make_material(k, os.path.join(folder, v + ".png")) for k, v in TEXTURES.items()}

    results = []
    for style, (src, mat_name, shift, cut) in STYLES.items():
        brow = import_mesh(folder, EYEBROWS)
        parts = [brow]
        if src:
            hair = import_mesh(folder, src)
            if shift is not None:
                hair.data.transform(Matrix.Translation(shift))
            if cut is not None:
                cut_below(hair, cut)
            parts.append(hair)
        bpy.ops.object.select_all(action="DESELECT")
        for p in parts:
            p.data.materials.clear()
            p.data.materials.append(mats[mat_name])
            p.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        if len(parts) > 1:
            bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.name = "Hair_" + style
        obj.data.name = "Hair_" + style
        # 쓰지 않는 층은 지운다
        me = obj.data
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[-1])
        while len(me.color_attributes) > 0:
            me.color_attributes.remove(me.color_attributes[0])
        results.append(obj)

    for o in results:
        lo, hi = bounds(o)
        print("HAIR", o.name, len(o.data.vertices), "v", [round(c, 3) for c in lo], [round(c, 3) for c in hi])

    bpy.ops.object.select_all(action="DESELECT")
    for o in results:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=dst,
        use_selection=True,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=WEBP_QUALITY,
        export_yup=True,
        export_apply=False,
        export_skins=False,
        export_animations=False,
        export_morph=False,
        export_cameras=False,
        export_lights=False,
        export_vertex_color="NONE",
        export_materials="EXPORT",
        export_unused_images=False,
    )
    print("WROTE", dst)


main()
