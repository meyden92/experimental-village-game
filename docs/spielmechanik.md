# Spielmechanik

Alles, was die Katze im Spiel tut, soll zu einer echten Katze in einem echten Dorf passen: keine Punkte in der Luft, keine Leuchtpfeile, keine Sprechblasen. Was der Spieler wissen muss, zeigen Ohren, Blick und Geräusche; Text gibt es nur beim ersten Lernen.

## Mäusejagd

Auf kurzem Rasen und offenen Äckern rund um die Katze leben bis zu drei Feldmäuse, jede mit einem Loch.

1. **Hören:** Es raschelt, und die Katze wendet Kopf und Ohren dorthin.
2. **Anschleichen** mit C. Rennen hört eine Maus aus 11 m, Gehen aus 5,5 m, Schleichen erst aus 75 cm. Von hinten sieht sie die Katze nicht.
3. **Warten:** Richtet sich die Maus auf, lauscht sie. Wer still hält, bis sie weiterfrisst, hat danach die besten Aussichten.
4. **Springen** mit der Leertaste aus höchstens 1,9 m. Kurz davor pendelt das Becken der Katze, und das Bild rückt über ihre Schulter heran. Sicher ist der Fang aus rund einem Meter bei einer ahnungslosen Maus. Eine lauschende reagiert schneller und ist fort.
5. **Heimbringen:** Die Katze trägt die Maus im Maul, ein Pfeil zeigt zur Haustür der 19a. E legt sie ab, anderswo lässt sie sich mit E wieder aufnehmen. Vor der Tür bleiben die letzten acht liegen, auch beim nächsten Spiel.

Eine verscheuchte Maus bleibt eine Weile im Loch und taucht dann woanders auf. Laute wie ein Miauen erschrecken alle Mäuse im Umkreis von 7 m.

| Datei | Inhalt |
| :-- | :-- |
| `src/hunt/vole.ts` | Verhalten einer Maus, Hören und Sehen (`VOLE`, `NOISE`, `SIGHT`) |
| `src/hunt/hunt.ts` | Löcher, Ziel, Fang, Tragen, Ablegen (`HUNT`) |
| `src/hunt/index.ts` | Verbindung zu Katze, Boden und Kollision |
| `src/hunt/vole-model.ts` | Modell und Bewegung der Maus |
| `src/ui/hunt-hints.ts` | Hinweise, bis zwei Mäuse zu Hause sind |
| `tools/hunt/maus.py` | baut `public/hunt/maus.glb` in Blender, die Blender-Datei liegt unter `/mnt/project-files/jagd/maus.blend` |

`node tools/hunt/bild.ts <Ordner> [Szene]` zeigt einzelne Szenen auf ebenem Boden. Der Stand liegt im Browser unter `karlshuld.jagd`.

## Ideen für danach

Nach erwarteter Wirkung geordnet.

| Idee | Was der Spieler tut | Braucht |
| :-- | :-- | :-- |
| Vögel am Boden | Spatzen und Amseln picken in den Höfen und fliegen auf, wenn die Katze kommt. Schwerer zu fangen als Mäuse, und das Dorf lebt | Vogelmodelle mit Flügelschlag |
| Revier | An Pfosten reiben, an Rinde kratzen. Die Karte zeigt, welche Ecken schon der Katze gehören, und lockt in neue Blöcke | zwei Bewegungen, Anzeige auf der Karte |
| Lieblingsplätze | Sich selbst hinlegen, wo es warm ist: Mauer, Motorhaube, Fensterbank. Dort schnurrt sie, die Zeit vergeht schneller | Taste zum Hinlegen, Stellen im Dorf |
| Tageslauf | Abends mehr Mäuse, morgens mehr Vögel, nachts Augenleuchten | Lichtstimmungen, die ineinander übergehen |
| Andere Katzen | Ein Nachbarkater am Zaun: anstarren, buckeln oder weichen | zweites Fell, Haltungen, Verhalten |
| Hunde und Autos | Hund bellt hinter dem Zaun, Autos auf der Neuburger Straße zwingen zum Warten | Modelle, Fahrwege, Ton |
| Menschen | Jemand öffnet die Tür, füllt den Napf, krault die Katze | Figuren in hoher Qualität, sehr aufwendig |
