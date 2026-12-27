# Felder

`src/fields/` stellt Kartoffeln, Mais, Weizen und Gerste auf die Äcker der Gemeinde, dazu die Feldraine und den Bewuchs unter einzelnen Bäumen. Gemeint ist Juni: Kartoffeln vor der Blüte, junger Mais, Getreide mit grünen Ähren.

## Woher die Felder kommen

`python tools/fields/build.py` (rund 35 Sekunden, braucht `numpy`, `scipy`, `pillow`, `opencv-python`, `scikit-image`, `shapely`) zerlegt den Acker aus `ground.png` anhand des Luftbilds vom 23. Mai 2026 und schreibt `data/fields.json`: je Feld Frucht, Richtung der Reihen und Umriss mit Löchern in Weltmetern.

Belegt sind Lage, Grenzen und Richtung, die Richtung aus den langen Kanten. Die Frucht ist geschätzt: Im Mai kahle Felder tragen Kartoffeln oder Mais, dunkelgrüne Weizen oder Gerste. Welche der beiden, verteilt das Skript. `CHOSEN` legt einzelne Felder von Hand fest, `NEVER` nimmt Flächen aus, etwa die Baustelle.

## Pflanzen

`python tools/fields/plants.py` (rund 15 Sekunden, braucht zusätzlich `bpy`) schneidet die vier Blattbögen aus, baut die Pflanzen in Metern und rendert die Karten für die Ferne. Ergebnis sind `plants.webp`, `plants.bin` und `plants.json` in `public/fields/`. Die Bögen liegen unter `/mnt/project-files/felder/vorlagen/`.

## Aufbau

| Datei | Aufgabe |
| :-- | :-- |
| `data.ts` | Felder, Reihen, Dämme, Fahrgassen; läuft auch im Worker |
| `scatter.ts` | Plätze der Pflanzen, Dämme und Raine, je Stück der Welt immer gleich |
| `index.ts` | Baustein `fields`: wählt bei jeder Kamerabewegung aus, was gezeichnet wird |
| `materials.ts` | Aussehen von Pflanzen, Dämmen und ferner Fläche |
| `canopy.ts` | Schicht `felder`: der Bestand in der Ferne als Fläche auf Pflanzenhöhe, dazu der Rain als Grasstreifen, bis 700 m |
| `margin.ts` | Bodenart und hohes Gras am Feldrand, vom Worker des Bodens gerufen |
| `tracks.ts` | Feldwege: zwei Fahrspuren aus Kies, Grasstreifen in der Mitte, Wiese daneben statt des Asphalts, den der Datensatz dort oft falsch führt; vom Worker des Bodens gerufen |

Entfernung zur Kamera:

| | einzelne Pflanzen | dahinter |
| :-- | :-- | :-- |
| Kartoffeln, Mais | 44 m, drei Stufen | Fläche mit Reihen |
| Weizen, Gerste | 30 m, drei Stufen | Fläche mit Fahrgassen |
| Feldrain, Fuß der Bäume | 340 m, wird dabei lichter und breiter | Grasstreifen, wächst ab 24 m hoch |
| Erdkrümel unter Kartoffeln und Mais | 7 m | nur die Textur `peat` |

Die Grannen der Gerste sind bis 6,5 m einzelne Linien, die der Shader zur Kamera dreht und nie schmaler als etwa ein Pixel zeichnet (`AWN` in `materials.ts`); mit der Entfernung stehen dafür weniger davon. Dahinter sind sie Teil des Bilds. Die Flächen in der Ferne tragen Schlieren in Reihenrichtung wie im Luftbild.

Gezeichnet wird von vorn nach hinten (`Pool` in `index.ts`): Die nahen Halme verdecken die fernen, bevor deren Licht gerechnet ist. Ins Bild kommt nur, was darin steht. Den Schatten wirft ein eigenes Netz mit denselben Plätzen, auch von Pflanzen außerhalb des Bilds. Getreide hat dafür die Form `-0s` und ab 2,8 m die sparsame Form `-0b`, bei der jeder Halm als eine Linie am selben Platz steht.

Bis 170 m ragen einzelne Pflanzen aus der Fläche, damit ihre Oberkante nicht glatt aussieht.

Kartoffeldämme sind echte Form. `ridgeAt` in `data.ts` und `createRidgeMaterial` rechnen mit demselben Querschnitt (`RIDGE`), die Katze läuft also über die Dämme. Wer den einen ändert, ändert den anderen mit.

Steht ein Mast, ein Weg oder ein neues Haus auf einem Feld, `build.py` neu starten; Straßen, Häuser und Gräben zieht es ab. Dasselbe gilt nach jedem neuen Block in `data/survey`: Flächen, Zäune, Bäume und Dinge aus dem Bestandsplan nimmt es aus den Feldern heraus, Frucht und Reihenrichtung bleiben dabei gleich. Was nur das Luftbild zeigt (Gehölz, Erdhaufen), steht von Hand in `CUT`.

Wie breit und hoch ein Rain in der Ferne ist, sagt `wildness` in `scatter.ts`: Zwischen zwei Feldern bleibt er stehen, an Wiesen wird bis an den Acker gemäht und nur einzelne Strecken wuchern. So zeigt es das Luftbild.
