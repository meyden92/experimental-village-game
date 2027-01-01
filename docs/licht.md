# Licht, Himmel und Bildeffekte

Vorgabe ist das [Stilblatt](stil/stil.md): 5. Juni, 18:10 Uhr, warme Sonne, helle Schatten.

## Für andere Pakete

- **Himmelslicht:** Häuser, Mauern, Hallen und andere große dichte Körper brauchen `mesh.layers.enable(SKY_BLOCKER)` aus `src/sky/skylight-field.ts`. Nur dann wird es neben ihnen dunkler und besonnte Wände werfen Licht zurück. Bäume, Zäune und Kleinteile lassen die Ebene weg.
- **Durchscheinendes** mischt sich auch in Bewegung und Lichtanteile, und zwar so, wie das Material mischt. Reiner Lichtschein nimmt `glowing()` aus `src/sky/night-sky.ts`, das beide in Ruhe lässt.
- **Schatten:** `castShadow` und `receiveShadow` wie gewohnt. Die nahe Schattenstufe entsteht in jedem zweiten Bild, die mittlere (ab etwa 10 m) in jedem sechsten oder nach 4 m Weg, die ferne selten. Was sich schnell bewegt, muss deshalb in die eigene Karte (Ebene `MOVING`): die Katze als `App.mover`, Autos in `App.driving`. Viele Exemplare wählt man je Karte aus, siehe `ShadowView`. Dinge unter etwa 5 cm brauchen gar keinen Schatten zu werfen: Kontaktschatten im Bildraum decken sie bis 40 m Entfernung ab.
- **Keine eigenen Lichter** für Himmel oder Umgebung. Sonne, `scene.environment` und das Himmelslicht-Feld reichen für alle `MeshStandard`- und `MeshPhysical`-Materialien. Lambert- und Phong-Materialien bekommen unter WebGPU kein Umgebungslicht.
- **Texturen:** Ein Material darf 16 Texturen lesen. Das Licht belegt davon 8 (vier Schattenkarten der Sonne, Laternen, Spiegelung, zwei Feldtexturen), 8 bleiben.
- **Farben** sind Rückstrahlwerte ohne Licht. Heller Putz liegt bei etwa 0,7, Asphalt, Pflaster und Kies bei 0,15 bis 0,22, Gras bei 0,1. Zu helle Farben laufen in der Sonne ins Weiße.
- **Bewegtes** mit Vertex-Verschiebung im Shader braucht eine passende Geschwindigkeit, sonst zieht das Hochskalieren Schlieren. `positionPrevious` aus `three/tsl` setzen oder die Bewegung klein halten.
- **Durchsichtiges** steht nicht in der Tiefe und bekommt den Dunst der Fläche dahinter. Laub und Gras mit `alphaTest` bauen. Ausgestanztes wird nach allen geschlossenen Flächen gezeichnet, damit die Grafikkarte verdecktes Laub überspringt; `alphaTest` deshalb nur setzen, wo wirklich Löcher sind.
- **Nur Schatten:** Grobe Ersatznetze, die Schatten werfen, aber nicht zu sehen sind, bekommen `mesh.layers.set(SHADOW_ONLY)` aus `src/sky/sun-shadow.ts`. Mit `colorWrite: false` würden sie im Bild trotzdem mitgerechnet.

- **Nässe:** Bodenmaterialien geben Farbe, Rauheit und Neigung durch `soak()` aus `src/sky/wetness.ts`. Bei trockenem Wetter ändert das nichts. Glatter, waagrechter Boden spiegelt dann Häuser und Bäume.
- **Spiegelbild im Wasser:** Auf den Stufen `hoch` und `max` zeichnet `src/water/mirror.ts` die Szene ein zweites Mal von unterhalb des Wassers. Wer selbst aussucht, was im Bild ist, nimmt dazu, was in `app.mirrored` hineinragt, sonst fehlt es im Wasser. Kleinteile am Boden melden sich dagegen in `app.unmirrored` ab.
- **Schärfe:** Wer Texturen mit `grad()` liest, gibt die Ableitungen durch `crisp()` aus `src/effects/detail.ts`. Das Bild wird kleiner berechnet als angezeigt und dann hochgerechnet; ohne `crisp()` wirkt die Fläche unscharf.

## Zeit je Bild

Ziel sind stabile 30 Bilder je Sekunde auf dem Mac (Apple M5), also höchstens 33 ms für alles, seit dem 26.12.2026 zugunsten der Bildqualität. Licht und Bildeffekte rechnen dafür mit bis zu 2,6 Millionen Bildpunkten vor dem Hochskalieren. Den Rest teilen sich Häuser, Boden, Pflanzen, Ausstattung und Katze. Nachmessen mit `npm run measure`.

## Stimmungen

Im Spiel laufen Uhr und Wetter, siehe [tag-und-wetter.md](tag-und-wetter.md). Sie gehen von den Stimmungen `abend` und `dunst` aus. `?stimmung=` in der Adresszeile hält eine davon fest; Prüfbilder zeigen `dunst`:

| Name | Bild |
| :-- | :-- |
| `abend` | klarer Abend nach Stilblatt, 18:10 Uhr |
| `dunst` | gegen 19:30 Uhr Anfang Juni, tiefe goldene Sonne, lange Schatten, Lichtstrahlen im Dunst |
| `regen` | nach dem Schauer, schwere Wolken, tiefe Sonne, nasser Boden mit Pfützen |

### Licht im laufenden Spiel ändern

`daylight.apply(mood)` setzt eine Stimmung, auch in jedem Bild und mit Zwischenwerten. Sonne, Farben, Dunst und Farbstimmung gelten sofort. Der Rest zieht in Schritten nach:

- **Schattenkarten**, sobald die Sonne 0,1 Grad gewandert ist, höchstens eine je Bild. Ihr Alter zählt bei 30 Bildern je Sekunde; läuft das Spiel schneller, entstehen sie nicht öfter. Springt das Licht, etwa von der Sonne zum Mond, soll `sun.intensity` in diesem Moment 0 sein.
- **Himmel und Himmelslicht**, verteilt auf 16 Bilder, sobald sich `mood.sky` oder der Sonnenstand ändert.
- **Spiegelung**, höchstens alle 150 Bilder.

`daylight.apply(mood, { cut: true })` ist für harte Wechsel, dann gilt alles im nächsten Bild. Shader lesen Richtung, Farbe und Dunst aus `sunlight` (`src/sky/sunlight.ts`), nie aus `MOODS`. Das Licht steht nie tiefer als 4 Grad. Unter Sonnenstärke 1 verblassen die Kontaktschatten.

## Aufbau

| Datei | Aufgabe |
| :-- | :-- |
| `src/sky/moods.ts` | Stimmungen: Sonne, Himmel, Wolken, Dunst, Belichtung, Nässe |
| `src/sky/sunlight.ts` | Uniforms für alles, was sich mit Uhrzeit und Wetter ändert |
| `src/sky/wetness.ts` | nasser Boden und Pfützen, `soak()` für Bodenmaterialien |
| `src/sky/sky-table.ts` | klarer Himmel als Tabelle, daraus auch Dunst und Himmelslicht; `LiveSky` rechnet sie im laufenden Spiel neu |
| `src/sky/sky-dome.ts` | Himmelskuppel mit Wolken und Sonnenscheibe |
| `src/sky/sun-shadow.ts` | drei Schattenstufen um die Kamera und eine Karte für Bewegtes mit neun Kacheln (die Katze in der Mitte, acht Autos außen herum), Halbschatten wächst mit dem Abstand; fünf Proben entscheiden zuerst, nur im Halbschatten folgen die übrigen |
| `src/sky/skylight-field.ts` | sichtbarer Himmel und Licht von Wänden und Boden auf 128 x 128 m, läuft mit der Kamera mit |
| `src/sky/horizon.ts` | Hügel und Wälder am Horizont, gezeichnet nach dem Himmel und mit eigenem Dunst |
| `src/sky/foot-shade.ts` | weicher Schatten am Boden unter Ausstattung und Hausteilen, aus einem Bild ihrer Unterseiten, und an der Wand hinter ihnen, aus einem Bild der Oberseiten bis 1,3 m Höhe; neu nach 4 m Weg oder 150 Bildern |
| `src/sky/daylight.ts` | setzt alles zusammen, `beforeDraw` läuft vor jedem Bild |
| `src/effects/pipeline.ts` | Bildeffekte und Farbstimmung, ersetzt `app.draw` |
| `src/effects/taau-node.js` | Hochrechnen über mehrere Bilder, Kopie aus three.js r188: Der Alphakanal zählt die Bilder je Punkt, damit frisch Aufgedecktes schnell glatt wird. Ganz neue Punkte nehmen den Mittelwert ihrer Nachbarn, und an Kanten, wo zwei Flächen aneinander vorbeigleiten, hält nichts Altes fest. Das alte Bild liest es mit einer scharfen Kurve (Catmull und Rom), sonst verwischen Blumen im Wind, und es lässt ihm mehr Spielraum gegenüber den Nachbarn, sonst werden dünne Halme durchscheinend. Bei einem Wechsel von three.js neu abgleichen. |
| `src/effects/pace.ts`, `veil.ts` | Auflösung nach Bildrate und Weglassen von Verdecktem, siehe [entwicklung.md](entwicklung.md#einstellungen-im-menü) |
| `src/effects/bounce.ts` | farbiger Widerschein naher Dinge im Bildraum, nur auf den Stufen `hoch` und `max` |
| `src/effects/grounding.ts` | dunkler Boden unter der Katze und unter fahrenden Autos |

## Wasser

Auf der Stufe `mac` spiegelt das Wasser, was gerade im Bild ist (Schritt 3 unten). Auf `hoch` und `max` gibt es echtes Spiegelwasser:

- `src/water/mirror.ts` sucht das nächste Wasser, das wirklich zu sehen ist (nicht hinter Häusern oder Hecken: grobes Tiefenbild und eine Zählung der Grafikkarte), und zeichnet nach jedem Bild die Szene an dessen Höhe gespiegelt, mit denselben Shadern und demselben Licht. Das Wasser zeigt dieses Bild im nächsten Bild. Es gilt für eine Wasserhöhe; andere Flächen und fernes Wasser behalten die Spiegelung aus dem Bild.
- `src/water/clear.ts` ist das Material. Es kommt nach allen geschlossenen Flächen an die Reihe, liest den fertigen Grund samt Tiefe und rechnet Brechung, braunes Moorwasser.
- `src/water/caustics.ts` zeichnet die Lichtnetze der Sonne am Grund. Ein kachelbares Bild entsteht beim Start aus Strahlen, die Wellen ablenken; zwei Lagen davon ziehen gegeneinander. Es liegt im Blaukanal des Wellenbilds, denn das klare Wasser braucht schon 15 der 16 Texturen, die WebGPU je Shader erlaubt. Das Wasser rechnet das Netz als eigene Farbe, damit Sonnenstand, Wolken und Baumschatten darauf wirken.
- Größe und Reichweite des Spiegelbilds stehen in `MIRROR`, Farbe und Klarheit in `LOOK`. Gemessen ist beides auf einer starken Grafikkarte noch nicht.

## Reihenfolge der Bildeffekte

1. Szene in verkleinerter Auflösung: Farbe, Bewegung, Anteil des indirekten Lichts.
2. Umgebungsverdeckung aus der Tiefe (`src/effects/occlusion.ts`: Verfahren von GTAONode, liest ferne Proben aus gröberen Rastern). Sie dunkelt nur den indirekten Anteil ab, besonnte Flächen bleiben hell. Unter Dachüberständen kommt der Schatten dazu, den `SkylightField.covered` aus dem Höhenbild der Häuser liest.
3. Kontaktschatten der Sonne auf 14 cm Länge, mit ihnen die Schatten der Wolken, dann Spiegelungen auf nassem Boden, Dunst in der Farbe des Himmels dahinter, Bodennebel und Lichtstrahlen.
4. Zeitliches Hochskalieren auf die volle Auflösung, zugleich Kantenglättung. Helles Licht ist dabei gestaucht (`squeeze`, danach `release`), sonst bekämen besonnte Wände Treppen gegen dunkle Balken. MSAA muss deshalb aus bleiben. Ein ruhiges Bild braucht rund 30 Bilder Vorlauf.
5. Bloom, schwache Unschärfe der Ferne, AgX, Kontrast und Farbe, Vignette, Korn.

Himmelslicht und Schatten zeichnen sich spätestens nach 90 Bildern neu, wenn Kacheln nachgeladen wurden. Sofort geht es mit `daylight.refresh()`.
