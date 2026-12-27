/**
 * Prüft, ob der Speicher des Spiels wächst: springt mehrmals im Kreis durch dieselben Orte des Dorfs, räumt dort auf und misst.
 * node tools/memory.ts [--gl] [--size 480x270] [--scale 1] [--rounds 3] [--places 5] [--live]
 * Wächst eine Zahl am selben Ort von Runde zu Runde, bleibt etwas liegen. Ohne --live nur die Welt, mit --live das laufende Spiel.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { App } from '../src/core/app.ts';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

const { gl, size: _, ...flags } = gameFlags;
const { values } = parseArgs({ options: { gl, scale: flags.scale, size: { type: 'string', default: '480x270' }, rounds: { type: 'string', default: '3' }, places: { type: 'string', default: '5' }, live: { type: 'boolean', default: false } } });
const route = JSON.parse(readFileSync('data/route.json', 'utf8')) as [number, number][];
const [rounds, places] = [parsePositive('rounds', values.rounds), parsePositive('places', values.places)];

await withGame({ gl: values.gl, ...parseSize(values.size), scale: parsePositive('scale', values.scale), live: values.live }, async (page) => {
  page.setDefaultTimeout(900_000);
  const devtools = await page.context().newCDPSession(page);
  if (values.live) await page.keyboard.press('Enter');
  for (let round = 1; round <= rounds; round++) {
    for (let place = 0; place < places; place++) {
      const at = Math.floor((place / places) * (route.length - 2));
      const info = await page.evaluate(async ([[x, z], [tx, tz]]) => {
        let app: App;
        if (window.__game) {
          app = window.__game.app;
          await window.__game.look({ position: [x, 1, z], target: [tx, 1, tz], fov: 60 }, 3);
        } else {
          const { ui, player } = window.__live!;
          await (ui as unknown as { travelTo(to: object): Promise<boolean> }).travelTo({ x, z, lookAt: { x: tx, z: tz } });
          app = (player as unknown as { app: App }).app;
          await new Promise((done) => setTimeout(done, 5000));
        }
        const { memory } = app.renderer.info;
        return { geometries: memory.geometries, textures: memory.textures, attributes: memory.attributes, buffers: memory.attributesSize / 2 ** 20 };
      }, [route[at]!, route[at + 1]!] as const);
      await devtools.send('HeapProfiler.collectGarbage');
      const heap = (await devtools.send('Runtime.getHeapUsage')) as unknown as Record<'usedSize' | 'backingStorageSize', number>;
      const mb = (bytes = 0) => `${(bytes / 2 ** 20).toFixed(0).padStart(5)} MB`;
      console.log(`Runde ${round}, Ort ${place + 1}: Objekte ${mb(heap.usedSize)}, Felder ${mb(heap.backingStorageSize)}, Grafik ${info.geometries} Formen, ${info.attributes} Puffer mit ${info.buffers.toFixed(0)} MB, ${info.textures} Texturen`);
    }
  }
});
