# Blöcke

Der Ort wird Block für Block fertig. Der nächste Block beginnt erst, wenn der aktuelle gut ist.

## Wann ein Block fertig ist

1. Der Abgleich mit dem Luftbild zeigt keine nennenswerte Abweichung mehr. Was wo steht, entscheidet das Luftbild, nicht das Zielbild.
2. Eine unabhängige Kritik gibt mindestens 8 von 10, aus mehreren Blickpunkten und auch aus Katzenhöhe.
3. Das MacBook Air hält im ganzen Block 30 Bilder pro Sekunde, über mehrere Minuten.

Dennis kann einen Block auch vorher abschließen. So kam Block 1 am 27.12.2026 mit 7,0 von 10 auf `done`; bei ihm sind Punkt 2 und 3 nicht ganz erfüllt.

Was keine Quelle zeigt (Türen, Fenster, Material im Detail), wird passend erfunden.

## Block 1: Hof der 19a

Koordinaten in Metern, x nach Osten, z nach Süden. Der Block liegt zwischen x -622 und -540 und zwischen z -576 und -466. Den gemessenen Bestand mit Lage, Höhe und Farbe enthält `data/survey/block-1.json`.
Straße: Neuburger Straße von x -622 bis -540, mit beiden Gehwegen. Dazu der Kiesweg von der Straße zum Hof.

| Grundstück | Gebäude (amtliche Nummer `DEBY_LOD2_…`) | Anspruch |
| --- | --- | --- |
| 19a mit Garage und Gartenhaus | 3961925, 3962420, 107933274 | Eigene Modelle |
| 19 mit Garage, Pool, Terrasse | 3961926, 3962421 | Eigenes Modell oder von Hand geführt |
| 21, nordwestlich des Kieswegs | 3961927, 3962422, 101751690, 8606458, 8606459 | Von Hand geführt |
| 17, südöstlich der 19 | 3961923, 3962418, 107933379 | Von Hand geführt |
| 17a, südöstlich der 19a | 3961924, 3962419, 107933287 | Von Hand geführt |
| Fichtenblock, Wiese und Feldrand südwestlich | keine | Bestand nach Luftbild |

Alles außerhalb ist nur Hintergrund: Es muss stimmig aussehen, aber nicht aus der Nähe bestehen.

## Alle Blöcke

`data/bloecke.json` teilt die ganze Gemeinde in 29 Blöcke und hält den Stand fest. Die Karte im Spiel zeichnet sie von dort. **Wer an einem Block arbeitet, ändert seinen Eintrag im selben Pull Request:**

- `status`: `basic` (nur automatische Grundfassung), `progress` (in Arbeit) oder `done`. `done` erst, wenn alle drei Punkte oben erfüllt sind oder Dennis den Block abschließt.
- `done`, `open`: was schon steht und was noch fehlt, in wenigen Worten für Dennis.
- `label`, `ring`: Platz der Nummer und Umriss, x und z in Metern. Nachbarn teilen sich ihre Eckpunkte. `npm test` prüft, dass nichts überlappt oder fehlt.

Die Nummern geben die Reihenfolge an. Fest ist nur der Umriss von Block 1, alle anderen sind vorläufig: Die Grenzen laufen in der Mitte zwischen den Straßen, damit eine Straße mit den Häusern auf beiden Seiten zusammenbleibt. Bevor ein Block beginnt, wird sein Umriss geprüft.
