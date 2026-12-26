# Wahrzeichen

Neun auffällige Bauten sind einzeln modelliert: St. Ludwig, die Aussegnungshalle mit dem Kruzifix, das Kriegerdenkmal, die Christuskirche, das Rathaus, die Klosterwirtschaft, die Saatgutreinigungsanlage, die Raiffeisenbank und die Schule mit Mehrzweckhalle.

`data/landmarks.json` nennt die amtlichen Gebäude, die sie ersetzen. Wer Häuser baut, lässt diese Nummern weg. Die Fernsicht lässt sie ebenfalls weg, denn die Wahrzeichen stehen auch dort als eigene Modelle.

## Was belegt ist und was nicht

| Bau | Umriss, Höhe, Dach | Fassade |
| :-- | :-- | :-- |
| St. Ludwig, Aussegnungshalle, Christuskirche, Rathaus | amtliche Daten, Höhen am Laserscan verglichen | nach Fotos, abgewandte Seiten ergänzt |
| Klosterwirtschaft, Saatgutreinigungsanlage, Raiffeisenbank | amtliche Daten | nach Fotos, abgewandte Seiten ergänzt |
| Kriegerdenkmal, Kruzifix | Maße aus Fotos geschätzt | nach Fotos, die Namen der Gefallenen sind nur angedeutet |
| Schule, Mehrzweckhalle | amtliche Daten | **erfunden**: Es gibt kein freies Foto. Fenster, Putz und Farben folgen Bauart und Geschosshöhe |

Firmennamen und Logos fehlen mit Absicht. Auf den Bauten stehen nur „Rathaus“, die alte Aufschrift der Saatgutreinigungsanlage und der Bibelvers der Christuskirche.

## Quellen

- Umrisse, Dachflächen, Gelände und Laserpunkte: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0. Die Flächen in `tools/landmarks/daten/` sind ein Auszug aus dem Gebäudemodell LoD2.
- Fotos auf Wikimedia Commons dienten nur zum Ansehen und Ausmessen. Kein Foto steckt in einer Textur oder liegt im Repository:
  - Xocolatl, CC BY-SA 4.0: Rathaus, St. Ludwig, Kriegerdenkmal, Kruzifix, Klosterwirtschaft, Saatgutreinigungsanlage
  - Manfi.B., CC BY-SA 3.0: Christuskirche
  - RBDML, CC BY-SA 4.0: Raiffeisenbank
  - Helmlechner, CC BY-SA 3.0: St. Ludwig
- Alle Texturen rechnet `tools/landmarks/texturen.py`, sie brauchen keine Quellenangabe.

## Ändern und neu bauen

```
export PYTHON=<Python 3.12 oder neuer mit numpy, shapely, mapbox_earcut, matplotlib, scikit-image, fast-simplification>
tools/landmarks/packen.sh            # alle
tools/landmarks/packen.sh rathaus    # nur eines
node tools/landmarks/bild.ts ansichten.json bilder/ [Anfang des Namens]
```

Jeder Bau hat eine Datei in `tools/landmarks/bauten/`, seine Maße stehen oben. `bau.py` enthält den Baukasten für Wände, Fenster, Türen, Dächer und Treppen, `amtlich.py` baut Wände und Dächer aus den LoD2-Flächen. `bild.ts` rendert nur die Wahrzeichen auf ebenem Boden; die Ansichten geben Kamera und Ziel in den Achsen des Baus an.

Danach `npm run shot -- --gl --cam wz-rathaus` und das Bild neben das Foto halten. Die Kamerapunkte heißen `wz-…`.

## Im Spiel

- `public/landmarks/<name>.glb` enthält `lod0`, `lod1` und `col`. Bis 160 m steht die genaue Fassung, dahinter die einfache. `col` ist die Kollision, Treppen sind darin begehbar.
- Die Modelle bleiben immer geladen, weil man die Türme über das flache Moos kilometerweit sieht.
- Farben stecken in den Eckpunkten, UV-Koordinaten sind Meter. Die Materialien in `src/landmarks/materials.ts` heißen wie im Baukasten.
- Das Geländemodell enthält Treppen als weiche Hügel. `EBEN` im Bauplan nennt Rechtecke, in denen `src/landmarks/level.ts` den Boden senkt. `terrain.bin` bleibt unverändert.
