#!/bin/bash
# Re-tune the atlas look without baking: compose, export, render. Env: RELIEF_K AO_STRENGTH AO_CREASE BLUR_R
set -e
cd "$(dirname "$0")/../.."
D=art/p4-sandbag
python3 $D/compose.py
blender -b $D/sandbag.blend --python $D/03_export.py 2>&1 | grep -E "GAME|Traceback|Error" || true
blender -b --python $D/04_render.py -- $D/turntable "$PWD/$D/sandbag_game.glb" $1 2>&1 | grep -E "RENDERED|Traceback|Error" || true
