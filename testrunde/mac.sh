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
node "$Z/runde.ts" "$Z/plan.json" 2>&1 | tee "$Z/runde.txt"
cp -r shots/runde "$Z/bilder"
node tools/ui.ts --part autos --out "$Z/bilder" 2>&1 | tail -8 | tee "$Z/autos.txt"
npx vite build --outDir "$Z/neu" --emptyOutDir 2>&1 | tail -1
node "$Z/laden.mjs" "$Z/neu" "$Z/bilder/laden-neu" 2>&1 | tee "$Z/laden.txt"
rm -rf "$Z/neu"; echo FERTIG; date
