# Katzenmodell

Ohne eigene Wahl ein roter Tabby mit weißem Kinn, Latz und weißen Vorderpfoten, Schulterhöhe 25 cm. Farbe, Muster, Fell und Größe stellt der Spieler unter „Katze gestalten“ im Menü ein. Das Modell entsteht in Blender, das Fell und alle Bewegungen im Spiel.

## Dateien

| Ort | Inhalt |
| :-- | :-- |
| `public/cat/` | `cat.glb` (Körper mit Skelett, Augen, Lider, Schnurrhaare), Fellfarbe `coat.webp`, Karten der Fellmuster `muster.webp`, Auge `eye.webp` |
| `src/cat/cat-model.ts` | was die Steuerung dem Modell je Bild sagt (`CatPose`) |
| `src/cat/model/fur.ts` | Haut und Fell; Länge, Neigung, Dicke und Zahl der Schalen stehen oben in `FUR` |
| `src/cat/model/hairs.ts` | einzelne Deckhaare für Umriss und Gegenlicht |
| `src/cat/look.ts` | Aussehen (`CatLook`): Farben, Muster, Grenzen der Regler, Vorlagen, Speicher im Browser |
| `src/cat/model/coat-mix.ts` | mischt die Fellfarbe aus den Karten, läuft in `coat.worker.ts`; `coat.ts` hält die Textur |
| `src/cat/model/fur-length.ts` | wo langes Fell wie stark wächst (`growth`) |
| `src/cat/model/scale.ts` | rechnet die Haltung für den Animator um, wenn die Katze größer oder kleiner ist |
| `src/cat/model/animator.ts` | Haltungen, Rumpf auf Treppen und Dächern, Kopf, Ohren, Schwanz, Atmung |
| `src/cat/model/feet.ts` | Pfoten: Schrittfolge, Abdruck, Schwung, Halt am Boden |
| `src/cat/model/arms.ts` | Vorderbeine im Blick aus den Augen der Katze, mit eigenen Bewegungen (`ARMS`, `PITCH`) |
| `src/cat/model/paws.ts` | Form der Pfoten für diesen Blick |
| `src/cat/model/rig.ts` | Knochen und Beinstellung (IK) |
| `src/cat/gait.ts` | Schrittlänge und Gangart je Tempo, auch für die Pfotengeräusche |
| `tools/cat/modell/` | Blender-Schritte vom Grundmodell bis zur `cat.glb` |

## Regeln

- Das Modell blickt nach +z und steht mit den Pfoten auf y = 0. Beim Klettern liegt der Ursprung 20 cm unter der Körpermitte, das Modell kippt sich selbst an die Wand.
- Es gibt keine aufgenommenen Clips. Eine aufgesetzte Pfote bleibt an ihrer Stelle in der Welt, der Körper richtet sich nach den Pfoten. Deshalb rutscht nichts, auch nicht in Kurven und auf Stufen.
- Kurven: Erst dreht sich der Kopf in die Kurve, dann die Brust, zuletzt schwingt das Becken herum (`TURN` in `animator.ts`). Je schneller sie läuft, desto weiter der Bogen (`TURN.grip` in `motion.ts`). `film.ts kurven` zeigt sie von oben und von hinten.
- Federn rechnen in festen kleinen Schritten (`SPRING_STEP`), sonst werden sie bei niedriger Bildrate ungültig. Neue Bewegungen immer auch mit 17 Bildern je Sekunde testen.
- Das Farbattribut im Modell trägt Strichrichtung (RGB) und Haarlänge (A, Anteil von 2 cm). `asset.ts` packt es aus.
- Fell besteht aus wenigen Schalen (9 ganz nah, 6 bei 1,5 m, ab 6 m 2) und darüber einzelnen Deckhaaren, aus Spielabstand nur noch am Umriss (`HAIRS` in `hairs.ts`, nah 64.000, bei 1,5 m knapp die Hälfte, fern ein Sechstel). Haut, Schalen und Haare haben zusammen bei 1,5 m rund 0,5 Millionen Dreiecke, mehr ist in der Stufe `mac` nicht vereinbart. Schatten wirft nur die Haut.
- Die Grafikstufe `hoch` hat mehr und feinere Schalen und Haare (`STAGE` in `fur.ts` und `hairs.ts`, 16 Schalen und 150.000 Haare). Farbe und Streifen müssen dort gleich bleiben: Zu viele Haare aus Spielabstand verwischen die Streifen, deshalb ist der ferne Anteil klein.
- Licht auf Fell rechnet `furLight` in `fur.ts` für Haut, Schalen und Deckhaare mit demselben Haarmodell (Marschner 2003, genähert nach Karis 2016). Jedes Haar ist ein durchsichtiger Zylinder: Sonne prallt als weißer Glanz ab, kehrt innen als Glanz in Fellfarbe um oder scheint im Gegenlicht hindurch. Durch scheint sie nur am Umriss, mitten auf der Flanke liegt der Körper davor. Stärken und Breiten stehen in `FUR.strand`. Zu viel weißer Glanz (`shine.white`) macht schwarzes Fell matt braun, deshalb nach Änderungen auch `weit+Schwarze Katze` ansehen; das Gegenlicht zeigt die Ansicht `gegenlicht`. Alles hängt am Licht samt Schatten, im Schatten eines Hauses leuchtet nichts.
- Was die Haut außerhalb der Knochen verschiebt, muss auch in `positionPrevious` stehen (`attach` in `shapes.ts`, `displaced` in `fur.ts`). Sonst holt das zeitliche Hochskalieren sein Bild von der falschen Stelle, und beim Laufen stehen dunkle Körner im Fell. In Standbildern sieht man das nicht.
- Schwingt ein Hinterbein vor, schieben die Knochen `flankL` und `flankR` die Flanke nach innen. Ohne sie steckt der Oberschenkel im Bauch, und das Fell zerfällt an der Schnittkante.
- Den Boden unter Pfoten und Rumpf dunkelt `src/effects/grounding.ts` ab: Kugeln an sechs Knochen, die die Bildeffekte als Verdeckung rechnen. Prüfen mit der Ansicht `pfoten`, dort zeigen sich Ringe und Scheiben um die Pfote. Die Umgebungsverdeckung des Bildes ist für Pfoten zu grob.
- Ab Spielabstand gehen Helligkeit und Licht der einzelnen Haare in eine ruhige Fläche über (`calm`), sonst wird das Fell körnig. Haut und Fell brauchen dieselbe Neigung der Fläche (`combed`), sonst steht ein Ring um die Augen.
- Ab Spielabstand hebt `FUR.locks` Strähnen und Streifen gegen die weichgezeichnete Umgebung hervor. Das ersetzt die Schatten zwischen den einzelnen Haaren, ohne sie wirkt das Fell von hinten glatt.
- Die Fellfarbe ist mit `FUR.brightness` dunkler als in der Textur. Heller als Pflaster und Holz ringsum steht die Katze wie ausgeschnitten im Bild. Ab 2,5 m liest `FUR.soft` die Farbe weicher, sonst werden einzelne Strähnen zu Körnern. Immer im Hof vergleichen (`start-hof-katze`, `start-hof-haus`), nicht nur vor leerem Boden.
- Von 5 bis 10 m verschwinden die Deckhaare ganz, sonst liegen sie als heller Schleier über der Katze. Von 2,5 bis 12 m wird der Kontrast der Helligkeit kräftiger (`FUR.remote`), sonst mitteln sich die Streifen zu blassem Beige. Die Sättigung nimmt dabei leicht ab, sonst wirkt sie wie Spielzeug. Näher dran dämpft `FUR.saturation` helle Haare stärker als dunkle, sonst wird aus Creme ein Pfirsichton. Dunkle Streifen hebt `farbe.py` in der Textur auf ein warmes Ingwer an, im blauen Himmelslicht wurden sie sonst braunviolett. Prüfen mit der Ansicht `fern`.
- Die Körpertextur trägt Fellsträhnen von 4 mal 15 mm entlang des Strichs (`farbe.py`). Sie liest den Strich aus `strich.npz`, die `rig.py` schreibt: Nach einer Änderung am Strich beide Skripte zweimal laufen lassen.
- Jede Verschiebung in einem Material muss auch auf `positionPrevious`, sonst zieht das zeitliche Hochskalieren Schlieren.

## Aussehen

- Die rote Katze ist die gemalte Textur, unverändert. Alle anderen Farben mischt `coat-mix.ts` aus zwei Farbtönen je Farbe, einer Musterkarte und den gemalten Haarsträhnen. Ein Test vergleicht die rote Katze Punkt für Punkt.
- Alles, was die Fellfarbe liest, fragt `Coat` in `coat.ts`, sonst passt ein Teil der Katze nicht zum Rest. Lider, Ohrbüschel und Iris färbt `asset.ts` um.
- Neue Muster: Karte in `tools/cat/modell/muster.py` zeichnen, Namen in `PATTERNS` und in `coat-mix.ts` eintragen. `python3 muster.py <Repo>` läuft im Bauordner des Modells und braucht dort `bake.npz`, `augen.json` und `auge_form.py`.
- Langes Fell wächst an Kragen, Bauch, Hosen und Schwanz, kaum am Rücken und fast nicht an Gesicht und Pfoten. Am Rücken stünde es als Zackenkamm gegen den Himmel.
- Größe 80 bis 125 %. Der Animator rechnet immer in der gebauten Größe, die Welt wird für ihn umgerechnet. Kollision, Kamera, Maul, Kratzspuren und Schrittgeräusche lesen `motion.size`. Geduckt bleibt auch die größte Katze so flach wie die rote, damit sie unter jedes Tor passt. Lauftempo und Sprungkraft sind bei allen Größen gleich.

## Bewegung

- Maßstab ist die echte Katze: Schrittweite, Standzeit und Fußfolge nach Gálvez-López u. a. 2011, Bein- und Rückenhaltung nach Muybridge, Tafel 716 (1887, „Cat; walking; change to galloping“). Jede Änderung Bild für Bild daneben halten, einzelne schöne Haltungen beweisen nichts.
- Steht die Katze länger als eine Drittelsekunde, verlagert sie das Gewicht auf ein Hinterbein und stellt die Pfoten versetzt (`RELAXED` in `animator.ts`).
- Rumpf und Kopf dürfen von Bild zu Bild nicht springen. Das fällt mehr auf als eine rutschende Pfote; der Test misst es je Tempo.
- Auch kein Beingelenk darf in einem Bild umknicken, das wirkt steif und mechanisch. Abrollen, Zehen und Streckung laufen deshalb über `Follow`, Knie und Ellbogen zeigen immer quer zur Linie vom Gelenk zur Pfote (`fold`), und eine Pfote in der Luft geht beim Anhalten von dort weiter, wo sie ist. `ruckeln.ts` zeigt den schlimmsten Sprung je Gelenk mit Zeitpunkt.
- Haltungen wechseln immer über Federn, nie direkt. Vor dem Sprung geht die Katze 0,11 s in die Hocke (`player.ts`), nach der Landung federn erst die Schultern, dann das Becken. Kurz vor dem Aufsetzen (`near`) schwingen die Hinterbeine schon zum Boden, nach der Landung drückt sich eine Hinterpfote ab, bis die nächste Pfote steht. `tests/cat-jump.test.ts` misst beides.
- Aus ihren Augen (`arms.ts`, `paws.ts`): Die Kamera zeigt eigene Pfoten, denn das Bein des Modells wirkt von hinten oben wie ein Arm mit Hand. `paws.ts` baut sie beim Laden aus einer Abstandsfunktion (`PAW`): rund, eng anliegende Zehen, kein schmales Gelenk. Sie nutzen die Materialien der Katze und ihre Stellen im Fellbild (`COAT`, bei einem neuen Modell neu ausmessen) und liegen auf der Ebene `OWN_ARMS`, die nur die Spielkamera sieht. Am Boden stehen sie genau da, wo der Körper sie hinsetzt (`Foot.reached`), das Bein kommt von der echten Schulter. Das Auge sitzt dort, wo das Modell seine Augen hat, also vor den Vorderpfoten (`EYE.ahead` in `eye.ts`): Nach vorn schaut sie an ihnen vorbei, erst beim Blick nach unten sieht sie sie unter sich. So machen es auch Spiele mit ganzem Körper in der Ego-Ansicht. Die Pfoten nie ins Bild rücken, damit man sie sieht, das wirkt falsch. Nur Sprung, Klettern und Hochziehen sind eigene Haltungen, da greift sie wirklich nach vorn. Der übrige Körper wirft nur noch Schatten.
- Hochziehen (`pull` in `animator.ts`, `Hang` in `ledge.ts`): Die Vorderpfoten fassen die Kante und bleiben dort, der Körper hängt gestreckt, die Hinterpfoten stoßen sich an der Wand ab, dann kommt erst die Brust, zuletzt das Becken hinüber. Aus ihren Augen greifen beide Pfoten unter der Kante an die Wand (`ARMS.hang`), denn bis hinauf gestreckt wären nur zwei lange Arme im Bild, der Blick hebt sich knapp darüber.
- Schwimmen (`paddle.ts`): Über tiefem Wasser meldet `ground.swimsAt` es der Bewegung, die Pfoten ziehen dann auf einer festen Bahn reihum, Kraftschlag kürzer als Vorholen. Vorlage sind Messungen an Hunden (Fish und Dinenno 2014, Catavitello u. a. 2015), für Katzen gibt es keine; Zugfrequenz und Körperlage sind geschätzt. In Fahrt schaut der Rücken knapp aus dem Wasser und der Schwanz liegt darunter, auf der Stelle sinkt das Becken ab, das Kinn bleibt immer knapp über Wasser. `film.ts film <aus.mp4> see 6` zeigt Ein- und Ausstieg.
- Nasses Fell: Wer schwimmt, kommt mit dunklem, anliegendem Fell heraus (`soaked` und `FUR.wet` in `fur.ts`), Kopf und Nacken bleiben trocken. An Land trocknet es in etwa einer Minute.

## Bilder und Prüfung

```bash
node tools/cat/bild.ts <Ordner> gesicht,gehen,sitzen    # einzelne Haltungen
node tools/cat/bild.ts <Ordner> seite+Siamkatze,gehen+color=grey+size=120   # andere Katzen
node tools/cat/bild.ts <Ordner> film:weit 960x540       # Vorführung im Spielbild, 480 Bilder, rund 12 Minuten
node tools/cat/bild.ts <Ordner> augen:gehen@1.5,springen@1.35 800x450   # aus ihren Augen nach so vielen Sekunden
node tools/cat/film.ts bogen <aus.png> 0.8,2.2,6.5      # Schrittzyklen als Bildfolge ohne Grafikkarte, in Sekunden
node tools/cat/bild.ts <Ordner> augen:satz@2.1,satz-hinten@1.45 800x500     # großer Satz auf eine 2,4 m hohe Mauer, aus ihren Augen und von hinten
node tools/cat/film.ts satz <aus.png> 2.4               # derselbe Satz als Bildfolge von der Seite
node tools/cat/film.ts film <aus.mp4> spiel 20          # gehen, rennen, wenden, springen, setzen, hinlegen, dazu die größten Sprünge
node tools/cat/treppe.ts <Ordner> 7.4,9.8               # Seitenansicht im Testparcours an dieser Stelle (z)
node tools/cat/haltung.ts                               # Strichfiguren ohne Grafikkarte
node tools/cat/ruckeln.ts                               # welche Gelenke von Bild zu Bild springen, je Gangart
npx vitest run tests/cat-animation.test.ts              # Rutschen, Zucken, Einsinken, Gangarten, ganzer Parcours
```

`tests/cat-look.test.ts` prüft Farben, Felllänge und die kleinste und größte Katze im Parcours.

## Modell neu bauen

Braucht Python 3.13 mit `bpy==5.3.1 numpy pillow scipy`. Reihenfolge: `auge_form`, `vox_fill`, `hals`, `vox2`, `low`, `bake`, `nbake`, `nmisch`, `farbe`, `auge`, `rig`. Danach schreibt `node tools/cat/modell/haltungen.ts <Bauordner>/haltungen.json` die Haltungen aller Gangarten, und `korrektur.py katze_roh.glb public/cat/shapes.bin` berechnet daraus die Korrekturformen der Hüfte (`src/cat/model/shapes.ts`): Mit festen Gewichten faltet sich die Haut beim Beugen. Nach jeder Änderung an Modell, Gewichten oder Bewegungen beide neu ausführen, sonst passt `shapes.bin` nicht mehr zu `cat.glb`. Zuletzt kopiert `python tools/cat/modell/uebernehmen.py <Bauordner>` das Ergebnis nach `public/cat/`. Die beiden Ausgangsmodelle (Körper und Kopf) kamen von fal.ai, siehe [budget.md](budget.md).
