"""운동선수 캐릭터 GLB 를 굽는다 (Quaternius Universal Base Characters 무료판, CC0).

실행:
  /opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/prep_athlete.py -- <입력 gltf> <출력 glb>

처리:
  - 몸(SuperHero_Male)과 눈(Eyes)만 가져온다. 눈썹(머리카락 재질을 쓴다)과 가져오기가 만든 기본 큐브 등은 지운다.
  - 리그(뼈 65개, 이름과 계층 그대로)를 유지한다. 아마추어 오브젝트는 Armature, 메시는 Body, Eyes.
  - 팔(upperarm, lowerarm)을 뼈 길이 방향으로만 ARM_LENGTH_SCALE 배 늘린다. 손과 손가락은 그대로다.
  - 몸 텍스처(basecolor, normal, roughness)를 1024x1024 로 줄이고, 눈은 basecolor 만 쓴다.
  - 원본 roughness 텍스처는 B 채널이 255 라 그대로 쓰면 피부가 금속이 된다. 금속성은 0 으로 못 박는다.
  - 쓰지 않는 UV 층과 꼭짓점 색은 지운다.
  - GLB 는 이미지를 WEBP 로 넣는다(EXT_texture_webp).
"""
import sys

import bpy

TEX_SIZE = 1024
EYE_TEX_SIZE = 256
# 팔 길이 배율. 어깨(upperarm 머리)에서 손목(hand 머리)까지 원본 0.4945 m 를 약 0.56 m 로 늘린다.
ARM_LENGTH_SCALE = 1.133
WEBP_QUALITY = 85


def parse_args():
    argv = sys.argv
    if "--" not in argv or len(argv) < argv.index("--") + 3:
        raise SystemExit("사용법: blender -b --factory-startup -P prep_athlete.py -- <입력 gltf> <출력 glb>")
    i = argv.index("--")
    return argv[i + 1], argv[i + 2]


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.cameras, bpy.data.lights):
        for item in list(coll):
            coll.remove(item)


def delete_object(obj):
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    if data is not None and getattr(data, "users", 1) == 0 and isinstance(data, bpy.types.Mesh):
        bpy.data.meshes.remove(data)


def shrink(image, size):
    if image.size[0] > size or image.size[1] > size:
        image.scale(size, size)
    # 픽셀을 메모리에 확정한다(내보내기가 이 픽셀로 WEBP 를 만든다)
    image.pack()


def clean_material(mat, new_name, size, drop_normal):
    mat.name = new_name
    nt = mat.node_tree
    principled = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    # 금속성 0 으로 못 박는다
    for link in list(principled.inputs["Metallic"].links):
        nt.links.remove(link)
    principled.inputs["Metallic"].default_value = 0.0
    if drop_normal:
        for link in list(principled.inputs["Normal"].links):
            normal_node = link.from_node
            nt.links.remove(link)
            for l2 in list(normal_node.inputs["Color"].links):
                img_node = l2.from_node
                nt.links.remove(l2)
                if img_node.type == "TEX_IMAGE":
                    nt.nodes.remove(img_node)
            nt.nodes.remove(normal_node)
    for n in nt.nodes:
        if n.type == "TEX_IMAGE" and n.image is not None and n.image.size[0] > 0:
            shrink(n.image, size)


def lengthen_arms(arm, meshes, factor):
    """upperarm 과 lowerarm 을 뼈 길이 방향(로컬 Y)으로만 factor 배 늘린다.

    포즈 모드에서 늘리고, 늘어난 모양을 메시에 굽고(Armature 모디파이어 적용), 포즈를 휴식 포즈로 적용한다.
    손(hand)과 손가락은 크기를 그대로 두려고 lowerarm 과 hand 의 스케일 상속을 끈다.
    뼈 이름, 계층, 회전은 바뀌지 않는다.
    """
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="POSE")
    for side in ("l", "r"):
        for nm in (f"upperarm_{side}", f"lowerarm_{side}"):
            arm.pose.bones[nm].scale = (1.0, factor, 1.0)
        for nm in (f"lowerarm_{side}", f"hand_{side}"):
            arm.data.bones[nm].inherit_scale = "NONE"
    bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")

    # 늘어난 자세를 메시에 굽는다
    for o in meshes:
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        for mod in [m for m in o.modifiers if m.type == "ARMATURE"]:
            bpy.ops.object.modifier_apply(modifier=mod.name)

    # 포즈를 휴식 포즈로 만든다
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.armature_apply(selected=False)
    for pb in arm.pose.bones:
        pb.scale = (1.0, 1.0, 1.0)
    for side in ("l", "r"):
        for nm in (f"lowerarm_{side}", f"hand_{side}"):
            arm.data.bones[nm].inherit_scale = "FULL"
    bpy.ops.object.mode_set(mode="OBJECT")

    # 메시를 다시 아마추어에 묶는다
    for o in meshes:
        mod = o.modifiers.new(name="Armature", type="ARMATURE")
        mod.object = arm
        o.parent = arm


def main():
    src, dst = parse_args()
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=src)

    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    body = bpy.data.objects["SuperHero_Male"]
    eyes = bpy.data.objects["Eyes"]
    keep = {arm, body, eyes}
    for o in list(bpy.data.objects):
        if o not in keep:
            delete_object(o)

    arm.name = "Armature"
    arm.data.name = "Armature"
    body.name = "Body"
    body.data.name = "Body"
    eyes.name = "Eyes"
    eyes.data.name = "Eyes"

    lengthen_arms(arm, [body, eyes], ARM_LENGTH_SCALE)

    for o in (body, eyes):
        me = o.data
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[-1])
        while len(me.color_attributes) > 0:
            me.color_attributes.remove(me.color_attributes[0])

    clean_material(body.data.materials[0], "Body", TEX_SIZE, drop_normal=False)
    clean_material(eyes.data.materials[0], "Eyes", EYE_TEX_SIZE, drop_normal=True)

    # 쓰지 않는 이미지(눈썹, 머리카락, 누락 파일)는 지운다
    used = set()
    for mat in (body.data.materials[0], eyes.data.materials[0]):
        for n in mat.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image:
                used.add(n.image)
    for img in list(bpy.data.images):
        if img not in used:
            bpy.data.images.remove(img)

    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.export_scene.gltf(
        filepath=dst,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=WEBP_QUALITY,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_animations=False,
        export_morph=False,
        export_cameras=False,
        export_lights=False,
        export_vertex_color="NONE",
        export_leaf_bone=False,
        export_def_bones=False,
        export_materials="EXPORT",
        export_unused_images=False,
    )
    print("WROTE", dst)


main()
