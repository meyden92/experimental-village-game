# Bestand: was wirklich vor Ort steht

Der Ort wird in Blöcken fertig gebaut. Je Block hält `data/survey/block-<n>.json` fest, was auf dem Luftbild, im Höhenmodell und auf Straßenfotos zu sehen ist. Weichen Zielbild und Bestand voneinander ab, gilt der Bestand.

| Feld | Bedeutung |
| :-- | :-- |
| `id`, `kind`, `note` | Name, Art und Beschreibung |
| `ring`, `line` oder `at` mit `d` | Lage in Spielkoordinaten `[x, z]`; `d` ist der Durchmesser, `w` die Breite in Metern |
| `h` | Höhe über dem Boden in Metern, aus dem Höhenmodell oder der Schattenlänge |
| `clear` | Umkreis in Metern, in dem die Bäume der Kachel entfallen, weil das Luftbild dort nur die erfasste Pflanze zeigt |
| `step` | bei `trees`: Abstand der Stämme in Metern. Füllt einen geschlossenen Bestand zwischen den Bäumen der Kachel auf |
| `color` | Farbe im Luftbild. Es ist hell belichtet: Nur das Verhältnis zweier Farben zueinander übernehmen. |
| `source` | `luftbild`, `hoehenmodell`, `strassenfoto` `foto` (andere freie Fotos) oder `dennis` (Ortskenntnis, geht allen anderen Quellen vor), auch kombiniert |
| `unsure` | `true`: Art oder Verlauf ist im Luftbild nicht eindeutig, der Grund steht in `note`. Vor dem Bauen nachsehen, im Zweifel weglassen. |
| `building` | Nummer des Gebäudes in den Kacheln, wenn der Eintrag das ganze Dach oder Haus meint |
| `ground` | Bodenart aus `src/ground/kinds.ts`, die der Fläche am nächsten kommt (alle außer Block 1) |
| `owner` | zuständiges Paket: `boden`, `haeuser`, `ausstattung` |

`remove` neben den Einträgen nennt Hecken (`hedge`), Sträucher (`shrub`), Bäume (`tree`) und Fußwege (`path`) der Kacheln, die es vor Ort nicht gibt. Eine Reihe sehr schlanker Bäume in einer Wiese ist meist eine Freileitung im Höhenmodell. `road` macht aus einer Asphaltstraße eine Zufahrt ohne Bordstein und Gehweg, dort gilt die erfasste Fläche. `drive` unterbricht eine Zufahrtslinie im Umkreis `r` (5 m), damit Hecken und Bäume dort stehen bleiben. Die Regeln stehen in `surveyRoads` in `src/world/survey.ts`.

Gehwege nach dem Luftbild stehen in `data/gehwege.json`: je Straßenstück (`id` und bisheriges Paar `was`) die Breite links und rechts in Linienrichtung (`walk`). Die Kacheln hatten dort oft das Pflaster der Höfe oder den Grünstreifen für einen Gehweg gehalten. Ohne Gehweg entfallen auch Bordstein und Rinne.

Straßenteile, die in den Kartendaten fehlen: Flächen mit `strasse-gr`, `mittelinsel` oder `gruenstreifen` in der `id` schneiden Gehweg und Radweg aus. `island` ist eine Verkehrsinsel mit Bordstein, daneben bleiben mindestens 3,7 m Fahrbahn; das Beet darin ist eine eigene Fläche. `roadway` ist zusätzliche Fahrbahn, etwa ein Parkstreifen. `centerline` ist die gemalte Mittellinie aus dem Luftbild, wo die amtliche Straßenlinie daneben liegt: Die Hauptstraße rückt darauf, an den Enden läuft sie auf 10 m in ihren amtlichen Verlauf zurück. `marking` mit `paint` wird weiß auf die Fahrbahn gemalt, `w` ist die Breite, `dash` Strich und Lücke in Metern, ohne `dash` ist die Linie durchgezogen. In 7 m Umkreis entfällt die gemalte Mittellinie der Straße. In `data/survey/mittellinien.json` gibt es auch Nebenstraßen ohne Farbe (`nebenstrasse-*`): Ihre Mitte und Breite sind aus den Rändern im Luftbild gemessen.

Linien außerhalb der Fahrbahn nennen in `paint` ihre Art: `turf` weiß auf Sportrasen (dort werden auch die Halme weiß), `court` weiß auf Kunststoff, `yellow` verblasst gelblich auf Kunststoff, `stone` heller Streifen im Pflaster, `seam` dunkle Fuge zwischen Stellplätzen, `white` weiße Farbe auf Pflaster, `mint` türkisgrüne Fläche auf Pflaster (`w` ist dann die Breite der Fläche). Erde (`soil`), deren `color` hell ist, wird zur trockenen Bodenart `earth`, außer in Beeten und Gärten. Bodenarten für Sportplätze: `tartan` ist roter Kunststoff, `clay` die Asche der Tennisplätze (wo das Luftbild blass ist, staubig hell), `pitch` kurz gemähter, dichter Rasen mit Mähbahnen und ohne Kräuter.

Heller Schotter von Fußwegen heißt `gravel-white`, heller Baustellensand `sand`. Ein Becken (`pool` mit `ring`) bekommt mit `"hole": true` ein echtes Loch im Boden, 0,35 m größer als sein Ring. Das erst setzen, wenn ein Modell mit Wänden und Wasser das Loch füllt.

Wo ein sicherer Gegenstand der Ausstattung eingetragen ist, fallen außer in Block 1 niedrige Sträucher der Kacheln von selbst weg: Das Höhenmodell hält Autos, Becken und Schuppen für Büsche.

Bäume und Sträucher (`tree`, `shrub`) und Hecken (`hedge`) setzt `src/world/survey.ts` in allen erfassten Blöcken an die Stelle der Kachelpflanzen. `shrubs` füllt seinen Umriss mit Büschen und räumt die Bäume der Kachel darin weg, `trees` lässt sie stehen und beschreibt nur, außer mit `step`. Nadelbäume tragen `fichte`, `kiefer` oder `konifere` in der `id`. Ein `birke` in der `id` macht daraus eine Birke, ein `linde` eine Linde, die Art aller anderen Laubbäume wählt die Lage.

Laubbäume mit dichter Krone hielt die Erkennung der Kacheln oft für Nadelbäume. `data/laubbaeume.json` nennt ihre Orte (x, z), ausgewählt nach Kronenform, Neigung der Krone im Höhenmodell und Farbe im Luftbild. `src/world/broadleaves.ts` ändert die Art beim Laden, auch in der Fernsicht.

Schilf (`reed`) steht entlang einer `line`, `w` breit und `h` hoch, im Wasser vom Spiegel aus gemessen. `src/ground/reeds.ts` pflanzt es.

| Block | Einträge | Gebiet |
| :-- | :-- | :-- |
| 1 | 113 | Hof der 19a, 17 bis 21, Straße davor |
| 2 | 231 | 23 bis 31b und 28 bis 30a mit Reitanlage |
| 3 | 240 | 7 bis 15a, 14 bis 26b, Siedlung 2 |
| 4 | 449 | Augsburger Straße 4 bis 20 und 5 bis 15 mit Markt, Werkstatthof und Straßenraum |
| 5 | 701 | Kreisverkehr, Neuburger Straße 1 bis 12a, Bürgermeister-Seitle-Straße, Ingolstädter Straße 3 bis 5a, Hauptstraße 1 bis 12, Augsburger Straße 1a bis 3a, Baugebiet und Wiese |
| 6 | 601 | Kindergartenstraße: Grund- und Mittelschule, Mehrzweckhalle, Spielpark, Kindergärten 2, 3, 14 und 16, Wohnhäuser 20 bis 27, Sportplatz mit Vereinsheim, Stockbahn, Festplatz |
| 7 | 1038 | Hauptstraße 9 bis 47a und 14 bis 46b: Höfe, Lagerhaus, Klosterwirtschaft, Einkaufsmarkt mit Parkplatz und Koppeln, westliche Hallen |
| 8 | 1049 | Hauptstraße 49 bis 75e und 50 bis 80: Umgebung von Rathaus und St. Ludwig, Bauhof, Höfe, Lagerplätze, Hallen, Teich mit Gehege |
| 9 | 1584 | Hauptstraße 77 bis 113a und 82 bis 110a: Baustoffhof, Lagerhof mit Solarhallen, Supermarkt mit Parkplatz und Spielplatz, Höfe, Koppeln, Pferdehof, Baumreihe |
| 10 | 1442 | Siedlung, Birkenweg, Eschenweg, Buchenweg 8 bis 10a, Bürgermeister-Geier-Straße 4 bis 13, Neuburger Straße 30c: Höfe, Gärten, Schwimmbecken, Hofstelle mit Solarhallen, Spielplatz, Baustraße im Neubaugebiet |
| 11 | 1150 | Neuburger Straße 32a bis 55 und Untere Achstraße 2, Bürgermeister-Geier-Straße 1: Höfe, Gärten, Betriebshof 39, Halle 44, Baustelle 37, Reitstall mit Sandplatz, Trabbahn, Reitplatz, Koppeln und Feldwege |
| 12 | 1322 | Untere Achstraße 1 bis 26, Südseite von Am Graben, Ahornweg 13 bis 22: Höfe, Gärten, Schwimmbecken, Autos, Wiesen und das Gehölz am Feld |
| 28 | 640 | Ahornweg 1 bis 12 und Erlenweg: Höfe, Gärten, Schwimmbecken, Autos und zwei Wendekreise mit Baum |
| 29 | 1158 | Untere Achstraße 27 bis 62 und Nordseite von Am Graben: Höfe, Gärten, Schwimmbecken, Autos, Baustelle, Wäldchen und Lagerplatz am Feldweg |
| `ortsbauten` | 85 | Rathaus, Kirchplatz, Dorfplatz, Bank, Christuskirche und Tennisplätze, je mit eigenen Grenzen: Böden, Linien, Bäume, Sträucher und Hecken |
| `ergaenzungen` | 230 | Einzelne Stellen in Blöcken ohne vollständigen Bestandsplan: Schwimmbecken, Teich, Terrassen, falsche Straßenstücke. `rasen-*` ist Gras, wo die Kachel Pflaster oder Erde las, `langhecke-*` sind Hecken an Straßen, die der automatischen Suche entgangen waren. Regeln und Zufall gelten dort weiter |
| `gruenstreifen` | 977 | Grün zwischen Fahrbahn und Gehweg im ganzen Ort, aus dem Luftbild erkannt. Die Straßendaten kennen dort nur einen durchgehenden Gehweg |
| `mittellinien` | 461 | Gemalte Mitte der Hauptstraßen außerhalb der fertigen Blöcke, gut 12 km, samt Leitlinien im gemessenen Takt (3 m Strich und 6 m Lücke im Ort, 4 und 8 m außerhalb) und Randlinien. Die amtliche Straßenlinie liegt bis zu 2,8 m daneben. `w` an der Mittellinie ist die Breite der Fahrbahn, `land` eine Landstraße: Dort reicht das Gras bis an den Asphalt, ohne Bordstein |
| `hecken` | 3205 | Hecken an Grundstücksgrenzen in Blöcken ohne Bestandsplan, automatisch aus Luftbild (grün) und Höhenmodell (0,45 bis 3,4 m) gelesen, je Kachel eine Gruppe. Einzelne Büsche auf ihrer Linie gehen darin auf (`absorbs` in `survey.ts`). Die `baum-*` füllen Lücken in Wäldern und Baumreihen, wo das Höhenmodell Kronen zeigt und die Kachel keinen Baum hat. Die `busch-*` sind Büsche von 0,9 bis 4,5 m Höhe an Böschungen, Seeufern und in Gärten aus denselben Quellen |
| `vorgaerten` | 2703 | Plattenwege zur Haustür, Staudenbeete und niedrige Büsche an der Straße im ganzen Ort außer Block 1. Erzeugt von `node tools/survey/vorgaerten.ts`, nicht von Hand ändern. Was das Luftbild nicht zeigt, steht mit `source: vermutung` darin |
| `gewerbe` | 142 | Parkplatz am Netto außerhalb der erfassten Blöcke: Böden, Trennstriche und geparkte Autos. Die Autos selbst stehen in `data/props/gewerbe.json` |
| `haus-im-moos` | 123 | Freilichtmuseum in Kleinhohenried: nur Böden und Baumarten |

Was hier nicht steht, zeigt keine Quelle. Das gilt für Türen und Fenster aller Seiten, die nicht zur Neuburger Straße zeigen, auch für die ganze 19a.

## Genauigkeit

Das Luftbild hat 0,2 m je Bildpunkt, abgelesene Lagen stimmen auf etwa 0,3 m. Höhen unter 1 m sind im Höhenmodell verwischt und auf etwa 0,2 m genau. Ob eine dunkle Linie Zaun, Mauer oder schmale Hecke ist, lässt sich nicht immer trennen, dann steht es in `note`. Ein grüner oder olivfarbener Streifen neben dem dunklen Schatten ist eine Hecke, kein Zaun.

## Vergleichen

```bash
node tools/houses/look.ts --gl --size 1000x1000 --out shots oben:-594,110,-505.9:-594,0,-506:30.5
python tools/survey/draw.py data/raw/dop20/32668_5394.tif data/survey/block-1.json shots/vergleich.png -594 -506 30 shots/oben.png
```

Die Kamera steht dabei 110 m hoch und sieht 30 m weit nach jeder Seite. Die Straßenfotos (Mapillary, CC BY-SA) dienen nur zum Ansehen und kommen nicht ins Repo.
