"""Shared geometry kit for the people assets: ring lofts with asymmetric cross sections, bone chain
weights, Blender object and armature builders. Game coordinates in (x right, y up, +z towards the
viewer of the model); everything converts to Blender axes (x, -z, y) when objects are built."""

import math
import os

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))


def hex_linear(h):
    h = h.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i : i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def to_blender(p):
    return (p[0], -p[2], p[1])


def unit(v):
    v = np.asarray(v, dtype=float)
    n = np.linalg.norm(v)
    return v / n if n > 1e-12 else v


def smoothstep(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


# ---- monotone cubic interpolation ---------------------------------------------------------------
def pchip(xs, ys):
    xs = np.asarray(xs, float)
    ys = np.asarray(ys, float)
    h = np.diff(xs)
    d = np.diff(ys) / h
    n = len(xs)
    m = np.zeros(n)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, n - 1):
        if d[i - 1] * d[i] > 0:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])

    def f(x):
        x = float(np.clip(x, xs[0], xs[-1]))
        i = int(np.clip(np.searchsorted(xs, x) - 1, 0, n - 2))
        t = (x - xs[i]) / h[i]
        return float(
            (2 * t**3 - 3 * t**2 + 1) * ys[i]
            + (t**3 - 2 * t**2 + t) * h[i] * m[i]
            + (-2 * t**3 + 3 * t**2) * ys[i + 1]
            + (t**3 - t**2) * h[i] * m[i + 1]
        )

    return f


def profile(table):
    """table = [(s, value), ...] -> callable s -> value."""
    xs, ys = zip(*table)
    if len(xs) == 1:
        return lambda s: float(ys[0])
    return pchip(xs, ys)


# ---- centre lines -------------------------------------------------------------------------------
class Path:
    """A smooth centre line through points (Catmull-Rom), sampled by arc length with a rotation
    minimising frame whose palm axis follows `pref`."""

    def __init__(self, pts, pref, extend=0.0, samples=60):
        pts = [np.asarray(p, float) for p in pts]
        if extend:
            pts.append(pts[-1] + unit(pts[-1] - pts[-2]) * extend)
        ext = [2 * pts[0] - pts[1]] + pts + [2 * pts[-1] - pts[-2]]
        dense = []
        for i in range(1, len(ext) - 2):
            p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
            for k in range(samples):
                t = k / samples
                dense.append(
                    0.5
                    * (
                        2 * p1
                        + (-p0 + p2) * t
                        + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                        + (-p0 + 3 * p1 - 3 * p2 + p3) * t**3
                    )
                )
        dense.append(pts[-1])
        self.pts = np.array(dense)
        seg = np.linalg.norm(np.diff(self.pts, axis=0), axis=1)
        self.s = np.concatenate([[0], np.cumsum(seg)])
        self.length = self.s[-1]
        self.pref = unit(pref)
        self.knots = [pts[i] for i in range(len(pts))]

    def at(self, s):
        s = float(np.clip(s, 0, self.length))
        i = int(np.clip(np.searchsorted(self.s, s) - 1, 0, len(self.s) - 2))
        t = (s - self.s[i]) / max(self.s[i + 1] - self.s[i], 1e-12)
        pos = self.pts[i] * (1 - t) + self.pts[i + 1] * t
        j0, j1 = max(i - 1, 0), min(i + 2, len(self.pts) - 1)
        a = unit(self.pts[j1] - self.pts[j0])
        p = unit(self.pref - a * np.dot(self.pref, a))
        c = np.cross(a, p)
        return pos, a, p, c

    def param_of(self, q):
        """Arc length of the closest point on the centre line."""
        d = np.linalg.norm(self.pts - q, axis=1)
        i = int(np.argmin(d))
        lo, hi = max(i - 1, 0), min(i + 1, len(self.pts) - 1)
        best, bs = 1e9, self.s[i]
        for k in range(lo, hi):
            a, b = self.pts[k], self.pts[k + 1]
            ab = b - a
            t = float(np.clip(np.dot(q - a, ab) / max(np.dot(ab, ab), 1e-12), 0, 1))
            dist = np.linalg.norm(q - (a + ab * t))
            if dist < best:
                best, bs = dist, self.s[k] + t * np.linalg.norm(ab)
        return bs


# ---- parts --------------------------------------------------------------------------------------
class Part:
    """Vertices and faces in game coordinates plus the per-vertex data the exporter needs."""

    def __init__(self, name, material, chain=None, skin=1.0, rough=0.55):
        self.name = name
        self.material = material
        self.chain = chain  # key into the rig's weight chains
        self.skin = skin
        self.rough = rough
        self.v = []
        self.f = []

    def add_vertex(self, p):
        self.v.append(np.asarray(p, float))
        return len(self.v) - 1

    def add_face(self, idx):
        self.f.append(tuple(idx))

    def mirrored(self, name=None):
        out = Part(name or self.name, self.material, self.chain, self.skin, self.rough)
        out.v = [np.array([-p[0], p[1], p[2]]) for p in self.v]
        out.f = [tuple(reversed(f)) for f in self.f]
        return out

    def array(self):
        return np.array(self.v)

    def triangles(self):
        return sum(len(f) - 2 for f in self.f)


def superellipse(n, power):
    """N points (u, v) on |u|^k + |v|^k = 1, k = power; starts at +u going round to +v."""
    out = []
    for i in range(n):
        t = 2 * math.pi * i / n
        c, s = math.cos(t), math.sin(t)
        out.append(
            (
                math.copysign(abs(c) ** (2 / power), c),
                math.copysign(abs(s) ** (2 / power), s),
            )
        )
    return out


def loft(
    part,
    path,
    stations,
    shape,
    sides,
    power=2.0,
    cap_start=None,
    cap_end=None,
    start_at=0,
):
    """Sweeps `shape(s)` (a dict of half sizes) along the path at the given stations.

    shape keys: wt, wk (half widths to the -c and +c side), pp, pb (half thickness to the +p and -p
    side), cp, cc (centre shift), tb (extra palm side thickness on the -c side), k (scale).
    stations: list of (s, k) where k scales the whole section (0 closes the end to a point).
    cap_start / cap_end: 'fan' closes an open end with a triangle fan, None leaves it open.
    Returns the list of ring vertex index lists.
    """
    unit_ring = superellipse(sides, power)
    rings = []
    for s, k in stations:
        pos, a, p, c = path.at(s)
        sh = shape(s)
        k = k * sh.get('k', 1.0)
        if k < 1e-6:
            rings.append([part.add_vertex(pos + a * 0.0)] * sides)
            continue
        ring = []
        for u, v in unit_ring:
            wk, wt = sh['wk'], sh['wt']
            x = u * (wk if u > 0 else wt)
            ypos = sh['pp'] * (1 + sh.get('tb', 0.0) * max(0.0, -u))
            y = v * (ypos if v > 0 else sh['pb'])
            q = pos + c * (sh.get('cc', 0.0) + x * k) + p * (sh.get('cp', 0.0) + y * k)
            ring.append(part.add_vertex(q))
        rings.append(ring)
    for r in range(len(rings) - 1):
        a_, b_ = rings[r], rings[r + 1]
        for i in range(sides):
            j = (i + 1) % sides
            q = [a_[i], b_[i], b_[j], a_[j]]
            uniq = []
            for x in q:
                if x not in uniq:
                    uniq.append(x)
            if len(uniq) >= 3:
                part.add_face(uniq if len(uniq) == 4 else uniq)
    if cap_start == 'fan':
        _cap(part, rings[0], reverse=False)
    if cap_end == 'fan':
        _cap(part, rings[-1], reverse=True)
    return rings


def _cap(part, ring, reverse):
    if len(set(ring)) < 3:
        return
    centre = sum((part.v[i] for i in ring), np.zeros(3)) / len(ring)
    c = part.add_vertex(centre)
    n = len(ring)
    for i in range(n):
        tri = (ring[i], ring[(i + 1) % n], c)
        part.add_face(tuple(reversed(tri)) if reverse else tri)


def ring_stations(s0, s1, step):
    n = max(1, int(round((s1 - s0) / step)))
    return [s0 + (s1 - s0) * i / n for i in range(n + 1)]


def rounded_end(path_len, radius, steps):
    """Stations (s, k) closing a tube with a hemispherical cap that starts at path_len - radius."""
    out = []
    base = path_len - radius
    for i in range(1, steps + 1):
        ph = (math.pi / 2) * i / steps
        out.append((base + radius * math.sin(ph), math.cos(ph)))
    return out


# ---- bones and weights --------------------------------------------------------------------------
class Chain:
    """A run of bones along a polyline of joint positions; weights blend between neighbours."""

    def __init__(self, bones, joints, blends):
        # bones: names; joints: len(bones)+1 positions; blends: half width at joints[1:-1]
        self.bones = bones
        self.joints = [np.asarray(j, float) for j in joints]
        self.blends = blends
        seg = [np.linalg.norm(self.joints[i + 1] - self.joints[i]) for i in range(len(bones))]
        self.s = np.concatenate([[0], np.cumsum(seg)])

    def param(self, q):
        best, bs = 1e9, 0.0
        for k in range(len(self.bones)):
            a, b = self.joints[k], self.joints[k + 1]
            ab = b - a
            t = float(np.clip(np.dot(q - a, ab) / max(np.dot(ab, ab), 1e-12), 0, 1))
            d = np.linalg.norm(q - (a + ab * t))
            if d < best:
                best, bs = d, self.s[k] + t * np.linalg.norm(ab)
        # beyond the ends the closest point clamps, which keeps the end bones at weight 1
        a, b = self.joints[0], self.joints[1]
        t0 = np.dot(q - a, unit(b - a))
        if t0 < 0:
            bs = t0
        return bs

    def weights(self, q):
        s = self.param(q)
        n = len(self.bones)
        w = np.zeros(n)
        # weight of bone k = step up at joint k minus step up at joint k+1
        def up(k):
            if k == 0:
                return 1.0
            if k == n:
                return 0.0
            h = self.blends[k - 1]
            return float(smoothstep((s - (self.s[k] - h)) / (2 * h)))

        for k in range(n):
            w[k] = up(k) - up(k + 1)
        w = np.clip(w, 0, None)
        total = w.sum()
        if total < 1e-9:
            w[-1 if s > self.s[-1] else 0] = 1.0
            total = 1.0
        return {self.bones[k]: w[k] / total for k in range(n) if w[k] > 1e-3}


def blender_object(part, name=None):
    mesh = bpy.data.meshes.new(name or part.name)
    verts = [to_blender(p) for p in part.v]
    mesh.from_pydata(verts, [], [list(f) for f in part.f])
    mesh.update()
    for p in mesh.polygons:
        p.use_smooth = True
    obj = bpy.data.objects.new(name or part.name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def join_parts(parts, name):
    """One Part per material is not needed: join into a single object with per-vertex data lists."""
    out = Part(name, 'joined')
    out.chain_of = []
    out.skin_of = []
    out.rough_of = []
    out.mat_of = []
    out.part_of = []
    for part in parts:
        base = len(out.v)
        out.v.extend(part.v)
        out.f.extend([tuple(i + base for i in f) for f in part.f])
        out.chain_of.extend([part.chain] * len(part.v))
        out.skin_of.extend([part.skin] * len(part.v))
        out.rough_of.extend([part.rough] * len(part.v))
        out.mat_of.extend([part.material] * len(part.v))
        out.part_of.extend([part.name] * len(part.v))
    return out


def make_armature(name, bones, parents):
    """bones: {name: (head, tail)} in game coordinates; parents: {name: parent or None}."""
    arm_data = bpy.data.armatures.new(name)
    arm = bpy.data.objects.new(name, arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    made = {}
    for bname, (head, tail) in bones.items():
        b = arm_data.edit_bones.new(bname)
        b.head = Vector(to_blender(head))
        b.tail = Vector(to_blender(tail))
        made[bname] = b
    for bname, par in parents.items():
        if par:
            made[bname].parent = made[par]
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def skin_object(obj, arm, weight_lists):
    """weight_lists[i] = {bone: weight} for vertex i; creates vertex groups and the modifier."""
    groups = {}
    for i, wl in enumerate(weight_lists):
        for bone, w in wl.items():
            g = groups.get(bone)
            if g is None:
                g = groups[bone] = obj.vertex_groups.new(name=bone)
            g.add([i], w, 'REPLACE')
    obj.parent = arm
    mod = obj.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm
    return groups


def set_color_attribute(obj, name, values):
    """values: list of (r, g, b, a) per vertex (point domain)."""
    attr = obj.data.color_attributes.new(name=name, type='FLOAT_COLOR', domain='POINT')
    flat = np.array(values, dtype=np.float32).ravel()
    attr.data.foreach_set('color', flat)
    obj.data.color_attributes.active_color = attr
    obj.data.color_attributes.render_color_index = obj.data.color_attributes.find(name)
    return attr


def principled(name, color, rough, metal=0.0, extra=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*hex_linear(color), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m
