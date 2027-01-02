# Entwicklung

Voraussetzung ist Node ab 22.18. Die Version von three.js bleibt auf r188 fest.

```bash
npm install
npm run dev        # Spiel im Browser
npm run build      # Typen prüfen und bauen
npm run lint       # Codeprüfung mit oxlint, rund zwei Sekunden
npm test
```

`npm run lint` meldet vor allem Dateien, die sich im Kreis gegenseitig laden, und Promises, auf die niemand wartet. Brauchen zwei Dateien einander, gehört das Gemeinsame in eine dritte (Beispiele: `src/houses/placing.ts`, `src/ground/near-cat.ts`); reine Typen (`import type`) zählen nicht. Läuft ein Promise absichtlich nebenher, steht `void` davor. Die Regeln stehen in `.oxlintrc.json`.

## Spielordner auf Mac und PC

Dennis testet in seinem Projektordner, einem Klon von `main`; auf dem Windows-PC ist das `S:\dev\village-game\spiel`. `npm start` hält ihn beim Spielen selbst aktuell. Nach jedem Merge bringt ihn außerdem der Thread, der gemergt hat, auf den neuen Stand:

```bash
npm run update     # main, Pakete, Kacheln und gepackte Texturen
```

In diesem Ordner nicht entwickeln und keine Branches wechseln; dafür gibt es eigene Klone. Klone am besten außerhalb des Spielordners anlegen. Unter `welt/` stören sie das Spiel nicht: `vite.config.ts` hält Vite von dort fern, sonst lädt es three.js doppelt und das Bild bleibt schwarz.

Wie das Spiel ins Netz kommt, steht in [veroeffentlichen.md](veroeffentlichen.md).

Die Kacheln stehen nicht in Git. Sie kommen als `welt/world.tar.gz` in den Ordner, mit `index.json` und `tiles/` auf oberster Ebene des Archivs. `npm run update` und `npm start` entpacken es nach `public/world/`, sobald sich die Datei ändert. Gepackt wird mit:

```bash
tar -czf world.tar.gz -C public/world .
```

Dieselbe Datei liegt für die Cloud unter `/mnt/project-files/karlshuld-geo/world.tar.gz`:

```bash
mkdir -p public/world && tar -xzf /mnt/project-files/karlshuld-geo/world.tar.gz -C public/world
```

## Adresszeile

| Schalter | Wirkung |
| :-- | :-- |
| `?gl` | WebGL 2 statt WebGPU |
| `?cam=<id>` | freie Flugkamera ab einem Punkt aus `data/cameras.json` (Ziehen dreht, WASD bewegt, R und F heben und senken) |
| `?course` | Testparcours statt der Welt, `?course=auto` läuft ihn von selbst ab |
| `?stats` | Bildrate, CPU- und GPU-Zeit, Zeichenaufrufe, Dreiecke |
| `?stufe=hoch` | Grafikstufe `mac` oder `hoch`, siehe [Grafikstufen](#grafikstufen); mit `?manual` sonst immer `mac` |
| `?pr=1` | Obergrenze für die Pixeldichte |
| `?scale=0.7` | Anteil der gerechneten Bildpunkte je Achse; sonst so viele Bildpunkte, wie die Grafikstufe erlaubt |
| `?uhr=22:30`, `?wetter=regen` | Uhrzeit und Wetter, siehe [tag-und-wetter.md](tag-und-wetter.md) |
| `?start=331,357` | Startplatz x, z statt des zufälligen Zuhauses, auf Wunsch mit Blickpunkt: `?start=331,357,340,350` |
| `?stimmung=dunst` | feste Stimmung ohne Uhr: `dunst`, `abend`, `regen` |
| `?ohne=verdeckung,kontakt` | lässt zum Messen Teile des Lichts weg: `verdeckung`, `kontakt`, `strahlen`, `wolkenschatten`, `bodennebel`, `hitze`, `spiegel`, `widerschein` (nur auf den hohen Stufen), `proben` (Schatten mit einer statt bis zu 30 Proben), `autos`, `voegel` (am Himmel), `insekten` oder `verdecktes` (zeichnet auch, was hinter anderem verschwindet) |
| `?autos` | fahrende Autos auch mit `?manual`, wo sie sonst fehlen, siehe [verkehr.md](verkehr.md) |
| `?sicht=300` | begrenzt die Sichtweite auf so viele Meter, geht der Wahl im Menü vor |
| `?verdecktes` | lässt Verdecktes auch mit `?manual` weg, wo sonst alles gezeichnet wird |
| `?manual` | zeichnet nur auf Anforderung, für die Skripte |

Tasten, Kollision und Kamera der Katze beschreibt [steuerung.md](steuerung.md), ihr Modell und ihre Bewegungen [katze.md](katze.md).

## Grafikstufen

Das Spiel hat zwei Stufen, die Werte stehen in `src/core/quality.ts`. Es wählt nach der Grafikkarte, der Spieler kann im Menü unter „Bild“ wechseln (gilt nach dem Neuladen).

| Stufe | Im Menü | Gedacht für | Stand |
| :-- | :-- | :-- | :-- |
| `mac` | Niedrig | 30 Bilder je Sekunde auf dem MacBook Air M5 | gemessen |
| `hoch` | Hoch | Karten ab etwa RTX 3060, 4060 oder 5060 | auf einer RTX 5090 in 4K nur grob gemessen: 46 bis 99 Bilder je Sekunde |

- Eine Einsparung, die man sehen kann, gehört nur in die Stufe `mac`. Was in allen Stufen gleich aussieht, braucht keine Stufe.
- Eigene Werte stehen beim eigenen Code: `const DROPS = { mac: 4000, hoch: 12000 }[quality.name]`. Die Stufe steht beim Laden fest, solche Konstanten dürfen ganz oben im Modul stehen.
- Entfernungen für gröbere Formen nehmen `quality.detail` mal, damit alles gemeinsam weiter reicht.
- Worker kennen die Stufe nicht, dort gilt immer `mac`. Was sie brauchen, kommt mit dem Auftrag.
- `hoch` auf dem Mac nur darauf prüfen, dass das Spiel startet und das Bild nicht schwarz ist: `?stufe=hoch`.

### Einstellungen im Menü

- **Schatten, Gras, Details in der Ferne** ersetzen einzelne Teile der Stufe (`assemble` in `quality.ts`), auch durch „Sehr niedrig“, das unter `mac` liegt. Sie gelten nach dem Neuladen, denn die Werte stehen in Konstanten.
- **Bildrate** ist die Obergrenze (30, 60, 120 oder keine) und zugleich das Ziel für die Auflösung; ohne Grenze zielt sie auf 60. Vorgabe ist 60 auf `mac` und keine Grenze auf `hoch`, dort gibt der Bildschirm den Takt vor. Beides wirkt sofort und steht in `App.pacing`.
- **Auflösung an die Bildrate anpassen**: Kommen die Bilder zu spät, rechnet das Spiel stufenweise weniger Bildpunkte, bis etwa zur Hälfte (`src/effects/pace.ts`). Hilft das nicht, weil die Zeit woanders hingeht, bleibt das Bild scharf. Prüfbilder und Messungen laufen immer in fester Auflösung.

### Sichtweite

„Alles“ ist die Vorgabe und zeigt das Bild ohne Grenze. Sonst endet der Kegel der Kamera bei 300, 600 oder 1200 m (`src/sky/sight.ts`), damit fällt alles dahinter bei jeder Schicht von selbst weg, die nach dem Blickfeld auswählt. Davor schließt sich der Dunst, auch vor dem unteren Rand des Himmels, damit nichts aufploppt. Himmel, Horizont, Sterne und Mond rücken mit vor die Grenze. Im Rundflug gilt immer die ganze Sicht. Die Wahl wirkt sofort; in Werkzeugen geht `?sicht=300`.

### Verdecktes

`src/effects/veil.ts` verkleinert die Tiefe jedes Bildes auf 48 x 30 Felder und holt sie von der Grafikkarte. Schichten, die selbst auswählen, fragen `app.hiding?.sphere(…)` oder `.box(…)`; Netze bis 160 m merkt sich `src/world/hideable.ts` und lässt ihnen den Schatten, so bei Zellen und Wahrzeichen. Das Ergebnis ist auf dem Mac etwa 0,2 s alt, darum legt `Shroud` die letzten beiden so, wie ihre Stellen von der jetzigen Kamera aus liegen. Was seither an Kanten aufgegangen ist, bleibt dabei leer und zählt als frei, ebenso alles hinter fahrenden Autos. Solange sich etwas in echtem Spiegelwasser spiegelt, wird alles gezeichnet; `covers(…)` weiß auch dann, was die Kamera selbst nicht sieht.

### Werte für Shader

Ein `uniform()` aus `three/tsl` gehört dem einzelnen Objekt: Ändert sich eine Zahl, gehen die Daten jedes Objekts neu zur Grafikkarte, ein `uniformArray()` sogar in jedem Bild für jedes Objekt. Was für alles im Bild gleich ist (Sonne, Wind, Lampen, Ort der Katze), kommt deshalb aus `src/core/shared.ts`:

- `shared()` für einzelne Werte, `sharedList()` für Listen, die sich in jedem Bild ändern
- `quietList()` für Listen, die sich selten ändern
- `uniform()` nur für Werte, die sich je Objekt unterscheiden (`onObjectUpdate`), für feste Werte und für Durchgänge über das ganze Bild

Puffer bekommen nie `setUsage(THREE.DynamicDrawUsage)`. three.js r188 schickt sie dann bei jedem Zeichnen ganz zur Grafikkarte, auch wenn sich nichts geändert hat: Im Hof von 19a waren das 18 MB in 760 Häppchen je Bild. `needsUpdate` nach einer Änderung genügt.

`src/core/calm-draws.ts` überspringt für Stehendes die volle Prüfung, die three.js bei jedem Zeichenaufruf macht, und schickt unveränderte Werte nicht noch einmal. Das gilt nur für Shader, deren Werte es alle kennt. Darum:

- Ein eigenes `onObjectUpdate()` hält alles mit diesem Material beim langsamen Weg. Liefert es für ein Objekt immer dasselbe, gehört es in `constantPerObject()`.
- Ein `onObjectUpdate()` mit einem Wahrheitswert gilt als unveränderlich (so meldet three.js in WebGL gedrehte Texturen). Dafür eine Zahl nehmen.

`repeat`, `offset` und `rotation` einer Textur müssen vor dem ersten Zeichnen gesetzt sein (`src/core/plain-uv.ts`).

## Bilder und Messung

```bash
npm run shot -- --gl                         # alle Kamerapunkte in WebGL 2
npm run shot -- --cam start-hof-katze        # ein Punkt, WebGPU
node tools/motion.ts "beet:-590.6,0.55,-511.3,-587.6,0.3,-512.7,45"   # Bildfolge mit 30 Bildern je Sekunde, zeigt Zittern und Schlieren
npm run compare -- shots/vorher shots/nachher   # zwei Bilderordner vergleichen, siehe unten
npm run course -- --gl                       # Katze im Testparcours, Bilder in shots/parcours
npm run ui -- --gl                           # Menü, Karte und Spiel mit Tastatur, Maus und Gamepad, Bilder in shots/oberflaeche
node tools/weather.ts --gl                     # schaltet mit V durch alle Wetterlagen, am Tag und in der Nacht, und meldet Fehler
node tools/reload.ts --gl                      # lädt das Spiel mehrmals neu und misst den Speicher von Tab und Grafikprozess
node tools/memory.ts --gl                      # springt im Kreis durchs Dorf; wächst der Speicher am selben Ort, bleibt etwas liegen
node tools/textures-per-shader.ts --gl hoch      # Texturen je Shader; über 16 bleibt das Bild in WebGPU leer. Nach neuen Bildeffekten oder Bodenmaterial
npm run meldungen                            # Fehler, die Dennis im Spiel gemeldet hat
npm run measure -- --scale 2 --out mac.json  # Leistung an allen Punkten
npm run ride -- --scale 2                    # Fahrt durch die Gemeinde, zählt Ruckler beim Nachladen
npm run ride -- --along "1900,740 2280,740"  # eigene Strecke als x,z, hier zum Museum
```

Alle Skripte starten Server und Browser selbst. Sie nehmen das Chromium der Cloud-Container, sonst das installierte Chrome. Bilder landen in `shots/`. Weitere Schalter: `--size 1600x900`, `--scale`, `--frames`, `--out`, `--query scale=0.5` für Schalter der Adresszeile. Fehler in der Browser-Konsole lassen sie scheitern.

`compare` ist zum Selbststarten gedacht, wenn eine Änderung das Bild an einer Stelle verändern könnte, an der sie es nicht soll. Kein Pflichtschritt: Eine Ansicht dauert in der Cloud rund zweieinhalb Minuten, also ein bis drei passende wählen. Beide Aufnahmen brauchen dieselben Schalter, zum Beispiel `npm run shot -- --gl --cam start-hof-katze --out shots/vorher`. Wo sich mehr als 0,2 % der Bildpunkte unterscheiden, entsteht in `shots/unterschied/` ein Bild mit den Stellen in Rot. Fehler, die nur in WebGPU auftreten, zeigen Bilder mit `--gl` nicht.

## Texturen

Alle größeren Texturen stehen in `src/core/texture-sets.ts` und kommen über `loadTexture(name)` ins Spiel. Neue bekommen dort einen Eintrag, statt sie selbst zu laden.

`npm run textures` packt sie nach `public/packed/` (nicht in Git, rund 500 MB). Die Grafikkarte behält sie dann in Blöcken und braucht ein Viertel des Speichers. `npm run update` und `npm start` packen von selbst, was fehlt oder sich geändert hat. Beim ersten Mal dauert das ein paar Minuten.

Zu jeder Datei entsteht `<name>.start.ktx2` mit einem Viertel der Kante, rund 6 % der Daten. Damit beginnt das Spiel, die großen Fassungen folgen nach dem Laden der Welt und ersetzen die kleinen im selben Textur-Objekt (`sharpenTextures`). Zwei Dinge sind dabei zu beachten: Eine feste Verkleinerungsstufe im Shader kommt aus `fixedLevel(map, bildpunkte)` statt aus einer Zahl, sonst passt sie nur zu einer der beiden Fassungen. Und mit `?manual`, also auf Prüfbildern und bei Messungen, lädt das Spiel gleich die großen.

Große Dateien, auf die der Start wartet, stehen in `src/core/preload.ts` und laden dadurch von Anfang an nebeneinander. Neue Modelle vor dem ersten Bild gehören dort hinein.

Der Dateiname trägt eine Prüfsumme der Bilder. Passt sie nicht mehr, lädt das Spiel die Bilder ungepackt. Es sieht also nie alt aus, braucht aber mehr Speicher. Der Boden ist ungepackt nur halb so fein (`looseSize`). Beim Vergleichen zweier Stände sollten beide gepackt oder beide ungepackt sein.

In der Cloud gibt es keine Grafikkarte. Dort immer `--gl` verwenden; Messwerte von dort sagen nur bei Zeichenaufrufen und Dreiecken etwas aus. Über Bildrate und WebGPU entscheidet der Mac.

`measure` hebt die Begrenzung auf die Bildschirmfrequenz auf. `Bild ms` ist der Abstand zweier Bilder, `GPU ms` die Zeit der Grafikkarte. Der Browser kann der Grafikkarte dabei vorauslaufen, deshalb zählt für `Ziel` der langsamere der beiden Werte (95. Perzentil). `--parts` zeigt, was jede Gruppe der Szene kostet, `--passes` die GPU-Zeit jedes Durchgangs (Schattenkarten, Szene, Bildeffekte; nur mit WebGPU). Eine zweite Messung mit `--size 160x90 --scale 1` trennt, was an Dreiecken hängt und was an Bildpunkten.

## Aufbau

`src/main.ts` hängt Bausteine an die `App`. Ein Baustein ist eine Funktion, die die `App` bekommt und `update` und `dispose` zurückgibt:

```ts
export const cat: SystemFactory = async (app) => {
  // Objekte anlegen und an app.scene hängen
  return { update: (dt) => {}, dispose: () => {} };
};
```

- `app.ground` liefert die Bodenhöhe. Das Gelände ersetzt sie, sobald es geladen ist.
- `app.world` hält die geladenen Kacheln. Was an Kacheln hängt, kommt als Schicht hinein, siehe [streaming.md](streaming.md).
- `app.colliders` enthält alles Feste außer dem Gelände. Wer Häuser, Zäune, Bäume oder Autos baut, meldet sie dort an.
- `app.draw` zeichnet ein Bild. Die Bildeffekte ersetzen sie durch ihre Pipeline.
- Zahlen, die das Aussehen bestimmen, stehen als Konstanten oben in der Datei.

Grundstücke und Straßenraum beschreibt [ausstattung.md](ausstattung.md).

Licht, Himmel und Bildeffekte beschreibt [licht.md](licht.md). Wer Häuser, Mauern oder andere große Körper baut, liest dort den Abschnitt „Für andere Pakete“.

## Ordner der Arbeitspakete

| Ordner | Paket |
| :-- | :-- |
| `src/core/`, `tools/*.ts`, `tools/lib/` | Grundgerüst |
| `tools/geo/` | Geodaten |
| `data/survey/`, `tools/survey/` | Bestand je Block aus Luftbild und Straßenfotos, siehe [bestand.md](bestand.md) |
| `docs/budget.md`, `docs/stil/` | Zielbilder und Stil |
| `src/world/` | Datenformate, Streaming und Leistung |
| `src/sky/`, `src/effects/` | Licht, Himmel, Bildeffekte |
| `src/houses/`, `tools/houses/` | Häuser-Generator, siehe [haeuser.md](haeuser.md) |
| `src/home/`, `tools/home/` | zufälliges Zuhause neuer Spieler, siehe [unfug.md](unfug.md) |
| `src/yard/`, `tools/yard/house/` | eigenes Modell der Neuburger Straße 19a |
| `src/yard/plants.ts`, `tools/yard/plants/`, `tools/yard/scene.py` | Gehölze in Block 1, siehe [gehoelze.md](gehoelze.md) |
| `src/cat/`, `tools/cat/` | Katze, Steuerung und Kamera |
| `src/flight/`, `data/rundflug.json` | Rundflug über das Dorf, siehe [rundflug.md](rundflug.md) |
| `src/hunt/`, `tools/hunt/` | Mäusejagd, siehe [spielmechanik.md](spielmechanik.md) |
| `src/mischief/`, `src/story/`, `tools/mischief/`, `data/unfug.json` | Unfug, Aufgaben und Geschichte, siehe [unfug.md](unfug.md) |
| `src/animals/`, `tools/tripo/` | Schafe und Modelle aus Tripo, siehe [tripo-muse.md](tripo-muse.md) |
| `src/ground/`, `tools/plants/`, `tools/yard/ground/` | Boden und Pflanzen, siehe [boden-und-pflanzen.md](boden-und-pflanzen.md) |
| `src/fields/`, `tools/fields/` | Felder und Feldraine, siehe [felder.md](felder.md) |
| `src/props/`, `tools/props/` | Grundstücke und Straßenraum |
| `src/traffic/`, `tools/traffic/`, `src/audio/cars.ts`, `src/night/beams.ts` | fahrende Autos, siehe [verkehr.md](verkehr.md) |
| `src/water/`, `tools/water/` | Seen, Teiche und Gräben, siehe [datenformate.md](datenformate.md#wasser) |
| `src/landmarks/`, `tools/landmarks/` | Wahrzeichen, siehe [wahrzeichen.md](wahrzeichen.md) |
| `src/report/`, `tools/reports.ts` | Fehler im Spiel melden, siehe [meldungen.md](meldungen.md) |
| `src/prints/` | Pfotenabdrücke, siehe [tag-und-wetter.md](tag-und-wetter.md) |
| `src/night/`, `src/weather/`, `src/sky/clock.ts`, `day.ts`, `cycle.ts` | Tag, Nacht und Wetter, siehe [tag-und-wetter.md](tag-und-wetter.md) |
| `src/airlife/`, `tools/airlife/` | Staub, Mücken und Falter, siehe [leben-in-der-luft.md](leben-in-der-luft.md) |
| `src/narrator/`, `tools/narrator/` | Erzähler, siehe [erzaehler.md](erzaehler.md) |
| `src/audio/`, `src/ui/`, `tools/audio/`, `tools/map/` | Ton und Oberfläche, siehe [ton-und-oberflaeche.md](ton-und-oberflaeche.md) |
