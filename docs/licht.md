# Licht, Himmel und Bildeffekte

Vorgabe ist das [Stilblatt](stil/stil.md): 5. Juni, 18:10 Uhr, warme Sonne, helle Schatten.

## Für andere Pakete

- **Himmelslicht:** Häuser, Mauern, Hallen und andere große dichte Körper brauchen `mesh.layers.enable(SKY_BLOCKER)` aus `src/sky/skylight-field.ts`. Nur dann wird es neben ihnen dunkler und besonnte Wände werfen Licht zurück. Bäume, Zäune und Kleinteile lassen die Ebene weg.
- **Schatten:** `castShadow` und `receiveShadow` wie gewohnt. Kleinteile nur nah werfen lassen, die nahe und die mittlere Schattenstufe werden jedes Bild gezeichnet. Dinge unter etwa 5 cm brauchen gar keinen Schatten zu werfen: Kontaktschatten im Bildraum decken sie bis 40 m Entfernung ab.
- **Keine eigenen Lichter** für Himmel oder Umgebung. Sonne, `scene.environment` und das Himmelslicht-Feld reichen für alle `MeshStandard`- und `MeshPhysical`-Materialien. Lambert- und Phong-Materialien bekommen unter WebGPU kein Umgebungslicht.
- **Texturen:** Ein Material darf 16 Texturen lesen. Das Licht belegt davon 6 (drei Schattenkarten, Spiegelung, zwei Feldtexturen), 10 bleiben.
- **Farben** sind Rückstrahlwerte ohne Licht. Heller Putz liegt bei etwa 0,7, Asphalt bei 0,15 bis 0,2, Gras bei 0,1. Zu helle Farben laufen in der Sonne ins Weiße.
- **Bewegtes** mit Vertex-Verschiebung im Shader braucht eine passende Geschwindigkeit, sonst zieht das Hochskalieren Schlieren. `positionPrevious` aus `three/tsl` setzen oder die Bewegung klein halten.
- **Durchsichtiges** steht nicht in der Tiefe und bekommt den Dunst der Fläche dahinter. Laub und Gras mit `alphaTest` bauen.

## Aufbau

| Datei | Aufgabe |
| :-- | :-- |
| `src/sky/sun.ts` | Stand, Farbe und Stärke der Sonne |
| `src/sky/sky-table.ts` | klarer Himmel als Tabelle, daraus auch Dunst und Himmelslicht |
| `src/sky/sky-dome.ts` | Himmelskuppel mit Schleierwolken und Sonnenscheibe |
| `src/sky/sun-shadow.ts` | drei Schattenstufen um die Kamera, Halbschatten wächst mit dem Abstand |
| `src/sky/skylight-field.ts` | sichtbarer Himmel und Licht von Wänden und Boden auf 128 x 128 m, läuft mit der Kamera mit |
| `src/sky/daylight.ts` | setzt alles zusammen, `beforeDraw` läuft vor jedem Bild |
| `src/effects/pipeline.ts` | Bildeffekte und Farbstimmung, ersetzt `app.draw` |

## Reihenfolge der Bildeffekte

1. Szene in verkleinerter Auflösung: Farbe, Bewegung, Anteil des indirekten Lichts.
2. Umgebungsverdeckung aus der Tiefe. Sie dunkelt nur den indirekten Anteil ab, besonnte Flächen bleiben hell.
3. Kontaktschatten der Sonne auf 14 cm Länge, dann Dunst in der Farbe des Himmels dahinter.
4. Zeitliches Hochskalieren auf die volle Auflösung, zugleich Kantenglättung. MSAA muss deshalb aus bleiben. Ein ruhiges Bild braucht rund 30 Bilder Vorlauf.
5. Bloom, schwache Unschärfe der Ferne, AgX, Kontrast und Farbe, Vignette, Korn.

Himmelslicht und Schatten zeichnen sich spätestens nach 90 Bildern neu, wenn Kacheln nachgeladen wurden. Sofort geht es mit `daylight.refresh()`.
