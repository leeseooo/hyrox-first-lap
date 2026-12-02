#!/bin/sh
# Rebuilds the athlete body of one or both sexes: model, UV + bake, glb. Usage: run_body.sh [male|female]
cd "$(dirname "$0")" || exit 1
mkdir -p ../../public/models/people
for sex in ${1:-male female}; do
  blender -b --python 01_body.py -- "$sex" 2>&1 | grep -E "FINE|Error|Traceback"
  blender -b "body_$sex.blend" --python 02_uv_bake.py 2>&1 | grep -E "DENSITY|COVERAGE|BAKED|Error|Traceback"
  blender -b "body_$sex.blend" --python 03_export.py -- "$PWD/../../public/models/people/body-$sex.glb" 2>&1 | grep -E "GAME|Error|Traceback"
done
