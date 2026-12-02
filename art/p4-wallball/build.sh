#!/bin/sh
# Rebuild everything: model, bake, export, review renders.   sh art/p4-wallball/build.sh [turntable dir]
set -e
cd "$(dirname "$0")/../.."
blender -b --python art/p4-wallball/01_model.py
blender -b art/p4-wallball/ball.blend --python art/p4-wallball/02_uv_bake.py
blender -b art/p4-wallball/ball.blend --python art/p4-wallball/03_export.py
blender -b --python art/p4-wallball/04_render.py -- "${1:-art/p4-wallball/turntable}"
