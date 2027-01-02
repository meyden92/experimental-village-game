# Spielmechanik

Alles, was die Katze im Spiel tut, soll zu einer echten Katze in einem echten Dorf passen: keine Punkte in der Luft, keine Leuchtpfeile, keine Sprechblasen. Was der Spieler wissen muss, zeigen Ohren, Blick und Geräusche; Text gibt es dort nur beim ersten Lernen.

Aufgaben, Gedanken und die Taste am Gegenstand sind die Ausnahme, die Dennis am 30. Dezember 2026 wollte, siehe [unfug.md](unfug.md).

## Mäusejagd

Auf kurzem Rasen und offenen Äckern rund um die Katze leben bis zu drei Feldmäuse, jede mit einem Loch.

1. **Hören:** Es raschelt, und die Katze wendet Kopf und Ohren dorthin.
2. **Anschleichen** mit C. Rennen hört eine Maus aus 11 m, Gehen aus 5,5 m, Schleichen erst aus 75 cm. Von hinten sieht sie die Katze nicht.
3. **Warten:** Richtet sich die Maus auf, lauscht sie. Wer still hält, bis sie weiterfrisst, hat danach die besten Aussichten.
4. **Springen** mit der Leertaste aus höchstens 1,9 m. Kurz davor pendelt das Becken der Katze, und das Bild rückt über ihre Schulter heran. Sicher ist der Fang aus rund einem Meter bei einer ahnungslosen Maus. Eine lauschende reagiert schneller und ist fort.
5. **Heimbringen:** Die Katze trägt die Maus im Maul, ein Pfeil zeigt zum Napf. E legt sie ab, anderswo frisst sie sie mit E. Ist sie satt, legt sie sie ab und kann sie mit E wieder aufnehmen. Am Napf bleiben die letzten acht liegen, auch beim nächsten Spiel.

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

## Ausdauer und Hunger

Unten links stehen zwei Balken. Alle Zahlen stehen in `VITALS` und `FOOD` in `src/cat/vitals.ts`.

- **Ausdauer:** Rennen leert sie in 20 Sekunden, auch im Sprung. Danach geht die Katze, bis sie wieder bei einem Viertel ist. Gehen, Schleichen, gewöhnliche Sprünge und Klettern kosten nichts, ein [großer Satz](steuerung.md) je nach Höhe und Weite bis zu 15 %. Ist sie erschöpft, reicht er kaum weiter als ein gewöhnlicher Sprung.
- **Erholung:** Von leer auf voll dauert es 12 Sekunden, im Liegen die Hälfte.
- **Sättigung:** Ein voller Bauch reicht 15 Minuten, mit viel Rennen etwa halb so lange. Unter 30 % erholt sich die Ausdauer immer langsamer, bei 0 gar nicht mehr. Die Katze stirbt nicht und kann immer gehen und jagen.
- **Essen:** Mäuse gibt es auf jedem Rasen und Feld, Wurst, Steak, Kuchen und Brezen auf gedeckten Tischen im ganzen Ort. Ein abgeräumter Tisch ist wieder gedeckt, wenn die Katze weit weg war.

Im Menü, in Szenen und auf dem Rundflug ruht beides. Der Stand liegt im Browser unter `karlshuld.kraft`.

## Vögel

Rund um die Katze suchen fünf Haussperlinge und eine Amsel nach Futter, die Sperlinge überall im Hof, die Amsel nur auf Rasen. Fangen lassen sie sich noch nicht.

1. **Aufschauen:** Kommt die Katze näher, hören alle auf zu picken und recken den Hals, dazu ein Warnlaut. Hält sie still, fressen sie nach ein paar Sekunden weiter.
2. **Auffliegen:** Kommt sie weiter heran, fliegt einer auf und die übrigen gleich hinterher, von der Katze weg auf ein Dach oder in einen Baum. Eine rennende Katze bemerken sie aus 11 m, eine gehende aus 5 m, eine schleichende aus 1,7 m.
3. **Wiederkommen:** Nach einer Weile segeln sie an anderer Stelle in der Nähe herunter. Läuft die Katze weit weg, kommen sie aus einem Baum oder von einem Dach der neuen Gegend.

Wer Vögel aufscheucht, verdirbt sich die Jagd: Mäuse im Umkreis von 5 m erstarren, beim Zetern der Amsel im Umkreis von 12 m. Ist keine Maus in der Nähe, schaut die Katze den Vögeln nach.

Am Himmel jagen zwölf Schwalben, über freiem Feld auch dicht am Boden, und sieben Haustauben kreisen gemeinsam über den Dächern. Auf den höheren Grafikstufen sind es mehr (`COUNT` in `src/birds/sky.ts`). Nachts und bei Regen ziehen sie fort. Sie kosten je Art einen Zeichenaufruf und werfen keinen Schatten. In Prüfbildern fehlen sie, `?ohne=voegel` lässt sie auch im Spiel weg.

| Datei | Inhalt |
| :-- | :-- |
| `src/birds/sky-flight.ts` | Flug der Schwalben und Tauben: Ziele, Kurven, Steigen über Dächer und Bäume, Flügelschlag |
| `src/birds/sky-model.ts` | ihre Form und Farben, alle Vögel einer Art in einem Netz |
| `src/birds/sky.ts` | Anzahl, Hindernisse aus der Welt |
| `src/birds/flock.ts` | Verhalten: Picken, Hüpfen, Bemerken, Flug, Rückkehr (`SPARROW`, `BLACKBIRD`, `FLOCK`, `REACH`) |
| `src/birds/index.ts` | Futterstellen, Sitzplätze, freie Flugwege, Verbindung zu Katze und Mäusen |
| `src/birds/bird-model.ts` | Modell und Bewegung; ab 7 m Entfernung steht ein einfacheres Netz |
| `src/audio/bird-voices.ts` | Tschilpen (Aufnahme), Warnlaute und Flügelschlag (berechnet) |
| `src/world/spots.ts` | freie Stellen am Boden und Baumkronen, auch für die Mäuse |
| `src/core/puppet.ts` | Modell mit eigenem Skelett, auch für die Mäuse |
| `tools/birds/voegel.py` | baut `public/birds/*.glb` in Blender, die Blender-Datei liegt unter `/mnt/project-files/voegel/voegel.blend` |

`node tools/birds/bild.ts <Ordner> [Szene]` zeigt die Vögel auf ebenem Boden, `node tools/birds/hof.ts <Ordner> [Szene]` im Hof der 19a, `node tools/birds/himmel.ts <Ordner>` Schwalben und Tauben über der Straße.

## Schafe

Im Gehege an der Hauptstraße 80 grasen sechs Schafe, daneben liegen zwei Gruppen als feste Gegenstände. Sie fressen, heben den Kopf, kauen und schauen sich um, dann gehen sie ein paar Schritte weiter.

1. **Aufschauen:** Kommt die Katze näher als 4,5 m, heben sie den Kopf und sehen ihr nach.
2. **Ausweichen:** Kommt sie ihnen ganz nah oder rennt sie auf sie zu, gehen sie ein Stück weg.

Alle Bewegungen stecken im Modell. Der Gang ist Bild für Bild nach einem Clip gebaut, siehe [tripo-muse.md](tripo-muse.md).

| Datei | Inhalt |
| :-- | :-- |
| `data/pastures.json` | Grenze des Geheges und Startplätze |
| `src/animals/herd.ts` | Verhalten (`SPAN`, `NOTICE`, `YIELD`, `ROOM`) |
| `src/animals/sheep-model.ts` | Modell, Überblenden der Bewegungen, Blick zur Katze, einfacheres Netz ab 14 m |
| `src/animals/index.ts` | Verbindung zu Boden, Katze und Kollision |
| `tools/tripo/schaf.py` | baut `public/animals/schaf.glb` in Blender |

## Revier

Mit E markiert die Katze Pfosten, Zäune, Hausecken und Stämme. Miauen tut E weiter überall dort, wo es nichts zu markieren gibt.

- **Reiben:** Sie geht an der Stelle entlang, drückt erst die Wange und dann die Flanke daran, den Schwanz steil aufgestellt.
- **Kratzen:** An Rinde und hohem Holz richtet sie sich auf und zieht abwechselnd acht Mal mit den Vorderpfoten. Helle Riefen bleiben im Holz.
- Wer losläuft oder springt, bricht ab. Es zählt, sobald sie die Stelle richtig berührt hat.
- Steht sie vor einer neuen Stelle, schaut sie dorthin. Den Hinweis mit der Taste gibt es nur bei den ersten fünf Marken.
- Eine Marke reicht 22 m weit, die nächste geht ab 11 m Abstand. Kratzen geht auch dazwischen an jedem Stamm, derselbe zählt aber nur einmal. An fahrenden Autos und Schafen haftet nichts (`roams` in `src/cat/collision.ts`). Die Karte zeigt die Fläche und jede Marke. Reicht das Revier zum ersten Mal in einen Block, steht dessen Name kurz im Bild.

| Datei | Inhalt |
| :-- | :-- |
| `src/territory/gesture.ts` | Ablauf der beiden Bewegungen (`RUB`, `SCRATCH`) |
| `src/territory/marks.ts` | Marken, Fläche, gespeicherter Stand (`MARKS`) |
| `src/territory/index.ts` | findet Stellen, verbindet Katze, Spuren, Ton und Oberfläche |
| `src/territory/scratches.ts` | Kratzspuren im Holz, alle in einem Zeichenaufruf |
| `src/cat/model/animator.ts` | Haltungen (`rear`, `RUB`, `CLAW`) |

`node tools/territory/bild.ts <Ordner> [Szene]` zeigt die Bewegungen auf ebenem Boden, `node tools/territory/hof.ts <Ordner> [Szene]` im Hof, `npm run ui -- --part revier` spielt sie im Spiel durch. Der Stand liegt im Browser unter `karlshuld.revier`.

## Lieblingsplätze

Mit R legt sich die Katze hin, mit R oder beim Loslaufen steht sie wieder auf.

1. **Treten:** Auf Rasen und Erde tritt sie erst eine Weile auf der Stelle.
2. **Liegen:** Nach vier Sekunden zeigt sich, ob ihr der Platz gefällt: wenn die Sonne darauf scheint, wenn er mindestens 45 cm über dem Boden liegt oder wenn ein Dach darüber ist. Dann schnurrt sie, und die Karte merkt sich die Stelle als Lieblingsplatz. Der nächste zählt ab 8 m Abstand.
3. **Schlafen:** Nach 20 Sekunden rollt sie sich ein und schließt die Augen. Die Kamera zieht langsam um sie herum.

Vor einer liegenden Katze haben Vögel weniger Angst. Den Hinweis mit der Taste gibt es nur bei den ersten drei Plätzen, wenn sie an einer guten Stelle stillsteht.

| Datei | Inhalt |
| :-- | :-- |
| `src/rest/index.ts` | Ablauf und Zeiten (`TIME`), Verbindung zu Katze, Ton und Oberfläche |
| `src/rest/cosy.ts` | Sonne, Höhe oder Dach: Der Weg zur Sonne wird gegen feste Körper und Baumkronen geprüft |
| `src/rest/places.ts` | Plätze und gespeicherter Stand (`PLACES`) |
| `src/cat/model/animator.ts` | Haltungen (`knead`, `lie`, `sleep`), Einrollen (`CURL`), Lider (`LID`) |

`node tools/cat/bild.ts <Ordner> schlafen,treten,lider` zeigt die Haltungen, `npm run ui -- --part ruhe` spielt sie im Spiel durch. Der Stand liegt im Browser unter `karlshuld.plaetze`.

## Ideen für danach

Nach erwarteter Wirkung geordnet.

| Idee | Was der Spieler tut | Braucht |
| :-- | :-- | :-- |
| Vögel fangen | Mit viel Geduld aus der Deckung einen Spatz erwischen, schwerer als eine Maus | Entscheidung, ob es zum Spiel passt |
| Tageslauf | Abends mehr Mäuse, morgens mehr Vögel, nachts Augenleuchten | Lichtstimmungen, die ineinander übergehen |
| Hunde und Autos | Hund bellt hinter dem Zaun, Autos auf der Neuburger Straße zwingen zum Warten | Modelle, Fahrwege, Ton |
| Menschen | Jemand öffnet die Tür, füllt den Napf, krault die Katze | Figuren in hoher Qualität, sehr aufwendig |
