# Tag, Nacht und Wetter

Das Spiel beginnt am 5. Juni um 19:30 Uhr in der Stimmung `dunst`. Danach laufen Uhr und Wetter von selbst. Im Menü unter „Zeit und Wetter“ stellt man beides und die Länge eines Tages (48 echte Minuten, 0 hält die Uhr an). `N` stellt eine Stunde vor, `V` schaltet das Wetter weiter.

| Adresszeile | Wirkung |
| :-- | :-- |
| `?uhr=22:30` oder `?uhr=22.5` | Uhrzeit beim Start |
| `?wetter=regen` | festes Wetter: `klar`, `wolkig`, `bedeckt`, `niesel`, `regen`, `gewitter`, `nebel`, `schnee` |
| `?stimmung=dunst` | feste Stimmung aus [licht.md](licht.md), Uhr und Wetter stehen still |

Auf Prüfbildern (`?manual`) steht alles still, solange weder `uhr` noch `wetter` angegeben sind. `npm run shot -- --gl --himmel 23:30/regen --himmel 5:40/nebel` macht jede Ansicht einmal je Zeit und Wetter, mit einem einzigen Start. Schnee kommt im Juni nur auf Wunsch.

## Aufbau

| Datei | Aufgabe |
| :-- | :-- |
| `src/sky/clock.ts` | Uhr, Stand von Sonne, Mond und Sternen über Karlshuld |
| `src/sky/day.ts` | Licht zu jeder Sonnenhöhe aus Stützstellen, Mondlicht, und `cloudOver`, das Wetter darüberlegt |
| `src/sky/cycle.ts` | `DayCycle` lässt beides laufen und stellt Licht, Laternen, Fenster und Wind danach |
| `src/sky/night-sky.ts` | 4015 Sterne aus `public/sky/sterne.bin` und der Mond mit seiner Phase |
| `src/night/lamps.ts` | Licht aller Laternen, leuchtende Köpfe und Lichthöfe |
| `src/night/lamp-shadow.ts` | Schattenkarten der nächsten Laternen, alle in einem Bild |
| `src/night/windows.ts` | Licht hinter Fenstern: welcher Raum wann hell ist und in welcher Farbe |
| `src/night/level.ts` | Aufwand je Grafikstufe |
| `src/weather/weather.ts` | Wetter als Zustand, Übergänge, Blitze |
| `src/weather/falling.ts` | Regen, Schnee und Spritzer in einem eigenen Bild nach der zeitlichen Glättung |
| `src/weather/surface.ts` | Schnee und Nässe auf allen `MeshStandard`-Materialien |
| `src/weather/ground-fog.ts` | flacher Bodennebel am Morgen |
| `src/weather/heat.ts` | flimmernde Hitze über Straßen |
| `src/weather/land-map.ts` | grobe Karte von Bodenhöhe, offenem Land und heißem Boden für Nebel und Hitze |
| `src/weather/air.ts` | Uniforms für Wind, Regen und Schnee |
| `src/roofs/` | Rauch aus Schornsteinen und tropfende Dachrinnen |
| `src/prints/` | Pfotenabdrücke der Katze im Schnee und nasse Tapser auf hartem Boden |

## Pfotenabdrücke

Hebt eine Pfote ab, bleibt ihr Abdruck liegen (`PawPrints`, alle in einem Zeichenaufruf, höchstens 1024). `Tread` rechnet ohne Szene, wie nass jede Pfote ist und was sie hinterlässt:

- **Schnee:** eine Mulde mit Zehen, Ballen und Wulst, sobald die Decke dicht genug ist. Bei Schneefall ist sie nach gut vier Minuten zugeschneit, beim Tauen verschwindet sie mit der Decke. Unter Dächern liegt kein Schnee, dort bleiben nasse Tapser.
- **Nass:** Pfützen, Bäche, Schnee und nasser Belag machen Pfoten nass. Jeder Schritt auf hartem Boden ist schwächer als der davor, nach etwa zwölf je Pfote ist Schluss, und jeder Tapser trocknet in knapp einer Minute. Wiese und Erde zeigen nichts und streifen die Pfoten ab.

Pfützen haben mit `pools` einen eigenen Stand neben `wetness`: Nach dem Regen trocknet der Belag in zweieinhalb Minuten, die Pfützen stehen noch etwa sechs. `puddleAt()` rechnet dieselbe Pfütze wie `soak()` im Shader; wer das eine ändert, ändert auch das andere.

`node tools/cat/spuren.ts --gl --out <Ordner>` lässt die Katze im Spiel durch Schnee und Pfützen laufen und macht Bilder mit und ohne Spuren (in der Cloud rund 20 Minuten).

## Wolkenschatten

Die schweren Wolken (`mood.heavy`) werfen Schatten auf Felder, Dächer und Straßen. Himmel und Boden lesen dieselbe Formel (`heavyDensity` in `src/sky/sky-dome.ts`): Verdeckt eine Wolke die Sonnenscheibe, steht auch die Kamera im Schatten. Die Wolken ziehen mit `air.travel`, also mit dem Wind. Bei klarem Himmel, unter geschlossener Decke und nachts gibt es keine Schatten (`sunlight.cloudShade`). Gerechnet wird einmal je Bildpunkt in `src/effects/pipeline.ts`, das kostet die Materialien keine Textur. `?ohne=wolkenschatten` schaltet sie ab.

## Bodennebel

Nach klaren, ruhigen Nächten liegt etwa von 3 bis 8 Uhr eine flache Nebelschicht über Wiesen, Feldern und Gräben, aus der Bäume und Dächer ragen. Beim Wetter `nebel` liegt sie zu jeder Zeit. Regen, Schnee und kräftiger Wind vertreiben sie (`groundFogAt` in `src/sky/day.ts`). Zwischen Häusern bleibt nur ein Rest, und um die Kamera herum ist sie dünn, damit die Katze zu sehen bleibt. Woher Bodenhöhe und offenes Land kommen, steht in einer groben Karte von knapp 2 km Breite, die mitläuft (`LandMap`). `?ohne=bodennebel` schaltet ihn ab.

## Flimmernde Hitze

An sonnigen Mittagen, etwa von 10:30 bis 16:30 Uhr, zittert das Bild ab 40 m Entfernung knapp über dem Boden, am stärksten über Straßen und Pflaster (`src/weather/heat.ts`, Stärke aus `heatAt` in `src/sky/day.ts`). Weit hinten spiegelt der Asphalt in flachem Blick den Himmel und sieht nass aus. Der Versatz geschieht nach der zeitlichen Glättung, sonst verwischte er. `?ohne=hitze` schaltet das Flimmern ab.

## Laternen

`npm run props` schreibt am Ende `public/night/lamps.json` mit allen Laternen und `lamps.bin`: je Laterne in 128 Richtungen Abstand und Höhe der ersten Hauswand (`tools/props/lamps.ts`). Damit fällt kein Licht durch Häuser, auch ohne Schattenkarte. Die nächsten Laternen haben zusätzlich echte Schattenkarten, in denen Bäume, Zäune und die Katze stehen.

Auch die Lampen neben den Haustüren erhellen Wand und Boden, bis 9 m weit und nur vor ihrer Wand. Ihre Orte stehen in `public/night/doors.json`. Nach Änderungen an Häusern oder Türen: `node tools/houses/doors.ts` (einige Minuten).

Es gibt nur ein einziges Licht für alle Laternen. Ein Raster von 10 m sagt jedem Bildpunkt, welche ihn erreichen. Zusätzliche `PointLight` oder `SpotLight` bitte nicht anlegen: Jedes kostet jeden Bildpunkt Zeit, und mit Schatten je eine der 16 erlaubten Texturen. Wer Licht einer Laterne an einem Punkt braucht, etwa für Teilchen, nimmt `LampField.shine`.

## Rauch und Dachrinnen

- **Rauch:** `heating.ts` sagt, wie viel geheizt wird: an klaren Morgen zwischen etwa 4:30 und 9:30 Uhr, bei Schnee den ganzen Tag. Jeder Schornstein hat eine feste Zahl, danach fangen immer dieselben Häuser zuerst an. Die Fahne ist ein Band aus weichen Schwaden (`smoke.ts`), das mit `air.wind` nach Osten zieht.
- **Rinnen:** Solange Wasser auf den Dächern steht (`RoofWater`, gut vier Minuten nach dem Regen und wenn Schnee schmilzt), tropft jede Rinne in der Nähe an festen Stellen, nach und nach langsamer. Tropfen fallen bis auf das nächste Dach, Pflaster oder den Boden und zerspringen dort (`drips.ts`).

Beides zeichnet das Bild von Regen und Schnee über `Falling.join` mit. Die Orte stehen in `public/roofs/roofs.bin`. Nach Änderungen an Häusern: `node tools/roofs/build.ts` (3 bis 4 Minuten). `?ohne=daecher` lässt beides weg, die Mengen je Grafikstufe stehen in `src/roofs/level.ts`.

## Für andere Pakete

- **Eigene Schichten unter Schnee und Regen:** `MeshStandardNodeMaterial` und `MeshPhysicalNodeMaterial` bekommen beides von selbst. `material.userData.weather = false` lässt ein Material aus (Wasser), `userData.soaked = true` nur die Nässe, weil es sie über `soak()` schon hat.
- **Fenster:** `roomLight` und `roomLit` aus `src/night/windows.ts` geben Farbe und Schalter eines Raums zu einer Zufallszahl.
- **Wind:** `air.wind` ist 1 beim leichten Westwind der Vorgabe. Wer sich mit der Zeit bewegt, nimmt `air.travel` statt `time`, sonst springt die Bewegung, wenn der Wind auffrischt.
- **Blitze** hellen nur `skylight` auf, nichts in `mood.sky`, sonst rechnete der Himmel neu.
