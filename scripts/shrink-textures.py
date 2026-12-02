#!/usr/bin/env python3
"""Re-encodes the embedded and loose textures of the first-play assets as WebP (P5, step 1).

Why: the first play download budget is 4 MB (docs/art-bible.md, section 7). WebP is about 40 to 50
percent smaller than the baked JPEG and PNG at a visually equal quality (PSNR 36 to 43 dB against
the old decode). WebP needs no decoder: both createImageBitmap (GLB images) and <img> (hall
textures) read it natively, so the CSP `script-src 'self'` is untouched.

What it touches (nothing else):
  public/models/props/*.glb, public/models/arms-*.glb, public/models/hall/hall_kit.glb
      every embedded JPEG/PNG image is replaced in place by a WebP; accessors, nodes and materials
      are left alone. The texture keeps `source`, only the image bytes and mimeType change. The v1
      renderer decodes the same bytes through createImageBitmap(Blob type=mimeType), so it still works.
  public/textures/*.jpg|png   (not led_strip.png, which is 3 KB)
      written as .webp next to the old file; the old file is removed.

Run it from the repo root: `python3 scripts/shrink-textures.py [--quality 85] [--dry]`. It is
idempotent: images that are already WebP are skipped. Needs Pillow with WebP support.
"""
import argparse
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
GLBS = [
    *sorted((PUBLIC / "models" / "props").glob("*.glb")),
    PUBLIC / "models" / "arms-male.glb",
    PUBLIC / "models" / "arms-female.glb",
    PUBLIC / "models" / "hall" / "hall_kit.glb",
]
SKIP_LOOSE = {"led_strip.png"}


def encode(image, quality):
    buffer = io.BytesIO()
    # RGBA keeps its alpha (the lane paint); everything else is plain RGB.
    mode = "RGBA" if image.mode in ("RGBA", "LA", "P") and "A" in image.convert("RGBA").getbands() else "RGB"
    image.convert(mode).save(buffer, "WEBP", quality=quality, method=6)
    return buffer.getvalue()


def read_glb(path):
    data = path.read_bytes()
    json_len = struct.unpack("<I", data[12:16])[0]
    doc = json.loads(data[20 : 20 + json_len])
    bin_start = 20 + json_len + 8
    bin_len = struct.unpack("<I", data[20 + json_len : 24 + json_len])[0]
    return doc, data[bin_start : bin_start + bin_len]


def write_glb(path, doc, binary):
    text = json.dumps(doc, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    binary += b"\0" * (-len(binary) % 4)
    total = 12 + 8 + len(text) + 8 + len(binary)
    path.write_bytes(
        struct.pack("<III", 0x46546C67, 2, total)
        + struct.pack("<II", len(text), 0x4E4F534A)
        + text
        + struct.pack("<II", len(binary), 0x004E4942)
        + binary
    )


def shrink_glb(path, quality, dry):
    doc, binary = read_glb(path)
    views = doc["bufferViews"]
    replaced = {}
    for image in doc.get("images", []):
        view = views[image["bufferView"]]
        raw = binary[view.get("byteOffset", 0) : view.get("byteOffset", 0) + view["byteLength"]]
        if image.get("mimeType") == "image/webp":
            continue
        webp = encode(Image.open(io.BytesIO(raw)), quality)
        if len(webp) < len(raw):
            replaced[image["bufferView"]] = webp
            image["mimeType"] = "image/webp"
    if not replaced:
        return 0, 0
    out = bytearray()
    for index, view in enumerate(views):
        chunk = replaced.get(index)
        if chunk is None:
            start = view.get("byteOffset", 0)
            chunk = binary[start : start + view["byteLength"]]
        out += b"\0" * (-len(out) % 4)
        view["byteOffset"] = len(out)
        view["byteLength"] = len(chunk)
        out += chunk
    doc["buffers"][0]["byteLength"] = len(out) + (-len(out) % 4)
    before = path.stat().st_size
    if not dry:
        write_glb(path, doc, bytes(out))
    return before, path.stat().st_size if not dry else before


def shrink_loose(quality, dry):
    total_before = total_after = 0
    for path in sorted((PUBLIC / "textures").iterdir()):
        if path.suffix not in (".jpg", ".png") or path.name in SKIP_LOOSE:
            continue
        webp = encode(Image.open(path), quality)
        target = path.with_suffix(".webp")
        total_before += path.stat().st_size
        total_after += len(webp)
        print(f"  {path.name:24} {path.stat().st_size / 1024:8.1f} KB -> {len(webp) / 1024:7.1f} KB")
        if not dry:
            target.write_bytes(webp)
            path.unlink()
    return total_before, total_after


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--quality", type=int, default=85)
    parser.add_argument("--dry", action="store_true")
    args = parser.parse_args()
    grand_before = grand_after = 0
    for path in GLBS:
        before, after = shrink_glb(path, args.quality, args.dry)
        print(f"{path.relative_to(PUBLIC)}: {before / 1024:.1f} KB -> {after / 1024:.1f} KB")
        grand_before += before
        grand_after += after
    before, after = shrink_loose(args.quality, args.dry)
    grand_before += before
    grand_after += after
    print(f"total {grand_before / 1024:.1f} KB -> {grand_after / 1024:.1f} KB")


if __name__ == "__main__":
    sys.exit(main())
