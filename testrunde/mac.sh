#!/bin/bash
# Kurze Testrunde auf dem Mac: bash mac.sh <Zweig>. Nimmt die Sperre, holt den Stand, prüft und gibt die Sperre wieder frei.
# Auf dem Zweig liegt über dem Teststand genau ein Commit mit dem Ordner testrunde/.
set -e
B=$1; S=/Users/dennismeyer/projekte/private/village-game; K=/private/tmp/mess/klon; R=/private/tmp/mess/runde; L=/private/tmp/village-pruefung.lock
if ! mkdir $L 2>/dev/null; then echo "Sperre belegt:"; cat $L/* 2>/dev/null; ls -ld $L; exit 3; fi
trap 'rm -rf $L' EXIT
echo "Spiel flüssiger und hochwertiger machen, $(date)" > $L/wer.txt
U=$(git -C $S remote get-url origin)
[ -d $K/.git ] || { mkdir -p /private/tmp/mess; git clone -q "$U" $K; }
cd $K; git fetch -q origin main
git fetch -q origin "$B"; T=$(git rev-parse FETCH_HEAD)
[ -e public/world/index.json ] || { mkdir -p public/world; cp -R $S/public/world/. public/world/; }
rm -rf $R; mkdir -p $R; git archive $T testrunde | tar -x -C $R --strip-components 1
git checkout -q -f --detach "$T~1"
cmp -s package-lock.json node_modules/.stand 2>/dev/null || { npm ci --no-audit --no-fund 2>&1 | tail -2; cp package-lock.json node_modules/.stand; }
npm run textures 2>&1 | tail -2
[ ! -d shots/runde ] || { rm -rf shots/runde-alt; mv shots/runde shots/runde-alt; }
caffeinate -dims node $R/runde.ts $R/plan.json > /private/tmp/mess/runde.log 2>&1 || echo "Runde mit Fehler beendet"
git checkout -q -f --detach "$T~1"
[ ! -f $R/extra.sh ] || bash $R/extra.sh 2>&1 | tail -200
echo; cat shots/runde/bericht.txt; ls -laR shots/runde
