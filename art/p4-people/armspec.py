"""The first-person arm and hand, as parametric lofts (left arm; the right arm is its mirror).

build(sex, detail) returns the parts (low game mesh or high source), the bone chains the weights
come from, and the skeleton in game coordinates. The bone names and the A-pose rest are what
src/race/rig.js expects: palms toward the thighs, thumbs forward, fingers loosely curled."""

import math
import os

import numpy as np

import humanlib as H

SEXES = {
    'male': dict(U=0.2503, L=0.2572, hs=1.0, wid=1.0, thick=1.0, S=(0.200, 1.400, 0.0), skin_k=1.0),
    'female': dict(U=0.2296, L=0.2351, hs=0.905, wid=0.865, thick=0.86, S=(0.178, 1.310, 0.0), skin_k=1.0),
}

DETAIL = {
    'low': dict(arm_sides=20, finger_sides=12, step=None),
    'high': dict(arm_sides=40, finger_sides=28, step=0.0028),
}

FOUR = ('wt', 'wk', 'pp', 'pb')
SLEEVE_END = 0.42  # fraction of the upper arm where the short sleeve ends


def d2r(deg):
    return math.radians(deg)


def frame_axes(d2, inward):
    a = H.unit(d2)
    p = H.unit(inward - a * np.dot(inward, a))
    c = np.cross(a, p)
    return a, p, c


def build(sex, detail):
    cfg = SEXES[sex]
    det = DETAIL[detail]
    hs, wid, thick = cfg['hs'], cfg['wid'], cfg['thick']
    S = np.array(cfg['S'])
    d1 = H.unit(np.array([math.sin(d2r(22)), -math.cos(d2r(22)), 0.04]))
    E = S + d1 * cfg['U']
    d2 = H.unit(np.array([0.30, -0.90, 0.31]))
    Wp = E + d2 * cfg['L']
    inward = np.array([-1.0, 0.0, 0.0])
    A, P, C = frame_axes(d2, inward)

    def local(a, c, p):
        return Wp + A * a + P * p + C * c

    # ---- the one path from above the shoulder to the knuckles ----
    palm_end = 0.100 * hs
    M = Wp + A * (0.098 * hs)
    top = S - d1 * 0.055
    arm_path = H.Path([top, S, E, Wp, Wp + A * palm_end], pref=P)
    sS, sE, sW = (arm_path.param_of(q) for q in (S, E, Wp))

    # ---- cross-section tables (fractions along a segment) ----
    def tab(rows, s0, s1):
        keys = ['wt', 'wk', 'pp', 'pb', 'tb', 'cp']
        out = {}
        for ki, key in enumerate(keys):
            pts = []
            for row in rows:
                f = row[0]
                v = row[1 + ki] if len(row) > 1 + ki else 0.0
                if key in ('wt', 'wk'):
                    v *= wid
                elif key in ('pp', 'pb'):
                    v *= thick
                pts.append((s0 + (s1 - s0) * f, v))
            out[key] = H.profile(pts)
        return out

    upper = tab(
        [
            (0.0, 0.052, 0.052, 0.052, 0.052),
            (0.18, 0.058, 0.051, 0.053, 0.050, 0, 0.0),
            (0.50, 0.055, 0.047, 0.049, 0.046),
            (0.80, 0.046, 0.044, 0.044, 0.042),
            (1.0, 0.0445, 0.0435, 0.0425, 0.0415),
        ],
        sS,
        sE,
    )
    fore = tab(
        [
            (0.0, 0.0445, 0.0435, 0.0425, 0.0415),
            (0.12, 0.0485, 0.0475, 0.0445, 0.0440),
            (0.30, 0.0505, 0.0485, 0.0460, 0.0455),
            (0.55, 0.0420, 0.0405, 0.0385, 0.0365),
            (0.80, 0.0325, 0.0312, 0.0268, 0.0248),
            (1.0, 0.0295, 0.0295, 0.0215, 0.0205),
        ],
        sE,
        sW,
    )
    palm = tab(
        [
            (0.0, 0.0295, 0.0295, 0.0212, 0.0205, 0.0),
            (0.30, 0.0385 * hs, 0.0345 * hs, 0.0208 * hs, 0.0168 * hs, 0.35),
            (0.62, 0.0425 * hs, 0.0388 * hs, 0.0190 * hs, 0.0147 * hs, 0.45),
            (0.90, 0.0440 * hs, 0.0402 * hs, 0.0160 * hs, 0.0137 * hs, 0.2),
            (1.0, 0.0425 * hs, 0.0390 * hs, 0.0138 * hs, 0.0128 * hs, 0.0),
        ],
        sW,
        sW + palm_end,
    )
    dims = {}

    def arm_shape(s):
        t = upper if s < sE else fore if s < sW else palm
        if s < sS:
            t = upper
            s = sS
        return {k: f(s) for k, f in t.items()}

    skin_shape = arm_shape

    def stations_arm(s0, s1, low_list):
        if det['step'] is None:
            return [s for s in low_list if s0 - 1e-9 <= s <= s1 + 1e-9]
        return H.ring_stations(s0, s1, det['step'])

    parts = []
    # ---- skin: upper arm below the sleeve, forearm, palm ----
    sH = sS + (sE - sS) * SLEEVE_END  # sleeve hem
    sk = H.Part('skin_arm', 'skin', chain='arm', skin=1.0, rough=0.55)
    u_low = [sS + (sE - sS) * f for f in (0.20, 0.40, 0.60, 0.80)]
    f_low = [sE + (sW - sE) * f for f in (0.0, 0.10, 0.28, 0.50, 0.74, 1.0)]
    a_low = [sW + palm_end * f for f in (0.30, 0.62, 0.80)] + [sW - 0.046, sW - 0.026, sW - 0.006]
    full = sW + palm_end * 0.80
    rr = palm_end * 0.20
    st = stations_arm(sS + (sE - sS) * 0.20, full, sorted(set(round(x, 6) for x in u_low + f_low + a_low)))
    dome = H.rounded_end(arm_path.length, rr, 3 if det['step'] is None else 8)
    H.loft(sk, arm_path, [(s, 1.0) for s in st] + dome, skin_shape, det['arm_sides'], power=2.1, cap_start='fan', cap_end='fan')
    parts.append(sk)

    # ---- fingers ----
    finger_defs = {
        # name: (c of the knuckle, a of the knuckle, lengths, curls, splay, radius)
        'index': (-0.0335, 0.096, (0.043, 0.025, 0.021), (10, 42, 66), -3.0, 0.0105),
        'middle': (-0.0115, 0.098, (0.050, 0.026, 0.022), (16, 50, 74), 0.0, 0.0108),
        'ring': (0.0105, 0.094, (0.043, 0.027, 0.021), (22, 56, 80), 3.5, 0.0100),
        'pinky': (0.0300, 0.086, (0.034, 0.020, 0.018), (28, 62, 86), 8.0, 0.0088),
    }
    joint_pts = {}
    for name, (cc, a0, lens, curls, splay, rad) in finger_defs.items():
        a0 *= hs
        lens = [x * hs for x in lens]
        rad *= hs ** 0.6
        pos = np.array([a0, cc, 0.0])
        pts = [pos.copy()]
        dirs = []
        for ln, cur in zip(lens, curls):
            th = d2r(cur)
            dvec = np.array([math.cos(th), math.sin(d2r(splay)) * 0.7, math.sin(th)])
            dirs.append(dvec)
            pos = pos + dvec / np.linalg.norm(dvec) * ln
            pts.append(pos.copy())
        # start inside the palm
        start = pts[0] - np.array([0.030 * hs, 0.0, 0.0])
        world = [local(q[0], q[1], q[2]) for q in [start] + pts]
        fpath = H.Path(world, pref=P)
        joint_pts[name] = [fpath.param_of(w) for w in world]
        j = joint_pts[name]

        def fshape(s, j=j, rad=rad):
            # radius by station: swollen at the knuckle, slim at the distal joint, pad at the tip
            r = H.profile([(j[0], rad * 0.98), (j[1], rad * 1.10), (j[2], rad * 0.97), (j[3], rad * 0.90), (j[4], rad * 0.84)])(s)
            r *= 0.5 + 0.5 * float(H.smoothstep((s - j[0]) / max(j[1] - j[0], 1e-6)))
            return {'wt': r, 'wk': r, 'pp': r * 0.93, 'pb': r * 0.90}

        total = fpath.length
        r_tip = rad * 0.84
        lows = [j[0], (j[0] + j[1]) / 2, j[1], (j[1] + j[2]) / 2, j[2], j[3], total - r_tip]
        if det['step'] is None:
            st = [(s, 1.0) for s in lows] + H.rounded_end(total, r_tip, 2)
        else:
            base = H.ring_stations(j[0], total - r_tip, det['step'])
            st = [(s, 1.0) for s in base] + H.rounded_end(total, r_tip, 6)
        fp = H.Part(f'skin_{name}', 'skin', chain=f'finger_{name}', skin=1.0, rough=0.55)
        H.loft(fp, fpath, st, fshape, det['finger_sides'], power=2.2, cap_start='fan')
        parts.append(fp)
        if detail == 'high':
            # fingernail: a thin curved plate on the back of the distal bone
            parts.append(nail(fpath, j, rad, name, det))

    # ---- thumb ----
    tp = [
        local(0.004 * hs, -0.010 * hs, 0.004),
        local(0.030 * hs, -0.030 * hs, 0.010),
        local(0.056 * hs, -0.046 * hs, 0.021),
        local(0.078 * hs, -0.056 * hs, 0.027),
        local(0.0975 * hs, -0.063 * hs, 0.029),
    ]
    tpath = H.Path(tp, pref=P)
    tj = [tpath.param_of(q) for q in tp]
    trad = 0.0118 * hs ** 0.6

    def tshape(s):
        r = H.profile([(tj[0], trad * 0.80), (tj[1], trad * 1.25), (tj[2], trad * 1.04), (tj[3], trad * 0.93), (tj[4], trad * 0.84)])(s)
        return {'wt': r * 0.98, 'wk': r * 0.98, 'pp': r * 0.95, 'pb': r * 0.90}

    ttot = tpath.length
    tr_tip = trad * 0.84
    if det['step'] is None:
        tst = [(s, 1.0) for s in (tj[0], tj[1], (tj[1] + tj[2]) / 2, tj[2], (tj[2] + tj[3]) / 2, tj[3], ttot - tr_tip)] + H.rounded_end(ttot, tr_tip, 2)
    else:
        tst = [(s, 1.0) for s in H.ring_stations(tj[0], ttot - tr_tip, det['step'])] + H.rounded_end(ttot, tr_tip, 6)
    th = H.Part('skin_thumb', 'skin', chain='thumb', skin=1.0, rough=0.55)
    H.loft(th, tpath, tst, tshape, det['finger_sides'], power=2.2, cap_start='fan')
    parts.append(th)
    if detail == 'high':
        parts.append(nail(tpath, [tj[0], tj[1], tj[2], tj[3], tj[4]], trad, 'thumb', det))

    # ---- sleeve (short, charcoal, yellow trim at the hem), wristband ----
    def sleeve_shape(s):
        sh = arm_shape(max(s, sS))
        flare = 0.012 + 0.010 * H.smoothstep((s - (sH - 0.05)) / 0.05)
        out = {k: v for k, v in sh.items()}
        out['wt'] += flare
        out['wk'] += flare
        out['pp'] += flare
        out['pb'] += flare
        return out

    sl = H.Part('sleeve', 'sleeve', chain='arm', skin=0.0, rough=0.88)
    dome_r = 0.056
    steps = 3 if det['step'] is None else 8
    dome = [(dome_r * (1 - math.cos(math.pi / 2 * i / steps)) * 1.0, math.sin(math.pi / 2 * i / steps)) for i in range(steps)]
    body = (
        [sS - 0.004, sS + (sH - sS) * 0.35, sH - 0.012, sH]
        if det['step'] is None
        else H.ring_stations(sS - 0.004, sH, 0.006)
    )
    sl_st = [(s, k) for s, k in dome if s < sS - 0.004] + [(s, 1.0) for s in body]
    H.loft(sl, arm_path, sl_st, sleeve_shape, det['arm_sides'], power=2.3)
    parts.append(sl)
    # the folded hem: a short ring turning back up inside the sleeve (the visible fabric thickness)
    lip = H.Part('sleeve_lip', 'sleeve', chain='arm', skin=0.0, rough=0.88)

    def lip_shape(s):
        sh = sleeve_shape(sH)
        d = 0.004
        return {k: v - d for k, v in sh.items()}

    H.loft(lip, arm_path, [(sH - 0.014, 1.0), (sH, 1.0)], lip_shape, det['arm_sides'], power=2.3)
    parts.append(lip)
    trim = H.Part('sleeve_trim', 'trim', chain='arm', skin=0.0, rough=0.85)

    def trim_shape(s):
        sh = sleeve_shape(s)
        return {k: (v + 0.0016 if k in FOUR else v) for k, v in sh.items()}

    H.loft(trim, arm_path, [(sH - 0.011, 1.0), (sH, 1.0)], trim_shape, det['arm_sides'], power=2.3)
    parts.append(trim)

    band = H.Part('wristband', 'band', chain='arm', skin=0.0, rough=0.93)
    b0, b1 = sW - 0.046, sW - 0.006

    def band_shape(s):
        sh = arm_shape(s)
        edge = min(s - b0, b1 - s)
        bump = 0.0058 - 0.0024 * (1 - H.smoothstep(edge / 0.004))
        return {k: (v + bump if k in FOUR else v) for k, v in sh.items()}

    bst = [b0, b0 + 0.004, (b0 + b1) / 2, b1 - 0.004, b1] if det['step'] is None else H.ring_stations(b0, b1, 0.0035)
    H.loft(band, arm_path, [(s, 1.0) for s in bst], band_shape, det['arm_sides'], power=2.3, cap_start=None)
    parts.append(band)

    # ---- bones (game coordinates, left arm) ----
    mid = joint_pts['middle']
    fmid = local(*(np.array([0.098 * hs, -0.0115, 0.0])))
    fing_world = {}
    # reuse the middle finger path to place the finger bones
    mdef = finger_defs['middle']
    a0 = mdef[1] * hs
    pos = np.array([a0, mdef[0], 0.0])
    heads = [pos.copy()]
    for ln, cur in zip([x * hs for x in mdef[2]], mdef[3]):
        th_ = d2r(cur)
        dv = np.array([math.cos(th_), 0.0, math.sin(th_)])
        pos = pos + dv * ln
        heads.append(pos.copy())
    hw = [local(*q) for q in heads]
    thumb_cmc, thumb_ip, thumb_tip = tp[0] + (tp[1] - tp[0]) * float(os.environ.get('TCMC', '1.8')), tp[3], tp[4]
    bones = {
        'Arm': (S, E),
        'ForeArm': (E, Wp),
        'Hand': (Wp, hw[0]),
        'Fingers': (hw[0], hw[1]),
        'FingerMid': (hw[1], hw[2]),
        'FingerTips': (hw[2], hw[3]),
        'Thumb': (thumb_cmc, thumb_ip),
        'ThumbTip': (thumb_ip, thumb_tip),
    }
    parents = {
        'Arm': None,
        'ForeArm': 'Arm',
        'Hand': 'ForeArm',
        'Fingers': 'Hand',
        'FingerMid': 'Fingers',
        'FingerTips': 'FingerMid',
        'Thumb': 'Hand',
        'ThumbTip': 'Thumb',
    }
    chains = {
        'arm': H.Chain(['Arm', 'ForeArm', 'Hand', 'Fingers'], [S, E, Wp, hw[0], hw[1]], [0.045, 0.028, 0.009]),
        'thumb': H.Chain(['Hand', 'Thumb', 'ThumbTip'], [Wp, thumb_cmc, thumb_ip, thumb_tip], [0.016, 0.010]),
    }
    for name in finger_defs:
        # each finger blends at its own joints, but drives the shared finger bones
        cc = finger_defs[name][0]
        jt = []
        a0 = finger_defs[name][1] * hs
        pos = np.array([a0, cc, 0.0])
        jt.append(pos.copy())
        for ln, cur in zip([x * hs for x in finger_defs[name][2]], finger_defs[name][3]):
            th_ = d2r(cur)
            pos = pos + np.array([math.cos(th_), 0.0, math.sin(th_)]) * ln
            jt.append(pos.copy())
        jw = [local(*q) for q in jt]
        chains[f'finger_{name}'] = H.Chain(['Hand', 'Fingers', 'FingerMid', 'FingerTips'], [Wp, jw[0], jw[1], jw[2], jw[3]], [0.009, 0.007, 0.007])
    info = dict(S=S, E=E, W=Wp, d1=d1, d2=d2, A=A, P=P, C=C, arm_path=arm_path, sH=sH, sW=sW, sE=sE, sS=sS, hs=hs)
    return parts, chains, bones, parents, info


def nail(fpath, j, rad, name, det):
    """A thin curved plate on the back of the distal segment (high poly only, baked into the atlas)."""
    part = H.Part(f'nail_{name}', 'nail', chain=None, skin=0.5, rough=0.35)
    s0, s1 = j[3] + 0.003, j[-1] - rad * 1.15
    stations = [(s, 1.0) for s in H.ring_stations(s0, s1, 0.0022)]

    def sh(s):
        r = rad * 0.84
        return {'wt': r * 0.62, 'wk': r * 0.62, 'pp': 0.0001, 'pb': r * 0.90 + 0.0006}

    # only the back half of the ring (v < 0): build full ring but keep the plate faces by skipping
    # the palm side: use a flattened ellipse centred on the back surface
    def plate(s):
        r = rad * 0.84
        return {'wt': r * 0.60, 'wk': r * 0.60, 'pp': 0.0009, 'pb': 0.0009, 'cp': -(r * 0.90 + 0.0006)}

    H.loft(part, fpath, stations, plate, 12, power=2.0, cap_start='fan', cap_end='fan')
    return part
