# Gehölze in Block 1

Niedrige Sträucher in Block 1 stammen aus Scans von Poly Haven. Laubbäume und junge Straßenbäume (`lime`), hohe Sträucher (`bush`) und Fichten (`spruce`) lässt `grow.py` wachsen: Kronen mit Lücken zwischen den Astpartien und Blättern in echter Größe, zusammengesetzt aus den Fotos der Scans. Geladen werden sie von `src/yard/plants.ts`. Hecken und alle Pflanzen außerhalb macht `src/ground/plants/`, die Bäume und Sträucher dort wachsen mit `tools/plants/village.py` nach demselben Verfahren.

```
python tools/yard/plants/fetch.py     # Scans laden, nach $YARD_CACHE (Vorgabe /tmp/karlshuld-yard)
python tools/yard/plants/reduce.py    # vereinfachen, optional mit Artnamen
python tools/yard/plants/grow.py      # Bäume und Sträucher wachsen lassen, nimmt die Blätter wie das Laub im Dorf (tools/plants/leaves.py)
python3 tools/yard/plants/layout.py   # Standorte aus data/survey/block-1.json
npx @gltf-transform/cli@4 meshopt $YARD_CACHE/glb/lime.glb public/yard/plants/lime.glb --level medium \
  --quantize-position 14 --quantize-texcoord 14 --quantize-normal 10   # je Art
```

`reduce.py` und `scene.py` brauchen `bpy` 5.3, `numpy`, `scipy` und `pillow`.

- `species.json`: je Art der Scan, seine Materialien und drei Stufen. `grid` zieht verzweigtes Holz in einem Raster zusammen, weil Blender es sonst nicht weiter vereinfacht.
- Netznamen: `v<Fassung>_l<Stufe>_leaf` und `…_wood<Teil>`.
- Farbe je Eckpunkt: R Licht im Inneren der Krone, G Zufall je Blatt, B Höhe in der Pflanze für den Wind.
- Damit eine Krone aus 10 bis 30 m nicht wie geknetet aussieht: viele kleine Blätter an verzweigten Zweigkarten, Lücken zwischen den Partien (`airy`), eine eigene Neigung je Blatt in der Normalenkarte, schärfere Mipmaps (`SHARPER`) und kaum Ausgleich der Deckung in kleinen Mipmaps.
- Sträucher (`bush`) bestehen aus Ruten vom Fuß aus (`canes`): verschieden lang, nach außen geneigt, unten kahl. So bleibt der Umriss offen, und man sieht Holz zwischen den Blättern.
- Nahe der Kamera zeichnet das Spiel Laubbäume und Sträucher aus einzelnen, am Mittelnerv gefalteten Blättern statt Zweigkarten. `src/yard/leaves.ts` baut sie beim Laden in einem Worker aus den Karten der feinen Stufe, `LEAFY` in `plants.ts` legt Reichweite und Zahl je Art und Grafikstufe fest. Wo die Blätter auf einer Karte liegen, schreibt `grow.py` in `sprigs.json`; Bogen und Datei gehören also zusammen. Einzelne Blätter haben keine Maske, nur Pflanzen zwischen Kamera und Katze bekommen eine. Schatten werfen weiter die Karten. `?karten` in der Adresse zeigt zum Vergleich die Karten auch nahe der Kamera.
- Die Rinde ist kachelbar und stammt aus denselben Quellen wie `public/ground/bark/` (ez-tree, MIT). Die Stammbilder der Scans sind Abwicklungen eines einzelnen Baums und zeigen am Rohr Nähte. `EZ_TREE=<Ordner>` nimmt die Vorlagen in voller Auflösung.
- Jede Schattenkarte hat eigene Listen mit den Pflanzen in ihrem Ausschnitt. Die gröbste Stufe wirft den Schatten, bei Laubbäumen nahe der Kamera die mittlere.
- `tools/yard/scene.py` setzt Haus, Boden und Gehölze zu einer Blender-Datei zusammen, zum Ansehen und Beurteilen.
