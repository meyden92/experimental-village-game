# Datenformate

Verbindlich ist das Schema in [`src/world/schema.ts`](../src/world/schema.ts). `npm run world:check` prüft einen fertigen Weltordner dagegen. `npm run dorf:check` sucht danach im ganzen Dorf nach festen Flächen, die man nicht sieht, und nach Hecken und Zäunen, die über dem Boden hängen; das dauert wenige Minuten und gehört vor jede Änderung an Häusern, Ausstattung oder Gelände. Eine Änderung am Format ändert zuerst das Schema und diese Seite und erhöht `FORMAT_VERSION`, wenn alte Kacheln damit nicht mehr lesbar sind.

## Koordinaten

- Quelle ist ETRS89/UTM32 (EPSG:25832) mit Höhen in DHHN2016.
- Im Spiel gilt x = E − 668700 (Osten), y = H − 376 (oben), z = −(N − 5394300) (Süden), in Metern.
- Alle Dateien enthalten Weltmeter, nie Werte relativ zur Kachel. Wer Geometrie daraus baut, legt sie relativ zur Kachelecke ab und setzt das Objekt dorthin; sonst fehlt der Grafikkarte weit außen die Genauigkeit.
- Eine Kachel ist 250 m breit: `ix = floor(x / 250)`, `iz = floor(z / 250)`, id `<ix>_<iz>`, zum Beispiel `-3_-2`. Ihre Nordwestecke liegt bei `(ix * 250, iz * 250)`.

Umrechnung und Raster stehen in `src/world/grid.ts`.

## Ordner

```
public/world/
  index.json
  tiles/<ix>_<iz>/
    terrain.bin
    ground.png
    aerial.webp
    tile.json
```

`public/world/` wird von `tools/geo/` erzeugt und nicht eingecheckt. Andere Pakete dürfen eigene Dateien neben die vier legen, zum Beispiel `houses.glb`. Jedes Skript überschreibt nur seine eigenen Dateien.

## index.json

| Feld | Bedeutung |
| :-- | :-- |
| `version`, `origin`, `tileSize` | Formatversion, Nullpunkt, Kachelgröße |
| `heightMin`, `heightStep` | y = `heightMin` + `heightStep` × Rohwert aus `terrain.bin` |
| `attribution` | Quellenangaben, die das Spiel anzeigen muss |
| `groundClasses` | Bodenarten; der Pixelwert in `ground.png` ist der Index in dieser Liste |
| `boundary` | Gemeindegrenze als Ringe `[[x, z], …]` |
| `tiles` | je Kachel `id`, `ix`, `iz`, `minY`, `maxY`, `built`, `inside` und die Anzahl der Objekte in `counts` |

## terrain.bin

Uint16, Little Endian, 251 × 251 Werte im Abstand von 1 m, zeilenweise: z aufsteigend, darin x aufsteigend. Der Rand gehört zu beiden Nachbarn und ist dort Bit für Bit gleich.

Jedes Quad wird von (x+1, z) nach (x, z+1) geteilt, wie bei `PlaneGeometry`. `sampleTerrain` rechnet auf denselben Dreiecken. Ein anders geteiltes Gelände-Mesh ließe Pfoten einsinken.

## ground.png und aerial.webp

Beide haben 1000 × 1000 Pixel zu 0,25 m. Pixelzeile 0 liegt am kleinsten z, Pixel k hat seine Mitte bei (k + 0,5) × 0,25 m. Beim Laden als Textur also `flipY = false`.

- `ground.png`: 8 Bit Graustufen ohne Farb- oder Gammaangaben. Die Werte sind Nummern, keine Helligkeiten: als `NoColorSpace` und mit `NearestFilter` laden.
- `aerial.webp`: Luftbild in sRGB. Es liefert Farbe und Karte, aus Katzenhöhe ist es als Bodentextur zu unscharf.

## tile.json

Ringe sind offen, der erste Punkt wird nicht wiederholt. `holes` ist eine Liste weiterer Ringe und darf fehlen.

| Liste | Inhalt |
| :-- | :-- |
| `buildings` | `id`, `kind` (`structure` sind Carports und Überdachungen), `use` (ALKIS-Schlüssel), `street`, `number`, `roof`, `baseY`, `eaveY`, `ridgeY`, `storeys`, `footprint`, `surfaces`, `roofColor`, `solar` |
| `roads` | `id`, `cls` und `surface` wie in OpenStreetMap, `name`, `width` (nur die Fahrbahn), `line`; optional `sidewalk` (`[links, rechts]`, befestigte Breite daneben in Linienrichtung) und `bridge` |
| `plots` | `id`, `ring`; optional `use`, die Nutzung laut ALKIS |
| `trees` | `x`, `y` (Boden), `z`, `h` (Höhe), `r` (Kronenradius), `type` (`shrub` sind Sträucher unter etwa 2,5 m, die keine Hecke sind) |
| `hedges` | `line`, `w`, `h` |
| `waters` | Gräben als `line` mit `width`, Teiche als `area` mit `ring` |

- Die Flächen in `surfaces` laufen von außen gesehen gegen den Uhrzeigersinn, ihre Normale zeigt nach außen.
- Ein Gebäude oder Grundstück steht genau einmal in der Welt, nämlich in der Kachel, in der der Flächenschwerpunkt seines Umrisses liegt. Es darf über den Kachelrand ragen.
- Straßen, Hecken und Gräben sind an den Kachelgrenzen geschnitten. Die Teile einer Straße behalten dieselbe `id`.

## Wasser

Ein See reicht oft über viele Kacheln, steht aber nur in einer. Deshalb sammelt `node tools/water/build.ts` alle Flächen aus `waters` in `src/water/lakes.json` (Umrisse und Wasserspiegel) und `public/water/lakes.bin` (das fertige Netz). Beide sind eingecheckt; wer Kacheln mit anderen Gewässern baut, erzeugt sie neu. `tools/water/ditches.ts` findet, wo die Gräben Wasser führen (`src/water/ditches.json`): dort, wo das Gelände eine Kerbe zeigt, also nicht über Rohren unter Straßen. So breit wie der ebene Boden der Kerbe ist dort das Wasser, denn der Laser misst den Wasserspiegel. Die schmalen langen Flächen der amtlichen Karte sind zugewachsene Feldgräben ohne Wasser. `tools/water/crossings.ts` findet Einfahrten und Wege über Gräben (`src/water/crossings.json`), `src/water/bridges.ts` baut dort kleine Betonbrücken. Dazu kommen die Brücken, die die amtlichen Daten als Gebäude mit der Nutzung `53001_1800` führen; als Gebäude stehen sie in `data/false-buildings.json`. `data/shores.json` ergänzt die Baggerseen: Sie sind größer als in der amtlichen Karte, deshalb zieht `tools/water/shores.py` ihre Ufer aus dem Luftbild nach und liest dort auch ihre Farbe ab. Teiche bis 3000 m² bekommen dabei ein leicht geschwungenes Ufer, weil die Karte sie mit wenigen Ecken zeichnet. Ein Eintrag `water` mit `ring` in `data/survey/` ersetzt den Umriss der Karte; ist der Teich dort viel größer, hält `bank` (Meter) das neue Ufer über die alte Mulde hinweg hoch. Flächen der Karte, in denen laut Luftbild gar kein Wasser steht, nennt `data/dry-ponds.json` mit einem Punkt darin; sie bleiben trockene Mulden. Kennt die Karte dort keinen Teich, entsteht ein neuer mit der Farbe aus `color`, knapp unter der Höhe seines Ufers oder auf der Höhe `level`, wenn das Geländemodell den Wasserspiegel zeigt. Gräben, die in der Karte fehlen, stehen als `ditch` mit `line` in `data/survey/graeben.json`: Ohne `level` sucht `build.ts` das Wasser wie sonst in der Kerbe des Geländes, mit `level` steht es auf der ganzen Linie in dieser Höhe, `w` Meter breit. Enden zwei dieser Gräben höchstens 18 m voneinander entfernt, liegt dazwischen ein Rohr, und `tools/water/culverts.ts` setzt an beide Enden eine Stirnwand mit Geländer (`src/water/culverts.json`).

Buckel, die es heute nicht mehr gibt (abgefahrene Erdhaufen, umgebaute Höfe), trägt `levelTerrain` beim Laden ab. Sie stehen in `data/buckel.json`: je Rechteck von (`x`, `z`) an zeilenweise (`width` Zellen zu 1 m) die neue Höhe `y` + 2 cm je Stufe aus `rise` (Base64, 255 lässt den Boden, wie er ist). Quelle ist der Vergleich mit dem neueren Oberflächenmodell. Die letzten 70 Einträge glätten Hügel vor Haustüren: Terrassen, Stützmauern und Rampen am Haus kommen im Geländemodell als runder Buckel an, unter dem Eingang und Pflaster verschwinden. Abgetragen ist dort, was am Haus mehr als 0,5 m über dem mittleren Boden ringsum liegt, steil ist und nicht weiter als 9 m reicht.

Das Geländemodell zeigt an Seen den Wasserspiegel. Beim Laden einer Kachel senkt `carveWaters` den Grund darunter und hebt zu niedrige Ufer an, `paintWaters` trägt Wasser als Bodenart ein und lässt am Ufer einen ungleich breiten Rand Wiese statt Rasen stehen, und `clearWaters` stellt Bäume, deren Krone über das Wasser ragt, ans Ufer. Werkzeuge, die `terrain.bin` selbst lesen, rufen `carveWaters` ebenfalls auf. `World.heightAt` liefert über tiefem Wasser die Höhe, auf der die Katze schwimmt.

`data/causeways.json` nennt Straßenbrücken, unter denen das Geländemodell nur den Graben zeigt: `line` sind die Enden der Fahrbahn als x, z und Höhe, `half` ihre halbe Breite in Metern. `raiseCauseways` legt den Boden dort als Damm gerade von Ufer zu Ufer.

## map.json

Der Ortsplan der ganzen Gemeinde für Karte, Straßenschilder und Pfotengeräusche. `npm run update` und `npm start` erzeugen ihn aus den Kacheln, sobald er fehlt, von Hand geht es mit `npm run map`. Das Format steht in `src/ui/map-data.ts`. Das Wasser steht nicht darin: Die Karte zeichnet es aus `src/water/`, also genau das, was auch im Spiel Wasser ist. Wer Kacheln neu baut, muss ihn neu erzeugen, aber nicht ins Archiv legen.

## Fahrspuren

`public/traffic/lanes.json` sind die Wege der Autos, erzeugt aus den Kacheln und `data/survey/`. Aufbau in `src/traffic/format.ts`, Beschreibung in [verkehr.md](verkehr.md).

## data/cameras.json und data/start.json

Beide werden von Hand gepflegt und eingecheckt. `cameras.json` enthält die festen Kamerapunkte mit `id`, `name`, `position`, `target` und `fov`. `start.json` enthält den festen Platz der Katze für Prüfbilder und Werkzeuge und den Punkt, auf den sie blickt. Wo Spieler beginnen, steht in `startplaetze.json`, siehe [unfug.md](unfug.md). Die mittlere Zahl einer Position ist die Höhe über dem Boden, nicht y.
