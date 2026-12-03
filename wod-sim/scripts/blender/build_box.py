"""크로스핏 박스(체육관) 공간 GLB 를 처음부터 다시 굽는 스크립트.

실행:
  blender -b --factory-startup -P scripts/blender/build_box.py -- --work <작업폴더>
  blender -b --factory-startup -P scripts/blender/build_box.py -- --work <작업폴더> --stages verify

단계(--stages, 쉼표로 이음. 기본 build,export,render):
  build   게임 메시 + 하이폴리 원본 + 절차 텍스처(numpy) + Cycles AO 베이크 + 재질 + .blend 저장
  export  public/models/box.glb 내보내기
  render  검수용 렌더(게임 시점 16:9 와 9:16, 뒤 벽 정면, 위에서 본 평면, 클레이, 비교, 디테일)
  verify  내보낸 GLB 를 새 씬으로 다시 읽어 삼각형 수, 노드 이름, UV 방향 확인(별도 실행 권장)
  glbrender  내보낸 GLB 를 새 씬으로 읽어 게임 시점을 렌더(재질과 텍스처가 GLB 안에서 살아 있는지)

좌표(glTF 축): Y 위, 단위 미터, 원점은 방 바닥 한가운데, 선수는 원점에서 +Z 를 본다.
뒤 벽 안쪽 면 z=-4.0, 왼쪽 벽 안쪽 면 x=-4.0, 앞(+Z)과 오른쪽(+X)은 열린 단면 컷어웨이.

텍스처: 바닥, 콘크리트, 벽돌은 numpy 로 절차 생성한 색 / 거칠기 / 노멀 + Cycles 로 구운 AO(색에 곱함).
하이폴리 원본(HIGH_SOURCE 컬렉션)은 철골 세트와 실제 벽돌 한 장씩 쌓은 벽이고, 로우폴리 벽은 그 배치를 따른
노멀 맵으로 같은 인상을 낸다.
"""
import argparse
import json
import math
import os
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib.geo import Part, Q, T, rot, rrect, g2b  # noqa: E402
from lib import common as C  # noqa: E402

# ---------------------------------------------------------------- 치수(m)
ROOM = 4.5            # 바닥 반폭
WALL_IN = 4.0         # 벽 안쪽 면 위치(뒤 벽 z=-4.0, 왼쪽 벽 x=-4.0)
WALL_T = 0.5          # 벽 두께(바깥 면이 바닥 끝 -4.5 와 맞는다)
WALL_H = 4.0
BASE_H = 0.12         # 걸레받이 높이
WALL_SPAN = 8.5       # 벽 안쪽 면에서 열린 쪽 끝(4.5)까지
FLOOR_TEX = 1024
WALL_W, WALL_HH = 1024, 512   # 콘크리트
BRICK_S = 1024

TAPE_H = 0.003
TAPE_W = 0.05

# 보 높이: 대들보(z 방향)는 3.57~3.93, 작은 보(x 방향)는 3.69~3.93
GIRDER_X = -3.75
GIRDER_D = 0.36
BEAM_D = 0.24
BEAM_TOP = 3.93
BEAM_BOT = BEAM_TOP - BEAM_D
COL_XZ = (-3.75, -3.75)

BOARD_C = (-1.2, 1.9)     # 화이트보드 중심(x, y)
BOARD_W, BOARD_H = 2.0, 1.2
BOARD_Z = -3.96           # 보드 면(벽 앞 0.04)
TIMER_C = (1.4, 2.7)
TIMER_W, TIMER_HT, TIMER_DEPTH = 1.4, 0.5, 0.10
TIMER_BACK = -3.99
TIMER_FRONT = TIMER_BACK + TIMER_DEPTH      # -3.89

LAMP_Y = 3.25
LAMPS = [("LampA", (-2.4, LAMP_Y, -0.8)), ("LampB", (0.0, LAMP_Y, -0.8)),
         ("LampC", (2.4, LAMP_Y, -0.8)), ("LampD", (-1.2, LAMP_Y, -3.75))]
BEAM_ZS = (-3.75, -0.8)   # x 방향 작은 보의 z

# ---------------------------------------------------------------- 색(선형 값은 srgb 에서 변환)


def lin(r, g, b):
    return tuple(float(C.srgb_dec(np.array(c))) for c in (r, g, b))


MATS = {
    # 이름: (선형 색, 거칠기, 금속성)
    "TapeYellow": (lin(0.94, 0.68, 0.0), 0.55, 0.0),
    "TapeWhite": (lin(0.86, 0.86, 0.84), 0.55, 0.0),
    "Baseboard": (lin(0.075, 0.075, 0.08), 0.72, 0.0),
    "SteelBlack": (lin(0.085, 0.088, 0.094), 0.5, 0.7),
    "AluminumFrame": (lin(0.74, 0.75, 0.77), 0.36, 0.9),
    "BoardWhite": (lin(0.93, 0.94, 0.95), 0.35, 0.0),
    "TimerBlack": (lin(0.10, 0.10, 0.11), 0.45, 0.0),
    "TimerFaceBlack": (lin(0.02, 0.02, 0.022), 0.25, 0.0),
    "PlateRed": (lin(0.66, 0.10, 0.09), 0.8, 0.0),
    "PlateBlue": (lin(0.10, 0.25, 0.65), 0.8, 0.0),
    "PlateYellow": (lin(0.88, 0.66, 0.08), 0.8, 0.0),
    "PlateGreen": (lin(0.12, 0.50, 0.22), 0.8, 0.0),
}


def parse():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=os.path.abspath(os.path.join(here, "..", "..")))
    ap.add_argument("--work", default=os.path.join(tempfile.gettempdir(), "box_work"))
    ap.add_argument("--stages", default="build,export,render")
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--res", type=int, default=1280)
    ap.add_argument("--views", default="all")
    ap.add_argument("--quality", type=int, default=88)
    ap.add_argument("--engine", default="CYCLES")
    ap.add_argument("--exposure", type=float, default=-0.8)
    return ap.parse_args(argv)


# ================================================================ 절차 텍스처(numpy)
def smooth(t):
    return t * t * (3 - 2 * t)


def vnoise(h, w, cy, cx, rng):
    g = rng.random((cy + 2, cx + 2)).astype(np.float32)
    ys = np.arange(h, dtype=np.float32) * (cy / h)
    xs = np.arange(w, dtype=np.float32) * (cx / w)
    iy, ix = ys.astype(int), xs.astype(int)
    fy = smooth(ys - iy)[:, None]
    fx = smooth(xs - ix)[None, :]
    a = g[iy][:, ix]
    b = g[iy][:, ix + 1]
    c = g[iy + 1][:, ix]
    d = g[iy + 1][:, ix + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(h, w, cy, cx, octs, rng, gain=0.55):
    tot = 0.0
    amp = 1.0
    norm = 0.0
    for o in range(octs):
        tot = tot + amp * vnoise(h, w, cy * 2 ** o, cx * 2 ** o, rng)
        norm += amp
        amp *= gain
    return tot / norm


def normal_map(h, k):
    gy, gx = np.gradient(h)
    n = np.dstack([-gx * k, gy * k, np.ones_like(h)])
    n = n / np.linalg.norm(n, axis=2, keepdims=True)
    return (n * 0.5 + 0.5).astype(np.float32)


def tex_floor(S=FLOOR_TEX, seed=11):
    """진회색 고무 매트 9 x 9 m 한 장. 1 m 타일마다 톤이 달라서 반복 무늬가 안 보인다."""
    rng = np.random.default_rng(seed)
    px = S / 9.0
    rows, cols = np.mgrid[0:S, 0:S].astype(np.float32)
    X = (cols + 0.5) / px - 4.5
    Z = (rows + 0.5) / px - 4.5
    lum = (1 + 0.20 * (fbm(S, S, 4, 4, 5, rng) - 0.5) + 0.10 * (fbm(S, S, 22, 22, 3, rng) - 0.5))
    ti = np.clip(np.floor(X + 4.5).astype(int), 0, 8)
    tj = np.clip(np.floor(Z + 4.5).astype(int), 0, 8)
    tone = rng.uniform(0.84, 1.12, (9, 9)).astype(np.float32)
    ang = rng.uniform(0, 2 * np.pi, (9, 9)).astype(np.float32)
    fx = (X + 4.5) % 1.0
    fz = (Z + 4.5) % 1.0
    lum = lum * tone[tj, ti]
    lum = lum * (1 + 0.07 * ((fx - 0.5) * np.cos(ang[tj, ti]) + (fz - 0.5) * np.sin(ang[tj, ti])))
    d = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fz, 1 - fz))
    seam = np.exp(-(d / 0.0055) ** 2)
    lum = lum * (1 - 0.6 * seam) * (1 + 0.14 * np.exp(-((d - 0.013) / 0.007) ** 2))
    # 흰 회색 알갱이와 어두운 알갱이(EPDM 칩)
    r = rng.random((S, S)).astype(np.float32)
    lum = np.where(r > 0.982, lum * 2.6, lum)
    lum = np.where(r < 0.014, lum * 0.55, lum)
    # 많이 밟은 자리(플랫폼, 원점, 로잉)는 분필과 마찰로 조금 밝다
    use = np.zeros((S, S), np.float32)
    for (cx_, cz_, rad) in ((2.4, 0.0, 1.7), (0.0, 0.0, 1.7), (-2.4, -1.0, 1.8), (0.8, 2.2, 1.2)):
        use += np.exp(-(((X - cx_) ** 2 + (Z - cz_) ** 2) / (rad ** 2)))
    scuff = smooth(np.clip((fbm(S, S, 9, 9, 4, rng) - 0.48) / 0.28, 0, 1)) * np.clip(use, 0, 1)
    streak = smooth(np.clip((fbm(S, S, 4, 60, 3, rng) - 0.55) / 0.2, 0, 1)) * np.clip(use, 0, 1)
    lum = lum * (1 + 0.20 * scuff + 0.10 * streak)
    base = np.array([0.0185, 0.0195, 0.0215], np.float32)
    col = lum[..., None] * base
    blue = rng.random((S, S)) > 0.9975
    col[blue] = col[blue] * 0.5 + np.array([0.01, 0.025, 0.07], np.float32) * 1.2
    mr = np.zeros((S // 2, S // 2, 3), np.float32)
    rough = 0.90 + 0.05 * (fbm(S, S, 6, 6, 3, rng) - 0.5) * 2 + 0.05 * scuff - 0.06 * seam
    rough = np.clip(rough, 0.7, 1.0)
    mr[..., 0] = 1.0
    mr[..., 1] = C.down2(rough)
    return np.clip(col, 0, 1), mr


def tex_concrete(H=WALL_HH, W=WALL_W, seed=21):
    """짙은 회색 프리캐스트 콘크리트 패널 벽(8.5 x 4 m). 패널 이음, 타이 홀, 물 자국."""
    rng = np.random.default_rng(seed)
    rows, cols = np.mgrid[0:H, 0:W].astype(np.float32)
    X = WALL_SPAN * (cols + 0.5) / W          # 0 = 왼쪽 벽 안쪽, 8.5 = 열린 끝
    Y = WALL_H * (1 - (rows + 0.5) / H)
    pw, ph = 1.4, 2.0
    lum = 1 + 0.30 * (fbm(H, W, 3, 6, 5, rng) - 0.5) + 0.10 * (fbm(H, W, 20, 40, 3, rng) - 0.5)
    pi = np.clip(np.floor(X / pw).astype(int), 0, 6)
    pj = np.clip(np.floor(Y / ph).astype(int), 0, 1)
    tone = rng.uniform(0.88, 1.08, (2, 7)).astype(np.float32)
    lum = lum * tone[pj, pi]
    fx = X % pw
    dxj = np.minimum(fx, pw - fx)
    dyj = np.abs(Y - ph)
    joint = np.maximum(np.exp(-(dxj / 0.0075) ** 2), np.exp(-(dyj / 0.0075) ** 2))
    joint = np.where((X < 0.02) | (X > WALL_SPAN - 0.02), 0, joint) if False else joint
    # 타이 홀
    hx = np.minimum(np.abs(fx - 0.35), np.abs(fx - 1.05))
    m = (Y - 0.5) % 1.0
    hy = np.minimum(m, 1 - m)
    hole = np.exp(-(hx ** 2 + hy ** 2) / (2 * 0.017 ** 2))
    # 위에서 흐른 물 자국, 아래쪽 때
    streak = fbm(H, W, 2, 70, 4, rng)
    stain = smooth(np.clip((streak - 0.52) / 0.22, 0, 1))
    lum = lum * (1 - 0.30 * stain * (0.4 + 0.6 * (1 - Y / WALL_H)))
    lum = lum * (0.72 + 0.28 * smooth(np.clip(Y / 1.3, 0, 1)))
    r = rng.random((H, W)).astype(np.float32)
    pore = (r < 0.0035)
    lum = np.where(pore, lum * 0.55, lum)
    lum = lum * (1 - 0.58 * joint) * (1 - 0.8 * hole)
    lum = lum * (1 + 0.05 * (rng.random((H, W)) - 0.5))
    base = np.array([0.0600, 0.0610, 0.0635], np.float32)
    col = lum[..., None] * base
    height = 0.25 * fbm(H, W, 40, 80, 3, rng) - 1.1 * joint - 1.3 * hole - 0.6 * pore
    nrm = normal_map(height.astype(np.float32), 1.4)
    mr = np.zeros((H // 2, W // 2, 3), np.float32)
    rough = 0.86 + 0.10 * (fbm(H, W, 6, 12, 3, rng) - 0.5) * 2 + 0.05 * stain
    mr[..., 0] = 1.0
    mr[..., 1] = C.down2(np.clip(rough, 0.7, 1.0))
    return np.clip(col, 0, 1), nrm, mr


def tex_brick(S=BRICK_S, seed=31):
    """짙은 적갈색 러닝본드 벽돌 벽(8.5 x 4 m). 벽돌 한 장마다 색이 다르고 줄눈이 파여 있다."""
    rng = np.random.default_rng(seed)
    rows, cols = np.mgrid[0:S, 0:S].astype(np.float32)
    X = WALL_SPAN * (cols + 0.5) / S
    Y = WALL_H * (1 - (rows + 0.5) / S)
    Lb, Hb, mj = BRICK_L, BRICK_H, BRICK_M
    pxp, pyp = Lb + mj, Hb + mj
    c = np.floor(Y / pyp).astype(int)
    yy = Y - c * pyp
    xs = X + (c % 2) * pxp * 0.5
    bi = np.floor(xs / pxp).astype(int)
    xx = xs - bi * pxp
    dxe = np.minimum(xx - mj, pxp - xx)
    dye = np.minimum(yy - mj, pyp - yy)
    d = np.minimum(dxe, dye)                   # 벽돌 안쪽 거리(m), 줄눈은 음수
    cov = smooth(np.clip((d + 0.0018) / 0.0036, 0, 1))
    tab = rng.random((c.max() + 2, bi.max() + 2, 4)).astype(np.float32)
    t0 = tab[c, bi, 0]
    t1 = tab[c, bi, 1]
    dark = np.array([0.30, 0.13, 0.095], np.float32)
    mid = np.array([0.48, 0.22, 0.16], np.float32)
    light = np.array([0.58, 0.30, 0.21], np.float32)
    srgb = np.where((t0 < 0.5)[..., None], dark + (mid - dark) * (t0 * 2)[..., None],
                    mid + (light - mid) * ((t0 - 0.5) * 2)[..., None])
    # 가끔 그을린 벽돌
    burnt = (t1 > 0.93)[..., None]
    srgb = np.where(burnt, srgb * 0.62 + np.array([0.02, 0.02, 0.03]), srgb)
    brick_lin = C.srgb_dec(np.clip(srgb, 0, 1))
    n1 = fbm(S, S, 30, 30, 4, rng)
    n2 = fbm(S, S, 140, 140, 2, rng)
    brick_lin = brick_lin * (0.78 + 0.34 * n1[..., None]) * (0.92 + 0.16 * n2[..., None])
    brick_lin = brick_lin * (0.82 + 0.18 * smooth(np.clip(d / 0.008, 0, 1)))[..., None]
    brick_lin = brick_lin * (0.9 + 0.2 * (0.5 + (tab[c, bi, 2] - 0.5)))[..., None]
    mortar_srgb = np.array([0.30, 0.29, 0.28], np.float32)
    mortar_lin = C.srgb_dec(mortar_srgb) * (0.7 + 0.5 * n2[..., None]) * (0.8 + 0.4 * n1[..., None])
    col = brick_lin * cov[..., None] + mortar_lin * (1 - cov[..., None])
    col = col * (0.80 + 0.20 * smooth(np.clip(Y / 1.2, 0, 1)))[..., None]
    height = (smooth(np.clip(d / 0.005, 0, 1)) * (0.75 + 0.25 * tab[c, bi, 3])
              + 0.10 * n2 + 0.08 * fbm(S, S, 60, 60, 2, rng))
    nrm = normal_map(height.astype(np.float32), 2.4)
    mr = np.zeros((S // 2, S // 2, 3), np.float32)
    rough = np.where(cov > 0.5, 0.80 + 0.06 * n1, 0.96)
    mr[..., 0] = 1.0
    mr[..., 1] = C.down2(rough.astype(np.float32))
    return np.clip(col, 0, 1), nrm, mr


BRICK_L, BRICK_H, BRICK_M = 0.28, 0.085, 0.014


# ================================================================ 지오메트리 도구
def rrect_path(cx, cy, z, hw, hh, r, n=5):
    pts = []
    for (sx, sy, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        ccx, ccy = cx + sx * (hw - r), cy + sy * (hh - r)
        for k in range(n + 1):
            a = math.radians(a0 + 90.0 * k / n)
            pts.append((ccx + r * math.cos(a), ccy + r * math.sin(a), z))
    return pts


def rect_ring(p, cx, cy, z, hw, hh, r, depth, width, mat, prof_r=0.006, segs=3):
    """직사각형 고리(알루미늄 틀, 타이머 테두리). 단면 depth(z) x width(면 안쪽), 모서리가 둥글다."""
    path = rrect_path(cx, cy, z, hw, hh, r, n=p.q.n(4, 7))
    prof = rrect(depth, width, min(prof_r, depth * 0.45, width * 0.45), n=segs)
    p.sweep(path, prof, mat, up=(0, 0, 1), closed=True)


def bolt(p, c, axis, mat, r=0.008, h=0.006, n=6):
    p.lathe([(0, 0), (0, r), (h, r), (h, 0)], p.q.n(n, 2 * n), mat, axis=axis, center=c)


def assign_uv(me, fn):
    uv = me.uv_layers.new(name="UVMap") if not me.uv_layers else me.uv_layers[0]
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = fn((v.x, v.z, -v.y))   # Blender 축 -> glTF 축


def ring_tape(p, cx, cz, hw, hz, tw, h, mat):
    """바닥 위 테이프 고리(윗면 y=h). 한 장의 띠로 모서리가 딱 맞는다. 중심선이 (hw, hz)."""
    bm = p.bm
    ox, oz = hw + tw / 2, hz + tw / 2
    ix, iz = hw - tw / 2, hz - tw / 2
    def v(x, y, z):
        return bm.verts.new((cx + x, y, cz + z))
    otop = [v(-ox, h, -oz), v(ox, h, -oz), v(ox, h, oz), v(-ox, h, oz)]
    itop = [v(-ix, h, -iz), v(ix, h, -iz), v(ix, h, iz), v(-ix, h, iz)]
    obot = [v(-ox, 0, -oz), v(ox, 0, -oz), v(ox, 0, oz), v(-ox, 0, oz)]
    ibot = [v(-ix, 0, -iz), v(ix, 0, -iz), v(ix, 0, iz), v(-ix, 0, iz)]

    def face(vs, expect):
        f = bm.faces.new(vs)
        if f.normal.dot(Vector(expect)) < 0:
            f.normal_flip()
        f.material_index = mat
        f.smooth = False
    for i in range(4):
        j = (i + 1) % 4
        face([otop[i], otop[j], itop[j], itop[i]], (0, 1, 0))
        mx = (otop[i].co + otop[j].co) * 0.5 - Vector((cx, h, cz))
        mx.y = 0
        face([obot[i], obot[j], otop[j], otop[i]], mx)
        face([ibot[i], ibot[j], itop[j], itop[i]], -mx)


# ================================================================ 모델: 철골
def ibeam(p, axis, c, length, depth, fw, tf, tw, bev=0.002):
    if axis == "x":
        sf, sw = (length, tf, fw), (length, depth - 2 * tf, tw)
    else:
        sf, sw = (fw, tf, length), (tw, depth - 2 * tf, length)
    p.box((c[0], c[1] + depth / 2 - tf / 2, c[2]), sf, 0, bevel=bev, segs=p.q.n(1, 2))
    p.box((c[0], c[1] - depth / 2 + tf / 2, c[2]), sf, 0, bevel=bev, segs=p.q.n(1, 2))
    p.box(c, sw, 0, bevel=0)


def end_plate(p, axis, pos, c, depth, fw, sign=1):
    """열린 쪽 보 끝판과 볼트 네 개."""
    t = 0.014
    if axis == "x":
        p.box((pos + sign * t / 2, c[1], c[2]), (t, depth + 0.03, fw + 0.04), 0, bevel=0.003, segs=p.q.n(1, 2))
        for dy in (-1, 1):
            for dz in (-1, 1):
                bolt(p, (pos + sign * t, c[1] + dy * depth * 0.38, c[2] + dz * fw * 0.36), "x", 0, h=0.008)
    else:
        p.box((c[0], c[1], pos + sign * t / 2), (fw + 0.04, depth + 0.03, t), 0, bevel=0.003, segs=p.q.n(1, 2))
        for dy in (-1, 1):
            for dx in (-1, 1):
                bolt(p, (c[0] + dx * fw * 0.36, c[1] + dy * depth * 0.38, pos + sign * t), "z", 0, h=0.008)


def splice(p, axis, c, depth, tf, tw, plate_len=0.42):
    """웹 양쪽에 대는 이음판과 볼트."""
    hh = depth - 2 * tf - 0.03
    for s in (-1, 1):
        if axis == "x":
            p.box((c[0], c[1], c[2] + s * (tw / 2 + 0.003)), (plate_len, hh, 0.006), 0, bevel=0.0015, segs=1)
            for ix in (-1, 1):
                for iy in (-1, 1):
                    bolt(p, (c[0] + ix * plate_len * 0.33, c[1] + iy * hh * 0.28, c[2] + s * (tw / 2 + 0.006)),
                         "z" if s > 0 else "z", 0, r=0.0075, h=0.006 * s)
        else:
            p.box((c[0] + s * (tw / 2 + 0.003), c[1], c[2]), (0.006, hh, plate_len), 0, bevel=0.0015, segs=1)
            for iz in (-1, 1):
                for iy in (-1, 1):
                    bolt(p, (c[0] + s * (tw / 2 + 0.006), c[1] + iy * hh * 0.28, c[2] + iz * plate_len * 0.33),
                         "x", 0, r=0.0075, h=0.006 * s)


def build_steel(q):
    p = Part(q)
    x0, x1 = -4.1, ROOM
    # 작은 보 둘(x 방향): 왼쪽은 벽에 박혀 있고 열린 쪽에 끝판
    for z in BEAM_ZS:
        cy = BEAM_TOP - BEAM_D / 2
        L = x1 - x0
        ibeam(p, "x", ((x0 + x1) / 2, cy, z), L, BEAM_D, 0.12, 0.014, 0.009)
        end_plate(p, "x", x1, (0, cy, z), BEAM_D, 0.12)
        splice(p, "x", (1.6, cy, z), BEAM_D, 0.014, 0.009)
        splice(p, "x", (-1.7, cy, z), BEAM_D, 0.014, 0.009)
    # 대들보(z 방향): 열린 쪽(+z)에 끝판
    gy = BEAM_TOP - GIRDER_D / 2 + 0.0
    gy = 3.93 - GIRDER_D / 2
    z0, z1 = -4.1, ROOM
    ibeam(p, "z", (GIRDER_X, gy, (z0 + z1) / 2), z1 - z0, GIRDER_D, 0.17, 0.018, 0.011)
    end_plate(p, "z", z1, (GIRDER_X, gy, 0), GIRDER_D, 0.17)
    splice(p, "z", (GIRDER_X, gy, 1.5), GIRDER_D, 0.018, 0.011, 0.5)
    splice(p, "z", (GIRDER_X, gy, -1.4), GIRDER_D, 0.018, 0.011, 0.5)
    # 기둥(구석)
    cx, cz = COL_XZ
    top = 3.93 - GIRDER_D          # 대들보 아래
    p.box((cx, 0.01, cz), (0.34, 0.02, 0.34), 0, bevel=0.004, segs=p.q.n(1, 2))          # 베이스 플레이트
    for sx in (-1, 1):
        for sz in (-1, 1):
            bolt(p, (cx + sx * 0.14, 0.02, cz + sz * 0.14), "y", 0, r=0.012, h=0.016, n=6)
    h = top - 0.02
    for s in (-1, 1):
        p.box((cx, 0.02 + h / 2, cz + s * 0.092), (0.20, h, 0.016), 0, bevel=0.002, segs=p.q.n(1, 2))
    p.box((cx, 0.02 + h / 2, cz), (0.012, h, 0.17), 0, bevel=0)
    p.box((cx, top - 0.006, cz), (0.26, 0.012, 0.26), 0, bevel=0.003, segs=p.q.n(1, 2))   # 머리판
    for sx in (-1, 1):                                   # 기둥 허리 이음판
        for sz in (-1, 1):
            bolt(p, (cx + sx * 0.08, 1.05, cz + sz * 0.1), "y", 0, r=0.007, h=0.006)
    # 가새(기둥에서 보로)
    def brace(a, b, plane):
        (ax, ay), (bx, by) = a, b
        L = math.hypot(bx - ax, by - ay) + 0.04
        ang = math.degrees(math.atan2(by - ay, bx - ax))
        mid = ((ax + bx) / 2, (ay + by) / 2)
        if plane == "xy":   # z = 상수, 기둥 쪽 z
            p.box((0, 0, 0), (L, 0.07, 0.012), 0, bevel=0.002, segs=1, xf=T(mid[0], mid[1], cz) @ rot("Z", ang))
        else:               # x = 상수, a=(z,y)
            p.box((0, 0, 0), (0.012, 0.07, L), 0, bevel=0.002, segs=1,
                  xf=T(cx, mid[1], mid[0]) @ rot("X", -ang))
    brace((cx + 0.10, 2.75), (cx + 0.80, BEAM_BOT + 0.005), "xy")
    brace((cz + 0.10, 2.75), (cz + 0.80, 3.93 - GIRDER_D + 0.005), "zy")
    for (bx, by, bz) in ((cx + 0.82, BEAM_BOT - 0.04, cz), ):
        p.box((bx, by, bz), (0.10, 0.10, 0.012), 0, bevel=0.002, segs=1)
    # 벽에 붙은 전선관(뒤 벽, 보드 위쪽)과 클램프
    ycon, zcon = 3.42, -3.955
    p.lathe([(-4.0, 0), (-4.0, 0.016), (ROOM, 0.016), (ROOM, 0)], p.q.n(8, 12), 0, axis="x", center=(0, ycon, zcon))
    for xk in (-3.4, -2.0, -0.6, 0.8, 2.2, 3.6):
        p.box((xk, ycon, zcon - 0.006), (0.04, 0.05, 0.016), 0, bevel=0.002, segs=1)
        bolt(p, (xk, ycon + 0.0, zcon + 0.016), "z", 0, r=0.006, h=0.005)
    # 지금 보이는 철골 전부: 안 보이는 아래면은 남겨 둔다(작아서)
    return p


def build_steel_mesh(q, name):
    return build_steel(q).finish(name, 35)


# ================================================================ 모델: 바닥, 벽, 테이프
def build_floor():
    p = Part(Q(False))
    p.box((0, -0.05, 0), (2 * ROOM, 0.1, 2 * ROOM), 0, bevel=0)
    me = p.finish("Floor", 35)
    assign_uv(me, lambda g: ((g[0] + ROOM) / (2 * ROOM), 1 - (g[2] + ROOM) / (2 * ROOM)))
    for pg in me.polygons:
        pg.use_smooth = False
    return me


def build_wall_back():
    p = Part(Q(False))
    # x -4.0 ~ 4.5, z -4.5 ~ -4.0
    p.box(((-WALL_IN + ROOM) / 2, WALL_H / 2, -(WALL_IN + ROOM) / 2), (WALL_IN + ROOM, WALL_H, WALL_T), 0, bevel=0)
    p.box(((-WALL_IN + ROOM) / 2, BASE_H / 2, -WALL_IN + 0.0125), (WALL_IN + ROOM, BASE_H, 0.025), 1,
          bevel=0.005, segs=2)
    me = p.finish("WallBack", 35)
    assign_uv(me, lambda g: ((g[0] + WALL_IN) / WALL_SPAN, g[1] / WALL_H))
    return me


def build_wall_left():
    p = Part(Q(False))
    # x -4.5 ~ -4.0, z -4.5 ~ 4.5
    p.box((-(WALL_IN + ROOM) / 2, WALL_H / 2, 0), (WALL_T, WALL_H, 2 * ROOM), 0, bevel=0)
    zc = (-WALL_IN + 0.025 + ROOM) / 2
    p.box((-WALL_IN + 0.0125, BASE_H / 2, zc), (0.025, BASE_H, ROOM - (-WALL_IN + 0.025)), 1,
          bevel=0.005, segs=2)
    me = p.finish("WallLeft", 35)
    assign_uv(me, lambda g: ((ROOM - g[2]) / WALL_SPAN, g[1] / WALL_H))
    return me


def build_tape():
    p = Part(Q(False))
    ring_tape(p, 0.0, 0.0, 1.2, 1.2, TAPE_W, TAPE_H, 0)              # 버피 구역 2.4 x 2.4 (중심선)
    ring_tape(p, -2.4, -1.0, 0.45, 1.3, TAPE_W, TAPE_H, 1)           # 로잉 자리 0.9 x 2.6 (중심선)
    me = p.finish("FloorTape", 35)
    return me


# ================================================================ 모델: 화이트보드, 타이머, 조명, 소품
def build_whiteboard():
    p = Part(Q(False))
    cx, cy = BOARD_C
    hw, hh = BOARD_W / 2 + 0.02, BOARD_H / 2 + 0.02
    fz = -4.0 + 0.0275                      # 틀 단면 z 중심(벽에서 0.055 두께)
    rect_ring(p, cx, cy, fz, hw, hh, 0.026, 0.055, 0.04, 0, prof_r=0.008)
    p.box((cx, cy, (-4.0 + BOARD_Z - 0.002) / 2), (BOARD_W + 0.03, BOARD_H + 0.03, BOARD_Z + 4.0 - 0.003), 0)
    # 펜 받침대
    ty = cy - hh                            # 틀 아래면 높이 = 1.26
    p.box((cx, ty - 0.006, -3.94), (1.7, 0.012, 0.12), 0, bevel=0.002, segs=2)
    p.box((cx, ty + 0.009, -3.8875), (1.7, 0.03, 0.01), 0, bevel=0.003, segs=2)
    for s in (-1, 1):
        p.box((cx + s * 0.855, ty + 0.009, -3.94), (0.01, 0.03, 0.12), 0, bevel=0.003, segs=2)
    # 마커 셋과 지우개
    for i, (dx, dz, ang) in enumerate(((-0.55, -3.925, 4), (-0.40, -3.91, -6), (-0.26, -3.925, 2))):
        xf = T(cx + dx, ty + 0.008, dz) @ rot("Z", 0) @ rot("Y", ang)
        p.lathe([(-0.07, 0), (-0.07, 0.0075), (0.045, 0.0075), (0.045, 0)], 8, 7 if i != 1 else 10, axis="x", xf=xf)
        cap_col = (PEN_CAP_MAT if True else 7)
        p.lathe([(0.045, 0), (0.045, 0.0082), (0.07, 0.0082), (0.07, 0)], 8, cap_col, axis="x", xf=xf)
    p.box((cx + 0.55, ty + 0.011, -3.925), (0.11, 0.022, 0.04), 7, bevel=0.003, segs=2)
    me = p.finish("WhiteboardFrame", 35)
    return me


PEN_CAP_MAT = 10   # 아래 mats_whiteboard 에서 슬롯 번호를 맞춘다


def build_boardface():
    p = Part(Q(False))
    cx, cy = BOARD_C
    x0, x1 = cx - BOARD_W / 2, cx + BOARD_W / 2
    y0, y1 = cy - BOARD_H / 2, cy + BOARD_H / 2
    p.quad([(x0, y0, BOARD_Z), (x1, y0, BOARD_Z), (x1, y1, BOARD_Z), (x0, y1, BOARD_Z)], 0)
    me = p.finish("BoardFace", 35)
    assign_uv(me, lambda g: ((g[0] - x0) / BOARD_W, (g[1] - y0) / BOARD_H))
    return me


TIMER_FACE_W, TIMER_FACE_H = 1.30, 0.40


def build_timer_case():
    p = Part(Q(False))
    cx, cy = TIMER_C
    poly = [(cx + x, cy + y) for x, y in rrect(TIMER_W, TIMER_HT, 0.06, n=6)]
    p.prism(poly, TIMER_BACK, TIMER_FRONT, 0, bevel=0.01, segs=2)
    rect_ring(p, cx, cy, TIMER_FRONT - 0.001 + 0.0070, TIMER_W / 2 - 0.025, TIMER_HT / 2 - 0.025, 0.035,
              0.014, 0.05, 0, prof_r=0.005, segs=2)
    # 거치대: 벽에 볼트로 붙인 'ㄱ' 브래킷 둘이 케이스 윗면을 받친다
    for sx in (-0.5, 0.5):
        x = cx + sx
        p.box((x, cy + TIMER_HT / 2 + 0.07, -3.997), (0.05, 0.16, 0.006), 1, bevel=0.0015, segs=1)
        p.box((x, cy + TIMER_HT / 2 + 0.003, -3.94), (0.05, 0.006, 0.1), 1, bevel=0.0015, segs=1)
        for dy in (0.04, 0.10):
            bolt(p, (x, cy + TIMER_HT / 2 + dy, -3.994), "z", 1, r=0.007, h=0.006)
    # 아래로 나가는 전원선 한 가닥
    p.lathe([(0, 0), (0, 0.006), (0.55, 0.006), (0.55, 0)], 6, 0, axis="y",
            center=(cx + 0.45, cy - TIMER_HT / 2 - 0.55 + 0.0, -3.965))
    me = p.finish("TimerCase", 35)
    return me


def build_timerface():
    p = Part(Q(False))
    cx, cy = TIMER_C
    z = TIMER_FRONT + 0.002
    x0, x1 = cx - TIMER_FACE_W / 2, cx + TIMER_FACE_W / 2
    y0, y1 = cy - TIMER_FACE_H / 2, cy + TIMER_FACE_H / 2
    p.quad([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], 0)
    me = p.finish("TimerFace", 35)
    assign_uv(me, lambda g: ((g[0] - x0) / TIMER_FACE_W, (g[1] - y0) / TIMER_FACE_H))
    return me


def build_lamp(q):
    """선형 LED 하이베이. 원점은 발광면 중앙. 0=SteelBlack, 1=LampEmissive."""
    p = Part(q)
    p.box((0, 0.045, 0), (1.2, 0.05, 0.16), 0, bevel=0.012, segs=q.n(2, 3))
    p.box((0, 0.004, 0), (1.12, 0.014, 0.12), 1, bevel=0.002, segs=1)
    for s in (-1, 1):
        p.box((s * 0.607, 0.03, 0), (0.014, 0.08, 0.17), 0, bevel=0.003, segs=2)
    for s in (-0.4, 0.4):
        h = BEAM_BOT - LAMP_Y - 0.07
        p.lathe([(0.07, 0), (0.07, 0.006), (0.07 + h, 0.006), (0.07 + h, 0)], 6, 0, axis="y", center=(s, 0, 0))
        p.box((s, 0.07 + h - 0.004, 0), (0.05, 0.012, 0.05), 0, bevel=0.002, segs=1)
    return p


def build_plate_rack():
    """왼쪽 벽 원판 거치대. 0=SteelBlack, 1..4 = 플레이트 색(빨강, 파랑, 노랑, 초록)."""
    q = Q(False)
    p = Part(q)
    x0 = -WALL_IN                 # 벽면
    zs = (1.9, 3.1)
    for z in zs:                  # 벽에 박은 기둥
        p.box((x0 + 0.03, 1.0, z), (0.06, 1.6, 0.07), 0, bevel=0.004, segs=1)
        p.box((x0 + 0.006, 0.40, z), (0.012, 0.012, 0.16), 0, bevel=0.002, segs=1)
        p.box((x0 + 0.006, 1.80, z), (0.012, 0.012, 0.16), 0, bevel=0.002, segs=1)
    rows = ((0.55, 1, 0.225, 0.045), (0.95, 2, 0.20, 0.040), (1.35, 3, 0.175, 0.034), (1.75, 4, 0.15, 0.03))
    for (y, mat, rad, th) in rows:
        for z in zs:
            p.lathe([(0.05, 0), (0.05, 0.026), (0.34, 0.026), (0.34, 0)], 8, 0, axis="x",
                    center=(x0, y, z))                                                   # 뿔
            p.lathe([(0.34, 0.018), (0.34, 0.026), (0.37, 0.026), (0.37, 0.018)], 8, 0, axis="x", center=(x0, y, z))
            for k in range(2):
                xc = x0 + 0.10 + k * (th + 0.006)
                ch = 0.004
                p.lathe([(0, 0.0255), (0, rad - ch), (ch * 0.6, rad), (th - ch * 0.6, rad), (th, rad - ch), (th, 0.0255)],
                        20, mat, axis="x", center=(xc, y, z))
    return p


def build_db_rack():
    """뒤 벽 앞 덤벨 랙. 0=SteelBlack, 1=AluminumFrame(손잡이)."""
    p = Part(Q(False))
    cx, cz = 3.35, -3.62
    L = 1.9
    for sx in (-1, 1):
        for zz in (-0.2, 0.2):
            p.box((cx + sx * (L / 2 - 0.04), 0.4, cz + zz), (0.05, 0.8, 0.05), 0, bevel=0.004, segs=1)
    for y in (0.40, 0.78):
        p.box((cx, y, cz + 0.12), (L, 0.04, 0.1), 0, bevel=0.004, segs=1)
        p.box((cx, y + 0.02, cz - 0.1), (L, 0.06, 0.018), 0, bevel=0.004, segs=1)
        p.box((cx, y - 0.1, cz), (L, 0.04, 0.05), 0, bevel=0.003, segs=1)
    p.box((cx, 0.02, cz + 0.2), (L, 0.04, 0.05), 0, bevel=0.003, segs=1)
    p.box((cx, 0.02, cz - 0.2), (L, 0.04, 0.05), 0, bevel=0.003, segs=1)
    for tier, y in enumerate((0.40, 0.78)):
        for i in range(6):
            x = cx - 0.78 + i * 0.312
            s = 0.045 + 0.007 * i + (0.0 if tier else -0.0)
            yc = y + 0.02 + s
            p.lathe([(-0.07, 0), (-0.07, 0.0165), (0.07, 0.0165), (0.07, 0)], 8, 1, axis="y", xf=T(x, yc, cz + 0.02) @ rot("Z", 0), center=(0, 0, 0)) if False else None
            hx = x
            p.lathe([(-0.07, 0), (-0.07, 0.0165), (0.07, 0.0165), (0.07, 0)], 8, 1, axis="z", center=(hx, yc, cz), xf=None)
            for sgn in (-1, 1):
                p.lathe([(-0.045, 0), (-0.045, s * 1.15), (0.045, s * 1.15), (0.045, 0)], 6, 0, axis="z",
                        center=(hx, yc, cz + sgn * 0.11), bevel=0.006, segs=1)
    return p


# ================================================================ 재질
def make_mat(name):
    c, r, m = MATS[name]
    return C.mat_simple(name, c, r, m)


def lamp_material():
    return C.mat_simple("LampEmissive", lin(0.9, 0.9, 0.85), 0.4, 0.0, emit=(0.80, 0.74, 0.62), emit_strength=1.0)


# ================================================================ 하이폴리 벽돌 벽(원본)
def build_brick_hi():
    p = Part(Q(True))
    Lb, Hb, mj = BRICK_L, BRICK_H, BRICK_M
    pxp, pyp = Lb + mj, Hb + mj
    n = int(WALL_H / pyp)
    for c in range(n):
        y = c * pyp + mj + Hb / 2
        off = (c % 2) * pxp * 0.5
        i = -1
        while True:
            z0 = ROOM - (-off + i * pxp) - mj          # 벽 길이 방향(+z 에서 -z 로) 시작
            zc = z0 - Lb / 2
            if zc - Lb / 2 < -ROOM:
                break
            if zc + Lb / 2 > -WALL_IN - 0.0 and z0 > -WALL_IN - 0.0 and zc - Lb / 2 < -WALL_IN:
                pass
            if zc + Lb / 2 > ROOM + 0.0:
                i += 1
                continue
            p.box((-WALL_IN - 0.016, y, zc), (0.04, Hb, Lb), 0, bevel=0.004, segs=1)
            i += 1
    # 줄눈 판
    p.box((-WALL_IN - 0.012, WALL_H / 2, 0), (0.024, WALL_H, 2 * ROOM), 1)
    return p


# ================================================================ 베이크(AO)
def bake_ao_obj(scene, obj, size_wh, path, dist=0.9, samples=96):
    w, h = size_wh
    me = obj.data
    idx = [pg.material_index for pg in me.polygons]
    saved = list(me.materials)
    me.materials.clear()
    tmp = bpy.data.materials.new("bake_tmp")
    tmp.use_nodes = True
    me.materials.append(tmp)
    for pg in me.polygons:
        pg.material_index = 0
    img = bpy.data.images.new("bake_ao", w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    arr = np.ones((h, w, 4), np.float32)
    img.pixels.foreach_set(arr.ravel())
    nd = tmp.node_tree.nodes.new("ShaderNodeTexImage")
    nd.image = img
    tmp.node_tree.nodes.active = nd
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bk = scene.render.bake
    bk.use_selected_to_active = False
    bk.margin = 6
    bk.margin_type = "EXTEND"
    bk.use_clear = False
    scene.cycles.samples = samples
    if scene.world is None:
        scene.world = bpy.data.worlds.new("bakeW")
    scene.world.light_settings.distance = dist
    bpy.ops.object.bake(type="AO")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    me.materials.clear()
    for m in saved:
        me.materials.append(m)
    for pg, i in zip(me.polygons, idx):
        pg.material_index = i
    bpy.data.materials.remove(tmp)
    return path


def combine_ao(col_lin, ao_path, strength=0.62, floor_v=0.38):
    """색(선형) x AO. AO 는 한 번 흐려서 노이즈를 없앤다."""
    ao = C.read_png_np(ao_path)[..., :1]
    ao = C.box_blur(ao, 5)
    aof = (1 - strength) + strength * np.clip(ao, 0, 1)
    aof = np.maximum(aof, floor_v)
    return col_lin * aof


# ================================================================ 조립
def build(args):
    work, tex = args.work, os.path.join(args.work, "tex")
    os.makedirs(tex, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    c_game = C.get_coll("GAME")
    c_hi = C.get_coll("HIGH_SOURCE")
    stats = {"tris": {}}

    def add(name, me, parent=None, loc=None):
        o = C.new_obj(name, me, c_game)
        if parent is not None:
            o.parent = parent
        if loc is not None:
            o.location = g2b(loc)
        stats["tris"][name] = C.tri_count(me)
        return o

    M = {n: make_mat(n) for n in MATS}
    M["LampEmissive"] = lamp_material()

    # ---- 바닥, 벽, 테이프
    floor = add("Floor", build_floor())
    wback = add("WallBack", build_wall_back())
    wleft = add("WallLeft", build_wall_left())
    tape = add("FloorTape", build_tape())
    tape.data.materials.append(M["TapeYellow"])
    tape.data.materials.append(M["TapeWhite"])

    # ---- 철골
    steel_me = build_steel_mesh(Q(False), "Steel")
    steel_me.materials.append(M["SteelBlack"])
    steel = add("Steel", steel_me)

    # ---- 화이트보드
    wb = C.new_empty("Whiteboard", c_game)
    wbf_me = build_whiteboard()
    for m in (M["AluminumFrame"],):
        wbf_me.materials.append(m)
    # 슬롯: 0 알루미늄, 1~6 자리 채움, 7 지우개/펜 몸통(검정), 10 펜 뚜껑(빨강)
    while len(wbf_me.materials) < 11:
        wbf_me.materials.append(M["AluminumFrame"])
    wbf_me.materials[7] = M["TimerBlack"]
    wbf_me.materials[10] = M["PlateRed"]
    wbf = add("WhiteboardFrame", wbf_me, parent=wb)
    bf_me = build_boardface()
    bf_me.materials.append(M["BoardWhite"])
    add("BoardFace", bf_me, parent=wb)

    # ---- 타이머
    tm = C.new_empty("Timer", c_game)
    tc_me = build_timer_case()
    tc_me.materials.append(M["TimerBlack"])
    tc_me.materials.append(M["SteelBlack"])
    add("TimerCase", tc_me, parent=tm)
    tf_me = build_timerface()
    tf_me.materials.append(M["TimerFaceBlack"])
    add("TimerFace", tf_me, parent=tm)

    # ---- 조명 기구
    lights = C.new_empty("Lights", c_game)
    for name, pos in LAMPS:
        me = build_lamp(Q(False)).finish(name, 35)
        me.materials.append(M["SteelBlack"])
        me.materials.append(M["LampEmissive"])
        add(name, me, parent=lights, loc=pos)

    # ---- 소품(원판 거치대, 덤벨 랙)
    props = C.new_empty("Props", c_game)
    pr_me = build_plate_rack().finish("PlateRack", 35)
    for n in ("SteelBlack", "PlateRed", "PlateBlue", "PlateYellow", "PlateGreen"):
        pr_me.materials.append(M[n])
    add("PlateRack", pr_me, parent=props)
    db_me = build_db_rack().finish("DumbbellRack", 35)
    for n in ("SteelBlack", "AluminumFrame"):
        db_me.materials.append(M[n])
    add("DumbbellRack", db_me, parent=props)

    # ---- 하이폴리 원본
    hi_steel = C.new_obj("Steel_HI", build_steel_mesh(Q(True), "Steel_HI"), c_hi)
    hi_steel.data.materials.append(M["SteelBlack"])
    hb = C.new_obj("WallLeft_HI", build_brick_hi().finish("WallLeft_HI", 35), c_hi)
    hb.data.materials.append(C.mat_simple("HI_Brick", lin(0.42, 0.20, 0.15), 0.8, 0.0))
    hb.data.materials.append(C.mat_simple("HI_Mortar", lin(0.30, 0.29, 0.28), 0.95, 0.0))
    stats["hi_tris"] = {"Steel_HI": C.tri_count(hi_steel.data), "WallLeft_HI": C.tri_count(hb.data)}
    # 하이폴리는 AO 에 영향을 주지 않게 렌더에서 뺀다
    for o in c_hi.objects:
        o.hide_render = True
        o.hide_viewport = True

    # ---- 텍스처 생성
    C.setup_cycles_cpu(bpy.context.scene)
    floor_col, floor_mr = tex_floor()
    conc_col, conc_n, conc_mr = tex_concrete()
    brick_col, brick_n, brick_mr = tex_brick()

    for o in (floor, wback, wleft):
        o.hide_render = False
    ao = {}
    ao["floor"] = bake_ao_obj(bpy.context.scene, floor, (FLOOR_TEX, FLOOR_TEX), os.path.join(tex, "ao_floor.png"),
                              dist=0.9, samples=96)
    ao["back"] = bake_ao_obj(bpy.context.scene, wback, (WALL_W, WALL_HH), os.path.join(tex, "ao_back.png"),
                             dist=0.8, samples=96)
    ao["left"] = bake_ao_obj(bpy.context.scene, wleft, (BRICK_S, BRICK_S), os.path.join(tex, "ao_left.png"),
                             dist=0.8, samples=96)

    C.write_png(os.path.join(tex, "floor_basecolor.png"), C.srgb_enc(combine_ao(floor_col, ao["floor"])))
    C.write_png(os.path.join(tex, "floor_mr.png"), floor_mr)
    C.write_png(os.path.join(tex, "concrete_basecolor.png"), C.srgb_enc(combine_ao(conc_col, ao["back"])))
    C.write_png(os.path.join(tex, "concrete_mr.png"), conc_mr)
    C.write_png(os.path.join(tex, "concrete_normal.png"), conc_n)
    C.write_png(os.path.join(tex, "brick_basecolor.png"), C.srgb_enc(combine_ao(brick_col, ao["left"])))
    C.write_png(os.path.join(tex, "brick_mr.png"), brick_mr)
    C.write_png(os.path.join(tex, "brick_normal.png"), brick_n)

    m_floor = C.textured_material("RubberFloor", tex, "floor", use_normal=False)
    m_conc = C.textured_material("Concrete", tex, "concrete")
    m_brick = C.textured_material("Brick", tex, "brick")
    for o, m, extra in ((floor, m_floor, []), (wback, m_conc, [M["Baseboard"]]), (wleft, m_brick, [M["Baseboard"]])):
        keep = [pg.material_index for pg in o.data.polygons]      # clear() 가 면의 슬롯 번호를 0 으로 되돌린다
        o.data.materials.clear()
        o.data.materials.append(m)
        for e in extra:
            o.data.materials.append(e)
        for pg, i in zip(o.data.polygons, keep):
            pg.material_index = i

    # 번호 틈 정리: 재질 슬롯 하나를 안 쓰는 WhiteboardFrame 의 중복을 제거하기 위해 슬롯 정리
    compact_slots(wbf.data)

    # ---- 수치
    stats["total_tris"] = sum(stats["tris"].values())
    stats["materials"] = sorted({m.name for o in c_game.objects if o.type == "MESH" for m in o.data.materials})
    stats["extent"] = {}
    for o in c_game.objects:
        if o.type != "MESH":
            continue
        pts = np.array([(o.matrix_world @ v.co)[:] for v in o.data.vertices])
        g = np.stack([pts[:, 0], pts[:, 2], -pts[:, 1]], axis=1)
        stats["extent"][o.name] = {"min": [round(float(x), 4) for x in g.min(0)],
                                    "max": [round(float(x), 4) for x in g.max(0)]}
    with open(os.path.join(work, "stats.json"), "w") as f:
        json.dump(stats, f, indent=1)
    print("STATS", json.dumps({k: v for k, v in stats.items() if k != "extent"}))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(work, "box.blend"))


def compact_slots(me):
    """안 쓰는 재질 슬롯을 지우고 면의 번호를 다시 잇는다."""
    used = sorted({pg.material_index for pg in me.polygons})
    mats = [me.materials[i] for i in used]
    remap = {old: new for new, old in enumerate(used)}
    idx = [remap[pg.material_index] for pg in me.polygons]
    me.materials.clear()
    for m in mats:
        me.materials.append(m)
    for pg, i in zip(me.polygons, idx):
        pg.material_index = i


def export(args):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(args.work, "box.blend"))
    out = os.path.join(args.repo, "public", "models", "box.glb")
    for o in bpy.data.collections["HIGH_SOURCE"].objects:
        o.hide_viewport = True
    objs = list(bpy.data.collections["GAME"].objects)
    C.export_glb(objs, out, args.quality)


# ================================================================ 렌더
def lamp_lights():
    ls = []
    for name, (x, y, z) in LAMPS:
        ls.append((name + "_L", (x, y - 0.06, z), (x, 0.0, z + (0.0 if name != "LampD" else 1.0)), (1.1, 0.14), 420, (1.0, 0.94, 0.84)))
    return ls


LIGHTS = lamp_lights() + [
    ("window", (-3.6, 2.2, 3.5), (0, 0.8, 0), (2.0, 2.0), 250, (0.8, 0.9, 1.0)),
    ("wb", (-1.2, 3.0, -2.5), (-1.2, 1.9, -4.0), (2.2, 0.5), 260, (1.0, 0.97, 0.92)),
    ("rim", (0, 3.4, 3.5), (0, 0.8, 0), (3, 1), 150, (1.0, 1.0, 1.0)),
]

# 게임 시점: 카메라 (x>=1.9, y 1.1~1.9, z>=2.5)에서 원점을 본다
VIEWS = {
    "game": ((2.6, 1.55, 3.7), (0, 0.9, 0), 42, "16x9"),
    "game_low": ((2.0, 1.15, 2.7), (0, 0.9, 0), 46, "16x9"),
    "game_9x16": ((2.4, 1.6, 4.3), (0, 0.9, 0), 46, "9x16"),
    "back_wall": ((0.2, 1.9, 5.3), (0.2, 1.9, -4.0), 52, "16x9"),
    "wall_left": ((2.5, 1.7, 0.0), (-4.0, 1.7, 0.0), 62, "16x9"),
    "persp": ((7.2, 4.0, 7.2), (-0.4, 1.0, -0.4), 36, "16x9"),
    "board": ((-0.6, 1.9, -1.5), (-1.2, 1.9, -4.0), 38, "16x9"),
    "timer": ((1.4, 2.7, -0.9), (1.4, 2.7, -4.0), 24, "16x9"),
    "tray": ((-1.3, 1.5, -2.9), (-1.2, 1.3, -3.9), 38, "16x9"),
    "column": ((-2.2, 2.0, -2.3), (-3.75, 1.9, -3.75), 52, "16x9"),
    "racks": ((-1.0, 1.2, 0.9), (-3.6, 1.0, 2.6), 56, "16x9"),
    "dbrack": ((2.2, 1.2, -1.2), (3.35, 0.7, -3.6), 40, "16x9"),
}


def set_res(scene, base, shape):
    if shape == "9x16":
        scene.render.resolution_x = int(base * 9 / 16)
        scene.render.resolution_y = base
    else:
        scene.render.resolution_x = base
        scene.render.resolution_y = int(base * 9 / 16)


def test_textures(work):
    """보드와 타이머 UV 방향을 보려는 시험 그림(내보내지 않는다). 위가 위, 글자가 바르게 읽혀야 한다."""
    tex = os.path.join(work, "tex")
    # 화이트보드 2:1.2
    W, H = 1024, 614
    img = np.ones((H, W, 3), np.float32) * np.array([0.95, 0.95, 0.94])
    img[8:56, 12:12 + 230] = (0.8, 0.1, 0.1)       # 왼쪽 위 빨강
    img[8:56, W - 242:W - 12] = (0.1, 0.55, 0.15)  # 오른쪽 위 초록
    img[H - 56:H - 8, 12:242] = (0.1, 0.2, 0.7)    # 왼쪽 아래 파랑

    def bar(a, b, c, d, col):
        img[a:b, c:d] = col
    # 'WOD' 비슷한 굵은 글자 줄들
    for i, y in enumerate((120, 190, 260, 330, 400, 470)):
        wlen = (520, 640, 460, 580, 380, 300)[i]
        bar(y, y + 28, 60, 60 + wlen, (0.1, 0.1, 0.12))
        bar(y, y + 28, 60 + wlen + 24, 60 + wlen + 90, (0.1, 0.1, 0.12))
    # 'F' 모양(왼쪽 위와 아래가 구분되도록)
    bar(70, 78, 700, 880, (0.0, 0.0, 0.0))
    bar(70, 190, 700, 716, (0.0, 0.0, 0.0))
    bar(120, 128, 700, 840, (0.0, 0.0, 0.0))
    C.write_png(os.path.join(tex, "test_board.png"), img)
    # 타이머: 7세그먼트 '12:34'
    W, H = 1040, 320
    img = np.ones((H, W, 3), np.float32) * 0.012
    segs = {"0": "abcdef", "1": "bc", "2": "abdeg", "3": "abcdg", "4": "bcfg", "5": "acdfg", "6": "acdefg",
            "7": "abc", "8": "abcdefg", "9": "abcdfg"}

    def digit(x, ch):
        t, L, Hh = 18, 100, 110
        pos = {"a": (30, x + t, L), "d": (30 + 2 * Hh, x + t, L), "g": (30 + Hh, x + t, L)}
        for s in segs[ch]:
            if s in "adg":
                y = {"a": 30, "g": 30 + Hh, "d": 30 + 2 * Hh}[s]
                img[y:y + t, x + t:x + t + L] = (0.95, 0.08, 0.05)
            else:
                yy = 30 + t if s in "bf" else 30 + Hh + t
                xx = x + t + L if s in "bc" else x
                img[yy:yy + Hh - t, xx:xx + t] = (0.95, 0.08, 0.05)
    for i, ch in enumerate("1234"):
        digit(60 + i * 200 + (60 if i >= 2 else 0), ch)
    img[100:130, 505:535] = (0.95, 0.08, 0.05)
    img[190:220, 505:535] = (0.95, 0.08, 0.05)
    img[6:20, 6:90] = (0.1, 0.8, 0.2)              # 왼쪽 위 초록 표식
    C.write_png(os.path.join(tex, "test_timer.png"), img)


def test_face_mat(name, path, emissive=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    t = nt.nodes.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(path, check_existing=True)
    t.image.colorspace_settings.name = "sRGB"
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.35 if not emissive else 0.25
    if emissive:
        nt.links.new(t.outputs["Color"], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = 1.5
    return m


def make_render_env(args, scene_objs=None):
    scene, cam, cam_d = C.render_setup(args, LIGHTS)
    return scene, cam, cam_d


def shoot_view(scene, cam, cam_d, name, out, args):
    pos, tgt, fov, shape = VIEWS[name]
    set_res(scene, args.res if shape == "16x9" else int(args.res * 0.9), shape)
    cam_d.sensor_fit = "VERTICAL"
    C.shoot(scene, cam, cam_d, pos, tgt, fov, os.path.join(out, name + ".png"))


def render(args):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(args.work, "box.blend"))
    out = os.path.join(args.work, "render")
    os.makedirs(out, exist_ok=True)
    test_textures(args.work)
    tex = os.path.join(args.work, "tex")
    scene, cam, cam_d = C.render_setup(args, LIGHTS)
    scene.view_settings.exposure = args.exposure
    # 시험 그림 입히기(렌더 전용)
    bpy.data.objects["BoardFace"].data.materials.clear()
    bpy.data.objects["BoardFace"].data.materials.append(test_face_mat("T_Board", os.path.join(tex, "test_board.png")))
    bpy.data.objects["TimerFace"].data.materials.clear()
    bpy.data.objects["TimerFace"].data.materials.append(test_face_mat("T_Timer", os.path.join(tex, "test_timer.png"), True))
    for o in bpy.data.collections["HIGH_SOURCE"].objects:
        o.hide_render = True
    want = list(VIEWS) if args.views == "all" else args.views.split(",")
    for name in want:
        if name in VIEWS:
            shoot_view(scene, cam, cam_d, name, out, args)
    if args.views == "all" or "top" in args.views:
        cam_d.type = "ORTHO"
        cam_d.ortho_scale = 10.2
        scene.render.resolution_x = scene.render.resolution_y = int(args.res * 0.8)
        cam.location = g2b((0, 12, 0.001))
        C.look_at(cam, g2b((0, 0, 0)))
        scene.render.filepath = os.path.join(out, "top.png")
        # 위에서 볼 때 벽과 철골이 윗면을 가려 평면이 안 읽히지 않게, 벽 높이 이하만 보이도록 보와 조명은 숨긴다
        for n in ("Steel", "LampA", "LampB", "LampC", "LampD"):
            bpy.data.objects[n].hide_render = True
        bpy.ops.render.render(write_still=True)
        for n in ("Steel", "LampA", "LampB", "LampC", "LampD"):
            bpy.data.objects[n].hide_render = False
        cam_d.type = "PERSP"
    if args.views == "all" or "clay" in args.views:
        clay = C.mat_simple("clay", (0.55, 0.53, 0.50), 0.8, 0.0)
        bpy.context.view_layer.material_override = clay
        for name in ("game", "persp"):
            pos, tgt, fov, shape = VIEWS[name]
            set_res(scene, args.res, shape)
            C.shoot(scene, cam, cam_d, pos, tgt, fov, os.path.join(out, "clay_%s.png" % name))
        bpy.context.view_layer.material_override = None
    if args.views == "all" or "compare" in args.views:
        compare(args, scene, cam, cam_d, out)


def compare(args, scene, cam, cam_d, out):
    """로우폴리 벽(노멀 맵)과 하이폴리 벽돌 벽, 철골 로우/하이 비교."""
    hi = bpy.data.collections["HIGH_SOURCE"]
    for o in hi.objects:
        o.hide_viewport = False
        o.hide_render = True
    set_res(scene, args.res, "16x9")
    pos, tgt, fov = (1.2, 1.3, 1.6), (-4.0, 1.0, 1.6), 30
    wl = bpy.data.objects["WallLeft"]
    C.shoot(scene, cam, cam_d, pos, tgt, fov, os.path.join(out, "cmp_brick_low.png"))
    wl.hide_render = True
    bpy.data.objects["WallLeft_HI"].hide_render = False
    C.shoot(scene, cam, cam_d, pos, tgt, fov, os.path.join(out, "cmp_brick_hi.png"))
    bpy.data.objects["WallLeft_HI"].hide_render = True
    wl.hide_render = False
    # 철골 기둥 접합부
    pos, tgt, fov = (-2.4, 3.0, -2.2), (-3.75, 3.4, -3.75), 38
    C.shoot(scene, cam, cam_d, pos, tgt, fov, os.path.join(out, "cmp_steel_low.png"))
    bpy.data.objects["Steel"].hide_render = True
    bpy.data.objects["Steel_HI"].hide_render = False
    C.shoot(scene, cam, cam_d, pos, tgt, fov, os.path.join(out, "cmp_steel_hi.png"))
    bpy.data.objects["Steel"].hide_render = False
    bpy.data.objects["Steel_HI"].hide_render = True


def glbrender(args):
    """GLB 만 새 씬으로 읽어 게임 시점을 렌더한다."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(args.repo, "public", "models", "box.glb"))
    out = os.path.join(args.work, "render")
    os.makedirs(out, exist_ok=True)
    scene, cam, cam_d = C.render_setup(args, LIGHTS)
    scene.view_settings.exposure = args.exposure
    for name in ("game", "back_wall"):
        shoot_view(scene, cam, cam_d, name, out, args)
        os.replace(os.path.join(out, name + ".png"), os.path.join(out, "glb_" + name + ".png"))


# ================================================================ 검증
def verify(args):
    glb = os.path.join(args.repo, "public", "models", "box.glb")
    rep = C.verify_glb(glb)
    # BoardFace, TimerFace 의 UV 방향을 GLB 에서 직접 읽는다
    import struct
    with open(glb, "rb") as f:
        data = f.read()
    jl = struct.unpack("<I", data[12:16])[0]
    js = json.loads(data[20:20 + jl])
    bin_off = 20 + jl + 8
    comp = {5126: ("f", 4)}

    def read_acc(ai):
        a = js["accessors"][ai]
        bv = js["bufferViews"][a["bufferView"]]
        n = {"VEC2": 2, "VEC3": 3, "SCALAR": 1}[a["type"]]
        start = bin_off + bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        if a["componentType"] == 5126:
            return np.frombuffer(data, np.float32, a["count"] * n, start).reshape(-1, n)
        fmt = {5123: np.uint16, 5125: np.uint32}[a["componentType"]]
        return np.frombuffer(data, fmt, a["count"], start)
    uvrep = {}
    for n in js["nodes"]:
        if n.get("name") in ("BoardFace", "TimerFace"):
            pr = js["meshes"][n["mesh"]]["primitives"][0]
            pos = read_acc(pr["attributes"]["POSITION"])
            uv = read_acc(pr["attributes"]["TEXCOORD_0"])
            nrm = read_acc(pr["attributes"]["NORMAL"])
            tl = int(np.argmax(pos[:, 1] * 10 - pos[:, 0]))      # 왼쪽 위
            br = int(np.argmin(pos[:, 1] * 10 - pos[:, 0]))      # 오른쪽 아래
            uvrep[n["name"]] = {"verts": len(pos), "size_xy": [round(float(np.ptp(pos[:, 0])), 4), round(float(np.ptp(pos[:, 1])), 4)],
                                "center": [round(float(pos[:, i].mean()), 4) for i in range(3)],
                                "normal": [round(float(x), 3) for x in nrm[0]],
                                "top_left_uv": [round(float(x), 4) for x in uv[tl]],
                                "bottom_right_uv": [round(float(x), 4) for x in uv[br]]}
    rep["uv_check"] = uvrep
    print("UVCHECK", json.dumps(uvrep))
    with open(os.path.join(args.work, "verify.json"), "w") as f:
        json.dump(rep, f, indent=1, default=str)


def main():
    args = parse()
    os.makedirs(args.work, exist_ok=True)
    for st in args.stages.split(","):
        {"build": build, "export": export, "render": render, "verify": verify,
         "glbrender": glbrender}[st.strip()](args)


main()
