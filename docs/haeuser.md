# Häuser

Alle Gebäude entstehen im Browser aus den amtlichen Flächen (LoD2). Die 19a und die Nr. 19 haben mit ihren Garagen eigene Modelle aus Blender, die Wahrzeichen stehen in [wahrzeichen.md](wahrzeichen.md).

## Generator

`src/houses/` rechnet in zwei Workern je Zelle ein Netz: `context.ts` ordnet die amtlichen Flächen zu Wänden und Dächern, `style.ts` wählt den Haustyp, `plan.ts` verteilt Fenster, Türen und Tore, `house.ts` baut daraus Wände, Dach und Bauteile. Drei Stufen: bis 45 m mit allen Bauteilen, bis 130 m vereinfacht, bis 700 m nur Flächen. Auf den hohen Grafikstufen reichen die feineren Formen weiter (`hoch` 72 und 350 m, `max` 112 und 700 m), und auch ferne Häuser zeigen Alterung und Relief. Ein Material (`material.ts`) färbt alles; Ebene, Farbe und Art stehen in den Ecken.

Fensterglas steht für Generator und eigene Modelle in `glass.ts`: Die Spiegelung der Szene kennt nur Himmel und Boden, deshalb steht im Glas eine gedachte Häuserzeile mit Bäumen davor. Jede Scheibe ist leicht geneigt und gewölbt, dahinter liegt ein Zimmer mit Vorhang, das nur im Shader entsteht. Türglas ist satiniert, Terrassendächer sind durchleuchtete Stegplatten. `REVEAL` in `house.ts` und `DEPTH` in `build.py` müssen gleich sein (Tiefe der Laibung). Wie dunkel Laibungen und Rahmen der eigenen Modelle sind, rechnet `tools/yard/house/shade.ts` je Ecke vor und legt es als `_SHADE` in die Datei; `make.sh` ruft es auf, etwa drei Minuten je Modell.

Putzfarbe, Gliederung, Haustür und Fensterteilung wählt `facade.ts` so, dass Häuser in Sichtweite sich nicht wiederholen. Dort stehen auch die Häufigkeiten für Blumenkästen, Markisen, Klappläden, Schneefang und Antennen. Die Rollen der Bauteile (`leaf`, `bloom`, `awning` …) färbt `paletteOf` in `style.ts`.

Belegt sind Umriss, Höhe und Dachform. Fenster, Türen, Farben und Anbauten sind nach Haustyp erfunden, außer wo `data/houses.json` ein Haus von Hand beschreibt (Schlüssel: amtliche Nummer, Felder siehe `Override` in `plan.ts`). Quergiebel, Gauben, Terrassendächer, Modulfelder und Dachaufbauten aus dem Luftbild baut `survey.ts` ein: `cuts`, `gables`, `dormers`, `covers`, `terraces`, `solar`, `onRoof`. `terraces` legt einen Belag mit Geländer auf ein Flachdach; ein `covers` mit `foot` steht auf so einem Dach statt im Boden. Ohne `height` ist `terraces` ein Belag wie eine Dachbegrünung. Er folgt der Dachneigung, so entstehen auch anders gedeckte Felder in einer Fläche. Auf Flachdächern gibt es dazu `parapet` (Attika), `boxes` (Lüftungskanäle, Technikaufbauten) und `onRoof` mit `dome` (Lichtkuppel); `glazing` verglast einen Teil einer Dachfläche. Gauben gibt es mit Flachdach (`ring`, `height`), als Schleppgaube (dazu `low`, die Höhe vorn) und mit Satteldach (`front`, `width`, `height`, `ridge`). Mit `round` ist das Dach gewölbt, `color` und `layer` geben ihm eine eigene Deckung. `hip` setzt auf ein amtliches Flachdach ein Walmdach. `roofColor` ersetzt eine falsche Dachfarbe der Kachel, `use` einen falschen Nutzungsschlüssel, `roofParts` gibt einzelnen Dachflächen eine eigene Farbe und Deckung. Eine dunkle und eine helle Dachseite sind im Luftbild meist nur Schatten und Sonne. Ein leeres `solar` entfernt ein falsch erkanntes Feld. `gap` lässt Lücken zwischen den Modulen, `along` dreht die Reihen auf einem Flachdach. Ein Eintrag in `covers` mit `open: true` ist eine Pergola: Pfosten, Balken und Latten ohne Dachhaut.

Kletterpflanzen (`src/houses/climber.ts`): Efeu, Wilder Wein oder eine Rose am Spalier an etwa jedem vierzehnten Gebäude. Ob und welche, sagt `climbsAt()` in `facade.ts`, den Platz sucht `climberOf()`. Häuser mit eigenem `style` in `data/houses.json` bekommen keine.

In der Ferne trägt die Farbe das Relief, nicht die Normale: `textures.py` malt den Schatten unter jeder Ziegelreihe und in den Mulden mit. Die Ebene `solar` wird als einzige nicht auf den gemeinsamen Mittelwert gebracht. Schatten an Boden und Traufe (`occlusion`) und Spritzschmutz über dem Sockel (`footDirt`) stehen in `src/houses/walls.ts` an den Eckpunkten.

Alterung hat auf nahen Flächen Relief (`RELIEF` in `material.ts`): Risse und abgeplatzte Farbe liegen tiefer, Moos und Flechten stehen vor. Es kommt aus denselben Masken wie die Farbe (`public/houses/wear.webp`) und läuft zwischen 16 und 28 m aus. Die Neigung liefert der Unterschied zum Nachbarbildpunkt, weitere Texturblicke waren dicht vor Wänden zu teuer. Farbe platzt dort ab, wo die Ecken Schmutz tragen (`footDirt`, Läufer unter Fensterbänken), an alten Häusern mehr.

Solarmodule erkennt `tools/geo/tiles.py` am Luftbild und irrt sich bei Schiefer, blauem Blech, Glasdächern und Schatten. `data/false-solar.json` nennt die Mitte jedes falschen Felds, `src/world/false-solar.ts` nimmt sie beim Laden heraus.

Nebengebäude, die in den amtlichen Daten fehlen, stehen in `data/extra-buildings.json`: vier Ecken im Drehsinn der Kacheln, die Traufe an der ersten Kante, dazu die Höhen an Traufe und Gegenseite. Mit `replaces` entfällt dafür ein amtliches Gebäude, dessen Umriss nicht stimmt. `src/world/extra-buildings.ts` setzt sie beim Laden als Pultdachbau in die Kachel, mit `use` 51009_1610 als Dach auf Pfosten. Die Werkzeuge, die `tile.json` selbst lesen, sehen sie nicht.

Amtliche Gebäude, die es laut Luftbild nicht mehr gibt, nennt `data/false-buildings.json`.

Drei Fehler der amtlichen Daten gleicht der Generator selbst aus. `repair.ts` entfernt Zipfel, also wenige Zentimeter dicke, haushohe Wände, die der Umriss aus einer Hausecke zieht. `context.ts` erkennt Häuser, deren Dächer in einer Flucht aneinanderstoßen (`twin`): Sie richten Deckung, Überstand und Höhe nach dem größten Haus der Reihe. `roof.ts` teilt Dachkanten dort, wo ein höherer Nachbar beginnt; nur an diesem Stück fehlt der Überstand, und jede Kante bleibt gerade.

`attached.ts` deutet hohe, kleine Überdachungen an Wohnhäusern um, rund 60 im Ort. Amtlich heißt so alles, was über freiem Boden steht. Mit geneigtem Dach wird daraus ein auskragender Quergiebel oder Erker in der Farbe seines Hauses, mit flachem Dach ein Balkonturm.

Beim Laden hebt `src/world/settle.ts` den Hausfuß (`baseY`) auf das Gelände am Haus, denn die amtliche Grundhöhe ist der tiefste Punkt am Umriss. Höhen in `data/houses.json` zählen ab dem gehobenen Fuß. Häuser mit eigenem Modell bleiben unberührt.

Putzfarbe und Gliederung der Wohnhäuser wählt `facade.ts`: zwölf Farbfamilien und acht Gliederungen (zweifarbig, Fensterrahmung, Eckstreifen, Geschossband, Giebelschalung, hoher Sockel, Klinkersockel, schlicht), gewichtet nach Haustyp. Jedes Haus nimmt aus seiner Reihenfolge die erste, die kein Nachbar im Umkreis von 34 m schon hat. Häuser mit eigenem `style` in `data/houses.json` bleiben davon unberührt.

Was die Fassade über das Fensterraster hinaus prägt, verteilt `compose.ts` nach Haustyp (Anteile in `SHARE`): Seitenteile neben der Haustür, Windschutz unter dem Vordach, Klinker- oder Holzfeld um die Tür, Treppenhausfenster oder Glasbausteine darüber, breite Wohnzimmerfenster, Erker, bodentiefe Fenster mit Geländer, verkleidete Westgiebel, Farbfelder zwischen den Geschossen und Edelstahlkamine. Die Geometrie steht in `extras.ts`. Balkone liegen bevorzugt an Südgiebeln, etwa die Hälfte über die ganze Hausbreite, manche auf Pfosten. Jedes Merkmal hat einen eigenen Zufallsstrom, damit Haus- und Terrassentüren und die Wege davor bleiben, wo sie sind. `flat` in `data/houses.json` hält die Wand frei von Erker, Balkonpfosten und Kamin, wenn dort schon etwas steht.

Neben der Haustür hängt die echte Hausnummer aus den amtlichen Gebäudedaten (`data/house-numbers.json`, 2103 Häuser), als blaues oder weißes Emailleschild oder als einzelne Ziffern. Hat ein Haus mehrere Nummern, gilt die erste. Die Ziffern sind Bauteile (`digit0` bis `digith`), umgewandelt aus der Schrift DINish (`tools/houses/dinish-digits.ttf`, nur die nötigen Zeichen).

| Befehl | Zweck |
| :-- | :-- |
| `python tools/houses/textures.py src` | Texturen neu rechnen (`public/houses/*.webp`, `*.jpg`) |
| `python tools/houses/kit.py` | Bauteile neu bauen (`public/houses/kit.bin`), mit `--render bild.png --only a,b` als Bild |
| `python tools/houses/house_numbers.py ROHDATEN/lod2` | Hausnummern neu auslesen (`data/house-numbers.json`) |
| `node tools/houses/check.ts [--detail near] [--id …] [--tiles=-3_-2]` | jedes Haus bauen, Lücken und verkehrte Flächen suchen |
| `node tools/houses/joints.ts [--id …]` | im ganzen Ort nach Zipfeln, schiefen Dachkanten, Dächern im Nachbarhaus und ungleichen Doppelhäusern suchen |
| `node tools/houses/look.ts --gl name:x,h,z:x,h,z:fov` | Bild von einem freien Punkt |

## Eigene Modelle

`src/yard/models.ts` nennt je Modell die Gebäude: `house` ist die 19a mit Garage und deren Anbau, `house-19` die Nr. 19 mit Doppelgarage. `tools/yard/house/make.sh <Python mit bpy 5.3, numpy, scipy, pillow> <Modell>` baut `public/yard/<Modell>.glb` und `<Modell>-mask.webp`:

1. `export.ts` gibt den Rohbau aus dem Generator aus, mit den Öffnungen aus `data/houses.json`.
2. `build.py` baut in Blender weiter: unebener Putz mit runden Kanten, vorstehender Sockel mit Abplatzungen, einzelne Ziegel, Sektionaltor mit Sicken und Beulen.
3. `masks.py` malt die Alterung auf uv1: R Schmutz, G Bewuchs, B Risse und Abplatzungen, am Tor Rost, auf dem Dach Flechten.

Ursprung aller Modelle ist x −592, y 0, z −510. uv0 sind Meter, uv1 ist überlappungsfrei. Das Material steht in `src/yard/house-material.ts`. Bis 130 m ersetzen sie den Generator, dahinter und für die Kollision gilt weiter der Generator. Den Schatten der Ziegel wirft `schatten`, ein unsichtbares Modell mit einem Drittel der Dreiecke. `preview.py` rendert ein Kontrollbild in Blender.

## Alter Putz und Dachränder

- `bareBrick()` in `src/houses/house.ts` legt an Ställen und alten Siedlerhäusern mit der Putzebene `renderOld` Ziegelwerk frei, meist vom Sockel her, mit einem Rand aus Unterputz. Ob, wo und wie groß entscheidet die Gebäude-ID. Fenster, Tore und Knicke der Mauer bleiben frei. Die Stellen sind erfunden.
- `edgingOf()` in `src/houses/facade.ts` wählt Ortbretter, Untersicht, Balkonholz und Rinne je Haus so, dass Nachbarn sich unterscheiden. Doppelhäuser und Anbauten übernehmen die Wahl ihres Haupthauses.
- `roofColor()` in `src/houses/style.ts` geht zwischen Braun und Rot gleitend über, damit die Unterschiede aus dem Luftbild erhalten bleiben.
- `isPrefabGarage()` erkennt Fertiggaragen (flach, rund 3 x 6 m): Putz und ein Tor an der schmalen Seite, die Richtung gibt bei Bedarf `front` vor.
- `flatRoof()` deckt Dächer unter 9 Grad mit Blech und ganz flache mit Bahnen statt mit Ziegeln. Bei Hallen, Ställen und Schuppen (alles außer Wohnhäusern und Walmdächern) gilt Blech bis 22 Grad, ab 30 Grad tragen auch große Ställe Ziegel. `metalColor()` gibt dem Blech den Ton aus dem Luftbild: Rot, Weiß, Blaugrau oder Beige.
- `lightRoof()` gibt Schuppen und Flachgaragen die Deckung nach dem Luftbild: rote Ziegel oder rotes Blech, helles Blech, sonst Dachpappe. Grüne und sehr dunkle Farben sind Bäume und ihr Schatten und zählen nicht.
