# Boden und Pflanzen

`src/ground/` liefert den Boden mit Straßen, das Gras und alle Bäume, Sträucher und Hecken. Alles hängt als Schicht am Streaming, siehe [streaming.md](streaming.md).

## Aufbau

| Datei | Aufgabe |
| :-- | :-- |
| `aggregate.ts` | Körner in Asphalt, Beton und Splitt, gerechnet statt aus einem Bild, dazu das Gefälle für Risse und Kanten |
| `laying.ts` | Fischgrätpflaster und Pflaster aus gemischten Größen, gerechnet: jeder Stein mit eigenem Ton, Fase und Fuge |
| `parallax.ts` | Tiefe in Pflaster, Kies und Rinne für die Stufen Hoch und Maximal, nur in den ersten Metern vor der Kamera |
| `pebbles.ts` | Kies der Zufahrt 19a in den ersten Metern um die Kamera als echte Steine, dahinter malt `yard.ts` weiter |
| `roads.ts`, `ground-mesh.ts` | Straßen als Abstandsfeld, daraus Netz mit Bordstein, Rinne und Gehweg |
| `kinds.ts`, `materials.ts`, `textures.ts` | Bodenarten aus `ground.png` zu Materialien verfeinert, Texturstapel, Aussehen |
| `tidy.ts` | räumt im Worker zwischen den erfassten Flächen auf: Rasenzipfel an Hauswänden werden Belag, kleine graue Schattenflecken werden Rasen (beides nur in erfassten Blöcken), Waldboden endet in Buchten statt an geraden Linien. Zipfel am Kachelrand bleiben, dort hilft ein Eintrag im Bestandsplan |
| `yard-tone.ts` | Farbton befestigter Höfe aus dem Luftbild, von Autos und Schatten befreit, ein Punkt je 2 m |
| `cover.ts`, `cover-pages.ts`, `grass.ts` | Bewuchskarte je Kachel, Halme und Kräuter rund um die Kamera |
| `grass-geometry.ts` | Halme je Stufe. Die Liste ist nach Rang geordnet; `cuts` legt fest, ab wann ein Stück nur ihren Anfang zeichnet. Weggelassen wird nur, was der Shader dort ausblendet (Test `grass-cuts`) |
| `reeds.ts` | Schilfgürtel an Ufern aus dem Bestandsplan (`reed`): Büschel aus gerechneten Halmen, Blättern und Rispen in drei Stufen, die Lagen folgen aus dem Ort |
| `cover-props.ts` | hält das Gras unter Autos, Kübeln und Möbeln frei und lässt es an Zäunen höher stehen |
| `ground-tiles.ts`, `ground.worker.ts` | teilt die Daten je Kachel, rechnet in bis zu vier Workern; eine Kachel bleibt bei ihrem Worker |
| `plants/` | Arten, Bestand, Stufen und Fernbilder der Gehölze. `FORMS` in `shape.ts` gibt häufigen Arten eine zweite Wuchsform (bis zu vier Zeichenaufrufe je Form), `grown` in `materials.ts` verformt jeden Baum im Shader anders, ohne weitere Dreiecke. Äste und Zweigkarten der Bäume und lockeren Sträucher stehen in `public/ground/plants.bin` |
| `yard.ts`, `yard-scatter.ts`, `yard-data.ts` | Hof der Neuburger Straße 19a |
| `../world/clear-roads.ts` | rückt Stämme neben Straße und Gehweg, unterbricht Hecken an Straßen; das Luftbild kennt nur die Kronenmitte. `tests/clear-roads.test.ts` prüft den ganzen Ort, wenn die Kacheln da sind |
| `survey-kinds.ts`, `../world/survey.ts` | setzt die Bestandsliste eines Blocks (`data/survey/`) über die amtlichen Daten |
| `trail.ts`, `near-cat.ts` | Gras, Kräuter, Schilf und Feldpflanzen weichen der Katze aus und bleiben auf ihrer Spur liegen. Eine Karte von gut 40 m Kante wandert mit der Katze, je Feld von 8 cm Richtung und Stärke. In `TRAIL.lasts` Sekunden richtet sich das Gras wieder auf, jeder Halm zu seiner Zeit |
| `wind.ts` | Wind; `still()` meldet dem Hochskalieren bewegte Punkte als ruhig; `windBefore()` nennt ihm für nahe Halme die Lage im Bild davor, sonst ziehen sie Punkte hinter sich her |

Gras und Kräuter gibt es mit und ohne Maske. Die Maske (`fadeInFrontOfCat`) hält den Blick auf die Katze frei, kostet aber viel, weil die Grafikkarte verdeckte Bildpunkte dann nicht vorab verwirft. Darum bekommen sie nur die Stücke, die `meetsTunnel` zwischen Kamera und Katze findet.

Farben und Größen stehen oben in `materials.ts` (`LOOKS`) und in den Tabellen der jeweiligen Datei. Alle Farbtexturen sind auf dieselbe mittlere Helligkeit gebracht, die Grundfarbe kommt erst im Material dazu.

In der mittleren Stufe (ab 27 m) hat ein Baum `MIDDLE_CARDS` Zweigkarten (`shape.ts`), auf den hohen Grafikstufen mehr. Weniger Karten müssen größer sein und wirken klotzig; die Fläche des Laubs und damit die Bildpunkte bleiben gleich.

`python tools/plants/village.py` lässt die Pflanzen für `plants.bin` wachsen (rund 15 Sekunden, braucht `bpy`, `numpy`, `scipy`, `pillow`). Maße, Kartengröße und Kartenzahl liest es aus `SPECIES` und `SECOND` in `shape.ts`, also nach jeder Änderung dort neu starten. Beulen, Lücken und hängende Zweige je Art stehen in `GROWTH`. Eibe, Thuja, Polster und Hecken baut `buildPlant` beim Start. Fehlt `plants.bin`, baut es auch alle anderen Arten als schlichten Ersatz, damit das Spiel startet.

Der Bildbogen der fernen Bäume (`far-atlas.ts`) enthält je Ansicht Farbe, Normale und Tiefe. Aus der Tiefe rechnet `crownShadow` den Schatten der Zweige aufeinander und `gaps` die dunklen Lücken zwischen den Astpartien. Die Schattenkarten zählen nur, was vor dem Baum steht; ihr eigenes flaches Bild teilte ihn sonst in eine helle und eine dunkle Hälfte.

Büsche und Hecken wechseln schon nach wenigen Metern in die mittlere Stufe. `DENSE_MIDDLE` in `shape.ts` hält ihre Zweigkarten dort so klein wie in der nahen, sonst wirken die Blätter doppelt so groß.

Die Bäume der Fernsicht zeigen dieselben Bilder wie die fernen Bäume der geladenen Kacheln (`forestMaterial`, `FarView.dressTrees`).

Wie hell der Asphalt einer Straße ist, misst `python tools/roads/tones.py` im Luftbild, im Verhältnis zur Neuburger Straße (`data/road-tones.json`). `toneAt` in `ground-mesh.ts` blendet die Werte an Kreuzungen ineinander. Die Farbe des hellsten Belags steht in `WORN_ROAD` (`materials.ts`).

Die Rauheit trockener Beläge rechnet `polish` in `materials.ts` aus der Höhe im Texturbild und dem Abrieb: Köpfe in Fahrspuren und Laufwegen glänzen in der tiefen Sonne, Fugen, Splitt und Schmutz bleiben stumpf. Die Werte stehen in `GLOSS`. Unter etwa 0,6 wirkt trockener Asphalt nass.

`deep` in `LOOKS` und `ROAD_LOOKS` ist die Tiefe der Fugen für `parallax.ts`. Die Höhe kommt aus dem blauen Kanal der Normalentexturen oder aus `laying.ts`. Reichweite und Zahl der Schichten je Grafikstufe stehen in `DEPTH`, auf der Stufe Laptop fehlt der ganze Rechenweg.

Welches Pflaster ein Hof hat, zeigt das Luftbild nicht. `newerPaving` in `kinds.ts` gibt rund jedem vierten Grundstück eine der beiden neueren Verlegearten, auch erfassten Höfen mit `"ground": "pavers"`. Hof und Zufahrt eines Hauses bekommen dieselbe; wer im Bestand etwas anderes als `pavers` angibt, behält es.

## Bestandsliste

`data/survey/block-<n>.json` stammt aus dem Vergleich mit dem Luftbild ([bestand.md](bestand.md)). `withSurvey` ersetzt damit Bäume, Sträucher und Hecken einer Kachel und lässt Hecken weg, die in Wirklichkeit Zäune sind. `survey-kinds.ts` ordnet den Flächen von Block 1 eine Bodenart zu.

`SCANS_IN_BLOCK_1` in `plants/stock.ts` legt fest, wer die Bäume und Sträucher von Block 1 zeichnet. Bei `true` fehlen hier alle an erfassten Stellen und im Umkreis der 19a, weil die Modelle des Hofs sie ersetzen. Hecken bleiben immer in diesem Paket. Für Hecken unter 1,15 m gibt es eine eigene niedrige Form (`LOW` in `plants/shape.ts`), sonst wäre ihr Laub gestaucht. Hecken aus Liguster, Buche und Lorbeer bestehen in der nahen Stufe aus einzelnen gefalteten Blättern (`SINGLE`), dahinter stehen dunklere Zweigkarten (`BEHIND`). Wo die Blätter auf einem Zweigbild liegen, schreibt `tools/plants/leaves.py` in `tools/plants/sprigs.json`; Bild und Datei gehören zusammen.

## Hof der 19a

Das Quadrat x −615 bis −570, z −535 bis −490 ist ein eigenes Modell. Der Kachelboden sinkt darunter um `SINK` ab, am Rand schließen beide bündig. Unter dem Schiebedach der 19 (`LEVEL` in `layout.py`) ist die Terrasse geebnet, weil das Höhenmodell dort das Dach mitgemessen hat.

```bash
python tools/yard/ground/build.py               # Boden, Maske, Höhen: rund 1 Minute
python tools/yard/ground/scatter.py             # Steinchen, Moos, Laub, Unkraut
python tools/yard/ground/scatter.py --nur-lage  # nur neu verteilen
```

Beide brauchen `bpy` 5.3, `pillow`, `numpy` und `scipy`. Der Grundriss steht in `tools/yard/ground/layout.py`, nach dem Luftbild. `PLANS` legt je Belag Ursprung, Richtung, Steingröße und Verband fest. Nach `build.py` immer auch `scatter.py` starten, weil Fugen und Flecken sich verschieben.

| Datei in `public/yard/` | Inhalt |
| :-- | :-- |
| `ground.glb` | `yard-land` und `yard-paving`. uv0 in Metern, uv1 von oben über das ganze Quadrat, u nach Osten, v nach Süden |
| `ground-mask.webp`, `ground-gravel.webp` | auf uv1: Moos, Erde, dunkle Flecken; Kiesanteil |
| `ground-packed.webp` | auf uv1: wo der Kies festgefahren ist |
| `height.bin` | Höhe über dem Gelände, 0,1 m Raster, Zehntelmillimeter; `app.ground.heightAt` rechnet sie ein |
| `level.bin` | dieselben Stellen als Höhe im Spiel, ohne Gelände darunter, für `pebbles.ts` |
| `lawn.png` | Rasenanteil, 0,25 m Raster, für das Gras; auch der magere Streifen zwischen den Fahrspuren (`STRIP` in `yard-data.ts`) |
| `scatter.glb`, `scatter.bin`, `scatter.json` | Modelle, Lagen und Verzeichnis des Streuguts |

Die Zufahrt hat ihre Form im Netz: `Surface` in `layout.py` drückt zwei Fahrspuren ein, wölbt die Mitte und wirft am Rand losen Kies auf. `build.py` legt dort doppelt so feine Dreiecke. `DRIVE_LINE` steht in `layout.py` und in `yard-data.ts`, ein Test vergleicht beide. Das Gras steht auf dem 1-m-Gelände, `yardRootOffset` hebt es auf die Mitte.

## Texturen neu bauen

```bash
python tools/plants/ground_textures.py [Name …]
python tools/plants/leaves.py <Ordner von @dgreenheck/ez-tree>
python tools/plants/barks.py
```

## Ansehen

`npm run look -- --gl name=x,Höhe,z,x,Höhe,z` macht ein Bild von jeder Stelle, die Höhen zählen ab Boden.

`npm run measure -- --parts` blendet jede Gruppe der Szene einmal aus und zeigt, wie viele Dreiecke, Aufrufe und Millisekunden sie kostet.

## Vorgärten und Wege zur Haustür

`node tools/survey/vorgaerten.ts` (etwa 2 Minuten, je Block ein eigener Prozess) sucht im ganzen Ort die Wohnhäuser, von deren Haustür kein Belag zur Straße führt, und legt einen 1,2 m breiten Plattenweg zur Einfahrt oder zum Gehweg. Der Weg meidet Hecken, Bäume und fremde Grundstücke, geht durch vorhandene Zaunlücken und folgt hellen Stellen im Luftbild. An der Straßenseite bekommen Grundstücke mit Rasen ein schmales Staudenbeet mit niedrigen Büschen, außer das Luftbild zeigt dort klar Rasen. Das Ergebnis steht in `data/survey/vorgaerten.json`. Nach einem neuen Block (Liste `BLOCKS`), geänderten Haustüren oder neuen Zäunen neu starten. Das Werkzeug nennt Wege, die einen Zaun kreuzen; dort fehlt ein Tor.

## Kleinteile und Beete im ganzen Ort

- Höherer Bewuchs steht im Rasen direkt an Hauswänden (`wallDistance` in `cover.ts`) und um Pfosten, Laternen und Schaukeln (`POSTS` in `cover-props.ts`).
- Moos im Pflaster der 19a wächst in Gruppen (`group` in `tools/yard/ground/mask.py`). Nach `build.py` muss `npm run textures` laufen, sonst zeigt das Spiel die alte Maske.
- `src/ground/street-scatter.ts` legt Laub, Splitt, Moos und Unkraut an Zaunfuß, Bordstein und Rinne. Nichts davon ist gespeichert: Jede Lage folgt aus ihrem Ort (`drift.ts`) und entsteht, wenn die Kamera näher kommt.
- `src/ground/hedge-soil.ts` malt Erde unter jede Hecke, `hedge-foot.ts` streut dort altes Laub, Ästchen, Moos und am Rand Gras und Unkraut.
- `src/ground/house-beds.ts` macht auf rund der Hälfte der Wohngrundstücke aus dem Rasen an der Hauswand ein Beet. Diese Beete sind erfunden. In den erfassten Blöcken gilt nur der Bestandsplan (`survey-kinds.ts`, Feld `ground`).
- `src/ground/garden-beds.ts` bepflanzt alle Flächen der Bodenart `bed` mit Stauden. Die Modelle baut `tools/yard/ground/garden.py` aus den Blättern und Blüten in `tools/plants/garden/`. Eine neue Staude braucht dort einen Bauplan und einen Eintrag in `PLANTS`, danach `scatter.py` ausführen.
- Gemüsebeete: `vegetablePatches` in `house-beds.ts` sucht auf rund einem Drittel der Wohngrundstücke einen freien Platz im Rasen, mindestens 3 m von der Straße. `sow` in `garden-beds.ts` legt die Reihen hinein. Auch die erfassten Gemüsebeete der Blöcke werden so bepflanzt.
- Schachtdeckel zeichnet der Shader. Ob einer ganz auf seine Fläche passt, prüft `lidFits` in `ground-mesh.ts` und meldet es über `NO_LID`. Lage und Abstand (`coverAt`) stehen dort und im Shader, beide müssen gleich rechnen.
- Bilder aus der Cloud: `slowClock` in `tools/lib/game.ts` lässt dort je Bild eine Sechzigstelsekunde vergehen. Sonst springt der Wind von Bild zu Bild um Sekunden und die zeitliche Glättung verwischt hohe Pflanzen.
- Neue Bögen für die Kleinteile gehören auch in `SCATTER`, die der Gartenpflanzen in `GARDEN`, in `src/core/texture-sets.ts`, in derselben Reihenfolge wie in `scatter.json`.
