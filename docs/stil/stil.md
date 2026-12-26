# Stilblatt Karlshuld

Stand 26.12.2026. Gilt als Grundlage für den Bau: rot getigerte Katze, Hauptlicht 5. Juni, 18:10 Uhr. Von Claude festgelegt, Dennis kann beides noch ändern. Zielbilder liegen in `bilder/`, die Originale in 2K und die Rohbau-Renderings im Projektordner unter `karlshuld-stil/`.

## Grundsatz

Fotorealistisch und bewohnt. Karlshuld ist ein flaches Straßendorf im Donaumoos: gerade Straßen, weiter Himmel, schwarze Torferde, gewöhnliche Wohnhäuser. Keine Berge, keine Alpenfolklore, keine Personen, keine lesbaren Namen, Kennzeichen oder Firmenlogos.

Die Zielbilder entstanden aus echten Renderings der amtlichen Gebäude- und Geländedaten. Lage, Größe und Dachform der Häuser stimmen deshalb im Rahmen dieser Daten.

## Die 8 Orte

Kamerapunkte: `data/cameras.json`, Einträge `ort-1` bis `ort-8` (Position und Ziel als x, Höhe über Boden, z; Spielkoordinaten). Kamerahöhe 0,55 m, vertikaler Bildwinkel 60 Grad.

| Bild | Fassade belegt durch | Was erfunden ist oder abweicht |
| --- | --- | --- |
| ort-1-hof-19a | Luftbild (Dach, Solarfläche, Hof) | Fenster, Tür, Garagentor, Zaun, Tonnen; Hecke rechts |
| ort-2-neuburger-strasse | Luftbild | alle Fassaden, Vorgärten, Laternen |
| ort-3-wiese-hinter-19a | Luftbild | Gartenseite; das Nachbardach rechts der 19a ist in Wirklichkeit dunkelgrau, im Bild braun |
| ort-4-rathaus | Foto des Rathauses | Nachbarhäuser links |
| ort-5-st-ludwig | Foto der Kirche | Haus rechts daneben, Vegetation |
| ort-6-christuskirche | Fotos von Kirche und Allee | Bildausschnitt folgt dem Foto, nicht genau dem Kamerapunkt; der Pavillon links ist kaum zu sehen |
| ort-7-schule | Luftbild | gesamte Fassade |
| ort-8-donaumoos | Luftbild (Weg, dunkler Acker, Wiese) | Wassergraben links, Kartoffeln, Pfosten |

Bei Widerspruch gelten die Geodaten, nicht das Zielbild. Das gemalte Bild gibt Material, Licht und Detaildichte vor.

## Licht

Hauptstimmung: klarer Abend Anfang Juni, 18:10 Uhr Sommerzeit. Das Spiel startet zurzeit mit der tieferen Sonne von `dunst`, weil Block 1 darauf abgestimmt ist.

- Sonnenrichtung (zur Sonne) in Spielkoordinaten: -0,889 / 0,454 / -0,062. Höhe 27 Grad, Azimut rund 274 Grad.
- Warme Sonne, kühler Schatten mit sichtbarem Licht aus der Umgebung. Schatten nie schwarz.
- Schattenkanten nahe am Objekt scharf, mit der Entfernung weicher.
- Leichter Dunst ab etwa 300 m, helle Horizontlinie, blauer Himmel mit dünnen Wolken.
- Tiefenunschärfe nur in der Ferne und schwach. Bloom nur auf echten Glanzstellen.

Varianten am Hof 19a: `licht-sonnenuntergang`, `licht-nach-regen`, `licht-blaue-stunde`. Regen und blaue Stunde zeigen nur die Stimmung: Das Bildmodell hat dort die harten Sonnenschatten des Ausgangsbildes stehen lassen, was physikalisch falsch ist.

## Farben

Am Bildschirm gemessen, also mit Licht. Keine Albedo-Werte: Für Materialien neutraler und ohne Sonnenanteil ansetzen.

| Fläche | Farbe |
| --- | --- |
| Heller Putz in der Sonne | #ede0cd |
| Heller Putz im Schatten | #645d4e |
| Rathausputz in der Sonne | #e8d8ad |
| Rotbraune Ziegel | #9d664c |
| Kies | #8f8053 |
| Betonpflaster | #847768 |
| Asphalt in der Sonne | #837565 |
| Torferde | #121313 |
| Himmel oben | #84a8cd |
| Himmel am Horizont | #eaebe5 |
| Fell der roten Katze | #c98543 |

Dachfarben: Von 404 Wohnhäusern im Ortskern wirken im Luftbild rund die Hälfte grau bis anthrazit, gut ein Drittel rot bis orange, der Rest braun. Grobe Automatik; Solaranlagen und Schatten zählen teils als grau. Pro Haus die Farbe aus dem Luftbild nehmen.

## Haustypen

Bilder: `haustypen-wohnhaeuser.jpg` und `haustypen-nebengebaeude.jpg` (von links nach rechts, oben zuerst). Die Zuordnung nutzt die Gebäudedaten; Grundlage ist eine Auswertung von 1.614 der 2.004 Wohngebäude. Baujahre stehen in keinem Datensatz und sind nur Stilbezeichnungen.

| Typ | Merkmal in den Daten | Aussehen |
| --- | --- | --- |
| W1 Siedlerhaus | Satteldach, Traufe unter 3,8 m, Dach ab etwa 45 Grad | Tonziegel, kleine Fenster, Holzläden, cremefarbener Putz |
| W2 Haus der 70er | Satteldach, Traufe 3,8 bis 5 m, Dach braun oder grau | Betonsteine, breite Fenster, Rollläden, schlichter Holzbalkon |
| W3 Haus der 90er | Satteldach, Traufe 3,8 bis 5 m, Dach rot bis orange | gelblicher Putz, weiße Fenster, Gaube nur wenn in den Daten |
| W4 Zweigeschosser | Satteldach, Traufe über 5 m | flacheres Dach, regelmäßige Fensterreihen, Eingangstreppe |
| W5 Stadtvilla | Walm- oder Zeltdach | Anthrazit, weißer Putz, dunkle Fensterrahmen |
| W6 Doppelhaus | zwei aneinandergebaute Wohngebäude, ähnliche Höhe | gespiegelt, zwei Putzfarben, Glasvordächer |
| N1 Garage mit Satteldach | Nebengebäude, klein, Satteldach | Dach wie das Haupthaus, Sektionaltor |
| N2 Flachdachgarage | Nebengebäude, klein, Flachdach | graue Schwingtore, Blechkante |
| N3 Carport | Objektart 51009_1610 | Holzpfosten, flaches Pultdach |
| N4 Scheune | Nebengebäude, groß, Satteldach, altes Ziegelrot | Ziegelsockel, dunkle Bretter, Schiebetor |
| N5 Halle | Nebengebäude ab etwa 250 m² | Trapezblech, flache Neigung, oft Solar |
| N6 Gartenhaus | sehr klein, unter etwa 20 m² | Bretter, Dachpappe |

Verteilung der Hauptdächer: Satteldach 85 Prozent, Walmdach 8 Prozent. Satteldächer haben im Mittel 128 m² Grundfläche, 4,0 m Traufe, 8,6 m First und 38 Grad Neigung. 573 haben eine Traufe unter 3,8 m, 722 zwischen 3,8 und 6,5 m, 77 darüber. Achtung: Das Feld `Dachneigung` misst gegen die Senkrechte; die übliche Neigung ist 90 minus Wert. Die Grenzen in der Tabelle sind gesetzt, nicht aus den Daten bewiesen.

## Katze

Drei Entwürfe: `katze-a-braun-getigert`, `katze-b-rot-links`, `katze-c-schwarz-weiss`. Empfohlen ist B. Für B gibt es vorn, hinten, links, rechts und eine Laufpose aus Sicht der Spielkamera.

Hinweise für das 3D-Modell: Schulterhöhe 25 cm. Der Rumpf ist in den Bildern etwas kräftig, für Sprung und Schleichen eher schlanker modellieren. Weiß sind Kinn, Latz und die Vorderpfoten; der Schwanz ist geringelt. Die Ansichten sind einzeln erzeugt, das Fellmuster stimmt zwischen ihnen nicht auf jeden Streifen überein. Führend ist die linke Seite.

## Quellen und Lizenzen

- Geodaten und Luftbild: Bayerische Vermessungsverwaltung – www.geodaten.bayern.de, CC BY 4.0, bearbeitet.
- Rathaus: „AIMG 1978 Karlshuld Rathaus.jpg“, Xocolatl, CC BY-SA 4.0, Wikimedia Commons.
- St. Ludwig: „AIMG 1981 Karlshuld St Ludwig.jpg“, Xocolatl, CC BY-SA 4.0, Wikimedia Commons.
- Christuskirche und Allee: „Christuskirche.Karlshuld.JPG“ und „Allee.Christuskirche.JPG“, Manfi.B., CC BY-SA 3.0 oder GFDL, Wikimedia Commons.

Die Fotos dienten als Vorlage für die Bilder ort-4, ort-5 und ort-6. Diese drei nicht als Textur ins Spiel übernehmen und nur mit Nennung und unter gleicher Lizenz veröffentlichen.
