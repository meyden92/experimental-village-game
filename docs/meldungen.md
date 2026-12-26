# Fehler im Spiel melden

Dennis markiert im Spiel Stellen, an denen etwas nicht stimmt. Jede Meldung landet als Ordner auf dem Rechner, auf dem das Spiel mit `npm start` oder `npm run dev` läuft. Im fertigen Build gibt es die Funktion nicht.

## Im Spiel

- **B** oder Menü → „Fehler melden“ → „Neue Meldung“ hält die Katze an.
- Ein Klick setzt einen Pin, Ziehen dreht die Kamera. Mehrere Pins sind möglich, auch aus verschiedenen Blickwinkeln.
- Text schreiben, **Eingabe** schickt ab. Ohne Pin zeigt die Meldung das ganze Bild.
- **Esc** führt zurück ins Spiel. Der Entwurf bleibt, bis er abgeschickt oder verworfen ist, und so lange lädt Vite die Seite nicht neu.
- Gamepad: rechter Stick dreht, A setzt einen Pin in die Bildmitte, X schickt ab, B schließt.
- Im Menü unter „Fehler melden“ stehen alle Meldungen mit Stand und Antwort. „Hingehen“ teleportiert zur Stelle, „Ist noch da“ öffnet eine behobene Meldung wieder.

## Ablage

`welt/meldungen/<Datum-Uhrzeit>/`, im Spielordner auf dem Mac also `/Users/dennismeyer/projekte/private/village-game/welt/meldungen/`. Git übergeht den Ordner. **Meldungen und ihre Bilder nie einchecken und nicht in Pull Requests zeigen**, das Repository ist öffentlich.

| Datei | Inhalt |
| :-- | :-- |
| `meldung.json` | alles zur Meldung, Format in `src/report/format.ts` |
| `bild-1.jpg` | das Bild, wie es im Spiel stand |
| `bild-1-pins.jpg` | dasselbe mit nummerierten Pins |

Zu jedem Pin stehen in `meldung.json`: Lage in Weltmetern und UTM, Normale, Höhe über Boden, Kachel, Bodenart, Kollisionskörper, getroffene Netze und unter `nearby` alles im Umkreis von 3 m mit Kennung und Fundstelle in den Daten (`source`). Die Lage kommt aus der Tiefe des Bildes und stimmt deshalb auch bei Laub, Zäunen und Kleinteilen. `label` und `nearby` sind eine Zuordnung nach Abstand; im Zweifel gilt das Bild.

## Meldungen abarbeiten

```bash
npm run meldungen                                          # offene Meldungen
npm run meldungen -- --alle
npm run shot -- --gl --meldung <Pfad>/meldung.json         # dieselbe Ansicht mit dem jetzigen Stand
npm run meldungen -- fertig <id> --pr 51 "Baum versetzt"   # abhaken, die Antwort steht im Spiel
npm run meldungen -- offen <id>
```

`--ordner` nimmt eine andere Ablage. Im Vergleichsbild steht die Katze am Startplatz, sonst entspricht es der Meldung.

1. Offene Meldungen lesen, `bild-…-pins.jpg` ansehen.
2. Ansicht nachstellen, Ursache an der Fundstelle beheben, Ansicht noch einmal zeichnen und vergleichen.
3. Erst abhaken, wenn die Behebung in `main` und im Spielordner ist. Die Antwort sagt Dennis in einem Satz, was sich geändert hat.

Wo Node fehlt, reicht es, in `meldung.json` die Felder `status` (`"fixed"`), `answer` und `pr` zu setzen.
