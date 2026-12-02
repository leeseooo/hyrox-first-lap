"""Stage 0: tileable floor, wall and graphic textures for the P4 hall (numpy + PIL, no GPU).

  python3 art/p4-hall/texgen.py [only ...]     (writes art/p4-hall/tex/*.png, then public/textures)

Every tiling map is periodic by construction (FFT noise, wrapped strokes), so there is no seam to
hide. Albedo maps carry the final colour: the renderer sets the material colour to white and keeps
roughness and metalness from art/materials/materials.json. Normal maps are OpenGL style (green up).
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, 'tex')
PUB = os.path.join(HERE, '..', '..', 'public', 'textures')
LIB = json.load(open(os.path.join(HERE, '..', 'materials', 'materials.json')))['materials']
FONT_BLACK = '/System/Library/Fonts/Supplemental/Arial Black.ttf'
FONT_DIN = '/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf'
FONT_BOLD = '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
os.makedirs(TEX, exist_ok=True)
os.makedirs(PUB, exist_ok=True)


def rng(seed):
    return np.random.default_rng(seed)


def hexrgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def s2l(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def l2s(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def pnoise(h, w, beta, seed):
    """Periodic noise with a 1/f^beta spectrum, zero mean and unit deviation."""
    r = rng(seed)
    f = np.fft.fft2(r.standard_normal((h, w)))
    fy = np.fft.fftfreq(h)[:, None] * h
    fx = np.fft.fftfreq(w)[None, :] * w
    k = np.sqrt(fx * fx + fy * fy)
    k[0, 0] = 1
    f *= 1 / k ** (beta / 2)
    f[0, 0] = 0
    out = np.real(np.fft.ifft2(f))
    return ((out - out.mean()) / (out.std() + 1e-9)).astype(np.float32)


def blur(a, sigma):
    """Periodic gaussian blur through the spectrum."""
    h, w = a.shape
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    g = np.exp(-2 * (np.pi * sigma) ** 2 * (fx * fx + fy * fy))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * g)).astype(np.float32)


def normal_from_height(hf, strength):
    """OpenGL tangent normals from a periodic height field (image row 0 is up)."""
    dx = (np.roll(hf, -1, 1) - np.roll(hf, 1, 1)) * 0.5
    dy = (np.roll(hf, 1, 0) - np.roll(hf, -1, 0)) * 0.5  # toward image top
    n = np.stack([-dx * strength, -dy * strength, np.ones_like(hf)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def save(name, arr, rgba=False):
    a = (np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(a, 'RGBA' if rgba else 'RGB').save(os.path.join(TEX, name))


def match_mean(lin, target_hex):
    """Scale a linear albedo so its mean luminance equals the library colour's."""
    t = s2l(hexrgb(target_hex))
    want = float(t @ [0.2126, 0.7152, 0.0722])
    have = float(lin.mean(axis=(0, 1)) @ [0.2126, 0.7152, 0.0722])
    return lin * (want / have)


# ---- concrete floor (6 m x 6 m, one saw-cut joint per edge) ---------------------------------------
def concrete(N=1024):
    mott = pnoise(N, N, 2.6, 1)
    mid = pnoise(N, N, 1.6, 2)
    fine = pnoise(N, N, 0.2, 3)
    grit = pnoise(N, N, 0.0, 4)
    # polished, trowelled patches are a little lighter and smoother
    patch = np.clip(blur(pnoise(N, N, 3.2, 5), 3) * 1.4, -1, 1) * 0.5 + 0.5
    r = rng(6)
    stains = np.zeros((N, N), np.float32)
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    for _ in range(9):  # tyre and oil marks, drawn with wrap so the tile still repeats
        cx, cy = r.uniform(0, N, 2)
        a, b = r.uniform(30, 120), r.uniform(10, 40)
        th = r.uniform(0, np.pi)
        dx = (xx - cx + N / 2) % N - N / 2
        dy = (yy - cy + N / 2) % N - N / 2
        u = dx * np.cos(th) + dy * np.sin(th)
        v = -dx * np.sin(th) + dy * np.cos(th)
        stains += np.exp(-((u / a) ** 2 + (v / b) ** 2) * 1.6) * r.uniform(0.3, 0.8)
    # hairline cracks as wrapped random walks
    crack = np.zeros((N, N), np.float32)
    for _ in range(3):
        x, y = r.uniform(0, N, 2)
        ang = r.uniform(0, 2 * np.pi)
        for _ in range(int(r.uniform(260, 520))):
            ang += r.normal(0, 0.12)
            x += np.cos(ang) * 2.2
            y += np.sin(ang) * 2.2
            crack[int(y) % N, int(x) % N] = 1
    crack = np.clip(blur(crack, 0.7) * 5, 0, 1)
    joint = np.zeros((N, N), np.float32)
    for k in range(-3, 4):  # a 7 px groove centred on the tile border
        wgt = np.exp(-(k / 1.6) ** 2)
        joint[:, k % N] = np.maximum(joint[:, k % N], wgt)
        joint[k % N, :] = np.maximum(joint[k % N, :], wgt)
    lum = 1 + 0.16 * mott + 0.07 * mid + 0.05 * fine + 0.075 * grit + 0.12 * (patch - 0.5)
    lum *= 1 - 0.28 * np.clip(stains, 0, 1)
    lum *= 1 - 0.16 * crack
    lum *= 1 - 0.55 * joint
    base = s2l(hexrgb('#242527'))
    tint = 1 + 0.05 * np.stack([mid, 0 * mid, -mid], -1)  # a hint of warm and cool drift
    lin = base[None, None, :] * lum[..., None] * tint
    lin = match_mean(np.clip(lin, 0, 1), '#242527')
    # lift the contrast of the darkest areas a touch so the floor stays readable under ACES
    hf = 0.5 * fine + 0.35 * grit + 0.25 * mid - 2.2 * joint - 1.2 * crack
    save('floor_concrete.png', l2s(lin))
    save('floor_concrete_n.png', normal_from_height(hf, 0.55))


# ---- black turf (2 m x 2 m, pile rows along the lane) ---------------------------------------------
def turf(N=1024):
    r = rng(11)
    H = np.zeros((N, N), np.float32)
    shade = np.zeros((N, N), np.float32)
    cnt = np.zeros((N, N), np.float32)
    nb = 150000
    # tufts sit in rows along the lane (image y); each row is 8 px = 16 mm wide
    rows = r.integers(0, N // 8, nb)
    x0 = (rows * 8 + r.normal(4, 1.6, nb)) % N
    y0 = r.uniform(0, N, nb)
    lean = r.normal(0, 0.55, nb)  # the pile leans along the lane
    ang = np.pi / 2 + lean + r.choice([0, np.pi], nb, p=[0.82, 0.18])
    length = r.uniform(6, 15, nb)
    tone = r.uniform(0.55, 1.0, nb)
    for s in range(9):
        q = s / 8
        x = (x0 + np.cos(ang) * length * q) % N
        y = (y0 + np.sin(ang) * length * q) % N
        np.add.at(H, (y.astype(int), x.astype(int)), 0.12 + 0.88 * q)
        np.add.at(shade, (y.astype(int), x.astype(int)), tone * (0.25 + 0.75 * q))
        np.add.at(cnt, (y.astype(int), x.astype(int)), 1)
    H = blur(H, 0.55)
    H /= H.max()
    shade = blur(shade, 0.55) / np.maximum(blur(cnt, 0.55), 1e-3)
    shade = np.clip(shade / np.percentile(shade, 99), 0, 1.2)
    row_mod = 0.82 + 0.18 * np.cos(np.arange(N)[None, :] * 2 * np.pi / 8 + 0.5)  # stitch rows
    mott = pnoise(N, N, 2.4, 12)
    crumb = (rng(13).random((N, N)) > 0.992).astype(np.float32)
    crumb = blur(crumb, 0.6) * 6
    depth = np.clip(H / np.percentile(H, 98), 0, 1) ** 0.85
    lum = (0.30 + 0.95 * depth) * (0.65 + 0.5 * shade) * row_mod * (1 + 0.1 * mott)
    lum *= 1 - 0.35 * np.clip(crumb, 0, 1)
    base = s2l(hexrgb('#16181a'))
    tint = np.array([1.0, 1.04, 1.1], np.float32)  # faint cool cast of black polyethylene
    lin = base[None, None, :] * lum[..., None] * tint
    lin = match_mean(np.clip(lin, 0, 1), '#17181a')
    save('turf.png', l2s(lin))
    save('turf_n.png', normal_from_height(blur(H, 0.4) * 5, 1.1))


# ---- wall panels (4 m wide, full 7.4 m height: x 3.9 mm/px, y 7.2 mm/px) ------------------------------
def wall(N=1024, tall=7.4, wide=4.0):
    pxm_x, pxm_y = N / wide, N / tall
    mott = pnoise(N, N, 2.2, 21)
    streak = blur(pnoise(N, N, 1.2, 22), 1.0)
    fine = pnoise(N, N, 0.2, 23)
    v = np.linspace(0, 1, N)[:, None] * tall  # metres from the top; floor at the bottom row
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    height = np.zeros((N, N), np.float32)
    groove = np.zeros((N, N), np.float32)
    # vertical seams every 1 m, plus rails near the top and at 2.4 m
    for k in range(4):
        cx = int(k * N / 4)
        for d in range(-2, 3):
            groove[:, (cx + d) % N] = np.maximum(groove[:, (cx + d) % N], np.exp(-(d / 1.1) ** 2))
    for hm in (0.55, 2.45, 6.9):
        row = int(hm * pxm_y)
        for d in range(-2, 3):
            groove[(row + d) % N, :] = np.maximum(groove[(row + d) % N, :], np.exp(-(d / 1.1) ** 2) * 0.8)
    bolts = np.zeros((N, N), np.float32)
    for k in range(4):
        for hm in (0.9, 2.1, 3.2, 4.6, 5.8):
            cx, cy = int(k * N / 4 + 0.07 * pxm_x), int(hm * pxm_y)
            for dx in (0, int(0.86 * pxm_x)):
                d2 = (xx - (cx + dx)) ** 2 + (yy - cy) ** 2
                bolts = np.maximum(bolts, np.exp(-d2 / (2 * 1.7 ** 2)))
    dirt = np.clip((v - 4.5) / 2.9, 0, 1) ** 1.6  # darker and dirtier toward the floor
    scuff = np.clip(blur(pnoise(N, N, 2.0, 24), 1.5) * 1.2 - 0.4, 0, 1) * dirt
    lum = 1 + 0.11 * mott + 0.09 * streak + 0.04 * fine
    lum *= 1 - 0.4 * dirt * 0.5
    lum *= 1 - 0.55 * groove + 0.35 * bolts + 0.25 * scuff
    base = s2l(hexrgb('#17181a'))
    lin = base[None, None, :] * lum[..., None]
    lin = match_mean(np.clip(lin, 0, 1), '#1b1c1e')
    hf = 0.6 * fine + 0.3 * streak - 3.5 * groove + 2.0 * bolts
    save('wall_panel.png', l2s(lin))
    save('wall_panel_n.png', normal_from_height(hf, 0.5))


# ---- advertising band (8 m x 1 m, generic words only) -------------------------------------------------
def band(w=1024, h=128):
    img = Image.new('RGB', (w, h), (18, 18, 19))
    d = ImageDraw.Draw(img)
    words = ['RUN', 'PUSH', 'PULL', 'CARRY']
    cell = w // len(words)
    font = ImageFont.truetype(FONT_DIN, 78)
    for i, word in enumerate(words):
        x0 = i * cell
        d.rectangle([x0, 0, x0 + cell - 1, h - 1], fill=(20 + 3 * (i % 2),) * 3)
        tw = d.textlength(word, font=font)
        d.text((x0 + (cell - tw) / 2, 22), word, font=font, fill=(206, 207, 204) if i % 2 == 0 else (150, 152, 152))
        d.rectangle([x0, 0, x0 + 1, h - 1], fill=(8, 8, 8))
    d.rectangle([0, 0, w - 1, 5], fill=(236, 210, 0))  # brand yellow top edge
    d.rectangle([0, 6, w - 1, 7], fill=(10, 10, 10))
    a = np.asarray(img).astype(np.float32) / 255
    n = pnoise(h, w, 1.0, 31)[..., None]
    a = np.clip(a * (1 + 0.08 * n), 0, 1)
    save('wall_band.png', a)


# ---- back wall LED strip (21.3 m x 2.67 m, 16.6 cm pitch dot matrix; 1024 x 128 so it stays a power of two) --------------------------------------
def led(cols=128, rows=16, px=8):
    mat = Image.new('L', (cols, rows), 0)
    d = ImageDraw.Draw(mat)
    font = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Narrow Bold.ttf', 11)
    phrase = 'RUN  PUSH  PULL  CARRY'
    tw = int(d.textlength(phrase, font=font))
    d.text(((cols - tw) // 2, 1), phrase, font=font, fill=255)
    m = (np.asarray(mat) > 110).astype(np.float32)
    H, W = rows * px, cols * px
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    cx = (xx % px) - (px - 1) / 2
    cy = (yy % px) - (px - 1) / 2
    dot = np.clip(1.15 - np.sqrt(cx * cx + cy * cy) / 3.4, 0, 1)
    up = np.kron(m, np.ones((px, px), np.float32))
    off = 0.06 * dot  # unlit diodes
    lit = up * dot
    col_w = np.array([1.0, 1.0, 1.0], np.float32)
    col_y = np.array([1.0, 0.93, 0.0], np.float32)
    # every second word group is yellow, the rest warm white
    group = (xx >= W / 2).astype(int)
    rgb = lit[..., None] * np.where(group[..., None] == 1, col_y, col_w * np.array([1, 0.97, 0.9]))
    rgb = rgb + off[..., None] * 0.6
    save('led_strip.png', np.clip(rgb, 0, 1))


# ---- lane graphics atlas (RGBA) and signs sheet ----------------------------------------------------------------
def worn(h, w, seed, wear=0.35):
    """Alpha mask of a painted shape's chips and wear."""
    n = pnoise(h, w, 1.4, seed)
    f = pnoise(h, w, 0.1, seed + 1)
    return np.clip(1.0 - wear * np.clip(n * 0.7 + f * 0.5 - 0.6, 0, 1) * 2, 0.45, 1.0)


YELLOW = np.array([255, 221, 0], np.float32) / 255  # the lane material trims it in game, see hall.js
LANE_CELLS = {
    # name: (x, y, w, h) in atlas pixels
    'bar': (0, 0, 1024, 96),
    'line': (0, 96, 1024, 32),
    'chevron': (0, 128, 384, 384),
    'corner': (384, 128, 160, 160),
    'tick': (544, 128, 480, 32),
    'dash': (544, 160, 480, 32),
    'num0': (0, 512, 256, 128),  # 8 numerals in two rows of four, starting here
}


def lane_atlas(S=1024):
    atlas = np.zeros((S, S, 4), np.float32)

    def put(name, rgb, alpha):
        x, y, w, h = LANE_CELLS[name]
        atlas[y:y + h, x:x + w, :3] = rgb
        atlas[y:y + h, x:x + w, 3] = alpha

    x, y, w, h = LANE_CELLS['bar']
    a = worn(h, w, 41)
    edge = np.ones((h, w), np.float32)
    edge[:2, :] = 0
    edge[-2:, :] = 0
    edge[:, :2] = 0
    edge[:, -2:] = 0
    put('bar', YELLOW, a * edge)
    x, y, w, h = LANE_CELLS['line']
    put('line', np.array([0.86, 0.86, 0.84]), worn(h, w, 43, 0.5) * np.where(np.arange(h)[:, None] % h < 1, 0, 1))
    # chevrons pointing up the image (toward -z in the world, the running direction)
    x, y, w, h = LANE_CELLS['chevron']
    img = Image.new('L', (w * 2, h * 2), 0)
    d = ImageDraw.Draw(img)
    for k in range(3):
        oy = k * 250
        pts = [(w, 80 + oy), (w * 2 - 80, 400 + oy), (w * 2 - 200, 400 + oy), (w, 190 + oy), (200, 400 + oy), (80, 400 + oy)]
        d.polygon(pts, fill=255)
    m = np.asarray(img.resize((w, h), Image.LANCZOS)).astype(np.float32) / 255
    put('chevron', YELLOW, m * worn(h, w, 45))
    x, y, w, h = LANE_CELLS['corner']
    img = Image.new('L', (w * 2, h * 2), 0)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, w * 2 - 1, 36], fill=255)
    d.rectangle([0, 0, 36, h * 2 - 1], fill=255)
    m = np.asarray(img.resize((w, h), Image.LANCZOS)).astype(np.float32) / 255
    put('corner', YELLOW, m * worn(h, w, 47))
    for name, seed in (('tick', 49), ('dash', 51)):
        x, y, w, h = LANE_CELLS[name]
        m = np.ones((h, w), np.float32)
        if name == 'dash':
            m = ((np.arange(w)[None, :] % 96) < 56).astype(np.float32) * np.ones((h, 1))
        put(name, YELLOW, m * worn(h, w, seed))
    # painted station numerals
    font = ImageFont.truetype(FONT_BLACK, 112)
    for j in range(8):
        cx, cy = LANE_CELLS['num0'][0] + (j % 4) * 256, LANE_CELLS['num0'][1] + (j // 4) * 128
        img = Image.new('L', (256 * 2, 128 * 2), 0)
        d = ImageDraw.Draw(img)
        t = f'{j + 1:02d}'
        tw = d.textlength(t, font=font)
        d.text(((512 - tw) / 2, 28), t, font=font, fill=255)
        m = np.asarray(img.resize((256, 128), Image.LANCZOS)).astype(np.float32) / 255
        atlas[cy:cy + 128, cx:cx + 256, :3] = YELLOW
        atlas[cy:cy + 128, cx:cx + 256, 3] = m * worn(128, 256, 60 + j, 0.4)
    # a faint tint outside the alpha keeps mip levels from bleeding black into the paint
    atlas[..., :3] = np.where(atlas[..., 3:4] > 0, atlas[..., :3], YELLOW)
    save('hall_lane.png', atlas, rgba=True)


SIGN_NAMES = [
    ('01', 'SKI', '1000 M'),
    ('02', 'SLED PUSH', '50 M'),
    ('03', 'SLED PULL', '50 M'),
    ('04', 'BURPEE BROAD JUMPS', '80 M'),
    ('05', 'ROWING', '1000 M'),
    ('06', 'FARMERS CARRY', '200 M'),
    ('07', 'SANDBAG LUNGES', '100 M'),
    ('08', 'WALL BALLS', '100 REPS'),
]


def signs(S=1024):
    img = Image.new('RGB', (S, S), (12, 12, 12))
    d = ImageDraw.Draw(img)
    big = ImageFont.truetype(FONT_BLACK, 74)
    cond = ImageFont.truetype(FONT_DIN, 66)
    small = ImageFont.truetype(FONT_DIN, 44)
    Y, K, W = (255, 221, 0), (12, 12, 12), (236, 236, 232)
    for j, (num, name, dist) in enumerate(SIGN_NAMES):
        x0, y0 = (j % 2) * 512, (j // 2) * 128
        d.rectangle([x0, y0, x0 + 511, y0 + 127], fill=K)
        d.rectangle([x0 + 6, y0 + 6, x0 + 133, y0 + 121], fill=Y)
        tw = d.textlength(num, font=big)
        d.text((x0 + 6 + (128 - tw) / 2, y0 + 10), num, font=big, fill=K)
        f = cond
        while d.textlength(name, font=f) > 360 and f.size > 30:
            f = ImageFont.truetype(FONT_DIN, f.size - 3)
        d.text((x0 + 150, y0 + 14), name, font=f, fill=W)
        d.text((x0 + 150, y0 + 80), dist, font=small, fill=Y)
        d.rectangle([x0, y0, x0 + 511, y0 + 127], outline=(40, 40, 40), width=2)
    # row 4: finish and transition boards
    for k, (text, bg, fg) in enumerate([('FINISH', Y, K), ('TRANSITION', K, Y)]):
        x0, y0 = k * 512, 512
        d.rectangle([x0, y0, x0 + 511, y0 + 127], fill=bg)
        f = ImageFont.truetype(FONT_BLACK, 84)
        while d.textlength(text, font=f) > 470:
            f = ImageFont.truetype(FONT_BLACK, f.size - 4)
        tw = d.textlength(text, font=f)
        d.text((x0 + (512 - tw) / 2, y0 + (128 - f.size) / 2 - 6), text, font=f, fill=fg)
    # row 5: number plates, 128 px squares
    for j in range(8):
        x0, y0 = j * 128, 640
        d.rectangle([x0, y0, x0 + 127, y0 + 127], fill=Y)
        f = ImageFont.truetype(FONT_BLACK, 70)
        t = f'{j + 1:02d}'
        tw = d.textlength(t, font=f)
        d.text((x0 + (128 - tw) / 2, y0 + 20), t, font=f, fill=K)
    # rows 6 and 7: banner cloth, 1024 x 128
    for k, (text, bg, fg) in enumerate([('ALL EIGHT. ALL YOU.', K, Y), ('RUN. WORK. REPEAT.', Y, K)]):
        y0 = 768 + k * 128
        d.rectangle([0, y0, 1023, y0 + 127], fill=bg)
        f = ImageFont.truetype(FONT_BLACK, 78)
        tw = d.textlength(text, font=f)
        d.text(((1024 - tw) / 2, y0 + 16), text, font=f, fill=fg)
        d.rectangle([0, y0, 1023, y0 + 5], fill=fg)
        d.rectangle([0, y0 + 122, 1023, y0 + 127], fill=fg)
    a = np.asarray(img).astype(np.float32) / 255
    save('hall_signs.png', a)


def publish():
    """Compress the raw maps into public/textures (JPEG for opaque maps, PNG for the alpha atlas)."""
    jobs = [
        ('floor_concrete.png', 'floor_concrete.jpg', 1024, 86),
        ('turf.png', 'turf.jpg', 1024, 86),
        ('wall_panel.png', 'wall_panel.jpg', 1024, 86),
        ('floor_concrete_n.png', 'floor_concrete_n.jpg', 512, 88),
        ('turf_n.png', 'turf_n.jpg', 512, 88),
        ('wall_panel_n.png', 'wall_panel_n.jpg', 512, 88),
        ('hall_signs.png', 'hall_signs.jpg', 1024, 88),
        ('wall_band.png', 'wall_band.jpg', 1024, 88),
        ('led_strip.png', 'led_strip.png', 1024, None),
        ('hall_lane.png', 'hall_lane.png', 1024, None),
    ]
    for src, dst, size, q in jobs:
        im = Image.open(os.path.join(TEX, src))
        if im.size[0] > size:
            im = im.resize((size, int(im.size[1] * size / im.size[0])), Image.LANCZOS)
        out = os.path.join(PUB, dst)
        if q:
            im.convert('RGB').save(out, quality=q, optimize=True, subsampling=0 if dst.endswith('_n.jpg') else 2)
        else:
            im.save(out, optimize=True)
        print('published', dst, im.size, os.path.getsize(out) // 1024, 'KB')


JOBS = dict(concrete=concrete, turf=turf, wall=wall, band=band, led=led, lane=lane_atlas, signs=signs, publish=publish)

if __name__ == '__main__':
    only = sys.argv[1:] or list(JOBS)
    for k in only:
        JOBS[k]()
        print('made', k)
