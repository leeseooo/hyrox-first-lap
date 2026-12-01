#!/bin/bash
# Full pipeline: model, unwrap and bake, export, review renders.
#   art/p4-sandbag/build.sh [quick]
set -e
cd "$(dirname "$0")/../.."
D=art/p4-sandbag
blender -b --python $D/01_model.py 2>&1 | grep -E "TRIS|LOW_TOTAL|Traceback|Error" || true
blender -b $D/sandbag.blend --python $D/02_uv_bake.py > $D/logs/bake.log 2>&1
grep -E "DENSITY|COVERAGE|BAKED|Traceback|Error" $D/logs/bake.log || true
blender -b $D/sandbag.blend --python $D/03_export.py 2>&1 | grep -E "GAME|SPLIT|Traceback|Error" || true
blender -b --python $D/04_render.py -- $D/turntable "$PWD/$D/sandbag_game.glb" $1 2>&1 | grep -E "RENDERED|Traceback|Error" || true
