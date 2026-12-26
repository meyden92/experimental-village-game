#!/bin/sh
# Baut public/yard/house.glb und house-mask.webp neu.
# Aufruf: tools/yard/house/make.sh <python mit bpy, numpy, scipy, pillow> [Arbeitsordner]
set -e
python=$1
work=${2:-/tmp/yard-house}
here=$(dirname "$0")
mkdir -p "$work" public/yard
node "$here/export.ts" "$work/raw.json"
"$python" "$here/build.py" "$work/raw.json" "$work" --blend "$work/house.blend" | grep -E 'Atlas|Dreiecke|gesamt'
npx --yes @gltf-transform/cli@4 meshopt "$work/house.glb" public/yard/house.glb --level medium \
  --quantize-position 16 --quantize-texcoord 16 --quantize-normal 10 --quantize-color 12 > /dev/null 2>&1 &
[ -f "$here/masks.py" ] && "$python" "$here/masks.py" "$work" public/yard/house-mask.webp
wait
ls -l public/yard
