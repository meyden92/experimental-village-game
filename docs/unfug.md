# Unfug, Aufgaben und Geschichte

Die Katze wirft Töpfe um, räumt gedeckte Tische ab, klaut Essen und sammelt, was eine Elster im Dorf verloren hat. Ein roter Faden in drei Kapiteln führt vom leeren Napf bis auf den Maibaum. Es gibt keine Leute und keine Gespräche: Was gesagt wird, sind Gedanken der Katze.

## Unfug

| Datei | Inhalt |
| :-- | :-- |
| `src/props/loose.ts` | was lose ist (`TRAITS`: Masse, Material, Bruch), gedeckte Tische (`dress`), feste Stücke aus `data/unfug.json`, Verzeichnis (`LooseProps`) |
| `src/mischief/body.ts` | Fallen, Kippen, Rollen, Aufprall, ohne Bild und Ton |
| `src/mischief/index.ts` | findet, was in Reichweite liegt, führt Pfote und Maul, lässt zerbrechen, meldet Ereignisse |
| `src/mischief/swipe.ts` | Ablauf des Hiebs |
| `src/mischief/stage.ts` | zeichnet alles Gelöste, gleiche Netze in einem Aufruf |
| `src/mischief/goals.ts` | Fußballtore |
| `src/audio/clatter.ts` | Klänge, berechnet in `synth.ts` |
| `tools/mischief/models.py` | baut `kram.glb` und `kram.json`: Geschirr, Essen, Fundstücke, Scherben |

Solange nichts passiert, stehen die Dinge wie jede andere Ausstattung im Feld der Zelle und kosten nichts extra. Erst wenn die Katze etwas berührt, verschwindet es dort (`LooseProps.take`) und wird ein eigener Körper. Liegt er still, rechnet nichts mehr. Es gibt höchstens 26 lose Dinge und 48 Scherben, danach verschwindet das fernste. Verschwindet etwas oder bleibt es liegen, meldet `app.shifted()` das dem Fußschatten; was noch fällt, steht nicht in dessen Karte. Entlädt die Zelle, steht beim nächsten Besuch alles wieder da.

**Neues Modell umwerfbar machen:** Eintrag in `TRAITS`. Der Schwerpunkt kommt aus dem Netz, Blätter zählen nicht als fester Teil. **Einzelnes Stück aufstellen:** Zeile in `data/unfug.json` mit eindeutiger `id`; `y` ist die Höhe über dem Boden, `table` der Fußpunkt des Tischs, dessen Höhe gilt. `node tools/mischief/orte.ts` prüft, ob die Katze herankommt.

Nach `models.py` das Modell packen: `npx @gltf-transform/cli meshopt kram.glb kram.glb --level medium`.

## Geschichte

| Datei | Inhalt |
| :-- | :-- |
| `src/story/chapters.ts` | Kapitel, Aufgaben, Nebenaufgaben, Gedanken |
| `src/story/finds.ts` | die 20 Stücke der Sammlung |
| `src/story/scenes.ts`, `scene.ts` | Kameraszenen und wie sie ablaufen |
| `src/story/tale.ts` | Fortschritt, gespeichert unter `karlshuld.aufgaben` |
| `src/story/index.ts` | hört Unfug, Jagd, Revier und Ruhe zu, zeigt Gedanken, startet Szenen |
| `src/ui/story-view.ts` | Aufgabenliste, Taste am Gegenstand, Marke, Balken, Menüseite „Aufgaben“ |

Eine Aufgabe zählt Ereignisse (`counts`). Hat sie `find`, gilt sie auch, wenn das Stück schon vorher eingesammelt war: So bleibt niemand hängen. Rechts oben steht die offene Aufgabe und darunter die Nebenaufgabe, die am weitesten ist.

Szenen lassen sich mit der Leertaste überspringen und laufen nur einmal. Punkte sind Weltmeter mit der Höhe über dem Boden, mit `cat: true` relativ zur Katze.

## Zuhause

Jeder neue Spieler beginnt an einem zufälligen Platz im Dorf (`src/home/index.ts`, gespeichert unter `karlshuld.zuhause`). Dort stehen Napf und Sammlung, dorthin bringt die Katze ihre Mäuse, und dort spielt das erste Kapitel: Gartentisch, Töpfe, Federn und Löffel liegen in der Nähe. Die Szenen rechnen ihre Kamera aus dem Platz aus.

Die Plätze stehen in `data/startplaetze.json`. `node tools/home/plaetze.ts [id,id]` sucht sie rund um die Orte aus `data/startorte.json`; nach Änderungen an Häusern oder Ausstattung dort neu laufen lassen. Werkzeuge und Prüfbilder nehmen immer den ersten Platz, `?start=x,z` setzt die Katze an eine feste Stelle.

## Weiterspielen

`src/cat/whereabouts.ts` merkt sich alle zwei Sekunden, wo die Katze steht (`karlshuld.standort`), außer im Sprung, im Wasser, in einer Szene und im Rundflug. Der nächste Start sucht dort freien Boden und nimmt sonst das Zuhause des Spielers. „Geschichte von vorn beginnen“ setzt sie dorthin zurück. Umgeworfenes wird nicht gespeichert.

## Ansehen

- `node tools/mischief/bild.ts <Ordner> [Bild]` zeigt Hieb, Klauen, Rennen, Ball und Fund auf leerem Boden, je Bild unter einer Minute.
- `node tools/mischief/hof.ts <Ordner> [Bild]` spielt Hieb, Klauen und Umrennen im echten Hof.
- `node tools/mischief/szenen.ts <Ordner> [Szene]` zeigt Anfang und Ende jeder Einstellung.
- `npm run ui -- --gl --part aufgaben` spielt Klauen, Fressen, Umwerfen und die Aufgabenliste mit der Tastatur.
