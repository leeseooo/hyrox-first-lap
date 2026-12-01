"""Shrink COLOR_0 (float VEC4) to normalized UNSIGNED_BYTE VEC4 in an exported GLB, in place."""
import json
import struct

import numpy as np


def pack_colors(path, jpeg_q=None):
    d = open(path, 'rb').read()
    jl = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    off = 20 + jl
    bl = struct.unpack('<I', d[off:off + 4])[0]
    blob = bytearray(d[off + 8:off + 8 + bl])
    acc_ids = {pr['attributes']['COLOR_0'] for m in j['meshes'] for pr in m['primitives'] if 'COLOR_0' in pr['attributes'] and j['accessors'][pr['attributes']['COLOR_0']]['componentType'] == 5123}
    new_views = []  # (accessor, bytes)
    for ai in acc_ids:
        a = j['accessors'][ai]
        bv = j['bufferViews'][a['bufferView']]
        o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        n = a['count']
        assert a['componentType'] == 5123 and a.get('normalized'), a
        arr = np.frombuffer(blob, dtype='<u2', count=n * 4, offset=o).reshape(n, 4).astype(np.float32)
        q = np.clip(np.rint(arr / 257.0), 0, 255).astype(np.uint8)
        new_views.append((ai, q.tobytes()))
    # rebuild: keep every other view, replace the colour views by tight ones appended at the end
    old_views = j['bufferViews']
    out = bytearray()
    new_bv = []
    remap = {}
    colour_bv = {j['accessors'][ai]['bufferView'] for ai, _ in new_views}
    img_bv = {im['bufferView'] for im in j.get('images', []) if 'bufferView' in im}
    for i, bv in enumerate(old_views):
        if i in colour_bv:
            continue
        o = bv.get('byteOffset', 0)
        while len(out) % 4:
            out.append(0)
        nb = dict(bv)
        nb['byteOffset'] = len(out)
        raw = bytes(blob[o:o + bv['byteLength']])
        if jpeg_q and i in img_bv:
            import io
            from PIL import Image
            im = Image.open(io.BytesIO(raw)).convert('RGB')
            buf = io.BytesIO()
            im.save(buf, 'JPEG', quality=jpeg_q, optimize=True, subsampling=0 if jpeg_q >= 90 else 2)
            raw = buf.getvalue()
            nb['byteLength'] = len(raw)
        out += raw
        remap[i] = len(new_bv)
        new_bv.append(nb)
    for ai, raw in new_views:
        while len(out) % 4:
            out.append(0)
        bv = {'buffer': 0, 'byteOffset': len(out), 'byteLength': len(raw), 'target': 34962}
        out += raw
        a = j['accessors'][ai]
        a['bufferView'] = len(new_bv)
        a.pop('byteOffset', None)
        a['componentType'] = 5121
        a['normalized'] = True
        a.pop('min', None)
        a.pop('max', None)
        new_bv.append(bv)
    for a in j['accessors']:
        if 'bufferView' in a and a['bufferView'] in remap and not any(a is j['accessors'][ai] for ai, _ in new_views):
            a['bufferView'] = remap[a['bufferView']]
    for im in j.get('images', []):
        if 'bufferView' in im:
            im['bufferView'] = remap[im['bufferView']]
    j['bufferViews'] = new_bv
    while len(out) % 4:
        out.append(0)
    j['buffers'][0]['byteLength'] = len(out)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<I4s', len(js), b'JSON') + js)
        f.write(struct.pack('<I4s', len(out), b'BIN\0') + bytes(out))


if __name__ == '__main__':
    import sys
    import os
    pack_colors(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else None)
    print('PACKED', sys.argv[1], os.path.getsize(sys.argv[1]))
