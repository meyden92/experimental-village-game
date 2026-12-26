/** Bilder von den festen Kamerapunkten: npm run shot -- [--cam id] [--gl] [--size 1600x900] [--out Ordner] */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { selectCameras } from './lib/cameras.ts';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

const { values } = parseArgs({ options: gameFlags });
const cameras = selectCameras(values.cam);
const out = values.out ?? 'shots';
const frames = parsePositive('frames', values.frames ?? '32');
await mkdir(out, { recursive: true });

await withGame(
  { gl: values.gl, query: Object.fromEntries(new URLSearchParams(values.query)), scale: parsePositive('scale', values.scale), ...parseSize(values.size) },
  async (page) => {
    const backend = await page.evaluate(() => window.__game!.backend);
    for (const cam of cameras) {
      await page.evaluate(([id, n]) => window.__game!.goTo(id, n), [cam, frames] as const);
      const path = join(out, `${cam}.${backend}.png`);
      await page.screenshot({ path });
      console.log(path);
    }
  },
);
