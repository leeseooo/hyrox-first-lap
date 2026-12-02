#!/bin/sh
# Rebuild everything: model, UV and bake, export, review renders.
cd "$(dirname "$0")/../.." || exit 1
B=${BLENDER:-blender}
$B -b --python art/p4-rower/01_model.py 2>&1 | grep -E "TRIS|Error|Traceback" 
$B -b art/p4-rower/rower.blend --python art/p4-rower/02_uv_bake.py 2>&1 | grep -E "DENSITY|COVERAGE|BAKED|Error|Traceback"
$B -b art/p4-rower/rower.blend --python art/p4-rower/03_export.py 2>&1 | grep -E "GAME|SPLIT|Error|Traceback"
[ "$1" = "norender" ] || $B -b --python art/p4-rower/04_render.py -- art/p4-rower/turntable 2>&1 | grep -E "RENDERED|Error|Traceback"
