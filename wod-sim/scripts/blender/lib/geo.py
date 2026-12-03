"""장비 모델링 공용 도구. build_rowing.py 와 build_platform.py 가 쓴다.

좌표 규칙: 모든 모델링은 glTF 축(Y 위, +Z 앞, 선수는 +Z 를 본다, 선수의 왼쪽이 +X)으로 한다.
Blender 로 넘길 때 한 번만 (x, y, z) -> (x, -z, y) 로 바꾼다(g2b). glTF 로 내보내면 원래 축으로 돌아온다.
"""
import math

import bmesh
import bpy
from mathutils import Matrix, Vector


def g2b(p):
    return (p[0], -p[2], p[1])


G2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


class Q:
    """하이폴리와 로우폴리의 분할 수 차이를 한 곳에서 고른다."""

    def __init__(self, hi):
        self.hi = hi

    def n(self, lo, hi):
        return hi if self.hi else lo


def rot(axis, deg):
    return Matrix.Rotation(math.radians(deg), 4, axis)


def T(x, y, z):
    return Matrix.Translation((x, y, z))


class Part:
    """한 노드에 들어갈 메시를 닫힌 덩어리 단위로 쌓는다. 덩어리마다 재질 번호를 준다."""

    def __init__(self, q):
        self.q = q
        self.bm = bmesh.new()

    # ---------------------------------------------------------- 병합
    def _merge(self, t, mat, xf=None, smooth=True, recalc=True, flat_z=False):
        if recalc:
            bmesh.ops.recalc_face_normals(t, faces=t.faces[:])
        flat = set()
        if flat_z:   # 위아래 평평한 면은 면 노멀로 칠한다(둥근 모따기 노멀이 평면으로 번지는 것을 막는다)
            t.normal_update()
            flat = {f.index for f in t.faces if abs(f.normal.z) > 0.999}
            t.faces.index_update()
            flat = {f.index for f in t.faces if abs(f.normal.z) > 0.999}
        if xf is not None:
            t.transform(xf)
        vm = {}
        for v in t.verts:
            vm[v] = self.bm.verts.new(v.co)
        for f in t.faces:
            nf = self.bm.faces.new([vm[v] for v in f.verts])
            nf.material_index = mat
            nf.smooth = smooth and (f.index not in flat)
        t.free()

    def _bevel(self, t, b, segs):
        if b <= 0:
            return
        bmesh.ops.bevel(t, geom=t.edges[:], offset=b, offset_type="OFFSET", segments=segs,
                        profile=0.5, affect="EDGES", clamp_overlap=True)

    # ---------------------------------------------------------- 기본형
    def box(self, center, size, mat, bevel=0.0, segs=1, xf=None):
        """center 는 xf 를 적용하기 전 위치. xf 는 4x4 행렬(회전 등)을 center 에 더 곱한다."""
        t = bmesh.new()
        bmesh.ops.create_cube(t, size=1.0)
        for v in t.verts:
            v.co = (v.co.x * size[0], v.co.y * size[1], v.co.z * size[2])
        self._bevel(t, min(bevel, 0.45 * min(size)), segs)
        m = T(*center)
        if xf is not None:
            m = xf @ m
        self._merge(t, mat, m)

    def prism(self, poly, z0, z1, mat, bevel=0.0, segs=1, xf=None, flat_caps=False):
        """볼록 다각형(x, y)을 z0 에서 z1 로 밀어낸 덩어리. 반시계 순서."""
        t = bmesh.new()
        lo = [t.verts.new((x, y, z0)) for x, y in poly]
        hi = [t.verts.new((x, y, z1)) for x, y in poly]
        n = len(poly)
        t.faces.new(lo[::-1])
        t.faces.new(hi)
        for i in range(n):
            j = (i + 1) % n
            t.faces.new([lo[i], lo[j], hi[j], hi[i]])
        self._bevel(t, min(bevel, 0.45 * abs(z1 - z0)), segs)
        self._merge(t, mat, xf, flat_z=flat_caps)

    def lathe(self, prof, n, mat, axis="z", center=(0, 0, 0), bevel=0.0, segs=1, xf=None,
              phase=0.0):
        """닫힌 단면(a, r)을 축으로 돌린 덩어리. axis 는 x, y, z. r=0 인 점은 하나로 모은다."""
        t = bmesh.new()
        rings = []
        for a, r in prof:
            if r < 1e-9:
                v = t.verts.new((0, 0, a))
                rings.append([v] * n)
            else:
                rings.append([t.verts.new((r * math.cos(phase + 2 * math.pi * k / n),
                                           r * math.sin(phase + 2 * math.pi * k / n), a))
                              for k in range(n)])
        m_ = len(prof)
        for i in range(m_):
            j = (i + 1) % m_
            for k in range(n):
                k2 = (k + 1) % n
                vs = []
                for v in (rings[i][k], rings[i][k2], rings[j][k2], rings[j][k]):
                    if v not in vs:
                        vs.append(v)
                if len(vs) >= 3:
                    try:
                        t.faces.new(vs)
                    except ValueError:
                        pass
        self._bevel(t, bevel, segs)
        base = {"z": Matrix.Identity(4), "x": rot("Y", 90), "y": rot("X", -90)}[axis]
        m = T(*center) @ base
        if xf is not None:
            m = xf @ m
        self._merge(t, mat, m)

    def sweep(self, path, prof, mat, up=(0, 1, 0), scales=None, caps=True, closed=False,
              bevel=0.0, segs=1, xf=None):
        """프로필(볼록 다각형, (u, v))을 경로를 따라 쓸어 만든 덩어리.
        u 는 경로 법선(up 에 가까운 쪽), v 는 부법선. closed=True 면 경로가 고리."""
        t = bmesh.new()
        n = len(path)
        pts = [Vector(p) for p in path]
        rings = []
        upv = Vector(up)
        for i in range(n):
            if closed:
                tan = (pts[(i + 1) % n] - pts[(i - 1) % n])
            elif i == 0:
                tan = pts[1] - pts[0]
            elif i == n - 1:
                tan = pts[-1] - pts[-2]
            else:
                tan = pts[i + 1] - pts[i - 1]
            tan.normalize()
            nn = upv - tan * upv.dot(tan)
            if nn.length < 1e-6:
                nn = Vector((1, 0, 0)) - tan * tan.x
            nn.normalize()
            bb = tan.cross(nn)
            s = scales[i] if scales else 1.0
            ring = [t.verts.new(pts[i] + nn * (u * s) + bb * (v * s)) for u, v in prof]
            rings.append(ring)
        m_ = len(prof)
        cnt = n if closed else n - 1
        for i in range(cnt):
            j = (i + 1) % n
            for k in range(m_):
                k2 = (k + 1) % m_
                t.faces.new([rings[i][k], rings[i][k2], rings[j][k2], rings[j][k]])
        if caps and not closed:
            t.faces.new(rings[0][::-1])
            t.faces.new(rings[-1])
        self._bevel(t, bevel, segs)
        self._merge(t, mat, xf)

    def quad(self, pts, mat, smooth=False):
        """네 꼭짓점(반시계)으로 면 하나. 화면 같은 한 장짜리 면에 쓴다."""
        vs = [self.bm.verts.new(p) for p in pts]
        f = self.bm.faces.new(vs)
        f.material_index = mat
        f.smooth = smooth

    def clone(self):
        c = Part(self.q)
        c.bm = self.bm.copy()
        return c

    def absorb(self, other):
        """다른 Part 의 덩어리를 이 Part 에 합친다(other 는 비워진다)."""
        vm = {}
        for v in other.bm.verts:
            vm[v] = self.bm.verts.new(v.co)
        for f in other.bm.faces:
            nf = self.bm.faces.new([vm[v] for v in f.verts])
            nf.material_index = f.material_index
            nf.smooth = f.smooth
        other.bm.free()

    def mirror_x(self):
        for v in self.bm.verts:
            v.co.x = -v.co.x
        bmesh.ops.reverse_faces(self.bm, faces=self.bm.faces[:])

    def shift(self, d):
        bmesh.ops.translate(self.bm, vec=d, verts=self.bm.verts[:])

    def transform(self, m):
        self.bm.transform(m)

    def finish(self, name, sharp_deg):
        """Blender 축으로 바꾸고 메시 데이터로 만든다. 날카로운 모서리를 표시한다."""
        self.bm.transform(G2B)
        lim = math.radians(sharp_deg)
        for e in self.bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0) > lim:
                e.smooth = False
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        me.update()
        return me


# ---------------------------------------------------------------- 단면
def circle(r, n, phase=0.0):
    return [(r * math.cos(phase + 2 * math.pi * k / n), r * math.sin(phase + 2 * math.pi * k / n))
            for k in range(n)]


def rrect(w, h, r, n=3):
    """둥근 모서리 직사각형 단면(반시계). 모서리마다 n 점."""
    pts = []
    cx, cy = w / 2 - r, h / 2 - r
    for (sx, sy, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for k in range(n):
            a = math.radians(a0 + 90 * k / (n - 1)) if n > 1 else math.radians(a0 + 45)
            pts.append((sx * cx + r * math.cos(a) * 1.0, sy * cy + r * math.sin(a) * 1.0))
    return pts


def arc(c, r, a0, a1, n):
    """c 를 중심으로 a0 에서 a1(도)까지 n+1 점."""
    return [(c[0] + r * math.cos(math.radians(a0 + (a1 - a0) * k / n)),
             c[1] + r * math.sin(math.radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]


# ---------------------------------------------------------------- 하나의 큰 메시를 객체로
def objs_to_mesh_data(objs):
    tris = 0
    for o in objs:
        tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return tris
