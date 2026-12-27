#!/bin/bash
# Testrunde 3 auf dem Mac, im Klon /private/tmp/mess/klon aufrufen. Alles landet in /private/tmp/runde3.
set -u
Z=/private/tmp/runde3; L=/private/tmp/village-pruefung.lock
mkdir "$L" || { echo "Sperre besteht:"; cat "$L"/*; exit 1; }
echo "Testrunde 3 $(date)" > "$L/wer"; trap 'rm -r "$L"' EXIT
rm -rf "$Z"; mkdir -p "$Z"; cp testrunde/* "$Z"/
git checkout -q -f --detach e24fa0b6b1fcd3e1eb78ff45ade623c377d11fb5 || exit 1
git diff --quiet HEAD@{1} HEAD -- package-lock.json || npm ci --no-audit --no-fund | tail -2
npm run textures 2>&1 | tail -2
[ -e public/world/index.json ] || { echo "Kacheln fehlen"; exit 1; }
mkdir -p "$Z/bilder"
echo "{\"kind\":\"street\",\"name\":\"mit Autos\",\"at\":[-541.5,-519],\"lookAt\":[-560,-546],\"watch\":4,\"without\":false,\"out\":\"$Z/bilder\"}" > "$Z/job.json"
node "$Z/runde.ts" --job "$Z/job.json" "$Z/ergebnis.json" 2>&1 | tail -20
cat "$Z/ergebnis.json"; echo
node tools/ui.ts --part autos --out "$Z/bilder" 2>&1 | tail -12
ls "$Z/bilder"; echo FERTIG; date
