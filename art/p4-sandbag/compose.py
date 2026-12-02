"""Compose the final atlas from the raw bake passes (pure numpy, also runs outside Blender).

  python3 art/p4-sandbag/compose.py          # re-tune the look without baking again

Passes in tex/_raw.npz: colour, ao (0.10 m), ao_short (0.025 m), normal (tangent), normal_object.
The game ignores normal maps, so the fabric relief is baked into the colour instead: the object
space normal is lit from above and in front, only what varies faster than about 2 cm is kept (the
folds, not the cylinder) and it multiplies the colour.
"""
import os
import struct
import sys
import zlib

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, 'tex')
RELIEF_K = float(os.environ.get('RELIEF_K', '2.2'))
AO_STRENGTH = float(os.environ.get('AO_STRENGTH', '0.62'))
AO_CREASE = float(os.environ.get('AO_CREASE', '0.8'))
BLUR_R = int(os.environ.get('BLUR_R', '9'))


def save_png(path, rgb8):
    h, w = rgb8.shape[:2]
    raw = b''.join(b'\x00' + rgb8[y].tobytes() for y in range(h))

    def chunk(tag, data):
        c = struct.pack('>I', len(data)) + tag + data
        return c + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(png)


def srgb_encode(lin):
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)


def box_blur(x, r):
    k = 2 * r + 1
    for axis in (0, 1):
        pad = [(0, 0), (0, 0)]
        pad[axis] = (r + 1, r)
        cs = np.cumsum(np.pad(x, pad), axis=axis)
        n = x.shape[axis]
        x = (np.take(cs, np.arange(k, k + n), axis=axis) - np.take(cs, np.arange(0, n), axis=axis)) / k
    return x


def masked_blur(x, v, r):
    num, den = x * v, v.copy()
    for _ in range(2):
        num, den = box_blur(num, r), box_blur(den, r)
    return num / np.maximum(den, 1e-4)


def compose(raw_path=os.path.join(TEX, '_raw.npz')):
    raw = np.load(raw_path)
    c, a, a_s, n, no = (raw[k] for k in ('colour', 'ao', 'ao_short', 'normal', 'normal_object'))
    valid = c[..., 0] >= 0
    print('COVERAGE %.1f%% of the atlas' % (100 * valid.mean()))
    c = np.where(valid[..., None], c, c[valid].mean(axis=0))
    a = np.where(valid[..., None], a, 1.0)
    a_s = np.where(valid[..., None], a_s, 1.0)
    n = np.where(valid[..., None], n, np.array([0.5, 0.5, 1.0]))
    vf = valid.astype(np.float32)
    nrm = no * 2 - 1
    ldir = np.array([0.25, -0.5, 0.8])
    ldir = ldir / np.linalg.norm(ldir)
    lit = (nrm * ldir).sum(axis=-1)
    relief = (lit - masked_blur(lit, vf, BLUR_R)) * vf
    shade = np.clip(1 + RELIEF_K * relief, 0.55, 1.45)[..., None]
    print('RELIEF std %.3f' % relief[valid].std())
    final_lin = c * shade * (1 - AO_STRENGTH + AO_STRENGTH * a) * (1 - AO_CREASE + AO_CREASE * a_s)
    flip = lambda x: x.astype(np.uint8)[::-1]   # blender rows run bottom to top
    save_png(os.path.join(TEX, 'sandbag_basecolor.png'), flip(srgb_encode(final_lin) * 255 + 0.5))
    save_png(os.path.join(TEX, 'sandbag_normal.png'), flip(np.clip(n, 0, 1) * 255 + 0.5))
    save_png(os.path.join(TEX, 'sandbag_ao.png'), flip(srgb_encode(a) * 255 + 0.5))
    save_png(os.path.join(TEX, 'sandbag_albedo_nao.png'), flip(srgb_encode(c) * 255 + 0.5))


if __name__ == '__main__':
    compose()
