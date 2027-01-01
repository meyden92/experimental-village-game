# Ton und Oberfläche

## Quellenangaben

Alles Fremde im Spiel muss unter „Quellen“ stehen. Wer Texturen, Modelle oder Fotos einbaut, trägt sie in `data/quellen.json` ein: `title`, `author`, `license`, `licenseUrl`, `source`, bei Änderungen `note`. Die Aufnahmen erscheinen von selbst, ihre Angaben kommen aus `src/audio/samples.json`.

## Ton

| Klang | Herkunft |
| :-- | :-- |
| Pfoten, Landungen, Krallen, Umgeworfenes und Zerbrochenes, Mäuse, Flügel, Laub, Regen, Donner, Motoren bei Drehzahl, Reifen, Hupen, Menü, ein Teil der Katzenlaute | mit KI erzeugt, `src/audio/generated/` |
| Wind, Grillen, Motoren im Leerlauf, Fell, Warnrufe der Vögel | berechnet in `src/audio/synth.ts` |
| Vögel, Kirchturmuhr, Miauen, Schnurren | Aufnahmen von Wikimedia Commons |
| Erzähler | mit KI gesprochen, siehe [erzaehler.md](erzaehler.md) |

- **Belag:** Feste Körper nennen ihren Belag mit `footing` ([steuerung.md](steuerung.md)). Auf dem Gelände entscheidet die Bodenart aus `ground.png`, zugeordnet in `src/world/terrain.ts`.
- **Stimme der Katze:** E löst je nach Lage einen anderen Laut aus (`moodOf` und `CALLS` in `src/audio/calls.ts`): Miauen im Stehen, Gurren und kurze Miaus beim Laufen, Schnattern beim Beobachten von Vögeln und Mäusen, leises Miauen im Liegen, Klagen im Regen und im Wasser. Kein Laut kommt zweimal hintereinander. Kleine Katzen klingen höher. Maul und Kopf folgen der Länge des Lauts. Ein neuer Laut braucht nur einen Eintrag in `tools/audio/erzeugt.json` oder `schnitte.json` mit einem der Namen aus `CALLS`.
- **Vögel** singen rund um die Katze, im Dorf andere als im Moos. Häufigkeit, Lautstärke und Abstand stehen oben in `src/audio/ambience.ts`.
- **Wetter:** Der Donner kommt so viel später als der Blitz, wie der Schall braucht. Grillen zirpen in trockenen Nächten. Vögel singen vor Sonnenaufgang am meisten, nachts und im Regen kaum.
- **Autos:** Die drei nächsten sind zu hören (`src/audio/cars.ts`): der Motor nach Gang, Drehzahl und Last, die Reifen nach Tempo und Nässe. Beim Vorbeifahren sinkt der Ton.
- **Uhr:** St. Ludwig schlägt jede Viertelstunde der Spielzeit ([tag-und-wetter.md](tag-und-wetter.md)), beim Turm laut und mit der Entfernung leiser.

### Aufnahmen ändern

`npm run audio` schneidet, filtert und pegelt die Rohdateien aus `welt/ton/` nach `tools/audio/schnitte.json` und schreibt `src/audio/samples/` und `src/audio/samples.json` neu. Dafür braucht es ffmpeg. Die Rohdateien stehen nicht in Git; der Eintrag `commons` nennt den Dateinamen auf Wikimedia Commons, `raw` den Namen im Ordner. Wikimedia sperrt die Cloud-Container nach wenigen Downloads, vom Mac aus geht es mit Pausen.

### Erzeugte Klänge ändern

`npm run audio:erzeugt` schneidet die Rohdateien aus `/mnt/project-files/ton/erzeugt/` (oder einem Ordner als Argument) nach `tools/audio/erzeugt.json` und schreibt `src/audio/generated/` und `src/audio/generated.json` neu. Jede Rohdatei steht dort mit ihrer Eingabe und der Adresse bei fal.ai.

- Mehrere Spielarten eines Klangs liegen in einer Datei, `slices` nennt Beginn und Länge. `loop` läuft endlos.
- Die Lautstärke (`level`) passt zum berechneten Klang, den er ablöst. Darum gelten dieselben Werte im Spiel.
- Fehlt ein Klang oder lädt er noch, springt der berechnete aus `synth.ts` ein.
- Modell: ElevenLabs Sound Effects V3 auf fal.ai, 0,002 USD je Sekunde. Ein einzelnes Ereignis je Auftrag („One single …“) gelingt besser als mehrere in einer Datei. Jede Ausgabe steht vorher in [budget.md](budget.md).

Für Aufnahmen erlaubt sind CC0, gemeinfrei, CC BY und CC BY-SA. Dateien mit „nur nicht kommerziell“ oder „keine Bearbeitung“ passen nicht.

## Oberfläche

Die Gestaltung folgt deutschen Verkehrszeichen: Ortstafel für den Titel, Wegweiser für den gewählten Menüpunkt, Straßenschild im Spiel. Die Schrift ist DINish.

- `src/ui/menu.html` und `menu.ts`: Menü, Einstellungen, Steuerung, Quellen
- `src/ui/cat-editor.ts`: Seite „Katze gestalten“. Die Katze steht dabei echt im Spiel, die Kamera wechselt in den Modus `portrait`. Neue Auswahl oder Regler: Eintrag in `src/cat/look.ts` und Feld in `menu.html`.
- `src/ui/map-view.ts`: Karte; Orte darauf stehen in `data/orte.json`, Blöcke und ihr Stand in `data/bloecke.json` ([bloecke.md](bloecke.md))
- `src/ui/settings.ts`: Einstellungen, gespeichert im Browser. Ein neuer Regler braucht einen Eintrag in `DEFAULTS` und `RANGES` und ein Feld in `menu.html`, ein neuer Schalter einen in `DEFAULTS` und `SWITCHES`.
- `src/ui/key-hints.ts`: die wichtigsten Tasten oben links für neue Spieler. Was ausprobiert ist, wird abgehakt und verschwindet, der Stand bleibt im Browser gespeichert. H blendet alles aus und wieder ein. Bis zum ersten Teleport erklärt außerdem ein gelbes Schild auf der Karte, wie es geht.
- `src/ui/frame-rate.ts`: Bildrate unten rechts. „Längstes“ ist der längste Abstand zweier Bilder in der letzten halben Sekunde. Darunter stehen Uhrzeit und Wetter, bei einem Wechsel mit altem und neuem Wetter und Fortschritt in Prozent, und wie weiß oder nass der Boden ist. Mehr Werte zeigt `?stats`.
- `src/ui/travel.ts`: Teleportieren zum Ziel und „Zurück zum Hof“. Das Bild wird ausgeblendet, bis 250 m Umkreis geladen sind. `src/cat/landing.ts` sucht den nächsten freien Boden unter offenem Himmel, also nicht in Häusern, Hecken oder Gewässern. Neue Hindernisse, die weder Kollisionskörper noch `hedges` oder `waters` der Kachel sind, müssen dort ergänzt werden.

`npm run ui -- --gl` bedient alles einmal mit Tastatur, Maus und einem nachgestellten Gamepad. Mit `--part tastatur`, `--part gamepad`, `--part editor`, `--part teleport`, `--part meldung`, `--part jagd`, `--part voegel`, `--part himmel` oder `--part rundflug` läuft nur ein Teil, in der Cloud am besten gleichzeitig.
