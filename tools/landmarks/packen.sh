#!/usr/bin/env bash
# Baut alle oder einzelne Wahrzeichen und packt sie: tools/landmarks/packen.sh [name …]
# Braucht Python 3.12+ mit numpy, shapely, mapbox_earcut, matplotlib, scikit-image; PYTHON wählt das Programm.
set -euo pipefail
cd "$(dirname "$0")/../.."
"${PYTHON:-python3}" tools/landmarks/bauen.py "$@"
mkdir -p public/landmarks
names=("$@")
[ ${#names[@]} -gt 0 ] || names=($(node -p "Object.keys(require('./tools/landmarks/liste.json')).join(' ')"))
pack() {
  local n=$1 cli=(npx -y @gltf-transform/cli@4.5.1)
  "${cli[@]}" weld "data/raw/landmarks/$n.glb" "data/raw/landmarks/$n.weld.glb" >/dev/null 2>&1
  "${cli[@]}" meshopt "data/raw/landmarks/$n.weld.glb" "public/landmarks/$n.glb" --quantize-color 12 --quantize-position 16 >/dev/null 2>&1
  du -h "public/landmarks/$n.glb"
}
export -f pack
printf '%s\n' "${names[@]}" | xargs -P 4 -I{} bash -ec 'pack {}'
