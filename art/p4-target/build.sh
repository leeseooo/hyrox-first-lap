#!/bin/bash
# Rebuild everything: model, UV and bake, GLB, turntable renders.  sh art/p4-target/build.sh
set -eo pipefail
cd "$(dirname "$0")"
blender -b --python 01_model.py 2>&1 | grep -E "TRIS|Error|Traceback"
blender -b target.blend --python 02_uv_bake.py 2>&1 | grep -E "DENSITY|COVERAGE|HIDDEN|BAKED|Error|Traceback"
blender -b target.blend --python 03_export.py 2>&1 | grep -E "GAME|SPLIT|Error|Traceback"
blender -b --python 04_render.py -- turntable 2>&1 | grep -E "RENDERED|Error|Traceback"
