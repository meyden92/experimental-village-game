#!/bin/sh
# Baut public/yard/<Modell>.glb und <Modell>-mask.webp neu; Modelle stehen in src/yard/models.ts.
# Aufruf: tools/yard/house/make.sh <python mit bpy, numpy, scipy, pillow> <Modell> [Arbeitsordner]
set -e
python=$1
model=$2
work=${3:-/tmp/yard-$model}
here=$(dirname "$0")
mkdir -p "$work" public/yard
node "$here/export.ts" "$model" "$work/raw.json"
"$python" "$here/build.py" "$work/raw.json" "$work" --blend "$work/house.blend" | grep -E 'Atlas|Dreiecke|gesamt'
npx --yes @gltf-transform/cli@4 meshopt "$work/house.glb" "public/yard/$model.glb" --level medium \
  --quantize-position 16 --quantize-texcoord 16 --quantize-normal 10 --quantize-color 12 > /dev/null 2>&1 &
[ -f "$here/masks.py" ] && "$python" "$here/masks.py" "$work" "public/yard/$model-mask.webp"
wait
node "$here/shade.ts" "public/yard/$model.glb"
ls -l public/yard
