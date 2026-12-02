#!/bin/sh
# Rebuild the hall kit: model, UV and bake, export, review renders. Textures: python3 art/p4-hall/texgen.py
cd "$(dirname "$0")/../.." || exit 1
B=${BLENDER:-blender}
$B -b --python art/p4-hall/01_model.py 2>&1 | grep -E "TOTAL|Error|Traceback"
$B -b art/p4-hall/hall.blend --python art/p4-hall/02_uv_bake.py 2>&1 | grep -E "DENSITY|COVERAGE|BAKED|Error|Traceback"
$B -b art/p4-hall/hall.blend --python art/p4-hall/03_export.py 2>&1 | grep -E "GAME|Error|Traceback"
[ "$1" = "norender" ] || $B -b --python art/p4-hall/04_render.py -- art/p4-hall/preview 2>&1 | grep -E "RENDERED|Error|Traceback"
