"""공기저항식 실내 로잉 머신 GLB 를 처음부터 다시 굽는 스크립트.

실행:
  blender -b --factory-startup -P scripts/blender/build_rowing.py -- --work <작업폴더>
  blender -b --factory-startup -P scripts/blender/build_rowing.py -- --work <작업폴더> --stages verify

단계(--stages, 쉼표로 이음. 기본 build,export,render):
  build   하이폴리 원본, 로우폴리 노드 8개(UV 한 장), 노멀 + 색 + AO 베이크, 재질, .blend 저장
  export  public/models/rowing.glb 내보내기
  render  검수용 렌더(정면, 측면, 후면, 3/4, 게임 시점, 클레이, 하이폴리 비교)
  verify  내보낸 GLB 를 새 씬으로 다시 읽어 삼각형 수와 노드 이름 확인(별도 실행 권장)

좌표(glTF 축): Y 위, +Z 는 선수가 보는 쪽(플라이휠이 있는 앞), +X 는 선수의 왼쪽, 단위 미터.
원점은 바닥, 좌우 중심선(x=0), 뒷발 끝(z=0). 레일 좌표 s 는 모델 z 와 같다.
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
from lib.geo import Part, Q, T, rot, g2b, circle  # noqa: E402
from lib import common as C  # noqa: E402

# ---------------------------------------------------------------- 치수(glTF 축, 미터)
RAIL_TOP = 0.275          # 레일 윗면 높이(좌석 바퀴가 구르는 면)
RAIL_BOT = 0.183
RAIL_W = 0.078
RAIL_Z0, RAIL_Z1 = 0.07, 2.07
FW = (0.0, 0.30, 2.24)    # 플라이휠 축
CAGE_R = 0.20
CHAIN_O = (0.0, 0.34, 2.02)       # 체인이 하우징에서 나오는 점(Chain 노드 원점)
SEAT_S0 = 0.99            # 좌석 기본 위치(레일 좌표). 움직이는 범위는 SEAT_CATCH ~ SEAT_FINISH
SEAT_CATCH, SEAT_FINISH = 1.24, 0.74
SEAT_TOP = RAIL_TOP + 0.105
FOOT_X = 0.14
FOOT_REF = (0.14, 0.255, 1.74)    # 발바닥 중심(Footplate 노드 원점), 오른쪽은 x 부호만 반대
FOOT_TILT = 35.0
HANDLE_REST = (0.0, 0.34, 1.99)
HANDLE_NEAR = (0.0, 0.50, 1.85)
HANDLE_FAR = (0.0, 0.74, 0.95)
MONITOR = (0.0, 0.83, 2.14)
MONITOR_TILT = 28.0
ATLAS = 1024
BAKE = 2048
SWATCH_UV = (0.985, 0.985)
CHAIN_REST_LEN = 0.03

# 재질 번호(하이폴리와 로우폴리 공통). 마지막 번호 9 는 화면(M_Screen)
M_FRAME, M_RAIL, M_HOUSE, M_VINYL, M_RUBBER, M_STEEL, M_FLY, M_RED, M_BEZEL, M_SCREEN, M_PLASTIC = range(11)
MAT_SPEC = {
    # (색, 거칠기, 금속성, 색 변화)
    M_FRAME: ((0.055, 0.057, 0.063), 0.50, 0.60, 0.30),
    M_RAIL: ((0.62, 0.63, 0.66), 0.36, 0.85, 0.18),
    M_HOUSE: ((0.085, 0.088, 0.096), 0.48, 0.0, 0.25),
    M_VINYL: ((0.030, 0.030, 0.033), 0.60, 0.0, 0.35),
    M_RUBBER: ((0.022, 0.022, 0.024), 0.85, 0.0, 0.25),
    M_STEEL: ((0.58, 0.59, 0.61), 0.30, 1.0, 0.15),
    M_FLY: ((0.22, 0.225, 0.245), 0.38, 0.85, 0.25),
    M_RED: ((0.55, 0.045, 0.035), 0.40, 0.0, 0.0),
    M_BEZEL: ((0.022, 0.022, 0.026), 0.30, 0.0, 0.0),
    M_SCREEN: ((0.01, 0.012, 0.015), 0.2, 0.0, 0.0),
    M_PLASTIC: ((0.13, 0.135, 0.145), 0.55, 0.0, 0.25),
}
NODE_ORDER = ["Rail", "Seat", "Handle", "Footplate_L", "Footplate_R", "Flywheel", "Monitor"]


def parse():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=os.path.abspath(os.path.join(here, "..", "..")))
    ap.add_argument("--work", default=os.path.join(tempfile.gettempdir(), "rowing_work"))
    ap.add_argument("--stages", default="build,export,render")
    ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--res", type=int, default=1280)
    ap.add_argument("--views", default="all")
    ap.add_argument("--quality", type=int, default=88)
    ap.add_argument("--engine", default="CYCLES")
    return ap.parse_args(argv)


# ---------------------------------------------------------------- 도우미
LOW_BEVEL_MIN = 0.0075      # 로우폴리는 이보다 작은 모따기를 생략하고, 남기는 것도 분할 1


def _low_bevel(self, t, b, segs):
    if b <= 0:
        return
    if not self.q.hi:
        if b < LOW_BEVEL_MIN:
            return
        segs = 1
    import bmesh as _bm
    _bm.ops.bevel(t, geom=t.edges[:], offset=b, offset_type="OFFSET", segments=segs,
                  profile=0.5, affect="EDGES", clamp_overlap=True)


Part._bevel = _low_bevel
def obox(p, a, b, size, mat, bevel=0.0, segs=1, up=(0, 1, 0)):
    """a 에서 b 로 뻗은 막대 상자. size = (너비, 높이), 길이는 a-b 거리."""
    a, b = Vector(a), Vector(b)
    d = b - a
    ln = d.length
    z = d.normalized()
    u = Vector(up)
    x = u.cross(z)
    if x.length < 1e-5:
        x = Vector((1, 0, 0)).cross(z)
    x.normalize()
    y = z.cross(x)
    m = (a + b) / 2
    xf = Matrix(((x.x, y.x, z.x, m.x), (x.y, y.y, z.y, m.y), (x.z, y.z, z.z, m.z), (0, 0, 0, 1)))
    p.box((0, 0, 0), (size[0], size[1], ln), mat, bevel=bevel, segs=segs, xf=xf)


def superellipse(a, b, e, n):
    pts = []
    for k in range(n):
        t = 2 * math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        pts.append((a * math.copysign(abs(c) ** (2 / e), c), b * math.copysign(abs(s) ** (2 / e), s)))
    return pts


def cyl_x(p, c, r, length, n, mat, bevel=0.0, segs=1):
    """x 방향 원기둥(축이 x). c 는 중심."""
    p.lathe([(-length / 2, 0), (-length / 2, r), (length / 2, r), (length / 2, 0)], n, mat, axis="x",
            center=c, bevel=bevel, segs=segs)


# ---------------------------------------------------------------- 부품
def part_rail(q):
    """고정 뼈대 전부: 레일, 앞뒤 다리, 플라이휠 하우징(케이지), 감쇠 레버, 모니터 기둥, 발판 받침."""
    p = Part(q)
    zc = (RAIL_Z0 + RAIL_Z1) / 2
    ln = RAIL_Z1 - RAIL_Z0
    # 모노레일
    p.box((0, (RAIL_TOP + RAIL_BOT) / 2, zc), (RAIL_W, RAIL_TOP - RAIL_BOT, ln), M_RAIL,
          bevel=0.009, segs=q.n(2, 3))
    for sx in (-1, 1):   # 바퀴가 구르는 윗면 트랙 두 줄
        p.box((sx * 0.024, RAIL_TOP + 0.002, zc), (0.012, 0.004, ln - 0.06), M_STEEL, bevel=0.0012)
    # 레일 뒷마개(고무)
    p.box((0, (RAIL_TOP + RAIL_BOT) / 2, RAIL_Z0 - 0.006), (0.088, 0.100, 0.024), M_RUBBER,
          bevel=0.008, segs=q.n(2, 3))
    # 좌석 앞 멈춤 고무
    p.box((0, RAIL_TOP + 0.017, 1.545), (0.064, 0.034, 0.030), M_RUBBER, bevel=0.007, segs=2)
    # 뒷다리: 발 가로대 + 역V 다리 둘
    p.box((0, 0.028, 0.045), (0.54, 0.052, 0.080), M_FRAME, bevel=0.018, segs=q.n(3, 4))
    for sx in (-1, 1):
        p.box((sx * 0.287, 0.026, 0.045), (0.034, 0.050, 0.086), M_RUBBER, bevel=0.012, segs=q.n(2, 3))
        obox(p, (sx * 0.035, RAIL_BOT + 0.004, 0.115), (sx * 0.250, 0.040, 0.050), (0.040, 0.034, 0), M_FRAME,
             bevel=0.012, segs=q.n(2, 3), up=(0, 0, 1))
    p.box((0, RAIL_BOT + 0.012, 0.115), (0.090, 0.030, 0.085), M_FRAME, bevel=0.010, segs=2)
    # 앞다리: 하우징 아래 받침 + 앞 가로대
    p.box((0, 0.028, 2.30), (0.54, 0.052, 0.100), M_FRAME, bevel=0.018, segs=q.n(3, 4))
    for sx in (-1, 1):
        p.box((sx * 0.287, 0.026, 2.30), (0.034, 0.050, 0.106), M_RUBBER, bevel=0.012, segs=q.n(2, 3))
        obox(p, (sx * 0.050, 0.130, 2.26), (sx * 0.250, 0.045, 2.30), (0.040, 0.034, 0), M_FRAME,
             bevel=0.012, segs=q.n(2, 3), up=(0, 0, 1))
    p.box((0, 0.085, 2.26), (0.120, 0.060, 0.120), M_FRAME, bevel=0.012, segs=2)
    # 레일과 하우징을 잇는 받침과 체인 가이드
    p.box((0, 0.215, 2.050), (0.100, 0.130, 0.100), M_FRAME, bevel=0.012, segs=2)
    p.box((0, 0.336, 2.047), (0.088, 0.100, 0.054), M_HOUSE, bevel=0.012, segs=q.n(2, 3))
    p.lathe([(0, 0.0), (0, 0.021), (0.010, 0.021), (0.010, 0.0)], q.n(12, 20), M_STEEL, axis="z",
            center=(0, 0.34, 2.016), bevel=0.003)
    # 플라이휠 하우징(케이지)
    cx, cy, cz = FW
    n_rim = q.n(30, 90)
    p.lathe([(-0.0595, CAGE_R - 0.012), (0.0595, CAGE_R - 0.012), (0.0595, CAGE_R), (-0.0595, CAGE_R)], n_rim,
            M_HOUSE, axis="x", center=FW, bevel=0.0025, segs=q.n(1, 2))
    for sx in (-1, 1):
        xs = sx * 0.0595
        p.lathe([(-0.0065, 0.168), (0.0065, 0.168), (0.0065, CAGE_R - 0.004), (-0.0065, CAGE_R - 0.004)], n_rim,
                M_HOUSE, axis="x", center=(xs, cy, cz), bevel=0.0018, segs=q.n(1, 2))
        p.lathe([(-0.0065, 0.100), (0.0065, 0.100), (0.0065, 0.118), (-0.0065, 0.118)], q.n(20, 48),
                M_HOUSE, axis="x", center=(xs, cy, cz), bevel=0.0018, segs=q.n(1, 2))
        p.lathe([(-0.0065, 0.024), (0.0065, 0.024), (0.0065, 0.056), (-0.0065, 0.056)], q.n(16, 32),
                M_HOUSE, axis="x", center=(xs, cy, cz), bevel=0.0018, segs=q.n(1, 2))
        for k in range(10):
            ang = k * 36.0 + 9.0
            p.box((xs, 0, 0.113), (0.010, 0.020, 0.114), M_HOUSE, bevel=0.002,
                  xf=T(cx, cy, cz) @ rot("X", ang))
    # 축 끝 마개(바깥)
    for sx in (-1, 1):
        cyl_x(p, (sx * 0.072, cy, cz), 0.020, 0.012, q.n(14, 28), M_STEEL, bevel=0.002)
    # 감쇠 레버(선수 오른쪽 = -x 쪽): 빨간 원판과 레버
    cyl_x(p, (-0.084, cy, cz), 0.044, 0.014, q.n(18, 36), M_RED, bevel=0.003, segs=2)
    obox(p, (-0.090, cy, cz), (-0.090, cy + 0.082, cz - 0.060), (0.012, 0.022, 0), M_RED, bevel=0.004, segs=2,
         up=(1, 0, 0))
    p.lathe([(-0.014, 0), (-0.014, 0.016), (0.014, 0.016), (0.014, 0)], q.n(10, 18), M_RUBBER, axis="x",
            center=(-0.098, cy + 0.082, cz - 0.060), bevel=0.004, segs=2)
    # 모니터 기둥(하우징 위에서 모니터 뒤로)
    mx, my, mz = MONITOR
    obox(p, (0, CAGE_R + cy - 0.02, cz - 0.02), (0, my - 0.07, mz + 0.045), (0.040, 0.028, 0), M_FRAME,
         bevel=0.008, segs=q.n(2, 3), up=(1, 0, 0))
    p.box((0, cy + CAGE_R - 0.012, cz - 0.02), (0.075, 0.030, 0.075), M_FRAME, bevel=0.008, segs=2)
    # 발판 받침: 레일 옆면에서 발판 아래로 나가는 팔
    for sx in (-1, 1):
        p.box((sx * 0.1125, 0.207, FOOT_REF[2]), (0.150, 0.034, 0.086), M_FRAME, bevel=0.008, segs=2)
    return p


def part_seat(q):
    p = Part(q)
    s0 = SEAT_S0
    y0 = RAIL_TOP
    # 바퀴 넷과 허브
    for sx in (-1, 1):
        for sz in (-1, 1):
            c = (sx * 0.024, y0 + 0.004 + 0.021, s0 + sz * 0.070)
            cyl_x(p, c, 0.021, 0.014, q.n(12, 24), M_RUBBER, bevel=0.0025, segs=2)
            cyl_x(p, (c[0] + sx * 0.0085, c[1], c[2]), 0.011, 0.006, q.n(8, 16), M_STEEL, bevel=0.001)
    # 레일을 감싸는 옆판과 윗판
    for sx in (-1, 1):
        p.box((sx * 0.049, y0 + 0.010, s0), (0.012, 0.050, 0.200), M_FRAME, bevel=0.003, segs=q.n(1, 2))
    p.box((0, y0 + 0.043, s0), (0.160, 0.018, 0.215), M_FRAME, bevel=0.005, segs=q.n(1, 2))
    # 좌석 받침판과 쿠션
    base = superellipse(0.165, 0.150, 3.2, q.n(20, 40))
    xf_y = rot("X", -90)       # (x,y,z) -> (x, z, -y): 다각형의 y 가 -z 로, 압출 z 가 위로
    p.prism(base, y0 + 0.052, y0 + 0.064, M_FRAME, bevel=0.003, segs=q.n(1, 2), xf=T(0, 0, s0) @ xf_y)
    pad = superellipse(0.168, 0.152, 2.9, q.n(20, 40))
    p.prism([(x * 1.0, y * 1.0) for x, y in pad], y0 + 0.062, y0 + 0.105, M_VINYL, bevel=0.013,
            segs=q.n(2, 4), xf=T(0, 0, s0) @ xf_y, flat_caps=True)
    # 뒤쪽 턱
    p.box((0, y0 + 0.108, s0 - 0.126), (0.250, 0.012, 0.034), M_VINYL, bevel=0.005, segs=q.n(1, 2))
    return p


def part_handle(q):
    p = Part(q)
    hx, hy, hz = HANDLE_REST
    ang = 16.0
    r0 = 0.0155
    # 가운데 손잡이(양쪽 손 구간에 널링 홈은 하이폴리에만)
    prof = []
    xs = np.linspace(-0.12, 0.12, 2)
    if q.hi:
        prof.append((-0.12, 0.0))
        prof.append((-0.12, r0))
        for k in range(0, 31):
            x = -0.115 + k * 0.0077
            for xx, rr in ((x - 0.0030, r0), (x - 0.0008, r0 - 0.0012), (x + 0.0008, r0 - 0.0012),
                           (x + 0.0030, r0)):
                if -0.119 < xx < 0.119 and (0.032 < abs(xx) < 0.115):
                    prof.append((xx, rr))
                elif -0.119 < xx < 0.119 and not prof or prof[-1][1] != r0:
                    pass
        prof.append((0.12, r0))
        prof.append((0.12, 0.0))
        # 단조 증가 정리(같은 x 중복과 뒤로 가는 점 제거)
        clean = [prof[0], prof[1]]
        for pt in prof[2:-2]:
            if pt[0] > clean[-1][0] + 1e-6:
                clean.append(pt)
        clean += prof[-2:]
        prof = clean
    else:
        prof = [(-0.12, 0.0), (-0.12, r0), (0.12, r0), (0.12, 0.0)]
    p.lathe(prof, q.n(12, 24), M_RUBBER, axis="x", center=HANDLE_REST)
    # 안쪽으로 꺾인 양끝 손잡이와 고무 마개
    for sx in (-1, 1):
        sgn = sx
        pr = [(0, 0.0), (0, r0), (0.044 * sgn, r0 * 1.04), (0.050 * sgn, r0 * 0.80), (0.052 * sgn, 0.0)]
        if sgn < 0:
            pr = [(a, r) for a, r in pr]
        p.lathe(pr, q.n(12, 24), M_RUBBER, axis="x", center=(0, 0, 0), bevel=0.0022, segs=q.n(1, 2),
                xf=T(hx + sx * 0.12, hy, hz) @ rot("Y", -sx * ang))
    # 가운데 쇠 걸이(체인이 걸리는 쪽 = +z)
    p.box((hx, hy, hz + 0.022), (0.052, 0.034, 0.024), M_STEEL, bevel=0.005, segs=q.n(1, 2))
    p.box((hx, hy, hz + 0.038), (0.026, 0.020, 0.012), M_STEEL, bevel=0.003, segs=1)
    # 쇠 걸이 양옆 칼라
    for sx in (-1, 1):
        cyl_x(p, (hx + sx * 0.034, hy, hz), 0.0185, 0.008, q.n(12, 24), M_STEEL, bevel=0.0018)
    return p


def part_chain(q):
    """길이 1 m 짜리 얇은 체인 띠. 원점(체인이 나오는 점)에서 -z 로 뻗는다. 늘이고 줄이는 건 렌더러가 한다."""
    p = Part(q)
    ox, oy, oz = CHAIN_O
    p.box((ox, oy, oz - 0.5), (0.012, 0.009, 1.0), M_STEEL, bevel=0.0016, segs=1)
    return p


def part_footplate(q, side):
    p = Part(q)
    fx, fy, fz = FOOT_REF[0] * side, FOOT_REF[1], FOOT_REF[2]
    tf = T(fx, fy, fz) @ rot("X", -FOOT_TILT)       # 앞(+z)이 올라가는 경사
    # 발판 + 뒤꿈치 컵 + 양옆 테두리(판 좌표: 판 윗면이 y=0)
    p.box((0, -0.012, 0), (0.130, 0.024, 0.330), M_PLASTIC, bevel=0.0055, segs=q.n(2, 3), xf=tf)
    p.box((0, 0.020, -0.155), (0.130, 0.042, 0.026), M_PLASTIC, bevel=0.007, segs=q.n(2, 3), xf=tf)
    for sx in (-1, 1):
        p.box((sx * 0.060, 0.007, 0.010), (0.010, 0.016, 0.280), M_PLASTIC, bevel=0.0035, segs=2, xf=tf)
    # 미끄럼 방지 고무 패드
    p.box((0, 0.0015, 0.020), (0.100, 0.003, 0.230), M_RUBBER, bevel=0.001, segs=1, xf=tf)
    # 발등 스트랩(아치) 과 걸쇠
    path = []
    na = q.n(8, 14)
    for k in range(na + 1):
        t = math.pi * k / na
        path.append((-0.074 * math.cos(t), 0.006 + 0.052 * math.sin(t) ** 0.8, 0.052))
    path_w = [tuple(tf @ Vector(pt)) for pt in path]
    p.sweep(path_w, [(-0.0225, -0.003), (0.0225, -0.003), (0.0225, 0.003), (-0.0225, 0.003)], M_RUBBER,
            up=tuple((tf.to_3x3() @ Vector((0, 0, 1)))), bevel=0.0008, segs=1)
    for sx in (-1, 1):
        p.box((sx * 0.076, 0.008, 0.052), (0.014, 0.022, 0.052), M_FRAME, bevel=0.003, segs=1, xf=tf)
    p.box((0.0, 0.050, 0.052), (0.040, 0.010, 0.054), M_STEEL, bevel=0.0025, segs=1, xf=tf)
    # 판 아래 받침(판과 같이 기울인 블록 + 수직 기둥)
    p.box((0, -0.046, 0.0), (0.056, 0.044, 0.095), M_FRAME, bevel=0.006, segs=2, xf=tf)
    p.box((fx, 0.2165, fz), (0.050, 0.040, 0.050), M_FRAME, bevel=0.006, segs=2)
    return p


def part_flywheel(q):
    """회전하는 팬(임펠러). 원점은 회전축(+x 방향)."""
    p = Part(q)
    cx, cy, cz = FW
    nv = 12
    # 뒷판, 가운데 허브, 축
    p.lathe([(-0.004, 0.0), (-0.004, 0.168), (0.004, 0.168), (0.004, 0.0)], q.n(28, 64), M_FLY, axis="x",
            center=FW, bevel=0.0015, segs=q.n(1, 2))
    p.lathe([(-0.050, 0.0), (-0.050, 0.034), (0.050, 0.034), (0.050, 0.0)], q.n(16, 32), M_FLY, axis="x",
            center=FW, bevel=0.005, segs=q.n(1, 2))
    cyl_x(p, FW, 0.011, 0.150, q.n(10, 20), M_STEEL, bevel=0.0012)
    # 날개: 뒤로 젖힌 평판 열두 장, 바깥 테두리 링
    for k in range(nv):
        a = k * 360.0 / nv
        p.box((0, 0, 0), (0.092, 0.005, 0.128), M_FLY, bevel=0.0012, segs=1,
              xf=T(cx, cy, cz) @ rot("X", a) @ T(0, 0, 0.100) @ rot("X", 24))
    p.lathe([(-0.046, 0.158), (0.046, 0.158), (0.046, 0.168), (-0.046, 0.168)], q.n(28, 64), M_FLY, axis="x",
            center=FW, bevel=0.002, segs=q.n(1, 2))
    return p


MON_W, MON_H = 0.215, 0.165
SCR_W, SCR_H = 0.164, 0.100


def monitor_frame():
    """화면 면의 좌표계(조립 좌표): 원점, 오른쪽(선수 기준), 위."""
    th = math.radians(MONITOR_TILT)
    right = Vector((-1, 0, 0))
    up = Vector((0, math.cos(th), math.sin(th)))
    return Vector(MONITOR), right, up


def part_monitor(q):
    """모니터 머리. 원점은 화면 중심. 화면은 선수 쪽(-z)으로 MONITOR_TILT 도 젖혀 위를 본다."""
    p = Part(q)
    xf = T(*MONITOR) @ rot("X", MONITOR_TILT)
    # 로컬: 앞면이 z=0, 뒤로 +z. 화면이 선수 쪽을 보게 앞면은 -z 방향
    p.box((0, 0, 0.028), (MON_W, MON_H, 0.020), M_BEZEL, bevel=0.007, segs=q.n(2, 3), xf=xf)
    fy = (MON_H - SCR_H) / 2
    fx = (MON_W - SCR_W) / 2
    p.box((0, MON_H / 2 - fy / 2 + 0.0, 0.008), (MON_W, fy, 0.024), M_BEZEL, bevel=0.0045, segs=q.n(1, 2), xf=xf)
    p.box((0, -MON_H / 2 + 0.019, 0.008), (MON_W, 0.038, 0.024), M_BEZEL, bevel=0.0045, segs=q.n(1, 2), xf=xf)
    for sx in (-1, 1):
        p.box((sx * (MON_W / 2 - fx / 2), 0, 0.008), (fx, MON_H, 0.024), M_BEZEL, bevel=0.0045,
              segs=q.n(1, 2), xf=xf)
    for k in range(4):   # 아래 띠의 단추
        bx = -0.060 + k * 0.040
        p.lathe([(0, 0), (0, 0.0075), (-0.0035, 0.0075), (-0.0035, 0)], q.n(8, 16), M_RUBBER, axis="z",
                center=(bx, -MON_H / 2 + 0.0185, -0.004), bevel=0.0012, segs=1, xf=xf)
    # 뒤 받침(기둥이 닿는 곳)
    p.box((0, -0.008, 0.050), (0.070, 0.070, 0.026), M_FRAME, bevel=0.008, segs=q.n(1, 2), xf=xf)
    # 화면 한 장
    z = 0.0165
    corners = [(-SCR_W / 2, -SCR_H / 2, z), (-SCR_W / 2, SCR_H / 2, z), (SCR_W / 2, SCR_H / 2, z),
               (SCR_W / 2, -SCR_H / 2, z)]
    pts = [tuple(xf @ Vector(c)) for c in corners]
    # 앞(-z 로컬)을 보는 방향이 반시계가 되도록: 위 점 배열은 x 증가 방향에서 본 것이라 뒤집는다
    p.quad(pts, M_SCREEN, smooth=False)
    return p


NODE_BUILDERS = {
    "Rail": part_rail,
    "Seat": part_seat,
    "Handle": part_handle,
    "Footplate_L": lambda q: part_footplate(q, 1),
    "Footplate_R": lambda q: part_footplate(q, -1),
    "Flywheel": part_flywheel,
    "Monitor": part_monitor,
}
NODE_ORIGIN = {
    "Rail": (0, 0, 0),
    "Seat": (0, RAIL_TOP, SEAT_S0),
    "Handle": HANDLE_REST,
    "Chain": CHAIN_O,
    "Footplate_L": FOOT_REF,
    "Footplate_R": (-FOOT_REF[0], FOOT_REF[1], FOOT_REF[2]),
    "Flywheel": FW,
    "Monitor": MONITOR,
}


# ---------------------------------------------------------------- 재질(하이폴리)
def make_hi_materials():
    mats = []
    for i in range(11):
        col, rough, metal, var = MAT_SPEC[i]
        mats.append(C.hi_material("HI_%d" % i, col, rough, metal, var=var, scale=60.0, seed=i * 3.7))
    # 화면과 빨강은 단색, 하이폴리 화면은 어둡게
    return mats


# ---------------------------------------------------------------- 화면 텍스처(7세그먼트 흉내)
SEG = {
    "0": "abcdef", "1": "bc", "2": "abdeg", "3": "abcdg", "4": "bcfg", "5": "acdfg", "6": "acdefg",
    "7": "abc", "8": "abcdefg", "9": "abcdfg",
}


def draw_digit(img, ch, x0, y0, w, h, t, col):
    segs = SEG.get(ch, "")
    def rect(x, y, ww, hh):
        img[int(y):int(y + hh), int(x):int(x + ww)] = col
    for s in segs:
        if s == "a": rect(x0 + t, y0, w - 2 * t, t)
        if s == "g": rect(x0 + t, y0 + h / 2 - t / 2, w - 2 * t, t)
        if s == "d": rect(x0 + t, y0 + h - t, w - 2 * t, t)
        if s == "f": rect(x0, y0 + t, t, h / 2 - t)
        if s == "b": rect(x0 + w - t, y0 + t, t, h / 2 - t)
        if s == "e": rect(x0, y0 + h / 2, t, h / 2 - t)
        if s == "c": rect(x0 + w - t, y0 + h / 2, t, h / 2 - t)


def make_screen_texture(path):
    """512 x 256. 화면 비율(1.64)에 늘어나므로 숫자는 가로를 좁게 그려 둔다. 글자와 상표 없음."""
    w, h = 512, 256
    img = np.zeros((h, w, 3), np.float32)
    img[:] = (0.020, 0.040, 0.050)
    bright = np.array((0.55, 0.95, 0.85), np.float32)
    dim = np.array((0.10, 0.30, 0.30), np.float32)
    # 큰 숫자 한 줄(예: 1:58), 작은 숫자 두 줄(박자, 거리)
    x = 28
    for ch in "158":
        draw_digit(img, ch, x, 26, 70, 118, 14, bright)
        x += 90
        if ch == "1":
            img[56:72, x - 8:x - 2] = bright
            img[100:116, x - 8:x - 2] = bright
            x += 12
    x = 28
    for ch in "24":
        draw_digit(img, ch, x, 168, 36, 64, 8, bright)
        x += 52
    x = 270
    for ch in "0436":
        draw_digit(img, ch, x, 168, 36, 64, 8, bright)
        x += 52
    # 오른쪽 위 막대 그래프
    for k in range(7):
        hh = 20 + (k * 37) % 70
        img[150 - hh:150, 352 + k * 20:352 + k * 20 + 14] = dim if k % 2 else bright * 0.7
    # 가는 밝은 테두리
    img[3:6, 3:w - 3] = dim
    img[h - 6:h - 3, 3:w - 3] = dim
    img = np.clip(img, 0, 1)
    C.write_png(path, img)


# ---------------------------------------------------------------- UV 와 베이크
def mesh_from_part(part, name, sharp):
    return part.finish(name, sharp)


def join_for_bake(meshes):
    """노드 메시들을 한 메시로 이어 붙인다(폴리곤 순서 = 노드 순서). 반환: (메시, [(노드 이름, 폴리곤 시작, 끝)])"""
    bm = bmesh.new()
    ranges = []
    for name, me in meshes:
        start = len(bm.faces)
        bm.from_mesh(me)
        ranges.append((name, start, len(bm.faces)))
    out = bpy.data.meshes.new("Rower_bake")
    bm.to_mesh(out)
    bm.free()
    return out, ranges


def scale_uv(me, k):
    uv = me.uv_layers.active.data
    arr = np.empty(len(uv) * 2, np.float32)
    uv.foreach_get("uv", arr)
    arr = arr.reshape(-1, 2) * k
    uv.foreach_set("uv", arr.ravel())


def copy_uv_back(joined, ranges, node_meshes):
    uvj = joined.uv_layers.active.data
    arr = np.empty(len(uvj) * 2, np.float32)
    uvj.foreach_get("uv", arr)
    arr = arr.reshape(-1, 2)
    polys = joined.polygons
    for (name, p0, p1), (_, me) in zip(ranges, node_meshes):
        l0 = polys[p0].loop_start
        l1 = polys[p1 - 1].loop_start + polys[p1 - 1].loop_total
        assert l1 - l0 == len(me.loops), (name, l1 - l0, len(me.loops))
        if not me.uv_layers:
            me.uv_layers.new(name="UVMap")
        me.uv_layers.active.data.foreach_set("uv", arr[l0:l1].ravel())


def set_screen_uv(me):
    """화면 면의 UV 를 0..1 한 장으로. 선수가 보는 방향 기준 오른쪽이 u, 위가 v."""
    o, right, up = monitor_frame()
    uvl = me.uv_layers.active.data
    for poly in me.polygons:
        if poly.material_index != M_SCREEN:
            continue
        for li in poly.loop_indices:
            vb = me.vertices[me.loops[li].vertex_index].co
            pg = Vector((vb.x, vb.z, -vb.y))    # Blender -> glTF
            # 노드 원점을 뺀 로컬이므로 원점을 더해 조립 좌표로 되돌린다
            pg = pg + Vector(NODE_ORIGIN["Monitor"])
            d = pg - o
            uvl[li].uv = (d.dot(right) / SCR_W + 0.5, d.dot(up) / SCR_H + 0.5)


def make_textures(tex, low_obj, hi_obj, mr_of):
    scene = bpy.context.scene
    C.setup_cycles_cpu(scene)
    out = {}
    for kind in ("normal", "color", "ao"):
        saved = []
        if kind == "color":
            # 디퓨즈 색 베이크는 금속이면 색을 (1 - 금속성) 만큼 죽인다. 굽는 동안만 금속성을 0 으로 둔다
            for m in hi_obj.data.materials:
                b = m.node_tree.nodes["Principled BSDF"]
                saved.append((b, b.inputs["Metallic"].default_value))
                b.inputs["Metallic"].default_value = 0.0
        out[kind] = C.bake_pass(scene, low_obj, [hi_obj], kind, BAKE,
                                os.path.join(tex, "bake_%s.png" % kind),
                                extrusion=0.005, ray=0.016, margin=10, ao_dist=0.12, ao_samples=40)
        for b, v in saved:
            b.inputs["Metallic"].default_value = v
    nrm = C.read_png_np(out["normal"])
    ao = C.read_png_np(out["ao"])[..., :1]
    col = C.read_png_np(out["color"])
    aof = 0.50 + 0.50 * np.clip(ao, 0, 1)
    col_lin = C.srgb_dec(col) * aof
    base = C.down2(C.srgb_enc(col_lin))
    nrm_d = C.down2(nrm)
    mr = C.raster_mr([low_obj], mr_of, ATLAS)
    lum = base.mean(axis=2)
    lum = (lum - lum.mean()) * 0.20
    mr[..., 1] = np.clip(mr[..., 1] + lum, 0, 1)
    # 체인용 한 칸(위 오른쪽 모서리): 어두운 강철, 평평한 노멀
    cols = slice(int(ATLAS * 0.972), ATLAS)
    rows = slice(0, int(ATLAS * 0.028))
    base[rows, cols] = C.srgb_enc(np.array((0.075, 0.078, 0.085)))
    mr[rows, cols] = (1.0, 0.42, 0.90)
    nrm_d[rows, cols] = (0.5, 0.5, 1.0)
    C.write_png(os.path.join(tex, "rowing_basecolor.png"), base)
    C.write_png(os.path.join(tex, "rowing_normal.png"), nrm_d)
    C.write_png(os.path.join(tex, "rowing_mr.png"), mr)
    make_screen_texture(os.path.join(tex, "rowing_screen.png"))


# ---------------------------------------------------------------- 빌드
def build_hi_object(coll):
    parts = [NODE_BUILDERS[n](Q(True)) for n in NODE_ORDER]
    parts.append(part_chain(Q(True)))
    big = parts[0]
    for p in parts[1:]:
        big.absorb(p)
    me = big.finish("Rower_HI", 30)
    for m in make_hi_materials():
        me.materials.append(m)
    return C.new_obj("Rower_HI", me, coll)


def build(args):
    work, tex = args.work, os.path.join(args.work, "tex")
    os.makedirs(tex, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    c_game = C.get_coll("GAME")
    c_hi = C.get_coll("HIGH_SOURCE")
    stats = {}
    hi = build_hi_object(c_hi)
    stats["hi_tris"] = C.tri_count(hi.data)

    # 로우폴리 노드 메시(조립 좌표)
    node_meshes = []
    for n in NODE_ORDER:
        node_meshes.append((n, NODE_BUILDERS[n](Q(False)).finish(n, 38)))
    chain_me = part_chain(Q(False)).finish("Chain", 38)

    joined, ranges = join_for_bake(node_meshes)
    jo = C.new_obj("Rower_bake", joined, c_game)
    stats["low_tris_atlas"] = C.tri_count(joined)
    C.unwrap_multi([jo], angle=66.0, margin=0.004)
    scale_uv(joined, 0.955)
    used, overlap = C.uv_stats([jo])
    stats["uv_used"] = round(used, 3)
    stats["uv_overlap"] = round(overlap, 4)

    idx = [p.material_index for p in joined.polygons]
    C.bake_bake_mat(jo)
    for p, i in zip(joined.polygons, idx):
        p.material_index = i
    mr_of = {i: (MAT_SPEC[i][1], MAT_SPEC[i][2]) for i in range(11)}
    make_textures(tex, jo, hi, mr_of)

    copy_uv_back(joined, ranges, node_meshes)
    # 체인: 모든 꼭짓점을 아틀라스 구석 한 칸으로
    chain_me.uv_layers.new(name="UVMap")
    for d in chain_me.uv_layers.active.data:
        d.uv = SWATCH_UV
    # 노드 객체
    root = C.new_empty("Rower", c_game, (0, 0, 0), size=0.2)
    mat_r = C.textured_material("M_Rower", tex, "rowing")
    mat_s = bpy.data.materials.new("M_Screen")
    mat_s.use_nodes = True
    nt = mat_s.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.01, 0.012, 0.015, 1)
    b.inputs["Roughness"].default_value = 0.2
    b.inputs["Metallic"].default_value = 0.0
    st = C.tex_node(nt, os.path.join(tex, "rowing_screen.png"), "sRGB", (-700, -300))
    nt.links.new(st.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 1.0
    meshes = dict(node_meshes)
    meshes["Chain"] = chain_me
    tris = {}
    for n in NODE_ORDER + ["Chain"]:
        me = meshes[n]
        o_g = Vector(g2b(NODE_ORIGIN[n]))
        me.transform(Matrix.Translation(-o_g))
        if n == "Monitor":
            set_screen_uv(me)
        scr = [p.material_index == M_SCREEN for p in me.polygons]
        me.materials.clear()
        me.materials.append(mat_r)
        if n == "Monitor":
            me.materials.append(mat_s)
        for p, is_scr in zip(me.polygons, scr):
            p.material_index = 1 if (n == "Monitor" and is_scr) else 0
            p.use_smooth = True
        o = C.new_obj(n, me, c_game, tuple(o_g))
        if n == "Chain":
            o.scale = (1.0, CHAIN_REST_LEN, 1.0)     # Blender Y = glTF Z. 쉬는 자세의 체인 길이
        o.parent = root
        tris[n] = C.tri_count(me)
    stats["tris_per_node"] = tris
    stats["low_tris"] = sum(tris.values())
    stats["materials"] = ["M_Rower", "M_Screen"]
    with open(os.path.join(work, "stats.json"), "w") as f:
        json.dump(stats, f, indent=1)
    print("STATS", json.dumps(stats))
    bpy.data.objects.remove(jo)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(work, "rowing.blend"))


def idx_is_screen(me, poly):
    return poly.material_index == M_SCREEN


def export(args):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(args.work, "rowing.blend"))
    out = os.path.join(args.repo, "public", "models", "rowing.glb")
    objs = [o for o in bpy.data.collections["GAME"].objects]
    C.export_glb(objs, out, args.quality)


# ---------------------------------------------------------------- 렌더
LIGHTS = [
    ("key", (2.6, 3.8, 3.4), (0, 0.3, 1.5), (3.0, 3.0), 520, (1.0, 0.96, 0.90)),
    ("fill", (-3.4, 2.2, 2.0), (0, 0.3, 1.5), (3.0, 3.0), 190, (0.85, 0.92, 1.0)),
    ("rim", (0.5, 2.8, -1.6), (0, 0.3, 1.5), (3.0, 1.5), 380, (1.0, 1.0, 1.0)),
    ("rim2", (-1.2, 2.2, 4.2), (0, 0.3, 1.5), (2.0, 2.0), 240, (1.0, 0.98, 0.95)),
]
VIEWS = {
    "front": ((0.0, 0.85, 4.9), (0, 0.45, 1.2), 32),
    "side": ((3.5, 0.65, 1.2), (0, 0.42, 1.2), 30),
    "back": ((0.0, 1.0, -3.2), (0, 0.45, 1.2), 34),
    "persp": ((2.5, 1.35, 4.0), (0, 0.38, 1.25), 32),
    "game": ((1.9, 1.9, -1.9), (0, 0.4, 1.3), 38),
    "top": ((0.0, 5.2, 1.21), (0, 0.0, 1.2), 30),
    "seat": ((0.62, 0.62, 0.35), (0, 0.32, 1.0), 40),
    "front_close": ((1.1, 1.0, 3.5), (0, 0.45, 1.95), 36),
    "handle": ((0.55, 0.55, 2.6), (0, 0.38, 1.96), 38),
    "monitor": ((0.6, 1.0, 1.4), (0, 0.8, 2.14), 38),
}


def render(args):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(args.work, "rowing.blend"))
    out = os.path.join(args.work, "render")
    os.makedirs(out, exist_ok=True)
    scene, cam, cam_d = C.render_setup(args, LIGHTS)
    bg = bpy.data.worlds["W"].node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.30, 0.32, 0.36, 1)
    bg.inputs[1].default_value = 0.9
    c_r = C.get_coll("RENDER_ONLY")
    fm = bpy.data.meshes.new("floor")
    fm.from_pydata([(-14, -14, 0), (14, -14, 0), (14, 14, 0), (-14, 14, 0)], [], [(0, 1, 2, 3)])
    fo = C.new_obj("floor", fm, c_r, (0, 0, -0.0005))
    fo.data.materials.append(C.mat_simple("floor", (0.17, 0.165, 0.16), 0.85, 0.0))
    want = list(VIEWS) if args.views == "all" else args.views.split(",")
    for o in bpy.data.collections["HIGH_SOURCE"].objects:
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
        pos, tgt, fov = VIEWS["side"]
        C.shoot(scene, cam, cam_d, pos, tgt, fov, os.path.join(out, "clay_side.png"))
        bpy.context.view_layer.material_override = None
        fo.hide_render = False
    if args.views == "all" or "compare" in args.views:
        hi = bpy.data.objects["Rower_HI"]
        root = bpy.data.objects["Rower"]
        # 두 모델을 카메라의 좌우 방향(-X 쪽 3/4)으로 나란히 놓아 같은 면을 보게 한다. 왼쪽이 로우, 오른쪽이 하이.
        r = 0.7071 * 1.1
        root.location = g2b((-r, 0, -r))
        hi.location = g2b((r, 0, r))
        hi.hide_render = False
        C.shoot(scene, cam, cam_d, (-4.6, 2.2, 5.8), (0, 0.4, 1.22), 36, os.path.join(out, "compare.png"))
        C.shoot(scene, cam, cam_d, (-2.4, 1.6, 6.4), (0, 0.5, 2.24), 34, os.path.join(out, "compare_close.png"))


def verify(args):
    rep = C.verify_glb(os.path.join(args.repo, "public", "models", "rowing.glb"))
    with open(os.path.join(args.work, "verify.json"), "w") as f:
        json.dump(rep, f, indent=1, default=str)


def main():
    args = parse()
    os.makedirs(args.work, exist_ok=True)
    for st in args.stages.split(","):
        {"build": build, "export": export, "render": render, "verify": verify}[st.strip()](args)


main()
