# Grundstücke und Straßenraum

Alles, was auf dem Boden steht und weder Haus noch Pflanze ist: Zäune, Tore, Autos, Gartenmöbel, Tonnen, Schilder, Masten, Haltestellen. Der Code liegt in `src/props/`, die Werkzeuge in `tools/props/`.

## Ablauf

| Schritt | Befehl | Ergebnis |
|---|---|---|
| Modelle bauen | `python tools/props/models/build.py [--textures]` (Python 3.13 mit `bpy==5.3.1 numpy pillow`) | `public/models/props/kit.glb`, `src/props/catalog.json`, `public/textures/props/` |
| Modelle packen | `npx @gltf-transform/cli meshopt public/models/props/kit.glb kit.glb --level medium`, dann zurückkopieren | etwa ein Drittel der Größe |
| Teile ansehen | `node tools/props/gallery.ts --gl --only tonne,schubkarre` | `shots/teile/`, im Browser `?teile` |
| Aufstellen | `npm run props` (gut eine Minute, braucht die Kacheln) | `public/props/` |
| Laternen bei Nacht | entsteht beim Aufstellen mit, siehe [tag-und-wetter.md](tag-und-wetter.md) | `public/night/` |
| Ausschnitt probieren | `npm run props -- --area=-1000,-1000,-250,-250 --out=/tmp/props` | |

## Modelle

- Eigene Teile entstehen im Code (`fences.py`, `street.py`, `garden.py`, `cars.py`, `vehicles.py`, `structures.py`, `yardworks.py` für Hof und Baustelle, `trade.py` für Parkplatz und Baustoffe, `works.py` für Baustelle, Boote, Aufsteller und abgedeckte Becken, `sport.py` für Sportplatz, Spielgeräte, Segel, Container und Auflieger, `yardfleet.py` für Lastwagen, Radlader, Tanks, Koppel- und Hofgerät, `hamlet.py` für Brunnen, Markisen und Baulager, `stoneyard.py` für Mustersteine, Betonringe, Palettenware, Stapler, Reisebus und Sattelzug, `estate.py` für Whirlpool, Badetonne, Motorrad, Wippe, Hühnerstall und gemauerte Becken, `buildsite.py` für Baukran, Baucontainer, Schaltafeln, Hindernisstangen, Kunststoffkisten und Rankgitter), Fertiges kommt von Poly Haven (CC0) oder aus `data/tripo/<name>.glb` (mit Tripo erzeugt, 1024er Bilder, ein Material, Front nach +z, Ursprung unten mittig; liegt `data/tripo/<name>-paint.png` daneben, weiß wo Lack ist, nimmt der Lack die Farbe des Gegenstands an; `cut_paint` schneidet das Netz dafür an der Lackkante), beides sortiert `polyhaven.py` ein. Jedes Modell hat vier Stufen. Die vierte für die Ferne rechnet `distant.py` aus der dritten, große Flächen wie Dächer bleiben dabei ganz.
- Blühende Topfpflanzen baut `flowers.py` aus einzelnen Blättern und Blüten im Teil `cut`, damit Licht durchscheint. `COMPOSED` in `polyhaven.py` setzt sie in den Tontopf.
- Wäsche und Fahnen kommen in den Teil `cloth` und schwingen im selben Wind wie Gras und Bäume (`clothAt` in `src/ground/wind.ts`). `add(…, 'cloth', hang=…)` nennt je Ecke den Abstand vom Halt in Metern, höchstens 1; mit 0 hängt der Stoff fest.
- Rost bleibt dunkelbraun (`RUST` in `fences.py`): Im Sonnenlicht wirkt schon ein mittleres Braun grell orange.
- Folien wie an der Poolhalle baut `film` in `structures.py`: Knitter stecken in den Normalen, Schmutz und Beschlag in Farbe und Deckung der Ecken. Glatte Folie deckt im Shader zum Rand hin mehr (`FILM` in `materials.ts`).
- Bild und Schattenkarten haben je eine eigene Auswahl (`field.ts`): nur, was darin vorkommt, in der Stufe, die zur Auflösung passt. Die nächste Stufe ist ein Zeichenaufruf je Modell. Alle weiteren liegen zerlegt in einer Textur und brauchen einen Aufruf je Material (`pool.ts`). Neue Modelle kosten in der Ferne deshalb keine zusätzlichen Aufrufe.
- Andere Schichten können genauso auswählen: `app.beforeDraw` liefert vor jedem Bild die Schattenkarten (`ShadowView` in `src/core/app.ts`).
- Maße in Metern, Ursprung am Boden, Vorderseite nach +z. Zaunfelder, Tore und Geländer laufen von ihrem Ursprung nach +x.
- Zwei Bildstapel: eigene kachelnde Ebenen mit 512 Pixeln, die Bilder der Poly-Haven-Modelle mit 1024.
- `materials.ts` legt über alles Gebrauchsspuren: Schmutz am Fuß, Staub oben, Flecken. Stärke je Material in `WEAR`.
- Keine Kennzeichen, Marken und Namen von Personen. Aufdrucke in fremden Bildern deckt `COVERED` in `polyhaven.py` ab.

## Aufstellen

`place.ts` arbeitet auf einem Raster von 0,25 m aus den Kacheln:

1. Zäune entlang der Grundstücksgrenzen, offen an Einfahrten.
2. Von Hand gesetzte Höfe und Blöcke aus `data/props/*.json` (Liste `FILES` in `curated.ts`). Sie haben Vorrang, der Zufall lässt diese Höfe aus. Ein Block mit `surveyed` folgt ganz seinem Bestandsplan: Nach Zufall kommt dort nur dazu, was auf dem Luftbild an der Hauswand nicht zu erkennen ist (Tonnen, Regentonne, Bank, Töpfe). In Flächen unter `bare` bringen eigene Modelle alles mit, zum Beispiel im Haus im Moos.
   Die Einfriedungen entlang der Straßen stehen in `fronten.json`, abgelesen von Straßenfotos (Mapillary, nur angesehen), `note` nennt Haus und Bauart.
   Die übrigen Fronten in den bestandsgeprüften Blöcken setzt `fenceStreetFronts` (`tools/props/fences.ts`): Wo ein Straßenfoto vorliegt, gilt die Bauart aus `strassenfotos.json` (je Foto links und rechts, `offen` heißt ohne Zaun), sonst die übliche Bauart des Grundstücks nach Regel, also ergänzt. Öffnungen kommen aus dem gepflasterten Boden des Bestands. Ausgenommen sind Ringe in `noFence`.
3. Schilder, Masten, Haltestellen aus `data/props/osm.json`, Pools aus dem Luftbild (`pools.json`, eingelassene Becken in `ergaenzungen.json`). Nach Zufall steht kein Becken mehr.
   In Blöcken ohne Bestandsplan stehen parkende Autos aus `parkende-autos.json` (`parked.ts`), jedes mit Lage, Richtung, Größe und Farbe aus dem Luftbild. Gefunden hat sie ein Erkennungsmodell für schräge Rahmen (YOLO11-OBB) auf DOP20. `cells` nennt die abgesuchten Felder von 42 m, dort parkt nichts nach Zufall, außer unter Carports, die das Luftbild verdecken.
4. Gärten und Einfahrten nach Regeln, mit festem Startwert.
5. `access.ts` prüft, ob die Katze jeden Hof zu Fuß erreicht. Wo nicht, lässt es 75 cm Zaun weg. Was danach noch zu ist, steht in der Ausgabe.
6. `loose.ts` nimmt Torflügel weg, an deren Band weder Zaun, Pfeiler, Hecke noch Haus steht, und kurze Zaunreste ohne Anschluss. Von Hand gesetzte bleiben.
7. Unkraut an den Zaunfüßen.

Zaunarten für Vorgärten an der Straße (`fences.py`, im Feld `style`): `mauerputz` weiße Putzmauer 0,75 m, `mauerziegel` dieselbe mit Ziegeldach 0,9 m, `mauercreme` cremefarben mit Blechabdeckung 1,1 m, `sichtmatte` Doppelstabmatte mit eingeflochtenen Streifen 1,7 m, `gabionehoch` Bruchstein 1,8 m, `mattesockel` Stabmatte auf Randstein 1,05 m.

`fence-rules.ts` legt fest, wo kein Zaun stehen kann: auf Fahrbahn und Gehweg, quer über Pflaster oder einen Weg, in Häusern, im Wasser und mitten im Acker. `fences.ts` schneidet solche Stücke heraus. `npm run props:zaeune` prüft danach das ganze Dorf und endet mit Fehler, wenn etwas übrig ist. Von Hand gesetzte Zäune in `data/props/` sind ausgenommen, sie folgen dem Luftbild.

Die Tennisplätze am Feldweg stehen in `data/props/tennisplaetze.json`: Ballfang (`ballfang`, mit grüner Blende `ballfangblende`), Netze und Bänke nach dem Luftbild. Asche und Linien liegen in `data/survey/ortsbauten.json`. `data/pads.json` ebnet die Plätze, sonst schneidet der Boden durch die dünnen Linien.

`overlaps.ts` sucht am Ende Sachen, die ineinander stecken, und nimmt die kleinere weg. Von Hand gesetzte bleiben stehen und werden nur gemeldet, `npm test` prüft das Ergebnis. Stühle unter Tischen und Pfeiler am Tor sind erlaubt. Sitzplätze halten 4,5 m Abstand zu parkenden Autos.

Laternen, Masten und Schilder halten 1,6 m Abstand zu Stämmen (`TRUNK_GAP` in `streets.ts`). Bäume und Hecken kennt das Raster so, wie das Spiel sie nach Bestandsplan, Straßen, Wasser und Freileitungen setzt. Ändert sich dort etwas, muss `npm run props` noch einmal laufen.

Unter eingelassenen Becken (`becken`, `becken-gross`) muss der Boden eben sein, sonst ragt er über das Wasser. Jedes bekommt deshalb einen Eintrag in `data/pads.json`, mit gut 0,9 m Rand rundum. Mit `level` steht dort eine feste Höhe, so verschwinden auch Erdhaufen, die nur noch im Höhenmodell stehen (Spielplatz Hauptstraße 92). `src/landmarks/level.ts` ebnet diese Flächen beim Laden, `npm test` prüft, dass keine fehlt.

`wires.ts` hängt die Leitungen zwischen den Holzmasten auf (`wires` in den Kacheldateien). Der Verlauf kommt aus OpenStreetMap (`minor_line`). Im Spiel haben sie ein eigenes Material (`line`): `src/props/thin.ts` hält sie wie die Hochspannungsleitungen mindestens einen Bildpunkt breit, sonst zerfielen sie am Himmel in Striche.

`src/props/pylons.ts` zeichnet die Hochspannungsleitungen: 57 Gittermasten an ihren Orten aus OpenStreetMap, immer geladen, weil man sie über das Moos kilometerweit sieht. `node tools/props/pylons.ts` schreibt die Orte nach `pylons.json`. Der Shader macht ferne Stäbe breiter, damit sie nicht in Punkte zerfallen. `src/world/clear-pylons.ts` hält Masten und Seile von Bäumen frei.

`variety.ts` tauscht häufige Gartensachen je Hof gegen andere Bauarten (`variants.py`) und gibt ihnen Farben. Jede Bauart passt auf die Grundfläche der ersten, der Platz bleibt gleich. Autos würfeln einzeln (`each`), Zäune wählt `varyFence` je Grundstück unter Arten gleicher Höhe. Mehr Bauarten kosten keine zusätzlichen Zeichenaufrufe, nur Platz in `kit.glb`.

Wasser in Becken hat die Rauheit `WATER` in `kit.py`: Alles, was so glatt ist, bekommt in `materials.ts` Wellen und ein Lichtnetz statt Staub. Der feste Boden liegt bei Becken 18 cm unter dem Spiegel, damit die Katze im Wasser steht und wieder herausspringen kann.

Zäune, Autos und alles andere warten im Spiel auf den fertigen Boden ihrer Kachel (`holdGround` in `src/props/index.ts`), sonst schweben sie über Fahrbahn und Gehweg.

Schreibt das Häuserpaket `public/houses/<Kachel>.json` mit `openings`, bleiben Türen und Tore frei.

## Format von `public/props/<Kachel>.json`

`index.json` nennt die vorhandenen Kacheln und alle Beschriftungen. Je Kachel (Typ `TileProps` in `src/props/format.ts`):

- `items`: `[Modell, x, z, Drehung in Grad, Farbe?, Maßstab?]`, Modell und Farbe als Nummer in `models` und `colors`. Drehung 0 schaut nach Süden (+z).
- `fences`: `[Feld, Pfosten, x1, z1, x2, z2, Endpfosten]`, Pfosten −1 heißt ohne.
- `signs`: `[Art, x, z, Drehung, Text]`.
- `wires`: `[x1, z1, x2, z2]`, Leitung von Mast zu Mast. Fehlt, wo keine stehen.

Den Platz eines Teils ergibt `size` aus `catalog.json` (Breite, Höhe, Tiefe) mal Maßstab, gedreht um die Mitte. Die Höhe kommt im Spiel aus `app.ground.heightAt`.

## Einen Hof von Hand einrichten

In `data/props/*.json` einen Punkt des Hofs in `yards` eintragen, Teile in `items`, dann `npm run props`. Die Ausgabe meldet Teile, die in Häusern, Hecken, Zäunen oder Stämmen stehen. Drei bis fünf Dinge in einer Gruppe sehen besser aus als gleiche Abstände. In der Mitte bleibt Platz für die Katze.
- Eingelassene Schwimmbecken (`sunken_pool` in `trade.py`) brauchen ein Loch im Boden: Im Bestandsplan trägt das Becken dafür `"hole": true`. Der Rand des Modells reicht 1 m über den Ring hinaus, das Wasser liegt 12 cm darunter und darunter ein fester Grund für die Katze.
