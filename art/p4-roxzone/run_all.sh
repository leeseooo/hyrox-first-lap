#!/bin/sh
# Rebuilds the Roxzone kit end to end: model, UV and bake, glb export, review renders.
#   sh art/p4-roxzone/run_all.sh
set -e
cd "$(dirname "$0")/../.."
B=art/p4-roxzone
blender -b --python $B/01_model.py
blender -b $B/roxzone.blend --python $B/02_uv_bake.py
blender -b $B/roxzone.blend --python $B/03_export.py
blender -b $B/roxzone.blend --python $B/04_render.py -- $B/preview
