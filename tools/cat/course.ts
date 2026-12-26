/** Bilder vom Testparcours: npm run course -- [--gl] [--leg 4] [--size 1280x720] [--frames 24] [--out Ordner] */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gameFlags, parsePositive, parseSize, withGame } from '../lib/game.ts';

const { cam: _, ...flags } = gameFlags;
const { values } = parseArgs({ options: { ...flags, leg: { type: 'string', multiple: true } } });
const out = values.out ?? 'shots/parcours';
const frames = parsePositive('frames', values.frames ?? '24');
await mkdir(out, { recursive: true });

await withGame(
  { gl: values.gl, scale: parsePositive('scale', values.scale), ...parseSize(values.size), query: { course: '' } },
  async (page) => {
    const names = await page.evaluate(() => window.__course!.legs);
    // Der Parcours läuft nur vorwärts.
    const legs = (values.leg?.map(Number) ?? names.map((_, i) => i)).sort((a, b) => a - b);
    for (const leg of legs) {
      const state = await page.evaluate(([l, n]) => window.__course!.runInto(l, n), [leg, frames] as const);
      const path = join(out, `${String(leg).padStart(2, '0')}.png`);
      await page.screenshot({ path });
      console.log(`${path}  ${names[leg] ?? 'Ziel'}  ${state}`);
    }
  },
);
