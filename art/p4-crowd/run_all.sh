#!/bin/sh
# Rebuild everything of the crowd and hall dressing job, then the review renders.
#   BLENDER=/Applications/Blender.app/Contents/MacOS/Blender sh art/p4-crowd/run_all.sh
cd "$(dirname "$0")/../.." || exit 1
B=${BLENDER:-blender}
mkdir -p public/models/crowd
# 1. spectators: source, near and far meshes, glb with the shader data (no textures)
$B -b --python art/p4-crowd/01_crowd.py 2>&1 | grep -E "CROWD|Error|Traceback"
# 2. hall dressing kit: model (high and low), UV and bake, export
sh art/p4-crowd/run_boards.sh
# 3. review renders: low next to high, crowd levels of detail, clay
$B -b --python art/p4-crowd/20_preview.py -- art/p4-crowd/preview 2>&1 | grep -E "RENDER|CROWDTRIS|Error|Traceback"
# 4. in game shots and counts (dev server on 5175): node art/p4-crowd/shots.mjs <tag> "http://localhost:5175/?art=v2"
