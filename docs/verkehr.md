# Fahrende Autos

Im Dorf fahren am Tag zwölf Autos, abends neun und nachts drei. Sie suchen sich an jeder Kreuzung einen Weg, achten auf Vorfahrt und halten für die Katze an.

| Datei | Aufgabe |
| :-- | :-- |
| `tools/traffic/network.ts`, `build.ts` | rechnen aus Straßen, Mittellinien, Kreisverkehr und Häusern die Fahrspuren |
| `public/traffic/lanes.json`, `src/traffic/format.ts` | Ergebnis (rund 80 KB) und sein Aufbau |
| `src/traffic/network.ts` | Spuren im Spiel: Stelle, Tempo, Brücken |
| `src/traffic/drive.ts` | Fahrverhalten, reine Rechnung ohne Grafik |
| `src/traffic/car-model.ts` | Modelle aus der Ausstattung, drehende Räder, Farben, Federung |
| `src/traffic/lights.ts`, `src/night/beams.ts` | Lampen, Blinker und Lichtkegel |
| `src/traffic/index.ts` | verbindet alles mit dem Spiel |
| `src/audio/cars.ts` | Motoren, Reifen und Hupen |

## Fahrspuren

`node tools/traffic/build.ts` (rund 15 Sekunden, braucht die Kacheln) erzeugt `lanes.json` neu. Nötig ist das, wenn sich Straßen, Mittellinien in `data/survey/`, Verkehrsinseln oder Häuser an der Straße ändern.

- Jede Richtung hat eine eigene Spur, über Kreuzungen führen Bögen. Zu enge Bögen und solche durch Häuser fallen weg.
- Jede Spur kennt ihr Tempo: innerorts 50, in Wohnstraßen 30, außerorts mehr, in Kurven so wenig, wie es sich ruhig fährt.
- **Vorfahrt:** Hauptstraßen vor Nebenstraßen, der Kreisverkehr vor allen Zufahrten, sonst rechts vor links.
- **Engstellen:** Wo zwei Autos nicht aneinander vorbeikommen, wartet eines.
- **Brücken:** Dort zählt die Höhe der Fahrbahn und nicht die des Grabens.

## Fahrverhalten

- Die Zahlen stehen oben in `drive.ts`: Beschleunigen, Bremsen, Abstand und der Platz, den die Katze bekommt.
- Autos entstehen und verschwinden nur, wo man es nicht sieht: weit weg oder außerhalb des Bildes. Es zählt der Ort der Kamera.
- Läuft die Katze vor ein Auto, bremst es, notfalls stark. Sitzt sie länger davor, hupt es nach sechs Sekunden. Geht sie knapp daneben, fährt es langsam vorbei. Weicht die Katze nicht, bleibt das Auto stehen.
- Um die Katze herum sind Autos fest. Sie kann auf ein stehendes Auto springen; es fährt erst weiter, wenn sie unten ist.

## Bild

- Alle Autos teilen sich ein Material. Jedes ist ein Netz, dessen Form mit der Entfernung wechselt. Farbe, Weg und Lenkeinschlag kommen je Netz in den Shader. Er dreht dort auch die Räder, damit die Hochrechnung über mehrere Bilder ihre Bewegung kennt.
- Welche Dreiecke zu einem Rad gehören, bestimmt `WHEELS` in `car-model.ts`. Die Zahlen sind aus den Ecken der Modelle gemessen, denn die Quader im Katalog liegen bis 7 cm daneben und die Räder würden eiern.
- Ein neues Modell braucht einen Eintrag in `WHEELS` und einen in `KINDS` mit den Stellen seiner Lampen.
- **Schatten:** Die acht nächsten Autos bekommen je eine Kachel in der Karte für Bewegtes, siehe [licht.md](licht.md). Weitere haben nur das Dunkel darunter.
- **Nacht:** Die Scheinwerfer der vier nächsten Autos beleuchten die Straße. Ihr Licht hat keine Schattenkarte und endet deshalb seitlich vor den Häusern.

## Prüfen

```bash
npx vitest run tests/traffic.test.ts
node tools/traffic/look.ts --gl "strasse=-535,1.3,-518,-552,0.8,-537,55@auto-kombi,-546,-532,47,40"
node tools/traffic/look.ts --gl --query uhr=22:30 "nacht=…"
```

`look.ts` stellt Autos an gewünschte Stellen und macht ein Bild. In Prüfbildern fehlen sie sonst, damit Vergleiche gleich bleiben. `?ohne=autos` lässt sie im Spiel weg, zum Messen.
