# Bestand: was wirklich vor Ort steht

Der Ort wird in Blöcken fertig gebaut. Je Block hält `data/survey/block-<n>.json` fest, was auf dem Luftbild, im Höhenmodell und auf Straßenfotos zu sehen ist. Weichen Zielbild und Bestand voneinander ab, gilt der Bestand.

| Feld | Bedeutung |
| :-- | :-- |
| `id`, `kind`, `note` | Name, Art und Beschreibung |
| `ring`, `line` oder `at` mit `d` | Lage in Spielkoordinaten `[x, z]`; `d` ist der Durchmesser, `w` die Breite in Metern |
| `h` | Höhe über dem Boden in Metern, aus dem Höhenmodell oder der Schattenlänge |
| `clear` | Umkreis in Metern, in dem die Bäume der Kachel entfallen, weil das Luftbild dort nur die erfasste Pflanze zeigt |
| `color` | Farbe im Luftbild. Es ist hell belichtet: Nur das Verhältnis zweier Farben zueinander übernehmen. |
| `source` | `luftbild`, `hoehenmodell`, `strassenfoto` oder `dennis` (Ortskenntnis, geht allen anderen Quellen vor), auch kombiniert |
| `owner` | zuständiges Paket: `boden`, `haeuser`, `ausstattung` |

Was hier nicht steht, zeigt keine Quelle. Das gilt für Türen und Fenster aller Seiten, die nicht zur Neuburger Straße zeigen, auch für die ganze 19a.

## Genauigkeit

Das Luftbild hat 0,2 m je Bildpunkt, abgelesene Lagen stimmen auf etwa 0,3 m. Höhen unter 1 m sind im Höhenmodell verwischt und auf etwa 0,2 m genau. Ob eine dunkle Linie Zaun, Mauer oder schmale Hecke ist, lässt sich nicht immer trennen, dann steht es in `note`. Ein grüner oder olivfarbener Streifen neben dem dunklen Schatten ist eine Hecke, kein Zaun.

## Vergleichen

```bash
node tools/houses/look.ts --gl --size 1000x1000 --out shots oben:-594,110,-505.9:-594,0,-506:30.5
python tools/survey/draw.py data/raw/dop20/32668_5394.tif data/survey/block-1.json shots/vergleich.png -594 -506 30 shots/oben.png
```

Die Kamera steht dabei 110 m hoch und sieht 30 m weit nach jeder Seite. Die Straßenfotos (Mapillary, CC BY-SA) dienen nur zum Ansehen und kommen nicht ins Repo.
