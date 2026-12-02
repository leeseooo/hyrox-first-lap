"""The athlete's body, as parametric lofts (left side built, the right side mirrors it).

build(sex, detail) returns the parts, the weight chains and the skeleton in game coordinates (x right,
the model's left on +x, y up, +z forward). Details: 'high' (bake source), 'low' (fine game mesh, the
body without arms: the arms come from the first-person arms glb), 'coarse' (far LOD, with simple arms).

The standing pose is the rest pose; src/render/bodyrig.js poses the same bones from the pose numbers.
Eye height 1.68 m for both sexes, like the race poses."""

import math

import numpy as np

import humanlib as H

LITE = ('coarse', 'crowd')
SEX = {
    'male': dict(S=0.205, hip=0.090, shoulder=1.0, waist=1.0, hipw=1.0, leg=1.0, head=1.0, neck=1.0, calf=1.0,
                 U=0.2503, L=0.2572, chest_z=1.0),
    'female': dict(S=0.180, hip=0.088, shoulder=0.90, waist=0.86, hipw=1.07, leg=0.97, head=0.95, neck=0.86,
                   calf=0.92, U=0.2296, L=0.2351, chest_z=1.07),
}

# sides: ring points for (torso, limbs, head); steps: station spacing multiplier
DETAIL = {
    'high': dict(torso=36, limb=28, head=32, small=16, dense=2.2),
    'low': dict(torso=16, limb=12, head=14, small=8, dense=1.0),
    'coarse': dict(torso=8, limb=6, head=8, small=5, dense=0.45),
    'crowd': dict(torso=6, limb=4, head=6, small=3, dense=0.25),
}

SKELETON = {
    # name: (parent, head(x, y, z) for the left or central bone)
    'root': (None, (0, 0.0, 0)),
    'hips': ('root', (0, 0.91, 0)),
    'spine': ('hips', (0, 1.04, 0)),
    'chest': ('spine', (0, 1.22, 0)),
    'neck': ('chest', (0, 1.45, 0)),
    'head': ('neck', (0, 1.55, 0)),
    'head_top': ('head', (0, 1.80, 0)),
}


def sk_points(sex):
    """Joint positions of the left side, from the sex's proportions."""
    c = SEX[sex]
    S = np.array([c['S'], 1.40, 0.0])
    d1 = H.unit(np.array([math.sin(math.radians(22)), -math.cos(math.radians(22)), 0.04]))
    E = S + d1 * c['U']
    d2 = H.unit(np.array([0.30, -0.90, 0.31]))
    W = E + d2 * c['L']
    tip = W + H.unit(np.array([0.10, -0.95, 0.30])) * 0.17
    hip = np.array([c['hip'], 0.90, 0.0])
    knee = np.array([c['hip'] + 0.003, 0.49, 0.012])
    ankle = np.array([c['hip'] + 0.005, 0.095, 0.0])
    toe = np.array([c['hip'] + 0.005, 0.04, 0.20])
    return dict(S=S, E=E, W=W, tip=tip, hip=hip, knee=knee, ankle=ankle, toe=toe)


def skeleton(sex):
    p = sk_points(sex)
    bones = {}
    parents = {}
    for name, (par, head) in SKELETON.items():
        bones[name] = np.array(head, float)
        parents[name] = par
    for side, sign, tag in (('L', 1.0, '_L'), ('R', -1.0, '_R')):
        for name, par, pt in (
            ('thigh', 'hips', p['hip']),
            ('shin', 'thigh', p['knee']),
            ('foot', 'shin', p['ankle']),
            ('toe', 'foot', p['toe']),
            ('arm', 'chest', p['S']),
            ('forearm', 'arm', p['E']),
            ('hand', 'forearm', p['W']),
            ('tip', 'hand', p['tip']),
        ):
            bones[name + tag] = np.array([pt[0] * sign, pt[1], pt[2]])
            parents[name + tag] = (par + tag) if par not in ('hips', 'chest') else par
    # bone tails: the head of the child along the chain (leaf bones end at their end marker)
    tails = {
        'root': 'hips', 'hips': 'spine', 'spine': 'chest', 'chest': 'neck', 'neck': 'head', 'head': 'head_top',
    }
    for tag in ('_L', '_R'):
        tails.update({'thigh' + tag: 'shin' + tag, 'shin' + tag: 'foot' + tag, 'foot' + tag: 'toe' + tag,
                      'arm' + tag: 'forearm' + tag, 'forearm' + tag: 'hand' + tag, 'hand' + tag: 'tip' + tag})
    return bones, parents, tails


def shape_of(rows, keys=('wt', 'wk', 'pp', 'pb', 'cp')):
    """rows: (s, wt, wk, pp, pb[, cp]) -> s -> shape dict."""
    funcs = {}
    for ki, key in enumerate(keys):
        pts = [(r[0], (r[1 + ki] if len(r) > 1 + ki else 0.0)) for r in rows]
        funcs[key] = H.profile(pts)
    return lambda s: {k: f(s) for k, f in funcs.items()}


class Vertical:
    """A straight or gently bent vertical centre line addressed by height."""

    def __init__(self, pts, pref):
        self.path = H.Path(pts, pref=pref)
        ys = self.path.pts[:, 1]
        self.down = ys[-1] < ys[0]

    def s(self, y):
        ys = self.path.pts[:, 1]
        if self.down:
            return float(np.interp(y, ys[::-1], self.path.s[::-1]))
        return float(np.interp(y, ys, self.path.s))


def stations_between(path_s, y0, y1, n):
    out = []
    for i in range(n + 1):
        out.append(path_s(y0 + (y1 - y0) * i / n))
    return out


def dome_stations(vert, y0, y1, steps):
    """Stations closing a vertical loft with an ellipsoidal dome between heights y0 and y1."""
    out = []
    for i in range(1, steps + 1):
        ph = (math.pi / 2) * i / steps
        out.append((vert.s(y0 + (y1 - y0) * math.sin(ph)), max(math.cos(ph), 0.0)))
    return out


def dome(length, radius, steps):
    return H.rounded_end(length, radius, steps)


def build(sex, detail):
    c = SEX[sex]
    D = DETAIL[detail]
    pts = sk_points(sex)
    dens = D['dense']
    parts = []
    fem = sex == 'female'

    def nsteps(n):
        return max(2, int(round(n * dens)))

    # =============================== torso shirt ====================================================
    sh, wa, hw, cz = c['shoulder'], c['waist'], c['hipw'], c['chest_z']
    torso_rows = [
        # y, half width, front, back
        (0.800, 0.184 * hw, 0.110 * hw ** 0.5, 0.102),
        (0.880, 0.178 * hw, 0.106, 0.098),
        (0.960, 0.164 * wa ** 0.4, 0.100, 0.092),
        (1.040, 0.150 * wa, 0.096, 0.088),
        (1.120, 0.163 * wa ** 0.5 * (1.0 if not fem else 0.96), 0.104, 0.092),
        (1.220, 0.182 * sh, 0.116 * cz, 0.096),
        (1.310, 0.192 * sh, 0.118 * cz, 0.098),
        (1.375, 0.196 * sh, 0.102, 0.093),
        (1.425, 0.150 * sh, 0.078, 0.074),
        (1.468, 0.075, 0.062, 0.058),
    ]
    tv = Vertical([(0, 0.66, 0.0), (0, 1.15, 0.005), (0, 1.52, 0.0)], pref=(0, 0, 1))
    rows = [(tv.s(y), w, w, f, b) for y, w, f, b in torso_rows]
    t_shape = shape_of(rows)
    ys = [r[0] for r in torso_rows]
    st = sorted(set([tv.s(y) for y in ys] + [tv.s(y) for y in np.linspace(ys[0], ys[-1], nsteps(9))]))
    shirt = H.Part('shirt', 'shirt', chain='spine', skin=0.0, rough=0.9)
    H.loft(shirt, tv.path, [(s, 1.0) for s in st], t_shape, D['torso'], power=2.5, cap_start=None, cap_end='fan')
    parts.append(shirt)
    # the yellow hem band
    hem = H.Part('shirt_trim', 'trim', chain='spine', skin=0.0, rough=0.88)
    hs0, hs1 = tv.s(0.800), tv.s(0.826)

    def hem_shape(s):
        b = t_shape(s)
        return {k: (v + 0.0045 if k in ('wt', 'wk', 'pp', 'pb') else v) for k, v in b.items()}

    H.loft(hem, tv.path, [(hs0, 1.0), (hs1, 1.0)], hem_shape, D['torso'], power=2.5)
    # the trim is a thin ring, but the shirt body below it stays dark: skip the hem on low detail
    if detail not in LITE:
        parts.append(hem)

    # =============================== shorts ========================================================
    pel_rows = [(0.70, 0.158 * hw, 0.088, 0.083), (0.78, 0.174 * hw, 0.099, 0.094), (0.86, 0.170 * hw, 0.101, 0.095),
                (0.95, 0.158 * wa ** 0.4, 0.098, 0.092)]
    rows = [(tv.s(y), w, w, f, b) for y, w, f, b in pel_rows]
    pshape = shape_of(rows)
    st = [tv.s(y) for y in np.linspace(0.70, 0.95, nsteps(6))]
    pel = H.Part('shorts', 'shorts', chain='pelvis', skin=0.0, rough=0.82)
    H.loft(pel, tv.path, [(s, 1.0) for s in st], pshape, D['torso'], power=2.4, cap_start='fan', cap_end='fan')
    parts.append(pel)

    # =============================== legs ==========================================================
    hx = c['hip']
    lv = Vertical([(hx - 0.004, 0.93, 0.0), (hx + 0.003, 0.49, 0.012), (hx + 0.005, 0.085, 0.0)], pref=(0, 0, 1))
    k = c['leg']
    cb = c['calf']
    thigh = 0.086 if not fem else 0.090
    leg_rows = [
        (0.93, 0.074, 0.074, 0.078, 0.078),
        (0.86, 0.084 * hw ** 0.5, 0.084 * hw ** 0.5, 0.086, 0.088),
        (0.72, thigh, thigh, 0.082, 0.080),
        (0.60, 0.074, 0.074, 0.072, 0.070),
        (0.525, 0.062, 0.062, 0.062, 0.060),
        (0.47, 0.057, 0.057, 0.058, 0.060),
        (0.40, 0.055 * cb, 0.055 * cb, 0.053, 0.060 * cb),
        (0.34, 0.052 * cb, 0.052 * cb, 0.050, 0.060 * cb),
        (0.26, 0.044, 0.044, 0.045, 0.049),
        (0.17, 0.0345, 0.0345, 0.036, 0.037),
        (0.10, 0.0335, 0.0335, 0.0345, 0.0345),
        (0.085, 0.033, 0.033, 0.034, 0.034),
    ]
    rows = [(lv.s(y), a, b, f, bk) for y, a, b, f, bk in leg_rows]
    lshape = shape_of(rows)
    ly = sorted(set([r[0] for r in leg_rows] + list(np.linspace(0.93, 0.085, nsteps(14)))), reverse=True)
    legs = H.Part('skin_leg', 'skin', chain='leg', skin=1.0, rough=0.55)
    H.loft(legs, lv.path, [(lv.s(y), 1.0) for y in ly if y < 0.935 and y > 0.17] + [(lv.s(0.17), 1.0)], lshape,
           D['limb'], power=2.1, cap_start='fan')
    parts.append(legs)
    # shorts legs (open at the hem, a touch wider than the thigh)
    def short_shape(s):
        b = lshape(s)
        return {kk: v + 0.007 if kk in ('wt', 'wk', 'pp', 'pb') else v for kk, v in b.items()}

    sl = H.Part('shorts_leg', 'shorts', chain='leg', skin=0.0, rough=0.82)
    H.loft(sl, lv.path, [(lv.s(y), 1.0) for y in np.linspace(0.92, 0.635, nsteps(8))], short_shape, D['limb'], power=2.1,
           cap_start='fan')
    parts.append(sl)
    # the sock
    sock = H.Part('sock', 'sock', chain='leg', skin=0.0, rough=0.95)
    sock_ys = [0.175, 0.14, 0.11, 0.075]

    def sock_shape(s):
        b = lshape(s)
        return {kk: v + 0.004 if kk in ('wt', 'wk', 'pp', 'pb') else v for kk, v in b.items()}

    H.loft(sock, lv.path, [(lv.s(y), 1.0) for y in sock_ys], sock_shape, D['limb'], power=2.1)
    parts.append(sock)

    # =============================== shoes =========================================================
    fx = hx + 0.005
    sp = H.Path([(fx, 0.062, -0.075), (fx, 0.062, 0.02), (fx, 0.068, 0.15), (fx, 0.082, 0.215)], pref=(0, 1, 0))
    up_rows = [
        (0.0, 0.028, 0.028, 0.020, 0.026),
        (0.03, 0.040, 0.040, 0.045, 0.028),
        (0.075, 0.043, 0.043, 0.056, 0.028),
        (0.15, 0.046, 0.046, 0.044, 0.028),
        (0.22, 0.050, 0.050, 0.030, 0.028),
        (0.28, 0.046, 0.046, 0.022, 0.026),
        (0.30, 0.040, 0.040, 0.018, 0.024),
    ]
    L = sp.length
    scale = L / 0.30
    rows = [(r[0] * scale,) + r[1:] for r in up_rows]
    sshape = shape_of(rows)
    sst = [r[0] * scale for r in rows]
    shoe = H.Part('shoe', 'shoe', chain='foot', skin=0.0, rough=0.7)
    H.loft(shoe, sp, [(s, 1.0) for s in sst] + dome(L, 0.02, 3 if detail not in LITE else 2), sshape, D['small'] + (4 if detail not in LITE else 2), power=2.8,
           cap_start='fan')
    parts.append(shoe)
    # the midsole
    sole = H.Part('sole', 'sole', chain='foot', skin=0.0, rough=0.75)
    sop = H.Path([(fx, 0.017, -0.082), (fx, 0.017, 0.02), (fx, 0.023, 0.15), (fx, 0.040, 0.228)], pref=(0, 1, 0))
    SL = sop.length
    sole_rows = [(0.0, 0.026, 0.026, 0.017, 0.017), (0.02, 0.042, 0.042, 0.017, 0.017), (0.12, 0.048, 0.048, 0.017, 0.017),
                 (0.24, 0.054, 0.054, 0.017, 0.017), (0.30, 0.049, 0.049, 0.017, 0.017), (0.33, 0.040, 0.040, 0.015, 0.015)]
    sc = SL / 0.33
    sole_shape = shape_of([(r[0] * sc,) + r[1:] for r in sole_rows])
    H.loft(sole, sop, [(r[0] * sc, 1.0) for r in sole_rows] + dome(SL, 0.02, 3 if detail not in LITE else 2), sole_shape,
           D['small'] + 4, power=3.2, cap_start='fan')
    if detail not in LITE:
        parts.append(sole)
    if detail == 'high':
        # laces: a few short bars across the instep
        lace = H.Part('lace', 'trim', chain='foot', skin=0.0, rough=0.8)
        for z in (0.0, 0.03, 0.06, 0.09):
            p0 = H.Path([(fx - 0.027, 0.108 - 0.14 * max(0, z - 0.05), z), (fx, 0.114 - 0.14 * max(0, z - 0.05), z),
                         (fx + 0.027, 0.108 - 0.14 * max(0, z - 0.05), z)], pref=(0, 1, 0))
            H.loft(lace, p0, [(s, 1.0) for s in np.linspace(0, p0.length, 5)], lambda s: dict(wt=0.0042, wk=0.0042,
                   pp=0.0042, pb=0.0042, cp=0.0), 8, power=2.0, cap_start='fan', cap_end='fan')
        parts.append(lace)

    # =============================== neck and head ===================================================
    nv = Vertical([(0, 1.42, -0.004), (0, 1.52, -0.004), (0, 1.60, 0.0)], pref=(0, 0, 1))
    nk = c['neck']
    neck = H.Part('neck', 'skin', chain='spine', skin=1.0, rough=0.55)
    nrows = [(nv.s(1.42), 0.066 * nk, 0.066 * nk, 0.058 * nk, 0.064 * nk), (nv.s(1.50), 0.060 * nk, 0.060 * nk,
             0.054 * nk, 0.060 * nk), (nv.s(1.60), 0.056 * nk, 0.056 * nk, 0.052 * nk, 0.058 * nk)]
    H.loft(neck, nv.path, [(nv.s(y), 1.0) for y in ((1.42, 1.46, 1.50, 1.55, 1.60) if detail not in LITE else (1.42, 1.52, 1.60))], shape_of(nrows), D['small'] + (2 if detail not in LITE else 1),
           power=2.1, cap_start='fan', cap_end='fan')
    parts.append(neck)

    hd = c['head'] * 1.13
    hv = Vertical([(0, 1.50, 0.0), (0, 1.80, 0.0)], pref=(0, 0, 1))
    head_rows = [  # y, half width, front z, back z (back is a depth below zero)
        (1.540, 0.020, 0.058, 0.020),
        (1.560, 0.044, 0.080, 0.042),
        (1.600, 0.066, 0.090, 0.072),
        (1.640, 0.075, 0.094, 0.092),
        (1.680, 0.078, 0.098, 0.101),
        (1.720, 0.076, 0.095, 0.105),
    ]
    head_rows = [(y, w * hd, f * hd, b * hd) for y, w, f, b in head_rows]
    hrows = [(hv.s(y), w, w, f, b) for y, w, f, b in head_rows]
    hshape = shape_of(hrows)
    skull = H.Part('head', 'skin', chain='head', skin=1.0, rough=0.5)
    hy = sorted(set([r[0] for r in head_rows] + list(np.linspace(1.54, 1.72, nsteps(8)))))
    H.loft(skull, hv.path, [(hv.s(y), 1.0) for y in hy] + dome_stations(hv, 1.72, 1.803, nsteps(6)), hshape, D['head'],
           power=2.25, cap_start='fan', cap_end='fan')
    parts.append(skull)
    # nose, ears, brows, eyes and lips
    nose = H.Part('nose', 'skin', chain='head', skin=1.0, rough=0.5)
    npth = H.Path([(0, 1.658, 0.082 * hd), (0, 1.650, 0.102 * hd), (0, 1.640, 0.112 * hd)], pref=(0, 1, 0))
    NL = npth.length
    H.loft(nose, npth, [(s_, 1.0) for s_ in np.linspace(0, NL, 4)],
           lambda s_: dict(wt=0.0098 * hd * (1 - 0.3 * s_ / NL), wk=0.0098 * hd * (1 - 0.3 * s_ / NL),
                           pp=0.0112 * (1 - 0.25 * s_ / NL), pb=0.0090, cp=0.0), D['small'], power=2.0, cap_start='fan',
           cap_end='fan')
    parts.append(nose)
    ear = H.Part('ear', 'skin', chain='head', skin=1.0, rough=0.55)
    epth = H.Path([(0.071 * hd, 1.658, -0.004), (0.090 * hd, 1.658, -0.004)], pref=(0, 0, 1))
    H.loft(ear, epth, [(s, 1.0) for s in np.linspace(0, epth.length, 3)],
           lambda s: dict(wt=0.027, wk=0.025, pp=0.015, pb=0.013, cp=0.0), D['small'], power=2.0, cap_start='fan', cap_end='fan')
    if detail not in LITE:
        parts.append(ear)
    if detail not in LITE:
        brow = H.Part('brow', 'hair', chain='head', skin=0.0, rough=0.85)
        bp = H.Path([(0.012 * hd, 1.703, 0.098 * hd), (0.034 * hd, 1.708, 0.097 * hd), (0.058 * hd, 1.700, 0.090 * hd)],
                    pref=(0, 1, 0))
        H.loft(brow, bp, [(s, 1.0) for s in np.linspace(0, bp.length, 4)],
               lambda s: dict(wt=0.0036, wk=0.0036, pp=0.0046, pb=0.0046, cp=0.0), D['small'] - 2, power=2.0, cap_start='fan',
               cap_end='fan')
        parts.append(brow)
        lip = H.Part('lips', 'lip', chain='head', skin=0.0, rough=0.5)
        lp = H.Path([(-0.021 * hd, 1.598, 0.083 * hd), (0.0, 1.596, 0.091 * hd), (0.021 * hd, 1.598, 0.083 * hd)],
                    pref=(0, 1, 0))
        H.loft(lip, lp, [(s, 1.0) for s in np.linspace(0, lp.length, 5)],
               lambda s: dict(wt=0.0040, wk=0.0040, pp=0.0050, pb=0.0030, cp=0.0), D['small'] - 2, power=2.0, cap_start='fan',
               cap_end='fan')
        parts.append(lip)
    if detail == 'high':
        eye = H.Part('eye', 'eye', chain='head', skin=0.0, rough=0.25)
        ep = H.Path([(0.034 * hd, 1.678, 0.088 * hd), (0.034 * hd, 1.678, 0.102 * hd)], pref=(0, 1, 0))
        H.loft(eye, ep, [(s, 1.0) for s in np.linspace(0, ep.length, 3)],
               lambda s: dict(wt=0.0088, wk=0.0088, pp=0.0058, pb=0.0058, cp=0.0), 12, power=2.0, cap_start='fan', cap_end='fan')
        parts.append(eye)
        iris = H.Part('iris', 'iris', chain='head', skin=0.0, rough=0.2)
        ip = H.Path([(0.034 * hd, 1.678, 0.1000 * hd), (0.034 * hd, 1.678, 0.1043 * hd)], pref=(0, 1, 0))
        H.loft(iris, ip, [(s, 1.0) for s in np.linspace(0, ip.length, 2)],
               lambda s: dict(wt=0.0046, wk=0.0046, pp=0.0046, pb=0.0046, cp=0.0), 12, power=2.0, cap_start='fan',
               cap_end='fan')
        parts.append(iris)

    # =============================== hair ==========================================================
    hair_rows = [  # y, half width, front, back
        (1.615, 0.060, 0.040, 0.094),
        (1.655, 0.085, 0.060, 0.106),
        (1.700, 0.087, 0.078, 0.115),
        (1.738, 0.084, 0.100, 0.118),
    ]
    if fem:
        hair_rows[0] = (1.585, 0.054, 0.030, 0.088)
        hair_rows[1] = (1.640, 0.084, 0.052, 0.106)
    hair_rows = [(y, w * hd, f * hd, b * hd) for y, w, f, b in hair_rows]
    hr = [(hv.s(y), w, w, f, b) for y, w, f, b in hair_rows]
    hair = H.Part('hair', 'hair', chain='head', skin=0.0, rough=0.62)
    H.loft(hair, hv.path, [(hv.s(y), 1.0) for y in np.linspace(hair_rows[0][0], 1.738, nsteps(5))] +
           dome_stations(hv, 1.738, 1.812, nsteps(6)), shape_of(hr), D['head'], power=2.3, cap_start='fan', cap_end='fan')
    parts.append(hair)
    if fem:
        tail = H.Path([(0, 1.715, -0.095), (0, 1.690, -0.130), (0, 1.600, -0.160), (0, 1.490, -0.150)], pref=(1, 0, 0))
        pt = H.Part('ponytail', 'hair', chain='head', skin=0.0, rough=0.62)
        TL = tail.length

        def tshape(s):
            u = s / TL
            r = 0.030 * (1 - 0.55 * u) + 0.006
            return dict(wt=r, wk=r, pp=r * 0.85, pb=r * 0.85, cp=0.0)

        H.loft(pt, tail, [(s, 1.0) for s in np.linspace(0, TL, nsteps(6))] + dome(TL, 0.012, 2), tshape, D['small'] + 2, power=2.0,
               cap_start='fan')
        parts.append(pt)
        band = H.Part('hairband', 'trim', chain='head', skin=0.0, rough=0.85)
        bv = H.Path([(0, 1.712, 0.0), (0, 1.727, 0.0)], pref=(0, 0, 1))
        bs = shape_of([(0.0, 0.0845 * hd, 0.0845 * hd, 0.101 * hd, 0.113 * hd),
                       (bv.length, 0.0835 * hd, 0.0835 * hd, 0.100 * hd, 0.114 * hd)])
        H.loft(band, bv, [(0.0, 1.0), (bv.length, 1.0)], bs, D['head'], power=2.3)
        parts.append(band)

    # =============================== arms (coarse LOD only) ==========================================
    if detail in LITE:
        S, E, W, T = pts['S'], pts['E'], pts['W'], pts['tip']
        top = S + H.unit(S - E) * 0.05
        ap = H.Path([top, S, E, W, T], pref=(-1, 0, 0))
        sS, sE, sW = (ap.param_of(q) for q in (S, E, W))
        sT = ap.length
        arm = H.Part('arm', 'skin', chain='arm', skin=1.0, rough=0.55)
        sleeve_end = sS + (sE - sS) * 0.42
        arm_rows = [(0.0, 0.050), (sS, 0.054), (sS + (sE - sS) * 0.5, 0.046), (sE, 0.042), (sE + (sW - sE) * 0.3, 0.049),
                    (sW - 0.03, 0.033), (sW, 0.030), (sW + 0.05, 0.040), (sT - 0.045, 0.042), (sT - 0.01, 0.024)]
        ash = shape_of([(s, r, r, r * 0.9, r * 0.9) for s, r in arm_rows])
        H.loft(arm, ap, [(s, 1.0) for s, _ in arm_rows[1:]] + [(sT - 0.004, 0.5), (sT, 0.0)], ash, D['limb'], power=2.2,
               cap_start='fan')
        parts.append(arm)
        slv = H.Part('sleeve', 'shirt', chain='arm', skin=0.0, rough=0.9)

        def slv_shape(s):
            b = ash(s)
            return {kk: v + 0.006 if kk in ('wt', 'wk', 'pp', 'pb') else v for kk, v in b.items()}

        H.loft(slv, ap, [(s, 1.0) for s in np.linspace(sS - 0.03, sleeve_end, 4)], slv_shape, D['limb'], power=2.2,
               cap_start='fan')
        parts.append(slv)

    # weights chains (left side; the right side mirrors)
    return parts, chains(sex), pts


def chains(sex):
    p = sk_points(sex)
    out = {}
    out['spine'] = H.Chain(['hips', 'spine', 'chest', 'neck', 'head'],
                           [(0, 0.91, 0), (0, 1.04, 0), (0, 1.22, 0), (0, 1.45, 0), (0, 1.55, 0), (0, 1.80, 0)],
                           [0.07, 0.08, 0.05, 0.03])
    out['leg'] = H.Chain(['thigh', 'shin', 'foot'], [p['hip'], p['knee'], p['ankle'], p['toe']], [0.05, 0.028])
    out['arm'] = H.Chain(['arm', 'forearm', 'hand'], [p['S'], p['E'], p['W'], p['tip']], [0.045, 0.03])
    return out
