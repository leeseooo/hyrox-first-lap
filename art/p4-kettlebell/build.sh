#!/bin/sh
# Rebuild everything from the repo root: model, bake, export, review renders.
set -e
cd "$(dirname "$0")"
blender -b --python 01_model.py | grep TRIS
blender -b kettlebell.blend --python 02_uv_bake.py | grep -i "DENSITY\|COVERAGE\|BAKED"
blender -b kettlebell.blend --python 03_export.py | grep -i "GAME\|SPLIT"
blender -b --python 04_render.py -- turntable | grep RENDERED
python3 montage.py turntable "${1:-/private/tmp/claude-501/kb/tt.png}"
