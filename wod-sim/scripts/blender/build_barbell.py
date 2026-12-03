"""올림픽 바벨 + 범퍼 플레이트 GLB 를 처음부터 다시 굽는 스크립트.

실행:
  blender -b --factory-startup -P scripts/blender/build_barbell.py -- --work <작업폴더>
  blender -b --factory-startup -P scripts/blender/build_barbell.py -- --work <작업폴더> --stages verify

단계(--stages, 쉼표로 이음. 기본 build,export,render):
  build   하이폴리 원본, 로우폴리 게임 메시(UV 포함), 텍스처, 플레이트 노멀 베이크, 씬 조립, .blend 저장
  export  public/models/barbell.glb 내보내기
  render  검수용 렌더(정면, 측면, 후면, 3/4, 게임 시점, 클레이, 확대, 하이폴리 비교)
  verify  내보낸 GLB 를 새 씬으로 다시 읽어 삼각형 수와 노드 이름 확인(별도 실행 권장)

좌표: Blender Z 위, 바는 X 축. GLB 로 나가면 glTF 의 Y 위가 된다. 단위 미터.
원점은 바 정중앙. 바닥은 -0.225.
"""
import argparse
import json
import math
import os
import struct
import sys
import tempfile
import zlib

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# ---------------------------------------------------------------- 치수
SHAFT_R = 0.014          # 샤프트 지름 28mm
SHAFT_HALF = 0.655       # 샤프트 길이 1.31
COLLAR_R = 0.030
COLLAR_X0, COLLAR_X1 = 0.655, 0.685
SLEEVE_R = 0.025         # 슬리브 지름 50mm
BAR_END = 1.100          # 전체 길이 2.20
SLEEVE_LEN = BAR_END - COLLAR_X1  # 0.415

PLATE_R = 0.225          # 지름 450mm
PLATE_T = 0.055
HALF_T = PLATE_T / 2
HOLE_R = SLEEVE_R        # 구멍 지름 50mm, 슬리브와 같다(틈 0)
HUB_R = 0.034
PLATE_X = {"L0": -(COLLAR_X1 + HALF_T), "L1": -(COLLAR_X1 + HALF_T + PLATE_T),
           "R0": (COLLAR_X1 + HALF_T), "R1": (COLLAR_X1 + HALF_T + PLATE_T)}

N_BAR = 48
N_PLATE = 56
N_HI_BAR = 128
N_HI_PLATE = 192

# 널링: 둘레 24칸, 한 칸 10px
KN_CELLS = 24
KN_PITCH = 2 * math.pi * SHAFT_R / KN_CELLS
KN_PX = 10
KN_RING = KN_CELLS * KN_PX   # 240
ATLAS = 1024

# 고무 면 UV: 지름 0.45m 가 아틀라스 0.84 폭
PL_S = 0.84 / (2 * PLATE_R)
PL_U0, PL_V0 = 0.5, 0.565

# 색(선형)
C_SHAFT = (0.44, 0.45, 0.47)
C_SLEEVE = (0.62, 0.63, 0.65)
C_COLLAR = (0.52, 0.53, 0.55)
C_CAP = (0.56, 0.57, 0.59)
C_BLUE = (0.016, 0.075, 0.34)
C_WHITE = (0.74, 0.74, 0.71)
C_HUB = (0.50, 0.51, 0.53)


def parse():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=os.path.abspath(os.path.join(here, "..", "..")))
    ap.add_argument("--work", default=os.path.join(tempfile.gettempdir(), "barbell_work"))
    ap.add_argument("--stages", default="build,export,render")
    ap.add_argument("--samples", type=int, default=64)
    ap.add_argument("--res", type=int, default=1280)
    ap.add_argument("--views", default="all")
    ap.add_argument("--quality", type=int, default=88)
    return ap.parse_args(argv)


# ---------------------------------------------------------------- 공용 함수
def srgb_enc(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def write_png(path, arr):
    """arr: float 0..1, H x W x 3, 위가 첫 줄. 값은 그대로 8비트로 쓴다."""
    a = (np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)
    h, w, _ = a.shape
    raw = b"".join(b"\x00" + a[y].tobytes() for y in range(h))

    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)


def read_png_np(path):
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[::-1, :, :3].copy()
    bpy.data.images.remove(img)
    return px


def downsample2(a):
    h, w, c = a.shape
    return a.reshape(h // 2, 2, w // 2, 2, c).mean(axis=(1, 3))


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def fillet(pts, ds, seg=4, closed=False):
    """꺾이는 점(x, r)을 2차 베지어로 둥글게 한다. ds[i] 는 되물리는 거리, 0 이면 각진 채."""
    out = []
    n = len(pts)
    for i, p in enumerate(pts):
        d = ds[i]
        if d <= 0 or (not closed and (i == 0 or i == n - 1)):
            out.append(p)
            continue
        pp, pn = pts[i - 1], pts[(i + 1) % n]
        v1 = np.array(pp) - np.array(p)
        v2 = np.array(pn) - np.array(p)
        l1, l2 = np.linalg.norm(v1), np.linalg.norm(v2)
        cr = v1[0] * v2[1] - v1[1] * v2[0]
        if abs(cr) < 1e-9 * l1 * l2:
            out.append(p)
            continue
        dd = min(d, 0.45 * l1, 0.45 * l2)
        a = np.array(p) + v1 / l1 * dd
        b = np.array(p) + v2 / l2 * dd
        for k in range(seg + 1):
            t = k / seg
            q = (1 - t) ** 2 * a + 2 * t * (1 - t) * np.array(p) + t * t * b
            out.append((float(q[0]), float(q[1])))
    return out


def revolve(bm, prof, N, segs=None, closed=False, uv_layer=None):
    """프로필(x, r) 목록을 X 축으로 회전시킨다. 프로필을 안쪽 시작점에서 바깥 면, 반대편 면 순으로
    돌면 면 법선이 모두 바깥을 향한다. segs[i] = (재질 번호, uv 함수 또는 None)."""
    n_seg = len(prof) if closed else len(prof) - 1
    rings = []
    for (x, r) in prof:
        if r < 1e-9:
            v = bm.verts.new((x, 0, 0))
            rings.append([v] * N)
        else:
            rings.append([bm.verts.new((x, r * math.cos(2 * math.pi * k / N),
                                       r * math.sin(2 * math.pi * k / N))) for k in range(N)])
    faces = []
    for i in range(n_seg):
        j = (i + 1) % len(prof)
        mat, uvf = segs[i] if segs else (0, None)
        (x0, r0), (x1, r1) = prof[i], prof[j]
        for k in range(N):
            k2 = (k + 1) % N
            th0, th1 = 2 * math.pi * k / N, 2 * math.pi * (k + 1) / N
            corners = [(rings[i][k], x0, r0, th0), (rings[i][k2], x0, r0, th1),
                       (rings[j][k2], x1, r1, th1), (rings[j][k], x1, r1, th0)]
            uniq = []
            for c in corners:
                if all(c[0] is not u[0] for u in uniq):
                    uniq.append(c)
            if len(uniq) < 3:
                continue
            f = bm.faces.new([u[0] for u in uniq])
            f.material_index = mat
            f.smooth = True
            if uvf is not None and uv_layer is not None:
                for lp, u in zip(f.loops, uniq):
                    lp[uv_layer].uv = uvf(u[1], u[2], u[3])
            faces.append(f)
    return faces


def mark_sharp(bm, deg):
    lim = math.radians(deg)
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > lim:
            e.smooth = False


def mesh_from_bm(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.update()
    return me


def tri_count(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def new_obj(name, data, coll, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, data)
    o.location = loc
    coll.objects.link(o)
    return o


def get_coll(name, parent=None):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(c)
    return c


def mat_simple(name, color, rough, metal):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    return m


# ---------------------------------------------------------------- 프로필
def bar_profile():
    """(x, r, 다음 점까지 구간의 종류) 목록. 왼쪽 끝 중심에서 오른쪽 끝 중심까지."""
    left = [(-1.098, 0.0, "cap"), (-1.098, 0.012, "cap"), (-1.100, 0.0135, "cap"),
            (-1.100, 0.0205, "cap"), (-1.075, 0.025, "sleeve"), (-0.685, 0.025, "collar"),
            (-0.685, 0.0285, "collar"), (-0.6835, 0.030, "collar"), (-0.6565, 0.030, "collar"),
            (-0.655, 0.0285, "collar")]
    shaft = [(-0.655, "smooth"), (-0.52, "knurl_g"), (-0.18, "smooth"), (-0.10, "knurl_c"),
             (0.10, "smooth"), (0.18, "knurl_g"), (0.52, "smooth")]
    right = [(0.655, 0.0285, "collar"), (0.6565, 0.030, "collar"), (0.6835, 0.030, "collar"),
             (0.685, 0.0285, "collar"), (0.685, 0.025, "sleeve"), (1.075, 0.025, "cap"),
             (1.100, 0.0205, "cap"), (1.100, 0.0135, "cap"), (1.098, 0.012, "cap"), (1.098, 0.0, "end")]
    pts = list(left)
    for x, tag in shaft:
        pts.append((x, SHAFT_R, tag))
    pts.append((0.655, SHAFT_R, "collar"))
    pts.extend(right)
    return pts


def plate_hi_profile():
    """하이폴리 플레이트 반쪽(+x 면). 앞 점은 바깥 옆면 한가운데에서 시작해 구멍 한가운데에서 끝난다.
    (x, r, 둥글림 거리)"""
    return [
        (0.0, 0.225, 0), (0.0275, 0.225, 0.0045), (0.0275, 0.1895, 0.0012), (0.0235, 0.1800, 0.0030),
        (0.0235, 0.1765, 0.0006), (0.0247, 0.1745, 0.0006), (0.0247, 0.1705, 0.0006), (0.0235, 0.1685, 0.0006),
        (0.0235, 0.0830, 0.0006), (0.0243, 0.0815, 0.0005), (0.0243, 0.0785, 0.0005), (0.0235, 0.0770, 0.0006),
        (0.0235, 0.0585, 0.0010), (0.0265, 0.0585, 0.0010), (0.0265, 0.0340, 0.0004), (0.0, 0.0340, 0),
    ]


# ---------------------------------------------------------------- 하이폴리 원본
def build_high(coll):
    mats = {
        "steel": mat_simple("HI_Steel", C_SLEEVE, 0.32, 1.0),
        "shaft": mat_simple("HI_Shaft", C_SHAFT, 0.38, 1.0),
        "hub": mat_simple("HI_Hub", C_HUB, 0.38, 1.0),
    }
    # 바
    prof = [(x, r) for x, r, _ in bar_profile()]
    ds = [0.0010] * len(prof)
    pf = fillet(prof, ds, seg=4)
    bm = bmesh.new()
    revolve(bm, pf, N_HI_BAR)
    mark_sharp(bm, 60)
    me = mesh_from_bm("Bar_HI", bm)
    me.materials.append(mats["steel"])
    bar = new_obj("Bar_HI", me, coll)

    # 플레이트 고무
    H = plate_hi_profile()
    neg = [(-x, r, d) for (x, r, d) in reversed(H)]
    full = neg[:-1] + H[:-1]
    pts = [(x, r) for x, r, _ in full]
    pf = fillet(pts, [d for _, _, d in full], seg=5, closed=True)
    bm = bmesh.new()
    revolve(bm, pf, N_HI_PLATE, closed=True)
    # 장식 돔 24개, 앞뒤 면
    for k in range(24):
        a = 2 * math.pi * k / 24
        cy, cz = 0.135 * math.cos(a), 0.135 * math.sin(a)
        for side in (1, -1):
            ret = bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=1.0)
            for v in ret["verts"]:
                lx, ly, lz = v.co
                v.co = (side * 0.0235 + lz * 0.0016, cy + lx * 0.0065, cz + ly * 0.0065)
    for f in bm.faces:
        f.smooth = True
    mark_sharp(bm, 50)
    rme = mesh_from_bm("Plate_HI_rubber", bm)
    rubber = hi_rubber_material()
    rme.materials.append(rubber)
    plate = new_obj("Plate_HI", rme, coll)

    # 허브 링
    hp = [(-HALF_T, 0.025), (-HALF_T, HUB_R), (HALF_T, HUB_R), (HALF_T, 0.025)]
    hf = fillet(hp, [0.0008] * 4, seg=3, closed=True)
    bm = bmesh.new()
    revolve(bm, hf, N_HI_PLATE, closed=True)
    mark_sharp(bm, 50)
    hme = mesh_from_bm("Hub_HI", bm)
    hme.materials.append(mats["hub"])
    hub = new_obj("Hub_HI", hme, coll)
    return bar, plate, hub


def hi_rubber_material():
    m = bpy.data.materials.new("HI_Rubber")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.8
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    ln = nt.nodes.new("ShaderNodeVectorMath")
    ln.operation = "LENGTH"
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    nt.links.new(sep.outputs["Y"], comb.inputs["Y"])
    nt.links.new(sep.outputs["Z"], comb.inputs["Z"])
    nt.links.new(comb.outputs[0], ln.inputs[0])
    nt.links.new(ln.outputs["Value"], ramp.inputs["Fac"])
    cr = ramp.color_ramp
    stops = [(0.0, C_BLUE), (0.0775, C_WHITE), (0.0825, C_BLUE), (0.1695, C_WHITE),
             (0.1755, C_BLUE), (0.198, C_WHITE), (0.2095, C_BLUE)]
    while len(cr.elements) < len(stops):
        cr.elements.new(0.5)
    for el, (p, c) in zip(cr.elements, stops):
        el.position = p
        el.color = (*c, 1)
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return m


# ---------------------------------------------------------------- 로우폴리 게임 메시
def bar_uv_fn(tag):
    sw = SWATCH
    P = KN_PX

    def px(x, y):
        return (x / ATLAS, 1 - y / ATLAS)

    def f(x, r, th):
        if tag == "knurl_g":
            return px(GRIP_X0 + (abs(x) - 0.18) / KN_PITCH * P, GRIP_Y0 + th / (2 * math.pi) * KN_RING)
        if tag == "knurl_c":
            return px(CEN_X0 + (x + 0.10) / KN_PITCH * P, CEN_Y0 + th / (2 * math.pi) * KN_RING)
        key = {"smooth": "shaft", "collar": "collar", "sleeve": "sleeve", "cap": "cap", "end": "cap"}[tag]
        sx, sy = sw[key]
        return px(sx + 24, sy + 24)
    return f


GRIP_X0, GRIP_Y0 = 16, 16
CEN_X0, CEN_Y0 = 16, 288
GRIP_W = int(math.ceil(0.34 / KN_PITCH * KN_PX))
CEN_W = int(math.ceil(0.20 / KN_PITCH * KN_PX))
SWATCH = {"shaft": (16, 560), "sleeve": (80, 560), "collar": (144, 560), "cap": (208, 560)}


def build_bar_low(coll):
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    pts = bar_profile()
    prof = [(x, r) for x, r, _ in pts]
    segs = [(0, bar_uv_fn(tag)) for _, _, tag in pts[:-1]]
    revolve(bm, prof, N_BAR, segs, uv_layer=uvl)
    mark_sharp(bm, 30)
    me = mesh_from_bm("Bar", bm)
    return me


def plate_face_uv(x, r, th):
    return (PL_U0 + r * math.cos(th) * PL_S, PL_V0 + r * math.sin(th) * PL_S)


def plate_wall_uv(x, r, th):
    return (0.01 + th / (2 * math.pi) * 0.98, 0.07 + x * (0.04 / 0.023))


def build_plate_low():
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    rp = [(-0.0235, 0.034), (-0.0235, 0.180), (-0.0275, 0.1895), (-0.0275, 0.2205), (-0.0230, 0.225),
          (0.0230, 0.225), (0.0275, 0.2205), (0.0275, 0.1895), (0.0235, 0.180), (0.0235, 0.034)]
    segs = [(0, plate_face_uv)] * 4 + [(0, plate_wall_uv)] + [(0, plate_face_uv)] * 4
    revolve(bm, rp, N_PLATE, segs, uv_layer=uvl)
    # 허브: 구멍 안쪽 벽과 고무 속에 묻힌 면은 만들지 않는다
    for prof in ([(-0.0275, 0.025), (-0.0275, HUB_R), (-0.0235, HUB_R)],
                 [(0.0235, HUB_R), (0.0275, HUB_R), (0.0275, 0.025)]):
        revolve(bm, prof, N_PLATE, [(1, None)] * 2, uv_layer=uvl)
    mark_sharp(bm, 30)
    return mesh_from_bm("Plate", bm)


# ---------------------------------------------------------------- 텍스처
def make_steel_textures(tex):
    W = ATLAS
    P = KN_PX
    bc = np.zeros((W, W, 3), np.float32)
    mr = np.zeros((W, W, 3), np.float32)
    nm = np.zeros((W, W, 3), np.float32)
    bc[:] = C_SHAFT
    mr[:] = (1.0, 0.38, 1.0)
    nm[:] = (0.5, 0.5, 1.0)
    sw_rough = {"shaft": 0.38, "sleeve": 0.30, "collar": 0.34, "cap": 0.32}
    sw_col = {"shaft": C_SHAFT, "sleeve": C_SLEEVE, "collar": C_COLLAR, "cap": C_CAP}
    for k, (sx, sy) in SWATCH.items():
        bc[sy:sy + 48, sx:sx + 48] = sw_col[k]
        mr[sy:sy + 48, sx:sx + 48] = (1.0, sw_rough[k], 1.0)

    def knurl(w):
        xs = np.arange(w)[None, :].astype(np.float32)
        ys = np.arange(KN_RING)[:, None].astype(np.float32)
        t1 = np.abs(((xs + ys) / P) % 1.0 - 0.5) * 2
        t2 = np.abs(((xs - ys) / P) % 1.0 - 0.5) * 2
        h = 0.5 * (t1 + t2)
        edge = np.minimum(xs, w - 1 - xs) * np.ones_like(ys)
        env = smoothstep(0, 14, edge)
        return 0.5 + (h - 0.5) * env, env

    for (x0, y0, w) in ((GRIP_X0, GRIP_Y0, GRIP_W), (CEN_X0, CEN_Y0, CEN_W)):
        h, env = knurl(w)
        A = 5.0
        gx = np.gradient(h, axis=1)
        # 둘레 방향은 이어진다
        gy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
        n = np.dstack([-gx * A, gy * A, np.ones_like(h)])
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        nm[y0:y0 + KN_RING, x0:x0 + w] = n * 0.5 + 0.5
        shade = 0.80 + 0.20 * h
        bc[y0:y0 + KN_RING, x0:x0 + w] = np.array(C_SHAFT)[None, None, :] * shade[..., None]
        rough = 0.46 - 0.12 * h
        mr[y0:y0 + KN_RING, x0:x0 + w, 1] = rough
        mr[y0:y0 + KN_RING, x0:x0 + w, 2] = 1.0
    write_png(os.path.join(tex, "steel_normal.png"), nm)
    write_png(os.path.join(tex, "steel_basecolor.png"), srgb_enc(downsample2(bc)))
    write_png(os.path.join(tex, "steel_mr.png"), downsample2(mr))


def bake_plate(work, tex, plate_hi, plate_low_me, coll_proxy):
    """하이폴리 플레이트에서 로우폴리 UV 로 노멀과 AO 를 굽는다. +x 면과 옆면만 굽고,
    -x 면은 같은 UV 를 쓴다(앞뒤 대칭)."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False
    # 프록시: +x 반쪽
    bm = bmesh.new()
    bm.from_mesh(plate_low_me)
    bm.faces.ensure_lookup_table()
    dele = [f for f in bm.faces if f.calc_center_median().x < -1e-4 or f.material_index != 0]
    bmesh.ops.delete(bm, geom=dele, context="FACES")
    pme = bpy.data.meshes.new("Plate_bake_proxy")
    bm.to_mesh(pme)
    bm.free()
    proxy = new_obj("Plate_bake_proxy", pme, coll_proxy)
    mat = bpy.data.materials.new("bake_tmp")
    mat.use_nodes = True
    pme.materials.append(mat)
    out = {}
    for kind, size in (("normal", 1024), ("ao", 1024)):
        img = bpy.data.images.new("bake_" + kind, size, size, alpha=False)
        img.colorspace_settings.name = "Non-Color"
        arr = np.zeros((size, size, 4), np.float32)
        arr[:] = (0.5, 0.5, 1.0, 1.0) if kind == "normal" else (1, 1, 1, 1)
        img.pixels.foreach_set(arr.ravel())
        nd = mat.node_tree.nodes.new("ShaderNodeTexImage")
        nd.image = img
        mat.node_tree.nodes.active = nd
        bpy.ops.object.select_all(action="DESELECT")
        plate_hi.select_set(True)
        proxy.select_set(True)
        bpy.context.view_layer.objects.active = proxy
        bk = scene.render.bake
        bk.use_selected_to_active = True
        bk.cage_extrusion = 0.006
        bk.max_ray_distance = 0.012
        bk.margin = 16
        bk.margin_type = "EXTEND"
        bk.normal_space = "TANGENT"
        if kind == "normal":
            scene.cycles.samples = 16
            bpy.ops.object.bake(type="NORMAL")
        else:
            scene.cycles.samples = 128
            if scene.world is None:
                scene.world = bpy.data.worlds.new("bakeW")
            scene.world.light_settings.distance = 0.03
            bpy.ops.object.bake(type="AO")
        path = os.path.join(tex, "plate_bake_%s.png" % kind)
        img.filepath_raw = path
        img.file_format = "PNG"
        img.save()
        out[kind] = path
        mat.node_tree.nodes.remove(nd)
        bpy.data.images.remove(img)
    bpy.data.objects.remove(proxy)
    return out


def make_rubber_textures(tex, baked):
    W = ATLAS
    nrm = read_png_np(baked["normal"])
    ao = read_png_np(baked["ao"])[..., :1]
    yy, xx = np.mgrid[0:W, 0:W].astype(np.float32)
    u = (xx + 0.5) / W
    v = 1 - (yy + 0.5) / W
    rho = np.hypot((u - PL_U0) / PL_S, (v - PL_V0) / PL_S)
    rng = np.random.default_rng(7)
    base = np.array(C_BLUE, np.float32)[None, None, :] * np.ones((W, W, 1), np.float32)
    # 흰 인쇄 띠
    def band(a, b, aa=0.0007):
        return smoothstep(a - aa, a + aa, rho) * (1 - smoothstep(b - aa, b + aa, rho))
    white = np.maximum.reduce([band(0.0775, 0.0825), band(0.1695, 0.1755), band(0.198, 0.2095)])
    white = white * (rho < 0.2255)
    # 아주 약한 색 변화(저주파) + 잔 알갱이
    lo = rng.random((16, 16)).astype(np.float32)
    lo = np.kron(lo, np.ones((W // 16, W // 16), np.float32))
    k = np.ones(31) / 31
    lo = np.apply_along_axis(lambda r: np.convolve(np.pad(r, 15, mode="edge"), k, "valid"), 1, lo)
    lo = np.apply_along_axis(lambda r: np.convolve(np.pad(r, 15, mode="edge"), k, "valid"), 0, lo)
    grain = rng.standard_normal((W, W)).astype(np.float32) * 0.012
    var = 1.0 + (lo - 0.5) * 0.10 + grain
    wall = ((v > 0.025) & (v < 0.115)).astype(np.float32)
    colr = base * (1 - white[..., None]) + np.array(C_WHITE, np.float32)[None, None, :] * white[..., None]
    colr = colr * var[..., None]
    colr = colr * (1 - 0.20 * wall[..., None])
    aof = 0.45 + 0.55 * np.clip(ao, 0, 1)
    colr = colr * aof
    write_png(os.path.join(tex, "rubber_basecolor.png"), srgb_enc(colr))
    write_png(os.path.join(tex, "rubber_normal.png"), nrm)
    rough = 0.80 + (lo - 0.5) * 0.06 + grain * 0.6
    rough = rough * (1 - white) + 0.68 * white
    rough = rough * (1 - wall) + 0.90 * wall
    mr = np.dstack([np.ones((W, W), np.float32), np.clip(rough, 0, 1), np.zeros((W, W), np.float32)])
    write_png(os.path.join(tex, "rubber_mr.png"), downsample2(mr))


def tex_node(nt, path, cs, loc):
    n = nt.nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = cs
    n.image = img
    n.interpolation = "Linear"
    n.extension = "REPEAT"
    n.location = loc
    return n


def textured_material(name, tex, prefix):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    bc = tex_node(nt, os.path.join(tex, prefix + "_basecolor.png"), "sRGB", (-700, 300))
    mr = tex_node(nt, os.path.join(tex, prefix + "_mr.png"), "Non-Color", (-700, 0))
    nn = tex_node(nt, os.path.join(tex, prefix + "_normal.png"), "Non-Color", (-700, -300))
    sp = nt.nodes.new("ShaderNodeSeparateColor")
    sp.location = (-400, 0)
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.location = (-400, -300)
    nt.links.new(bc.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(mr.outputs["Color"], sp.inputs["Color"])
    nt.links.new(sp.outputs["Green"], b.inputs["Roughness"])
    nt.links.new(sp.outputs["Blue"], b.inputs["Metallic"])
    nt.links.new(nn.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], b.inputs["Normal"])
    return m


# ---------------------------------------------------------------- 조립
def check_normals(low_plate_me, hi_plate_obj):
    """로우 플레이트 면이 가장 가까운 하이폴리 면과 같은 쪽을 보는지 센다."""
    dg = bpy.context.evaluated_depsgraph_get()
    hi_eval = hi_plate_obj.evaluated_get(dg)
    hme = hi_eval.to_mesh()
    verts = [v.co.copy() for v in hme.vertices]
    polys = [tuple(p.vertices) for p in hme.polygons]
    bvh = BVHTree.FromPolygons(verts, polys)
    good = bad = 0
    for p in low_plate_me.polygons:
        if p.material_index != 0:
            continue
        loc, nrm, idx, dist = bvh.find_nearest(p.center)
        if nrm is None:
            continue
        if nrm.dot(p.normal) > 0.3:
            good += 1
        else:
            bad += 1
    hi_eval.to_mesh_clear()
    return good, bad


def signed_volume(me):
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    vol = 0.0
    for f in bm.faces:
        a, b, c = [v.co for v in f.verts]
        vol += a.dot(b.cross(c)) / 6.0
    bm.free()
    return vol


def build(args):
    work, tex = args.work, os.path.join(args.work, "tex")
    os.makedirs(tex, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stats = {}
    c_game = get_coll("GAME")
    c_hi = get_coll("HIGH_SOURCE")
    c_proxy = get_coll("BAKE_PROXY")

    bar_hi, plate_hi, hub_hi = build_high(c_hi)
    bar_me = build_bar_low(c_game)
    plate_me = build_plate_low()
    stats["bar_tris"] = tri_count(bar_me)
    stats["plate_tris"] = tri_count(plate_me)
    stats["hi_bar_tris"] = tri_count(bar_hi.data)
    stats["hi_plate_tris"] = tri_count(plate_hi.data) + tri_count(hub_hi.data)
    stats["bar_volume"] = signed_volume(bar_me)
    stats["hi_plate_volume"] = signed_volume(plate_hi.data)
    good, bad = check_normals(plate_me, plate_hi)
    stats["plate_normal_vs_hi"] = {"same_side": good, "opposite": bad}

    make_steel_textures(tex)
    baked = bake_plate(work, tex, plate_hi, plate_me, c_proxy)
    make_rubber_textures(tex, baked)

    steel = textured_material("M_Steel", tex, "steel")
    rubber = textured_material("M_Rubber", tex, "rubber")
    hub = mat_simple("M_Hub", C_HUB, 0.40, 1.0)
    bar_me.materials.append(steel)
    plate_me.materials.append(rubber)
    plate_me.materials.append(hub)

    root = bpy.data.objects.new("Barbell", None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.1
    c_game.objects.link(root)
    bar = new_obj("Bar", bar_me, c_game)
    bar.parent = root
    for key, x in PLATE_X.items():
        o = new_obj("Plate_" + key, plate_me, c_game, (x, 0, 0))
        o.parent = root
    for name, x in (("Grip_L", -0.27), ("Grip_R", 0.27)):
        e = bpy.data.objects.new(name, None)
        e.empty_display_type = "ARROWS"
        e.empty_display_size = 0.05
        e.location = (x, 0, SHAFT_R)
        c_game.objects.link(e)
        e.parent = root

    # 하이폴리 짝(비교 렌더용): 허브를 플레이트에 합친다
    hi_parts = {}
    hi_root = bpy.data.objects.new("Barbell_HI", None)
    c_hi.objects.link(hi_root)
    bar_hi.parent = hi_root
    plate_hi.data.materials.append(hub_hi.data.materials[0])
    bpy.ops.object.select_all(action="DESELECT")
    plate_hi.select_set(True)
    hub_hi.select_set(True)
    bpy.context.view_layer.objects.active = plate_hi
    bpy.ops.object.join()
    plate_hi.name = "Plate_HI_src"
    for key, x in PLATE_X.items():
        o = new_obj("Plate_HI_" + key, plate_hi.data, c_hi, (x, 0, 0))
        o.parent = hi_root
    plate_hi.hide_render = True
    plate_hi.hide_viewport = True

    # 수치 검사
    bar_xyz = np.array([v.co[:] for v in bar_me.vertices])
    rr = np.hypot(bar_xyz[:, 1], bar_xyz[:, 2])
    sel = (np.abs(bar_xyz[:, 0]) > 0.684) & (np.abs(bar_xyz[:, 0]) < 1.076) & (rr < 0.027)
    sleeve_r = float(rr[sel].max())
    hub_v = np.array([v.co[:] for v in plate_me.vertices])
    hub_r = hub_v[np.abs(hub_v[:, 0]) > 0.0236]
    hub_r = float(np.hypot(hub_r[:, 1], hub_r[:, 2]).min())
    stats["sleeve_radius"] = sleeve_r
    stats["hub_inner_radius"] = hub_r
    stats["radial_gap_mm"] = (hub_r - sleeve_r) * 1000
    pl = {}
    for key, x in PLATE_X.items():
        xs = hub_v[:, 0] + x
        pl[key] = [round(float(xs.min()), 5), round(float(xs.max()), 5)]
    stats["plate_x_range"] = pl
    stats["collar_inner_face_x"] = COLLAR_X1
    stats["axial_gap_L0_mm"] = (abs(pl["L0"][0]) - 0) * 0  # 아래서 계산
    stats["axial_gap_R0_mm"] = (pl["R0"][0] - COLLAR_X1) * 1000
    stats["axial_gap_R1_R0_mm"] = (pl["R1"][0] - pl["R0"][1]) * 1000
    stats["axial_gap_L0_mm"] = (-COLLAR_X1 - pl["L0"][1]) * 1000
    stats["axial_gap_L1_L0_mm"] = (pl["L0"][0] - pl["L1"][1]) * 1000
    stats["bar_extent_x"] = [float(bar_xyz[:, 0].min()), float(bar_xyz[:, 0].max())]
    shaft = bar_xyz[np.abs(bar_xyz[:, 0]) < 0.6]
    stats["shaft_center_offset_yz"] = [float(shaft[:, 1].mean()), float(shaft[:, 2].mean())]
    stats["plate_bottom_z"] = float(hub_v[:, 2].min())
    stats["total_tris"] = stats["bar_tris"] + 4 * stats["plate_tris"]
    stats["materials"] = [m.name for m in (steel, rubber, hub)]
    with open(os.path.join(work, "stats.json"), "w") as f:
        json.dump(stats, f, indent=1)
    print("STATS", json.dumps(stats))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(work, "barbell.blend"))


# ---------------------------------------------------------------- 내보내기
def export(args):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(args.work, "barbell.blend"))
    out = os.path.join(args.repo, "public", "models", "barbell.glb")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in bpy.data.collections["GAME"].objects:
        o.select_set(True)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    kw = dict(filepath=out, export_format="GLB", use_selection=True, export_apply=True,
              export_image_format="WEBP", export_yup=True, export_cameras=False, export_lights=False,
              export_materials="EXPORT", export_normals=True, export_tangents=False)
    for q in ("export_image_quality", "export_jpeg_quality"):
        if q in props:
            kw[q] = args.quality
    if "export_image_webp_fallback" in props:
        kw["export_image_webp_fallback"] = False
    bpy.ops.export_scene.gltf(**kw)
    print("EXPORTED", out, os.path.getsize(out))


# ---------------------------------------------------------------- 렌더
def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def add_light(name, loc, target, size, energy, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = "RECTANGLE"
    ld.size, ld.size_y = size
    ld.energy = energy
    ld.color = color
    o = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    look_at(o, target)
    return o


VIEWS = {
    # 이름: (카메라 위치, 목표, 세로 화각, 비고)
    "front": ((0, -3.4, 0.05), (0, 0, 0), 30, ""),
    "side": ((4.0, 0, 0.05), (0, 0, 0), 20, ""),
    "back": ((0, 4.0, 0.05), (0, 0, 0), 30, ""),
    "persp34": ((2.1, -2.3, 0.9), (0, 0, -0.03), 30, ""),
    "game3m": ((1.35, -2.2, 0.55), (0, 0, -0.04), 34, "floor"),
    "clay34": ((2.1, -2.3, 0.9), (0, 0, -0.03), 30, "clay"),
    "joint": ((0.95, -0.85, 0.42), (0.72, 0, 0.0), 40, ""),
    "knurl": ((0.55, -0.55, 0.3), (0.3, 0, 0.0), 35, ""),
    "plateface": ((1.55, -0.35, 0.15), (0.8, 0, 0.0), 38, ""),
    "platefaceL": ((-1.55, -0.35, 0.15), (-0.8, 0, 0.0), 38, ""),
    "cmp_front": ((0, -4.6, 0.0), (0, 0, 0), 30, "compare"),
    "cmp_close": ((1.7, -1.5, 0.0), (0.6, 0, 0.0), 40, "compare"),
}


def render(args):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(args.work, "barbell.blend"))
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = args.samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x = args.res
    scene.render.resolution_y = int(args.res * 9 / 16)
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("W")
    scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.045, 0.05, 0.06, 1)
    bg.inputs[1].default_value = 1.0
    add_light("key", (-2.2, -3.2, 3.0), (0, 0, 0), (3.5, 2.5), 260, (1.0, 0.96, 0.90))
    add_light("fill", (3.5, -2.0, 1.2), (0, 0, 0), (3.0, 2.0), 90, (0.85, 0.92, 1.0))
    add_light("rim", (1.0, 3.2, 1.8), (0, 0, 0), (3.0, 1.5), 230, (1.0, 1.0, 1.0))
    add_light("top", (0, 0, 3.4), (0, 0, 0), (3.0, 1.5), 70, (1, 1, 1))
    fm = mat_simple("floor", (0.045, 0.045, 0.05), 0.9, 0.0)
    bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, -PLATE_R))
    floor = bpy.context.active_object
    floor.data.materials.append(fm)
    floor.name = "RenderFloor"
    clay = mat_simple("clay", (0.30, 0.30, 0.30), 0.85, 0.0)
    cam_d = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam_d.sensor_fit = "VERTICAL"
    hi_objs = [o for o in bpy.data.collections["HIGH_SOURCE"].objects if o.name != "Plate_HI_src" and o.type == "MESH"]
    game_objs = [o for o in bpy.data.collections["GAME"].objects if o.type == "MESH"]
    names = list(VIEWS) if args.views == "all" else args.views.split(",")
    outdir = os.path.join(args.work, "render")
    os.makedirs(outdir, exist_ok=True)
    for name in names:
        pos, tgt, fov, note = VIEWS[name]
        cam.location = pos
        look_at(cam, tgt)
        cam_d.angle = math.radians(fov)
        cmp_ = note == "compare"
        for o in hi_objs:
            o.hide_render = not cmp_
        for o in game_objs:
            o.hide_render = False
        floor.hide_render = cmp_
        if cmp_:
            # 하이폴리를 아래, 로우폴리를 위에 쌓는다
            bpy.data.objects["Barbell_HI"].location = (0, 0, -0.27)
            bpy.data.objects["Barbell"].location = (0, 0, 0.27)
        else:
            bpy.data.objects["Barbell"].location = (0, 0, 0)
        bpy.context.view_layer.material_override = clay if note == "clay" else None
        scene.render.filepath = os.path.join(outdir, name + ".png")
        bpy.ops.render.render(write_still=True)
        print("RENDERED", name)
    bpy.data.objects["Barbell"].location = (0, 0, 0)


# ---------------------------------------------------------------- 검증
def verify(args):
    glb = os.path.join(args.repo, "public", "models", "barbell.glb")
    with open(glb, "rb") as f:
        data = f.read()
    jl = struct.unpack("<I", data[12:16])[0]
    js = json.loads(data[20:20 + jl])
    rep = {"file_bytes": len(data), "extensionsUsed": js.get("extensionsUsed"),
           "extensionsRequired": js.get("extensionsRequired"),
           "nodes": [(n.get("name"), n.get("mesh"), n.get("children"), n.get("translation")) for n in js["nodes"]],
           "materials": [m["name"] for m in js["materials"]],
           "images": [(i.get("name"), i.get("mimeType")) for i in js.get("images", [])],
           "meshes": [m["name"] for m in js["meshes"]]}
    tri_by_mesh = {}
    for mi, m in enumerate(js["meshes"]):
        t = 0
        for p in m["primitives"]:
            t += js["accessors"][p["indices"]]["count"] // 3
        tri_by_mesh[mi] = t
    rep["tris_json"] = sum(tri_by_mesh[n["mesh"]] for n in js["nodes"] if "mesh" in n)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    tris, per = 0, {}
    for o in bpy.data.objects:
        if o.type == "MESH":
            t = tri_count(o.data)
            per[o.name] = t
            tris += t
    rep["import_tris"] = tris
    rep["import_nodes"] = {o.name: (o.type, o.parent.name if o.parent else None, [round(c, 4) for c in o.location],
                                    [round(c, 3) for c in o.scale]) for o in bpy.data.objects}
    rep["import_per_mesh"] = per
    rep["import_materials"] = [m.name for m in bpy.data.materials]
    rep["import_images"] = [(i.name, tuple(i.size)) for i in bpy.data.images if i.name != "Render Result"]
    print("VERIFY", json.dumps(rep, ensure_ascii=False))


def main():
    args = parse()
    os.makedirs(args.work, exist_ok=True)
    for st in args.stages.split(","):
        {"build": build, "export": export, "render": render, "verify": verify}[st](args)


main()
