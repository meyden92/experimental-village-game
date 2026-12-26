# Häuser

Alle Gebäude entstehen im Browser aus den amtlichen Flächen (LoD2). Die 19a und ihre Garage haben ein eigenes Modell aus Blender, die Wahrzeichen stehen in [wahrzeichen.md](wahrzeichen.md).

## Generator

`src/houses/` rechnet in zwei Workern je Zelle ein Netz: `context.ts` ordnet die amtlichen Flächen zu Wänden und Dächern, `style.ts` wählt den Haustyp, `plan.ts` verteilt Fenster, Türen und Tore, `house.ts` baut daraus Wände, Dach und Bauteile. Drei Stufen: bis 28 m mit allen Bauteilen, bis 110 m vereinfacht, bis 700 m nur Flächen. Ein Material (`material.ts`) färbt alles; Ebene, Farbe und Art stehen in den Ecken.

Belegt sind Umriss, Höhe und Dachform. Fenster, Türen, Farben und Anbauten sind nach Haustyp erfunden, außer wo `data/houses.json` ein Haus von Hand beschreibt (Schlüssel: amtliche Nummer, Felder siehe `Override` in `plan.ts`).

| Befehl | Zweck |
| :-- | :-- |
| `python tools/houses/textures.py src` | Texturen neu rechnen (`public/houses/*.webp`, `*.jpg`) |
| `python tools/houses/kit.py` | Bauteile neu bauen (`public/houses/kit.bin`) |
| `node tools/houses/check.ts [--detail near] [--id …] [--tiles=-3_-2]` | jedes Haus bauen, Lücken und verkehrte Flächen suchen |
| `node tools/houses/look.ts --gl name:x,h,z:x,h,z:fov` | Bild von einem freien Punkt |

## Neuburger Straße 19a

`tools/yard/house/make.sh <Python mit bpy 5.3, numpy, scipy, pillow>` baut `public/yard/house.glb` und `house-mask.webp`:

1. `export.ts` gibt den Rohbau aus dem Generator aus, mit den Öffnungen aus `data/houses.json`.
2. `build.py` baut in Blender weiter: unebener Putz mit runden Kanten, vorstehender Sockel mit Abplatzungen, einzelne Ziegel, Sektionaltor mit Sicken und Beulen.
3. `masks.py` malt die Alterung auf uv1: R Schmutz, G Bewuchs, B Risse und Abplatzungen, am Tor Rost, auf dem Dach Flechten.

Ursprung des Modells ist x −592, y 0, z −510. uv0 sind Meter, uv1 ist überlappungsfrei. Das Material steht in `src/yard/house-material.ts`. Bis 28 m ersetzt das Modell den Generator, dahinter und für die Kollision gilt weiter der Generator. Die Ziegel werfen selbst keinen Schatten, das übernimmt die schlichte Platte `schatten`. `preview.py` rendert ein Kontrollbild in Blender.
