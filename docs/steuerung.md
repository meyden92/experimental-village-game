# Steuerung und Kamera der Katze

| Aktion | Tastatur und Maus | Gamepad |
| :-- | :-- | :-- |
| Laufen | WASD oder Pfeile | linker Stick |
| Rennen | Umschalt | rechter Trigger oder linker Stick gedrückt |
| Schleichen | C | B |
| Springen, Festkrallen, Abspringen | Leertaste | A |
| Umsehen | ins Bild klicken, Maus bewegen | rechter Stick |
| Kameraabstand | Mausrad | Steuerkreuz oben und unten |
| Miauen | E | X |
| Karte | M | Ansicht-Taste |
| Menü | Esc | Menü-Taste |

Auch Menü und Karte lassen sich ganz mit Tastatur oder Gamepad bedienen. Die Belegung steht zusätzlich im Spiel unter „Steuerung“; wer sie in `src/cat/input.ts` ändert, zieht `src/ui/controls.ts` nach.

- **Springen:** Liegt in Laufrichtung eine Kante bis 1,7 m Höhe oder die andere Seite einer Lücke, springt die Katze genau dorthin. Sonst hüpft sie frei, rund 0,7 m hoch.
- **Klettern:** An kletterbaren Flächen krallt sie sich beim Sprung fest. Vorwärts klettert hinauf, rückwärts hinunter, oben zieht sie sich auf die Kante.
- **Stufen** bis 24 cm nimmt sie im Laufen, Dächer bis 52° trägt sie.
- **Schmale Grate** wie Zaunkanten läuft sie der Länge nach. Quer drückt man kurz, um hinunterzuspringen.
- **Niedrige Durchgänge** ab 19 cm Höhe und Lücken ab 13 cm Breite passen, die Katze duckt sich dafür von selbst.

Die Zahlen stehen oben in `src/cat/motion.ts` und `src/cat/camera.ts`.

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

### Katzenmodell austauschen

`src/cat/placeholder.ts` erfüllt `CatModel`: ein Objekt mit Blick nach +z und Pfoten auf y = 0, dazu `update(dt, pose)`. `CatPose` liefert Zustand (`ground`, `air`, `leap`, `climb`), Tempo, Drehrate, Neigung ob die Katze geduckt ist und ob sie gerade miaut (`meow`). `src/cat/gait.ts` gibt den Schrittzyklus vor; das Modell hält sich daran, damit Pfoten und Schritte zusammenpassen. Beim Klettern bleibt der Ursprung 20 cm unter der Körpermitte, das Modell kippt sich selbst an die Wand.

## Testparcours

`src/cat/course.ts` baut für jede Fähigkeit eine Station. `npm test` läuft ihn ohne Bild ab und lässt die Katze zusätzlich zufällig umherlaufen: Sie darf nie in einem Körper stecken und muss von jeder Stelle wieder wegkommen. Neue Problemstellen aus der Welt kommen als Station dazu.
