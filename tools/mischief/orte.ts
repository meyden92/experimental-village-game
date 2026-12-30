/**
 * Freie Stellen für Fundstücke: node tools/mischief/orte.ts orte.json
 * orte.json: [{ "id": "ring", "x": 331, "z": 357 }]. Ausgegeben wird je Ort die nächste Stelle, an der die Katze frei steht.
 * Ohne Datei prüft es alle Stücke am Boden aus data/unfug.json: Kommt die Katze heran?
 */
import { readFileSync } from 'node:fs';
import { withGame, hasGraphicsCard } from '../lib/game.ts';
import { parseSize } from '../lib/game.ts';

interface Place { id: string; x: number; z: number; y?: number }
const [file] = process.argv.slice(2);
const places = (JSON.parse(readFileSync(file ?? 'data/unfug.json', 'utf8')) as Place[]).filter(({ y }) => y === undefined);

await withGame({ gl: !hasGraphicsCard, scale: 1, ...parseSize('320x200') }, async (page) => {
  for (const place of places) {
    const found = await page.evaluate(async ({ x, z }) => {
      const { app } = window.__game!;
      const load = (path: string) => import(/* @vite-ignore */ path);
      const { findLanding } = (await load('/src/cat/landing.ts')) as typeof import('../../src/cat/landing.ts');
      await app.prepare(x, z, 60);
      const at = findLanding({ ground: app.ground, colliders: app.colliders, tileAt: (u, v) => app.world!.tileAt(u, v) }, x, z);
      return at && { x: Math.round(at.x * 100) / 100, z: Math.round(at.z * 100) / 100, footing: app.ground.footingAt?.(at.x, at.z), far: Math.round(Math.hypot(at.x - x, at.z - z) * 10) / 10 };
    }, place);
    console.log(place.id, JSON.stringify(found));
  }
});
