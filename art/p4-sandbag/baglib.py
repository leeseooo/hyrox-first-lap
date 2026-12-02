"""Geometry kit for the P4 sandbag (Blender 5.x).

Modelled in GAME coordinates (x = long axis of the bag, y up, +z toward the player, 1 unit = 1 m,
pivot at the CENTRE of the bag: src/render/equipment.js sandbagCentre() puts that point on the
shoulders, or 0.15 m above the floor when idle) and converted to Blender axes (x, -z, y) only when
an object is created, so the glTF export lands back in game axes.

The same builder runs twice. 'high' is the bake source: pillowed and wrinkled fabric, stitch by
stitch, grip ridges. 'low' is the hand-budgeted game mesh: the lathe shell (body, piping, end
caps) and the seven handles as separate pieces; stitches, patches and seams come back through the
baked atlas (colour times ambient occlusion).

Dimensions are NOT confirmed by the maker (docs/equipment-reference.md: public size missing,
third party 17.5-22 cm diameter, 50-58 cm long). The bag keeps the 0.30 m diameter and 0.70 m
length of the v1 stand-in because the game rests it on the floor with its centre at y = 0.15.
"""

import bmesh
import bpy
import json
import math
import os
from mathutils import Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
LIBRARY = json.load(open(os.path.join(HERE, '..', 'materials', 'materials.json')))['materials']

# vertex colour channel 0 as the game reads it (roughness = mix(0.9, 0.3, shine))
SHINE = {'nylon_grey': 0.03, 'nylon_black': 0.05, 'rubber_black': 0.10}

R0 = 0.150          # nominal radius, so 1 m of arc = 1/R0 radians
HL = 0.350          # half length over the end caps
BODY_END = 0.300    # body fabric ends, piping starts
VALLEY = 0.319      # piping ends, end cap fabric starts
SEGS = {'high': 192, 'low': 36}
# end cap profile (x, radius) from the piping valley to the axis: a stuffed, slightly domed disc
CAP_PTS = [(0.3190, 0.1440), (0.3250, 0.1410), (0.3330, 0.1345), (0.3400, 0.1240),
           (0.3445, 0.1050), (0.3475, 0.0750), (0.3490, 0.0400), (0.3495, 0.0)]
CAP_LOW = CAP_PTS
SEAM_PHI = math.pi  # longitudinal seam at the back (-z), away from the label side


def to_blender(p):
    return (p[0], -p[2], p[1])


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_linear(h):
    h = h.lstrip('#')
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


def smoothstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def chaikin(pts, iters):
    for _ in range(iters):
        out = [pts[0]]
        for a, b in zip(pts, pts[1:]):
            out.append((0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]))
            out.append((0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]))
        out.append(pts[-1])
        pts = out
    return pts


# ---- fabric surface --------------------------------------------------------------------------

noise.seed_set(11)


def wrinkle(x, phi):
    """Radial displacement of the stuffed fabric (high poly only): pillowing and creases."""
    c, s = math.cos(phi), math.sin(phi)
    fade = smoothstep(BODY_END, BODY_END - 0.035, abs(x))
    pillow = 0.0048 * noise.noise(Vector((x * 5.5, 1.6 * c, 1.6 * s)))
    crease = 0.0024 * noise.noise(Vector((x * 22, 4.5 * c, 4.5 * s)))
    fine = 0.0007 * noise.noise(Vector((x * 80, 11 * c, 11 * s)))
    # the fabric bunches into folds that run along the bag from the piping
    warp = 3.2 * noise.noise(Vector((x * 7, 1.3 * c, 1.3 * s)))
    fold = 0.0036 * math.sin(15 * phi + warp) * smoothstep(0.17, 0.27, abs(x))
    return (pillow + crease + fine + fold) * fade


def body_r(x):
    return 0.1462 + 0.0038 * math.cos(math.pi / 2 * min(1.0, abs(x) / BODY_END)) ** 2


def pipe_r(x):
    t = (abs(x) - BODY_END) / (VALLEY - BODY_END)
    return 0.1462 + (0.1440 - 0.1462) * t + 0.0047 * math.sin(math.pi * t) ** 0.7


def cap_x(rho):
    """x of the end cap surface at radius rho from the axis (positive side)."""
    if rho >= CAP_PTS[0][1]:
        return CAP_PTS[0][0]
    for (x0, r0), (x1, r1) in zip(CAP_PTS, CAP_PTS[1:]):
        if r1 <= rho <= r0:
            t = (r0 - rho) / (r0 - r1)
            return x0 + (x1 - x0) * t
    return CAP_PTS[-1][0]


def widen(x):
    """The settled bag is a little wider than tall; the effect fades out before the end caps."""
    return 1.0 + 0.04 * smoothstep(VALLEY, 0.275, abs(x))


def surf_body(x, phi, h, hi):
    """Point on the body fabric at axial x, angle phi (0 = +z front, pi/2 = top), h above it."""
    r = body_r(x) + (wrinkle(x, phi) if hi else 0.0) + h
    return Vector((x, r * math.sin(phi), r * math.cos(phi) * widen(x)))


def surf_cap(side, a, b, h):
    """Point on an end cap at plane coordinates (y, z) = (a, b), h out along x."""
    return Vector((side * (cap_x(math.hypot(a, b)) + h), a, b))


# ---- mesh container --------------------------------------------------------------------------


def newell(vs):
    n = Vector()
    for i, a in enumerate(vs):
        b = vs[(i + 1) % len(vs)]
        n.x += (a.y - b.y) * (a.z + b.z)
        n.y += (a.z - b.z) * (a.x + b.x)
        n.z += (a.x - b.x) * (a.y + b.y)
    return n


class Mesh:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []

    def slot(self, mat):
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def vert(self, co):
        return self.bm.verts.new(co)

    def emit(self, faces, mat, hints):
        """Create faces ((verts, mat) lists), flipping the whole group if most of them face
        against their outward hint (a Vector per face, or a callable of the face centre)."""
        votes = 0
        for vs, hint in zip(faces, hints):
            pts = [v.co for v in vs]
            c = sum(pts, Vector()) / len(pts)
            h = hint(c) if callable(hint) else hint
            votes += 1 if newell(pts).dot(h) >= 0 else -1
        flip = votes < 0
        out = []
        for vs in faces:
            vs = list(reversed(vs)) if flip else vs
            uniq = []
            for v in vs:
                if v not in uniq:
                    uniq.append(v)
            if len(uniq) < 3:
                continue
            try:
                f = self.bm.faces.new(uniq)
            except ValueError:
                continue
            f.material_index = self.slot(mat(f) if callable(mat) else mat)
            out.append(f)
        return out

    def seam(self, a, b):
        e = self.bm.edges.get((a, b))
        if e:
            e.seam = True

    def finish(self, sharp_deg=40.0):
        bm = self.bm
        limit = math.radians(sharp_deg)
        for e in bm.edges:
            e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) >= limit)
        for f in bm.faces:
            f.smooth = True
        for v in bm.verts:
            v.co = Vector(to_blender(v.co))
        mesh = bpy.data.meshes.new(self.name)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(self.name, mesh)
        obj['mats'] = self.mats
        return obj


# ---- shell: body, piping and the two end caps (one lathe about the long axis) ----------------


def half_profile(level):
    """(x, r, kind) from the centre outward on the +x side; kind is body, pipe or cap."""
    hi = level == 'high'
    xs = [BODY_END * i / 80 for i in range(81)] if hi else [0, 0.1, 0.2, 0.27, BODY_END]
    pts = [(x, body_r(x), 'body') for x in xs]
    ts = [0.05 + 0.9 * i / 15 for i in range(16)] if hi else [0.25, 0.5, 0.75]
    for t in ts:
        x = BODY_END + (VALLEY - BODY_END) * t
        pts.append((x, pipe_r(x), 'pipe'))
    cap = chaikin(CAP_PTS, 3) if hi else CAP_LOW
    pts += [(x, r, 'cap') for x, r in cap]
    return pts


def build_shell(level):
    hi = level == 'high'
    n = SEGS[level]
    half = half_profile(level)
    prof = [(-x, r, k) for x, r, k in reversed(half[1:])] + half
    mesh = Mesh('shell')
    rings, kinds = [], []
    for x, r, k in prof:
        if r < 1e-9:
            rings.append([mesh.vert((x, 0.0, 0.0))] * n)
            kinds.append(k)
            continue
        ring = []
        for i in range(n):
            phi = SEAM_PHI + 2 * math.pi * i / n
            rr = r + (wrinkle(x, phi) if hi and k == 'body' else 0.0)
            ring.append(mesh.vert((x, rr * math.sin(phi), rr * math.cos(phi) * widen(x))))
        rings.append(ring)
        kinds.append(k)
    faces, mats = [], []
    for j in range(len(rings) - 1):
        kind = kinds[j] if abs(prof[j][0]) > abs(prof[j + 1][0]) else kinds[j + 1]
        for i in range(n):
            i2 = (i + 1) % n
            faces.append([rings[j][i], rings[j][i2], rings[j + 1][i2], rings[j + 1][i]])
            mats.append({'body': 'nylon_grey', 'pipe': 'nylon_black', 'cap': 'nylon_black'}[kind])
    # faces carry their material by position: emit them one material group at a time
    ell = lambda c: Vector((c.x / HL, c.y / R0, c.z / R0))
    # vote once for the whole lathe so the winding stays consistent between groups
    votes = 0
    for vs in faces:
        pts = [v.co for v in vs]
        c = sum(pts, Vector()) / len(pts)
        votes += 1 if newell(pts).dot(ell(c)) >= 0 else -1
    if votes < 0:
        faces = [list(reversed(f)) for f in faces]
    for vs, m in zip(faces, mats):
        uniq = []
        for v in vs:
            if v not in uniq:
                uniq.append(v)
        if len(uniq) >= 3:
            f = mesh.bm.faces.new(uniq)
            f.material_index = mesh.slot(m)
    # UV seams: the long seam at the back and the circle where the end caps start
    for ring_idx, (x, r, k) in enumerate(prof):
        if abs(abs(x) - VALLEY) < 1e-9:
            for i in range(n):
                mesh.seam(rings[ring_idx][i], rings[ring_idx][(i + 1) % n])
    # the back seam runs through the caps to their centre, which also opens each cap disc flat
    for a in range(len(rings) - 1):
        mesh.seam(rings[a][0], rings[a + 1][0])
    return mesh


# ---- lofts: webbing and rubber grips ----------------------------------------------------------


def rounded_rect(w, h, r, steps):
    pts = []
    corners = [(w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)]
    for cx, cy, a0 in corners:
        for k in range(steps + 1):
            a = math.radians(a0 + 90 * k / steps)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def loft(mesh, centres, side, up_hint, profile, scales, mat, cap_ends=False, seam=True):
    """Sweep `profile` (side, up) along the polyline `centres`. `side` is a constant Vector across
    the path; the up direction is derived per station and oriented toward `up_hint`."""
    rings = []
    n = len(profile)
    for k, c in enumerate(centres):
        t = (centres[min(k + 1, len(centres) - 1)] - centres[max(k - 1, 0)]).normalized()
        up = t.cross(side).normalized()
        if up.dot(up_hint) < 0:
            up = -up
        sa, sb = scales[k]
        rings.append([mesh.vert(c + side * a * sa + up * b * sb) for a, b in profile])
    faces, hints = [], []
    for j in range(len(rings) - 1):
        cj = (centres[j] + centres[j + 1]) / 2
        for i in range(n):
            i2 = (i + 1) % n
            faces.append([rings[j][i], rings[j][i2], rings[j + 1][i2], rings[j + 1][i]])
            hints.append(lambda c, cj=cj: c - cj)
    made = mesh.emit(faces, mat, hints)
    if cap_ends:
        for ring, sign in ((rings[0], -1), (rings[-1], 1)):
            d = (centres[-1] - centres[0]).normalized() * sign
            mesh.emit([list(ring)], mat, [d])
    if seam:
        for j in range(len(rings) - 1):
            mesh.seam(rings[j][0], rings[j + 1][0])
        if cap_ends:
            for ring in (rings[0], rings[-1]):
                for i in range(n):
                    mesh.seam(ring[i], ring[(i + 1) % n])
    return rings


WEB_W, WEB_T = 0.032, 0.0045       # webbing width and thickness
GRIP_LEN = 0.095
LIFT = 0.032


def arch(s):
    t = min(1.0, max(0.0, (s - 0.17) / 0.66))
    return math.sin(math.pi * t) ** 0.8


def handle_pieces(webbing, rubber, hi, kind, x0, phi, length, side=1):
    """Webbing arch with its rubber grip sleeve. Body handles run along x on the fabric at angle
    phi; end handles run along y over an end cap. Returns the grip centre for bookkeeping."""
    k = 40 if hi else 14
    ss = [i / k for i in range(k + 1)]
    if kind == 'body':
        n = Vector((0, math.sin(phi), math.cos(phi)))
        across = Vector((0, math.cos(phi), -math.sin(phi)))
        pts = lambda s, h: surf_body(x0 + (s - 0.5) * length, phi, h, hi)
        hint = n
    else:
        across = Vector((0, 0, 1))
        pts = lambda s, h: surf_cap(side, (s - 0.5) * length, 0.0, h)
        hint = Vector((side, 0, 0))
    base = WEB_T * 0.5 + 0.0008
    centres = [pts(s, base + LIFT * arch(s)) for s in ss]
    prof = rounded_rect(WEB_W, WEB_T, 0.0016, 3 if hi else 1)
    loft(webbing, centres, across, hint, prof, [(1, 1)] * len(centres), 'nylon_black', cap_ends=False)
    # rubber grip sleeve around the middle of the arch, ends tapered and closed
    half = GRIP_LEN / length / 2
    m = 46 if hi else 6
    sg = [0.5 - half + 2 * half * i / m for i in range(m + 1)]
    cs, sc = [], []
    for i, s in enumerate(sg):
        cs.append(pts(s, base + LIFT * arch(s)))
        u = i / m
        edge = min(u, 1 - u)
        k_end = (0.78 + 0.22 * smoothstep(0.0, 0.06, edge)) if hi else (0.82 + 0.18 * smoothstep(0.0, 0.08, edge))
        if hi and i % 2:
            k_end *= 1.0 - 0.04 * smoothstep(0.08, 0.14, edge)
        sc.append((k_end, k_end))
    gprof = rounded_rect(WEB_W + 0.009, WEB_T + 0.0105, 0.0058, 4 if hi else 2)
    loft(rubber, cs, across, hint, gprof, sc, 'rubber_black', cap_ends=True)


# ---- surface details (high poly only): patches, seam ridge, stitches --------------------------


def sdf_rrect(u, v, wa, wb, rc):
    """Signed distance inside a rounded rectangle (positive inside)."""
    qx, qy = abs(u) - (wa / 2 - rc), abs(v) - (wb / 2 - rc)
    outside = math.hypot(max(qx, 0), max(qy, 0))
    inside = min(max(qx, qy), 0)
    return -(outside + inside - rc)


def hf_patch(mesh, f, a0, b0, wa, wb, rc, thick, chamfer, mat, hint, step=0.002, base=None):
    """A thin fabric patch as a height field draped on the surface `f(a, b, h)`."""
    pad = 2 * step
    na, nb = int((wa + 2 * pad) / step) + 1, int((wb + 2 * pad) / step) + 1
    grid = {}
    for i in range(na):
        for j in range(nb):
            u = -wa / 2 - pad + i * step
            v = -wb / 2 - pad + j * step
            d = sdf_rrect(u, v, wa, wb, rc)
            t = min(1.0, max(0.0, d / chamfer))
            h = -0.0012 + (thick + 0.0012) * math.sin(t * math.pi / 2)
            if d > 0 and base:
                h += base(a0 + u, b0 + v)
            grid[(i, j)] = (d, mesh.vert(f(a0 + u, b0 + v, h)))
    faces = []
    for i in range(na - 1):
        for j in range(nb - 1):
            q = [grid[(i, j)], grid[(i + 1, j)], grid[(i + 1, j + 1)], grid[(i, j + 1)]]
            if max(d for d, _ in q) > 0:
                faces.append([v for _, v in q])
    mesh.emit(faces, mat, [hint] * len(faces))


def stitch(mesh, f, a, b, ta, tb, length, width, rise, mat, hint):
    """One thread stitch: a tapered prism lying along (ta, tb) on the surface."""
    n = math.hypot(ta, tb)
    ta, tb = ta / n, tb / n
    pa, pb = -tb, ta
    lo, hi_ = [], []
    for sl, sw in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        lo.append(mesh.vert(f(a + ta * sl * length / 2 + pa * sw * width / 2, b + tb * sl * length / 2 + pb * sw * width / 2, -0.0006)))
        hi_.append(mesh.vert(f(a + ta * sl * length * 0.42 + pa * sw * width * 0.25, b + tb * sl * length * 0.42 + pb * sw * width * 0.25, rise)))
    faces = [[lo[i], lo[(i + 1) % 4], hi_[(i + 1) % 4], hi_[i]] for i in range(4)] + [list(hi_)]
    mesh.emit(faces, mat, [hint] * len(faces))


def stitch_line(mesh, f, pts, pitch, length, width, rise, mat, hint):
    """Stitches along a polyline of (a, b) surface coordinates."""
    carry = 0.0
    for (a0, b0), (a1, b1) in zip(pts, pts[1:]):
        d = math.hypot(a1 - a0, b1 - b0)
        if d < 1e-9:
            continue
        ta, tb = (a1 - a0) / d, (b1 - b0) / d
        s = carry
        while s <= d:
            stitch(mesh, f, a0 + ta * s, b0 + tb * s, ta, tb, length, width, rise, mat, hint)
            s += pitch
        carry = s - d


def rect_outline(a0, b0, wa, wb, inset):
    x0, x1, y0, y1 = a0 - wa / 2 + inset, a0 + wa / 2 - inset, b0 - wb / 2 + inset, b0 + wb / 2 - inset
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]


ST = dict(pitch=0.0095, length=0.0068, width=0.0022, rise=0.0011)

# seven handles (the maker counts seven non-slip handles; where they sit is not documented):
# three along the top, two on the front flanking the label, one over each end cap
TOP = math.pi / 2
HANDLES = [
    ('body', 0.0, TOP, 0.190),
    ('body', -0.210, TOP, 0.120),
    ('body', 0.210, TOP, 0.120),
    ('body', -0.210, 0.0, 0.120),
    ('body', 0.210, 0.0, 0.120),
    ('end', 0.0, 0.0, 0.150, -1),
    ('end', 0.0, 0.0, 0.150, 1),
]


def build_handles(level):
    hi = level == 'high'
    m = Mesh('handles')
    for h in HANDLES:
        side = h[4] if len(h) > 4 else 1
        handle_pieces(m, m, hi, h[0], h[1], h[2], h[3], side)
    return m


def arcs_masked(poly_fn, n, skip):
    """Split a closed ring of n points into runs that avoid the (centre, half width) arcs of `skip`
    given in metres of arc length around the circumference."""
    total = 2 * math.pi * R0
    runs, run = [], []
    for i in range(n + 1):
        s = total * i / n
        bad = any(min(abs(s - c), abs(s - c - total), abs(s - c + total)) < w for c, w in skip)
        if bad:
            if len(run) > 1:
                runs.append(run)
            run = []
        else:
            run.append(poly_fn(s))
    if len(run) > 1:
        runs.append(run)
    return runs


def build_details():
    """High poly only: everything small that the low mesh leaves to the atlas."""
    m = Mesh('details')
    fb = lambda x, s, h: surf_body(x, s / R0, h, True)
    nrm = lambda phi: Vector((0, math.sin(phi), math.cos(phi)))
    radial = lambda c: Vector((0, c.y, c.z))
    PATCH = dict(thick=0.0020, chamfer=0.0035)
    BASE_AMP = 0.0033

    # label patch on the front (phi 0), where the game prints the load
    hf_patch(m, fb, 0.0, 0.0, 0.260, 0.130, 0.006, PATCH['thick'], PATCH['chamfer'], 'nylon_black', nrm(0.0))
    flab = lambda x, s, h: surf_body(x, s / R0, h + 0.0017, True)
    stitch_line(m, flab, rect_outline(0.0, 0.0, 0.260, 0.130, 0.0065), mat='nylon_grey', hint=radial, **ST)

    # flat felled seam running the length of the back
    sp = SEAM_PHI * R0
    hf_patch(m, fb, 0.0, sp, 0.594, 0.016, 0.004, 0.0030, 0.0045, 'nylon_grey', nrm(SEAM_PHI))
    fseam = lambda x, s, h: surf_body(x, s / R0, h + 0.0026, True)
    for off in (-0.0050, 0.0050):
        stitch_line(m, fseam, [(-0.282, sp + off), (0.282, sp + off)], mat='nylon_black', hint=radial, **ST)

    # top stitching beside the piping: two rows on the body, two on the cap
    skip = []
    for h in HANDLES:
        if h[0] == 'body':
            skip.append((h[2] * R0, 0.030))
    skip.append((SEAM_PHI * R0, 0.016))
    skip.append((0.0, 0.075))   # the label patch
    for sx in (-1, 1):
        for xr in (0.2885, 0.2765):
            skips = skip if xr < 0.28 else [(SEAM_PHI * R0, 0.016), (0.0, 0.075)]
            for run in arcs_masked(lambda s, xr=xr, sx=sx: (sx * xr, s), 96, skips):
                stitch_line(m, fb, run, mat='nylon_black', hint=radial, **ST)
        for rho in (0.1225, 0.1110):
            fc = lambda a, b, h, sx=sx: surf_cap(sx, a, b, h)
            pts = [(rho * math.cos(2 * math.pi * i / 120), rho * math.sin(2 * math.pi * i / 120)) for i in range(121)]
            stitch_line(m, fc, pts, mat='nylon_grey', hint=Vector((sx, 0, 0)), **ST)

    # reinforcing patches and box-X bar tacks under every handle end
    for h in HANDLES:
        if h[0] == 'body':
            _, x0, phi, length = h
            ph = phi * R0
            base = lambda a, b, ph=ph: BASE_AMP * (1 - smoothstep(WEB_W / 2 - 0.002, WEB_W / 2 + 0.003, abs(b - ph)))
            on = lambda x, s, hh, base=base: surf_body(x, s / R0, hh + base(x, s) + 0.0017, True)
            hint = nrm(phi)
            for e in (-1, 1):
                xc = x0 + e * (length / 2 - 0.0185)
                hf_patch(m, fb, xc, ph, 0.046, 0.050, 0.004, 0.0020, 0.0035, 'nylon_black', hint, base=base)
                stitch_line(m, on, rect_outline(xc, ph, 0.046, 0.050, 0.0065), mat='nylon_grey', hint=hint, **ST)
                for d in (-1, 1):
                    stitch_line(m, on, [(xc - 0.0155, ph - d * 0.0165), (xc + 0.0155, ph + d * 0.0165)], mat='nylon_grey', hint=hint, **ST)
        else:
            side = h[4]
            fc = lambda a, b, hh, side=side: surf_cap(side, a, b, hh)
            base = lambda a, b: BASE_AMP * (1 - smoothstep(WEB_W / 2 - 0.002, WEB_W / 2 + 0.003, abs(b)))
            on = lambda a, b, hh, side=side, base=base: surf_cap(side, a, b, hh + base(a, b) + 0.0017)
            hint = Vector((side, 0, 0))
            for e in (-1, 1):
                yc = e * (h[3] / 2 - 0.0185)
                hf_patch(m, fc, yc, 0.0, 0.046, 0.050, 0.004, 0.0020, 0.0035, 'nylon_black', hint, base=base)
                stitch_line(m, on, rect_outline(yc, 0.0, 0.046, 0.050, 0.0065), mat='nylon_grey', hint=hint, **ST)
                for d in (-1, 1):
                    stitch_line(m, on, [(yc - 0.0155, -d * 0.0165), (yc + 0.0155, d * 0.0165)], mat='nylon_grey', hint=hint, **ST)
    return m


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
