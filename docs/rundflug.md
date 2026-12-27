# Rundflug

Im Menü „Rundflug“ oder im Spiel [L]: Die Kamera steigt von der Katze auf, fliegt in gut vier Minuten einmal über das Dorf und landet wieder bei ihr. Die Katze wartet so lange.

| Taste | Gamepad | Wirkung |
| :-- | :-- | :-- |
| Umschalt | RT | schneller |
| Leertaste | A | anhalten und weiterfliegen |
| Maus | rechter Stick | umsehen, danach dreht sich der Blick von selbst zurück |
| Esc oder L | B | sofort zurück zur Katze |
| N, V | | Uhrzeit und Wetter wie sonst |

- `data/rundflug.json`: `path` ist der geschlossene Rundweg als x, z und Höhe über dem Boden, `stops` sind die Orte, zu denen die Kamera schaut (`from`: ab dieser Entfernung in m).
- `src/flight/tour.ts`: Rundweg und Blickrichtung. `flight.ts`: Aufstieg, Flug, Landung, Tempo. `index.ts`: Start und Abbruch.
- `tests/flight.test.ts` prüft nach jeder Änderung am Weg, dass er über Häusern und Bäumen bleibt, Türme und Leitungen meidet und Kamera und Blick nicht rucken.

Steht die Katze mehr als 450 m vom Rundweg entfernt, etwa beim Haus im Moos, beginnt und endet der Flug mit einem ausgeblendeten Bild.

## Was die Katze dabei macht

Die Welt lädt immer um die Kamera. Ab 45 m Entfernung ist um die Katze nichts Festes mehr sicher geladen, dann gilt `player.away`: Bewegung, Mäuse, Vögel, Revier und Liegen ruhen. Neue Bausteine, die rund um die Katze rechnen, fragen das ebenfalls ab. Sie macht erst weiter, wenn `world.settled(60)` gilt.
