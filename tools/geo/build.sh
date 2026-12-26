#!/usr/bin/env bash
# Downloads the geodata of Karlshuld and builds every tile into public/world/. Safe to repeat: finished steps are skipped.
#   tools/geo/build.sh                 everything
#   tools/geo/build.sh -3_-2 -3_-3     only these tiles
#   GEO_RAW, GEO_WORK, GEO_OUT, GEO_VENV move the folders; delete GEO_WORK after changing prepare.py or roads.py
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
raw="${GEO_RAW:-$root/data/raw}"
work="${GEO_WORK:-$raw/work}"
out="${GEO_OUT:-$root/public/world}"
venv="${GEO_VENV:-$root/.venv}"
mkdir -p "$raw" "$work" "$out"
if [ ! -x "$venv/bin/python" ]; then
  python3 -m venv "$venv"
fi
if ! cmp -s "$here/requirements.txt" "$venv/.geo-requirements"; then
  "$venv/bin/pip" install -q -r "$here/requirements.txt"
  cp "$here/requirements.txt" "$venv/.geo-requirements"
fi
py="$venv/bin/python"
"$py" "$here/fetch.py" "$raw"
"$py" "$here/prepare.py" "$raw" "$work"
"$py" "$here/tiles.py" "$raw" "$work" "$out" "$@"
"$py" "$here/check.py" "$raw" "$work" "$out"
