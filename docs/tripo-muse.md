# Modelle mit Tripo und Muse Video 2

Für einzelne Dinge nahe der Kamera, die in Blender lange dauern: Tiere, Fahrzeuge, Gartenmöbel. Beides läuft über fal.ai und kostet Geld. Jede Ausgabe steht vor dem Start in [budget.md](budget.md).

## Ablauf

1. **Bogen zeichnen:** Ein Bild zeigt das Ding von vorn, links, hinten und rechts, alles gleich groß, vor hellgrauem Grund in weichem Licht ohne Schatten. Die Vorderansicht muss wirklich die Front zeigen.
2. **Modell erzeugen:** Den Bogen in vier Bilder schneiden und an `tripo3d/h3.5/multiview-to-3d` geben, Textur „detailed“. Kosten: 0,50 USD je Modell.
3. **Verkleinern:** `python tools/tripo/prepare.py` macht aus rund einer Million Dreiecken 5.000 bis 30.000, legt neue große UV-Flächen an und backt Farbe, Normalen und Rauheit. Größe und Ziel je Modell stehen in `tools/tripo/models.json`.
4. **Ansehen:** Von allen Seiten rendern, bevor es ins Spiel kommt.
5. **Bewegen (nur Tiere):** Muse Video 2 macht aus der Seitenansicht einen Clip der Bewegung, 0,32 USD für 8 Sekunden. Er dient als Vorlage und kommt nicht ins Spiel. `tools/tripo/schaf.py` baut Skelett, Gewichte und Bewegungen in Blender danach.
6. **Einbauen:** Gegenstände kommen in `public/props/kit.glb`, siehe [ausstattung.md](ausstattung.md). Tiere mit Skelett bleiben eigene Dateien unter `public/animals/`.

Die Rohmodelle, Clips und fertigen Dateien liegen unter `/mnt/project-files/tripo/`.

## Erfahrungen

- Das Seitenverhältnis stimmt oft nicht. `size` in `models.json` setzt die echten Maße in allen drei Achsen.
- Bei dünnen Teilen wie Gestellen holt das Backen Farbe von der falschen Fläche. Ein kleiner `cage` (0,004) hilft.
- `paint` trennt den Lack ab, damit das Spiel Autos umfärben kann. Tripo gibt hellem Lack oft kaum Metall mit, dann hilft `"kind": "light"`: Lampen, Kühlergrill und Kennzeichen stehen als Ecken in `keep`, abgelesen aus Ansichten von vorn und hinten.
- Eine große Fläche mit Löchern (Haube samt Kühlergrill) faltet sich beim Abwickeln und verschmiert. `prepare.py` misst das und teilt solche Flächen, bis sie glatt liegen.
- Die Lackmaske entsteht in der großen Rohtextur und wird mitgebacken, erst danach wird verkleinert. Sonst fransen Lampen und Grill aus.
- Autos brauchen beim Backen einen kleinen Abstand (`cage` 0.007), sonst trifft der Strahl falsche Teile. Schwarze Flecken heißen, dass der Abstand zu klein ist.
- Dunkle Risse in den gebackenen Bildern kommen von UV-Inseln, die sich selbst überlappen. `prepare.py` trennt solche Inseln auf (`part_layers`) und schlägt Krümel wieder den Nachbarinseln zu.
- Alle vier Ansichten müssen gleich hoch sein und auf derselben Grundlinie stehen, sonst passen die Seiten nicht zusammen.
- Lange, flache Dinge wie eine Gartenbank brauchen eine breite Vorderansicht. Der erste Bogen zeigte sie fast nur von der Kante, da hing die Lehne neben dem Sitz. Der zweite mit breiter Front ist gelungen.
- Fahrräder sind ungeeignet: Speichen, Kette und Rahmen sind zu dünn.
- Schriftzüge und Logos in der Vorlage ausschließen, sonst landen erfundene Marken auf dem Modell.
- Der Clip gibt Rhythmus und Haltung vor, die Geschwindigkeit ergibt sich aus der Strecke, die ein stehender Huf im Bild zurücklegt. Nur so rutschen die Hufe im Spiel nicht.
