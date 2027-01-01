# Der Erzähler

Ein hochnäsiger alter Kater kommentiert, wo die Katze ist und was sie tut. Er spricht auch die Gedanken der Geschichte. Jeder Satz steht dabei unten im Bild. Der Regler „Erzähler“ im Menü unter Ton stellt ihn leiser, bei 0 schweigt er, und die Geschichte denkt nur im Bild weiter.

## Aufbau

| Datei in `src/narrator/` | Aufgabe |
| :-- | :-- |
| `lines.json` | alle Kommentare nach Anlass |
| `topics.ts` | je Anlass: wie wichtig er ist, wie lange danach Ruhe ist, wie lange sich ein verspäteter Kommentar lohnt |
| `director.ts` | entscheidet, wann welcher Satz kommt |
| `watch.ts` | erkennt Orte, Uhrzeit, Wetter und was die Katze gerade tut |
| `index.ts` | verbindet Ereignisse des Spiels mit Anlässen |
| `speech.ts` | spielt die Aufnahme zum Text ab |
| `clips.json`, `clips/` | Aufnahmen und der Text, zu dem sie gehören |

- Ein Kommentar geht über `story.think()`. Darum reden Geschichte und Erzähler nie gleichzeitig, und die Geschichte hat Vorrang.
- Jeder Satz eines Anlasses kommt einmal, bevor sich einer wiederholt. Der Stand bleibt im Browser.
- Passiert nichts, folgt nach 35 bis 75 Sekunden ein Gedanke aus `gedanken`.
- Zu welcher Aufnahme ein Text gehört, entscheidet der genaue Wortlaut. Wer einen Gedanken in `src/story/` ändert, braucht eine neue Aufnahme. `tests/narrator.test.ts` nennt Texte ohne Ton.
- In Szenen steht jedes Bild mindestens so lange, wie sein Satz dauert.

Die Sätze verraten keine Adresse und spotten nicht über echte Menschen oder Betriebe aus dem Dorf.

## Neue Sätze einsprechen

1. Kosten in [budget.md](budget.md) eintragen.
2. Sätze als `[["anlass-3", "Text"], …]` in eine JSON-Datei schreiben, höchstens rund 900 Zeichen zusammen. Der Name ist der Name der Aufnahme.
3. Auf fal.ai `google/gemini-3.8-flash-tts` mit der Stimme `Algenib` aufrufen: als `prompt` die Texte mit je einer Leerzeile dazwischen, als `style_instructions` den Inhalt von `tools/narrator/style.txt`.
4. `python3 tools/narrator/cut.py saetze.json aufnahme.wav` schneidet die Aufnahme, gleicht die Lautstärke an und ergänzt `clips.json`. Es braucht ffmpeg, espeak-ng und die Python-Pakete librosa und soundfile. Zeilen mit „prüfen“ anhören.
