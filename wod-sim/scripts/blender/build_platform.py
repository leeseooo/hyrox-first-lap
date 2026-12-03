"""데드리프트용 나무 리프팅 플랫폼 GLB 를 처음부터 다시 굽는 스크립트.

실행:
  blender -b --factory-startup -P scripts/blender/build_platform.py -- --work <작업폴더>
  blender -b --factory-startup -P scripts/blender/build_platform.py -- --work <작업폴더> --stages verify

단계(--stages, 쉼표로 이음. 기본 build,export,render):
  build   하이폴리 원본, 로우폴리 게임 메시(UV), 노멀 + 색 + AO 베이크, 재질, .blend 저장
  export  public/models/platform.glb 내보내기
  render  검수용 렌더(정면, 측면, 후면, 3/4, 게임 시점, 클레이, 하이폴리 비교)
  verify  내보낸 GLB 를 새 씬으로 다시 읽어 삼각형 수와 노드 이름 확인(별도 실행 권장)

좌표(glTF 축): Y 위, +Z 는 선수가 보는 쪽, 단위 미터. 원점은 플랫폼 바닥 중앙.
윗면(발을 딛는 면) y = 0.05. 가운데 고무 1.2 m, 양옆 나무 0.6 m 씩, 앞뒤 2.4 m.
"""
import argparse
import json
import math
import os
import sys
import tempfile

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib.geo import Part, Q, T, rot  # noqa: E402
from lib import common as C  # noqa: E402

# ---------------------------------------------------------------- 치수
W_TOTAL = 2.4            # x 방향 전체 폭
L_TOTAL = 2.4            # z 방향 길이
H = 0.05                 # 두께, 윗면 높이
RUBBER_W = 1.2
WOOD_W = (W_TOTAL - RUBBER_W) / 2   # 0.6
GAP = 0.001
BASE_T = 0.02            # 합판 바닥층
PLANK_T = H - BASE_T
ATLAS = 512
BAKE = 1024

C_WOOD_LIGHT = (0.62, 0.36, 0.15)
C_WOOD_DARK = (0.30, 0.14, 0.04)
C_RUBBER = (0.040, 0.042, 0.046)
C_BOLT = (0.20, 0.20, 0.21)


def parse():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=os.path.abspath(os.path.join(here, "..", "..")))
    ap.add_argument("--work", default=os.path.join(tempfile.gettempdir(), "platform_work"))
    ap.add_argument("--stages", default="build,export,render")
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--res", type=int, default=1280)
    ap.add_argument("--views", default="all")
    ap.add_argument("--quality", type=int, default=88)
    ap.add_argument("--engine", default="CYCLES")
    return ap.parse_args(argv)


# ---------------------------------------------------------------- 재질(하이폴리)
def wood_hi_material(name, tint, seed):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.6
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (22.0, 0.8, 22.0)   # Blender 축: y 가 길이 방향
    mp.inputs["Location"].default_value = (seed * 3.1, seed * 1.7, seed * 5.3)
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 2.2
    nz.inputs["Detail"].default_value = 7.0
    nz.inputs["Roughness"].default_value = 0.62
    nz2 = nt.nodes.new("ShaderNodeTexNoise")
    nz2.inputs["Scale"].default_value = 30.0
    nz2.inputs["Detail"].default_value = 2.0
    mp2 = nt.nodes.new("ShaderNodeMapping")
    mp2.inputs["Scale"].default_value = (1.0, 0.03, 1.0)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].position = 0.36
    cr.elements[1].position = 0.64
    lo = [c * tint for c in C_WOOD_DARK]
    hi = [c * tint for c in C_WOOD_LIGHT]
    cr.elements[0].color = (*lo, 1)
    cr.elements[1].color = (*hi, 1)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.25
    bump.inputs["Distance"].default_value = 0.002
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], mp2.inputs["Vector"])
    nt.links.new(mp2.outputs["Vector"], nz2.inputs["Vector"])
    mix = nt.nodes.new("ShaderNodeMath")
    mix.operation = "ADD"
    sc1 = nt.nodes.new("ShaderNodeMath")
    sc1.operation = "MULTIPLY"
    sc1.inputs[1].default_value = 0.45
    sc2 = nt.nodes.new("ShaderNodeMath")
    sc2.operation = "MULTIPLY"
    sc2.inputs[1].default_value = 0.55
    nt.links.new(nz.outputs["Fac"], sc1.inputs[0])
    nt.links.new(nz2.outputs["Fac"], sc2.inputs[0])
    nt.links.new(sc1.outputs[0], mix.inputs[0])
    nt.links.new(sc2.outputs[0], mix.inputs[1])
    nt.links.new(mix.outputs[0], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(nz2.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def rubber_hi_material():
    m = bpy.data.materials.new("HI_Rubber")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.9
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 260.0
    nz.inputs["Detail"].default_value = 3.0
    nz_lo = nt.nodes.new("ShaderNodeTexNoise")
    nz_lo.inputs["Scale"].default_value = 3.0
    nz_lo.inputs["Detail"].default_value = 4.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].color = (*[c * 0.7 for c in C_RUBBER], 1)
    cr.elements[1].color = (*[c * 1.9 for c in C_RUBBER], 1)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.5
    bump.inputs["Distance"].default_value = 0.0015
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], nz_lo.inputs["Vector"])
    nt.links.new(nz_lo.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(nz.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


# ---------------------------------------------------------------- 모델
def build_high():
    """베이크 원본. 나무는 합판 바닥층 + 널빤지 셋 + 볼트 머리, 고무는 둥근 모서리 판."""
    p = Part(Q(True))
    n_planks = 3
    pw = WOOD_W / n_planks
    for side in (-1, 1):
        xc = side * (RUBBER_W / 2 + WOOD_W / 2 + GAP)
        p.box((xc, BASE_T / 2, 0), (WOOD_W - GAP, BASE_T, L_TOTAL), 0, bevel=0.002, segs=2)
        for i in range(n_planks):
            x = side * (RUBBER_W / 2 + GAP + pw * (i + 0.5))
            p.box((x, BASE_T + PLANK_T / 2, 0), (pw - 0.002, PLANK_T, L_TOTAL - 0.002),
                  (i + (0 if side < 0 else 1)) % 3, bevel=0.0035, segs=3)
        for z in (-1.0, 0.0, 1.0):
            for i in (0, 2):
                x = side * (RUBBER_W / 2 + GAP + pw * (i + 0.5))
                p.lathe([(0, 0), (0, 0.0105), (0.0016, 0.0105), (0.0016, 0.0)], 14, 4, axis="y",
                        center=(x, H, z), bevel=0.0005, segs=1)
    p.box((0, H / 2, 0), (RUBBER_W - GAP, H, L_TOTAL - GAP), 3, bevel=0.004, segs=3)
    return p.finish("Platform_HI", 30)


def build_low():
    p = Part(Q(False))
    for side in (-1, 1):
        xc = side * (RUBBER_W / 2 + WOOD_W / 2)
        p.box((xc, H / 2, 0), (WOOD_W, H, L_TOTAL), 0, bevel=0.004, segs=1)
    p.box((0, H / 2, 0), (RUBBER_W - 0.002, H, L_TOTAL - 0.002), 1, bevel=0.004, segs=2)
    me = p.finish("Platform", 35)
    # 바닥면(아래를 보는 면)은 보이지 않는다
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    dele = [f for f in bm.faces if f.normal.z < -0.999]   # Blender 축 Z 가 아래쪽(-y)이 아니라 위쪽, 아래는 -Z
    bmesh.ops.delete(bm, geom=dele, context="FACES")
    bm.to_mesh(me)
    bm.free()
    me.update()
    return me


# ---------------------------------------------------------------- 베이크와 텍스처
def make_textures(tex, low_obj, hi_obj, mr_of):
    """베이크 3종(노멀, 색, AO)을 굽고, 색 x AO 와 MR 을 512 로 줄여 쓴다."""
    scene = bpy.context.scene
    C.setup_cycles_cpu(scene)
    out = {}
    for kind in ("normal", "color", "ao"):
        out[kind] = C.bake_pass(scene, low_obj, [hi_obj], kind, BAKE,
                                os.path.join(tex, "bake_%s.png" % kind),
                                extrusion=0.006, ray=0.02, margin=8, ao_dist=0.08)
    nrm = C.read_png_np(out["normal"])
    ao = C.read_png_np(out["ao"])[..., :1]
    col = C.read_png_np(out["color"])   # sRGB 로 읽히지 않게 Non-Color 로 읽은 값(= 이미 sRGB 인코딩)
    aof = 0.40 + 0.60 * np.clip(ao, 0, 1)
    col_lin = C.srgb_dec(col)
    col_lin = col_lin * aof
    base = C.down2(C.srgb_enc(col_lin))
    nrm_d = C.down2(nrm)
    nrm_d = nrm_d / np.maximum(np.linalg.norm(nrm_d * 2 - 1, axis=2, keepdims=True), 1e-6) * 0 + nrm_d
    C.write_png(os.path.join(tex, "platform_basecolor.png"), base)
    C.write_png(os.path.join(tex, "platform_normal.png"), nrm_d)
    mr = C.raster_mr([low_obj], mr_of, ATLAS)
    # 거칠기에 색의 밝기 변화를 조금 섞는다
    lum = base.mean(axis=2)
    lum = (lum - lum.mean()) * 0.25
    mr[..., 1] = np.clip(mr[..., 1] + lum * (mr[..., 2] * 0 + 1), 0, 1)
    C.write_png(os.path.join(tex, "platform_mr.png"), mr)


def build(args):
    work, tex = args.work, os.path.join(args.work, "tex")
    os.makedirs(tex, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    c_game = C.get_coll("GAME")
    c_hi = C.get_coll("HIGH_SOURCE")
    stats = {}

    hi_me = build_high()
    mats = [wood_hi_material("HI_WoodA", 1.00, 1.0), wood_hi_material("HI_WoodB", 0.90, 2.0),
            wood_hi_material("HI_WoodC", 1.08, 3.0), rubber_hi_material(),
            C.mat_simple("HI_Bolt", C_BOLT, 0.45, 1.0)]
    for m in mats:
        hi_me.materials.append(m)
    hi = C.new_obj("Platform_HI", hi_me, c_hi)
    low_me = build_low()
    low = C.new_obj("Platform", low_me, c_game)
    stats["low_tris"] = C.tri_count(low_me)
    stats["hi_tris"] = C.tri_count(hi_me)

    C.unwrap_multi([low], angle=66.0, margin=0.006)
    used, overlap = C.uv_stats([low])
    stats["uv_used"] = round(used, 3)
    stats["uv_overlap"] = round(overlap, 4)

    mr_of = {0: (0.62, 0.0), 1: (0.92, 0.0)}
    # MR 은 면의 재질 번호가 필요하므로 베이크용 임시 재질을 붙이기 전에 번호를 보존한다
    idx = [p.material_index for p in low_me.polygons]
    C.bake_bake_mat(low)
    for p, i in zip(low_me.polygons, idx):
        p.material_index = i
    make_textures(tex, low, hi, mr_of)
    low_me.materials.clear()
    mat = C.textured_material("M_Platform", tex, "platform")
    low_me.materials.append(mat)
    for p in low_me.polygons:
        p.material_index = 0
    for p in low_me.polygons:
        p.use_smooth = True
    low.location = (0, 0, 0)

    # 수치 검사(Blender 축: z 가 위)
    xyz = np.array([v.co[:] for v in low_me.vertices])
    stats["extent_gltf"] = {"x": [float(xyz[:, 0].min()), float(xyz[:, 0].max())],
                            "y": [float(xyz[:, 2].min()), float(xyz[:, 2].max())],
                            "z": [float(-xyz[:, 1].max()), float(-xyz[:, 1].min())]}
    stats["materials"] = [mat.name]
    with open(os.path.join(work, "stats.json"), "w") as f:
        json.dump(stats, f, indent=1)
    print("STATS", json.dumps(stats))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(work, "platform.blend"))


def export(args):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(args.work, "platform.blend"))
    out = os.path.join(args.repo, "public", "models", "platform.glb")
    C.export_glb(list(bpy.data.collections["GAME"].objects), out, args.quality)


# ---------------------------------------------------------------- 렌더
LIGHTS = [
    ("key", (2.6, 3.6, 2.8), (0, 0.0, 0), (3.0, 3.0), 420, (1.0, 0.96, 0.90)),
    ("fill", (-3.2, 2.0, 2.4), (0, 0.0, 0), (3.0, 3.0), 150, (0.85, 0.92, 1.0)),
    ("rim", (0.0, 2.6, -3.4), (0, 0.0, 0), (3.0, 1.5), 300, (1.0, 1.0, 1.0)),
]
VIEWS = {
    "front": ((0.0, 0.9, 4.6), (0, 0.0, 0), 38),
    "side": ((4.6, 0.9, 0.0), (0, 0.0, 0), 38),
    "back": ((0.0, 0.9, -4.6), (0, 0.0, 0), 38),
    "persp": ((3.2, 2.2, 3.4), (0, 0.0, 0), 38),
    "game": ((1.4, 2.0, 4.4), (0, 0.4, -0.2), 40),
    "top": ((0.0, 5.0, 0.01), (0, 0.0, 0), 32),
    "detail": ((0.9, 0.5, 1.5), (0.6, 0.03, 0.9), 40),
}


def render(args):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(args.work, "platform.blend"))
    out = os.path.join(args.work, "render")
    os.makedirs(out, exist_ok=True)
    scene, cam, cam_d = C.render_setup(args, LIGHTS)
    # 바닥(어두운 콘크리트)
    c_r = C.get_coll("RENDER_ONLY")
    fm = bpy.data.meshes.new("floor")
    fm.from_pydata([(-12, -12, 0), (12, -12, 0), (12, 12, 0), (-12, 12, 0)], [], [(0, 1, 2, 3)])
    fo = C.new_obj("floor", fm, c_r, (0, 0, -0.0005))
    fo.data.materials.append(C.mat_simple("floor", (0.035, 0.036, 0.038), 0.85, 0.0))
    want = list(VIEWS) if args.views == "all" else args.views.split(",")
    hi_coll = bpy.data.collections["HIGH_SOURCE"]
    for o in hi_coll.objects:
        o.hide_render = True
    for name in want:
        if name not in VIEWS:
            continue
        pos, tgt, fov = VIEWS[name]
        C.shoot(scene, cam, cam_d, pos, tgt, fov, os.path.join(out, name + ".png"))
    if args.views == "all" or "clay" in args.views:
        clay = C.mat_simple("clay", (0.55, 0.53, 0.50), 0.8, 0.0)
        bpy.context.view_layer.material_override = clay
        fo.hide_render = True
        pos, tgt, fov = VIEWS["persp"]
        C.shoot(scene, cam, cam_d, pos, tgt, fov, os.path.join(out, "clay.png"))
        bpy.context.view_layer.material_override = None
        fo.hide_render = False
    if args.views == "all" or "compare" in args.views:
        from lib.geo import g2b
        # 로우폴리(왼쪽)와 하이폴리(오른쪽)를 나란히
        low = bpy.data.objects["Platform"]
        hi = bpy.data.objects["Platform_HI"]
        low.location = (-1.5, 0, 0)
        hi.location = (1.5, 0, 0)
        hi.hide_render = False
        C.shoot(scene, cam, cam_d, (0.0, 3.3, 6.2), (0, 0.0, 0.2), 38, os.path.join(out, "compare.png"))
        C.shoot(scene, cam, cam_d, (0.0, 1.0, 3.4), (0.0, 0.03, 0.8), 36, os.path.join(out, "compare_close.png"))


def verify(args):
    rep = C.verify_glb(os.path.join(args.repo, "public", "models", "platform.glb"))
    with open(os.path.join(args.work, "verify.json"), "w") as f:
        json.dump(rep, f, indent=1, default=str)


def main():
    args = parse()
    os.makedirs(args.work, exist_ok=True)
    for st in args.stages.split(","):
        {"build": build, "export": export, "render": render, "verify": verify}[st.strip()](args)


main()
