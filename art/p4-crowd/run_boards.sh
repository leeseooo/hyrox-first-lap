#!/bin/sh
# Rebuild the hall dressing kit: model, UV and bake, export to public/models/boards/boards.glb.
cd "$(dirname "$0")/../.." || exit 1
B=${BLENDER:-blender}
mkdir -p art/p4-crowd/tex public/models/boards
$B -b --python art/p4-crowd/10_model.py 2>&1 | grep -E "TRIS|TOTAL|Error|Traceback"
$B -b art/p4-crowd/boards.blend --python art/p4-crowd/11_uv_bake.py 2>&1 | grep -E "DENSITY|COVERAGE|BAKED|Error|Traceback"
$B -b art/p4-crowd/boards.blend --python art/p4-crowd/12_export.py -- "$PWD/public/models/boards/boards.glb" 2>&1 | grep -E "GAME|Error|Traceback"
