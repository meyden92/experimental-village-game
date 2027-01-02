# Steuerung und Kamera der Katze

| Aktion | Tastatur und Maus | Gamepad |
| :-- | :-- | :-- |
| Laufen | WASD oder Pfeile | linker Stick |
| Rennen | Umschalt | rechter Trigger oder linker Stick gedrückt |
| Schleichen | C | B |
| Springen, Festkrallen, Abspringen | Leertaste | A |
| Hoch und weit springen | im Stand oder Gehen Leertaste halten, zielen, loslassen | A halten, zielen, loslassen |
| Umsehen | ins Bild klicken, Maus bewegen | rechter Stick |
| Kameraabstand | Mausrad | Steuerkreuz oben und unten |
| Mit den Augen der Katze sehen und zurück | P oder Mausrad ganz heran | rechten Stick drücken |
| Miauen, Maus ablegen und aufnehmen | E | X |
| Umwerfen, herunterschubsen, klauen, fressen, siehe [unfug.md](unfug.md) | E | X |
| Szene überspringen | Leertaste | A |
| Hinlegen und aufstehen | R | Steuerkreuz links |
| Auf eine Maus springen | anschleichen, dann Leertaste | anschleichen, dann A |
| Karte | M | Ansicht-Taste |
| Zum gesetzten Ziel teleportieren | T | Y |
| Fehler melden | B | im Menü |
| Menü auf und zu | Esc | Menü-Taste |
| Hinweise auf die Tasten ein und aus | H | in den Einstellungen |
| Bildrate, Uhrzeit und Wetter ein und aus | F | in den Einstellungen |

Auch Menü und Karte lassen sich ganz mit Tastatur oder Gamepad bedienen. Die Belegung steht zusätzlich im Spiel unter „Steuerung“; wer sie in `src/cat/input.ts` ändert, zieht `src/ui/controls.ts` nach.

- **Springen:** Liegt in Laufrichtung eine Kante bis 1,7 m Höhe oder die andere Seite einer Lücke, springt die Katze genau dorthin. Sonst hüpft sie frei, rund 0,7 m hoch. Bis 2,3 m zieht sie sich an einer Kante hoch, wenn sie dicht davor steht. Fliegt sie knapp unter einer Kante gegen die Wand, greift sie ebenfalls danach.
- **Großer Satz:** Bleibt die Sprungtaste im Stand oder Gehen länger als 0,2 s unten, duckt sich die Katze und zielt. Kraft und Reichweite wachsen in 0,45 s auf 3,3 m in die Höhe und 3,7 m in die Weite. Eine Pfote im Ring zeigt, wo sie landet, Punkte zeigen den Weg. Gewählt wird die Kante, die dem Blick am nächsten liegt, sonst eine Stelle am Boden, auch bis 6 m tiefer. Loslassen springt, Schleichen bricht ab. Auf alles über 1,45 m zieht sie sich hoch. Das reicht für Mauern, Zäune, Autos, Garagen und die Traufe von rund vier Fünfteln der Häuser.
- **Jagen:** Der Sprung zielt auf eine Maus, wenn eine vor der Katze sitzt, siehe [spielmechanik.md](spielmechanik.md).
- **Klettern:** An kletterbaren Flächen krallt sie sich beim Sprung fest. Vorwärts klettert hinauf, rückwärts hinunter, oben zieht sie sich auf die Kante.
- **Stufen** bis 24 cm nimmt sie im Laufen, Dächer bis 52° trägt sie.
- **Schmale Grate** wie Zaunkanten läuft sie der Länge nach. Quer drückt man kurz, um hinunterzuspringen.
- **Niedrige Durchgänge** ab 19 cm Höhe und Lücken ab 13 cm Breite passen, die Katze duckt sich dafür von selbst.

Die Zahlen stehen oben in `src/cat/motion.ts` (`SPRING`, `CATCH`), `src/cat/player.ts` (`SPRING`, Zeiten der Taste) und `src/cat/camera.ts`. `src/cat/ledge.ts` sucht die Kanten und führt den Körper darüber (`Hang`), `src/cat/aim-mark.ts` zeichnet das Ziel. Jeder Weg wird vor dem Absprung auf Hindernisse geprüft; ist keiner frei, erscheint kein Ziel und die Katze hüpft nur.

## Aus den Augen der Katze

- `src/cat/eye.ts` führt die Kamera: Sie sitzt an den Augen des Modells vor Brust und Pfoten, Augenhöhe je nach Haltung, leichtes Wippen im Gang, Nicken bei Absprung und Landung, weiterer Bildwinkel im Rennen. Führt das Spiel die Katze (Unfug, Revier, Klettern), folgt der Blick, sonst gehört er allein der Maus.
- Der Körper folgt dem Blick (`Intent.face`). Seitwärts und rückwärts geht die Katze, ohne sich umzudrehen; `FACE` in `motion.ts` nennt, wie weit sie sich dabei eindreht.
- Vom eigenen Körper sieht sie nur die Vorderbeine, siehe [katze.md](katze.md). Ihr Schatten bleibt.
- Die Einstellung bleibt im Browser gespeichert. Vorgabe ist die Kamera hinter der Katze.

## Für andere Pakete

### Feste Körper anmelden

```ts
app.colliders.add('haus-DEBY_LOD2_3961925', geometry, { matrix: mesh.matrixWorld });
app.colliders.remove('haus-DEBY_LOD2_3961925'); // beim Entladen
```

- Flächen müssen nach außen zeigen. Eine Fläche, die nach unten zeigt, trägt die Katze nicht.
- `climbable: true` für Baumstämme und Holzzäune, nicht für Hauswände.
- `blocksCamera: false` für dünne Teile wie Pfosten und Äste.
- Einfache Ersatzgeometrie reicht, etwa ein Quader je Zaunfeld. Gleiche Geometrie mit verschiedener `matrix` teilt sich den Suchbaum. Skalierung nur gleichmäßig.
- `footing` ist der Belag für die Pfotengeräusche: `asphalt`, `stone` (Vorgabe), `gravel`, `soil`, `grass`, `water`, `wood`, `tile` oder `metal`.
- Stehflächen mindestens 4 cm breit machen, sonst findet die Katze keinen Halt.
- Laub, Gras und Hecken ohne Kollision lassen, wenn die Katze hindurchsoll.

Gelände gehört nicht hinein, dafür gibt es `app.ground`.

### Verdeckendes Laub ausblenden

`fadeInFrontOfCat(material)` aus `src/cat/occlusion.ts` macht ein Material dort durchlässig, wo es zwischen Kamera und Katze liegt. Der Schatten bleibt. Die Funktion belegt `maskNode` und `maskShadowNode`.

### Katzenmodell

`src/cat/cat-model.ts` beschreibt, was die Steuerung vom Modell verlangt; `src/cat/model/` erfüllt es. Aufbau, Bewegungen und Werkzeuge stehen in [katze.md](katze.md).

## Testparcours

`src/cat/course.ts` baut für jede Fähigkeit eine Station. `npm test` läuft ihn ohne Bild ab und lässt die Katze zusätzlich zufällig umherlaufen: Sie darf nie in einem Körper stecken und muss von jeder Stelle wieder wegkommen. Neue Problemstellen aus der Welt kommen als Station dazu.
