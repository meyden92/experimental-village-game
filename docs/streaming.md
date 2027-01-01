# Streaming

`World` (`src/world/world.ts`) lädt die Kacheln um die Kamera und gibt sie dahinter wieder frei. Was darauf steht, liefern Schichten. Die verbindliche Schnittstelle ist [`src/world/layer.ts`](../src/world/layer.ts).

## Eine Schicht anmelden

```ts
// src/props/index.ts
export const props: LayerFactory = async (app, world) => {
  // Materialien und Texturen einmal anlegen
  return {
    id: 'ausstattung',
    cellSize: 125,
    levels: [{ until: 60 }, { until: 200 }],
    async build(cell, level, signal) {
      const { tile, heights } = world.tile(cell.entry);
      // … nur Objekte nehmen, für die cell.contains(x, z) gilt
      return { object, solids, dispose: () => geometry.dispose() };
    },
    dispose() {},
  };
};
```

Danach kommt sie in die Liste `LAYERS` in `src/world/streamed-world.ts`. Wer einen schlichten Vorläufer aus `src/world/plain/` ersetzt, nimmt ihn dort heraus.

## Regeln

- **Zellen:** Eine Kachel wird je Schicht in Zellen von 250, 125 oder 62,5 m geteilt. Jede Zelle hat ihre eigene Stufe. Große Zellen sparen Zeichenaufrufe, kleine sparen Dreiecke.
- **Stufen:** `until` ist die Entfernung vom Blickpunkt zum Rand der Zelle. Hinter der letzten Stufe wird die Zelle entladen. Beim Wechsel bleibt der alte Teil stehen, bis der neue fertig ist.
- **Lage:** Geometrie liegt relativ zur Nordwestecke der Zelle, y in Weltmetern. Das Streaming setzt `object.position`.
- **Feste Körper** stehen in `solids` und werden mit dem Teil an- und abgemeldet. Braucht die Kollision andere Entfernungen als das Bild, ist sie eine eigene Schicht ohne `object`; 60 m reichen.
- **Nachbarn:** Mit `needs: 'neighbors'` sind vor `build` auch die acht Kacheln ringsum geladen (`world.neighbor(entry, dx, dz)`, null am Rand der Daten).
- **Materialien** legt die Schicht einmal an und teilt sie. Jedes neue Material übersetzt Shader, siehe [Shader](#shader). Unterscheiden sich nur Texturen, ein Material klonen und die Texturen über `materialReference` lesen, so wie `src/world/plain/ground.ts`.
- **Rechenzeit:** Pro Bild gibt es 2,5 ms für Bauen und Einhängen. `build` darf höchstens etwa 3 ms am Stück rechnen, alles andere gehört in einen Worker. Bei `signal.aborted` abbrechen.
- **Hochladen:** Netze gehen vor dem Einhängen zur Grafikkarte, je Bild etwa 3 MB (`src/world/upload.ts`). Ein Datensatz (`BufferAttribute`) ist die kleinste Einheit, also unter 3 MB halten.
- **Statisch:** Das Streaming schaltet `matrixAutoUpdate` ab. Wer etwas bewegt, ruft in `update` selbst `updateMatrix()` auf. Teile ohne `update` rechnet three.js danach gar nicht mehr nach (`standing` in `src/core/standing.ts`).

## Fernsicht

`FarView` zeigt die ganze Gemeinde grob: Gelände im 25-m-Raster mit einem Übersichtsbild, Häuser aus den amtlichen Flächen, Bäume als einfache Kronen. Ringsum wiederholt sie Felder als Umland. Eine Schicht mit `replaces: 'ground' | 'houses' | 'trees'` löst sie ab: In einer Kachel verschwindet dieser Teil, sobald alle Zellen der Schicht dort gebaut sind. Die Schicht muss dafür bis etwa 700 m reichen.

Die Dateien in `public/far/` sind eingecheckt. Nach neuen Kacheln, geänderten Farben in `src/world/ground-colors.ts` oder neuen Nummern in `data/landmarks.json` neu backen:

```bash
npm run world:far
```

Hinter dem Umland stehen die wirklichen Hügel und Wälder bis 33 km Entfernung (`src/sky/horizon.ts`), zwei Bänder, die mit der Kamera mitziehen. `tools/world/horizon.py` errechnet sie aus dem freien Höhenmodell Copernicus GLO-30.

Am Rand der Daten steht eine unsichtbare Wand (`src/world/edge.ts`).

## Zugriff von außen

| Aufruf | Liefert |
| :-- | :-- |
| `app.ground.heightAt(x, z)` | begehbare Höhe: Gelände plus `world.surfaceOffset` |
| `app.world?.tileAt(x, z)` | geladene Kachel mit `tile`, `heights`, `classes` oder null |
| `world.maps.acquire(data)` / `release(id)` | Luftbild und Bodenarten als Texturen, zwischen allen Nutzern geteilt |
| `app.prepare(x, z, radius)` | wartet, bis die Umgebung einer Stelle steht |

Ohne `public/world/index.json` startet das Spiel mit der leeren Welt aus `src/world/empty-world.ts`.

## Shader

three.js übersetzt einen Shader erst, wenn sein Material zum ersten Mal zu sehen ist, und hält so lange das Bild an. Deshalb zeichnet `src/core/warm-up.ts` beim Start hinter dem Ladebild jedes Material einmal, auch verborgene. Übersetztes bleibt bis zum Ende erhalten. Kommt danach noch ein neuer Shader dazu, erscheint das Objekt erst, wenn er fertig ist.

Das Dorf entsteht beim Start schon, während der Hauptthread noch die übrigen Bausteine lädt (`world.prepare` in `src/main.ts`), mit mehr Zellen zugleich als im Spiel (`JOBS_WHILE_LOADING`).

- Hängt ein Netz schon beim Start in der Szene, auch mit `visible = false`, ist nichts zu tun.
- Legt ein Baustein Netze erst unterwegs an, legt er in `warmUp()` (siehe `System` in `src/core/app.ts`) je Material eines verborgen an. Beispiel: `src/props/`.
- Gleiches Material mit anderen Attributen, `receiveShadow` oder Zahlentypen ist ein neuer Shader.
- Unterscheiden sich Materialien nur in Zahlen, gehören die Zahlen nicht in den Shader. Je Objekt kommen sie aus `userData` über `uniform().onObjectUpdate` (`traitsOf` in `src/ground/plants/materials.ts`: alle Baumarten gleicher Bauart teilen sich einen Shader), je Material über `materialReference` an einer Kopie (`printed` in `src/ground/yard-scatter.ts`).
- Wiederholtes (Proben, Schritte eines Strahls) gehört in `Loop`, innen in `innerLoop` aus `src/core/inner-loop.ts`, nicht in ein `for` in TypeScript. Das schreibt jeden Schritt einzeln in den Shader. Die Schatten machten so auf der früheren Stufe „Maximal“ 110 Shader je 240 000 Zeichen lang, vier Fünftel davon Schattenproben.
- Die Größe zählt auch beim Neuladen: Chrome hebt am Rechner höchstens 6 MB fertige Shader auf (`kDefaultMaxProgramCacheMemoryBytes`). Was nicht hineinpasst, übersetzt es bei jedem Besuch neu, unter Windows besonders langsam.
- Eigenschaften eines Materials nie dauerhaft ändern, während es gezeichnet wird. three.js rechnet sie in den Schlüssel des Shaders ein und baut ihn neu. Für Schatten gibt es `withBothSides` in `src/sky/sun-shadow.ts`.
- Ruckler nur mit `ride` messen. `look` und `goTo` warten auf alles, was an der Stelle fehlt; bewegt man die Kamera damit, sieht dieses Warten wie ein Hänger aus.
- Prüfen: `npm run ride -- --gl` muss „Unterwegs 0 Shader“ melden. Sonst nennt `--out` unter `pipelines` Material und Netz.
- Prüfbilder (`shot`, `measure`) bereiten nichts vor und warten im Bild auf jeden Shader.
