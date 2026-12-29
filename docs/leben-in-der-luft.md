# Leben in der Luft

Staub, Pollen und Flugsamen, Mückenschwärme, Schmetterlinge und Nachtfalter rund um die Kamera, überall im Ort. Nichts davon ist fest gesetzt: Das Spiel sucht im Umkreis Wasser, Bäume, Lampen und Grün.

| Was | Wo | Wann |
| :-- | :-- | :-- |
| Staub, Pollen, Flugsamen | überall, sichtbar nur in der Sonne, am stärksten im Gegenlicht | am Tag bei trockenem Wetter |
| Mücken | über Gräben, an Ufern, neben etwa jedem dritten Baum | Morgen und Abend, tagsüber wenige |
| Schmetterlinge | Rasen, Wiesen, Beete; sie setzen sich auf Rasen, Pflaster und Mauern und fliehen vor der Katze | am Tag, ab 10 Grad Sonnenhöhe voll |
| Nachtfalter und kleine Fluginsekten | an brennenden Straßenlaternen und Haustürlampen, Falter sitzen dort auch an der Wand | nachts |

Regen, Schnee und starker Wind vertreiben alles. `?ohne=insekten` schaltet das Ganze ab.

## Aufbau

| Datei in `src/airlife/` | Aufgabe |
| :-- | :-- |
| `index.ts` | `AirLife` sucht Stellen in der Nähe, lässt alles laufen und füllt die Netze |
| `activity.ts` | was bei welcher Uhrzeit und welchem Wetter fliegt |
| `level.ts` | Menge je Grafikstufe |
| `motes.ts` | Staub und Schwärme als Teilchen, bewegt im Shader |
| `places.ts`, `seats.ts` | feste Stellen für Schwärme und ihre Plätze im Netz, mit weichem Einblenden |
| `butterfly.ts`, `moth.ts`, `kinds.ts` | Verhalten und Arten, ohne Grafik |
| `wings.ts` | alle Falter in einem Netz, ein Zeichenaufruf |
| `tools/airlife/wings.ts` | malt die Flügel nach `public/insects/fluegel.webp` |

## Zu beachten

- Teilchen kommen über `Falling.join` in das Bild von Regen und Schnee, das erst nach der zeitlichen Glättung über die Szene kommt. In der Szene selbst löschte die Glättung sie.
- Falter stehen in der Szene, damit sie Licht und Schatten bekommen. Im Flug melden sie der Glättung über `positionPrevious` absichtlich eine viel zu große Bewegung. Sonst mischt sie die kleinen Tiere in den Hintergrund, bis man nichts mehr sieht.
- `Falling.material` nimmt die Farbe selbst mit der Deckung mal. Wer es im Shader noch einmal tut, bekommt blasse Teilchen.
- Staub sparsam halten. Höhere Stufen vergrößern den Bereich, nicht die Dichte, sonst sieht es nach Schneetreiben aus.
- Eine neue Art braucht einen Eintrag in `kinds.ts` und ein Flügelbild in `tools/airlife/wings.ts`. Das Bild hat Platz für acht.
