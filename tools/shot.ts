/**
 * Bilder von den festen Kamerapunkten: npm run shot -- [--cam id] [--gl] [--size 1600x900] [--out Ordner]
 * Freie Stellen: --at "Name:x,Höhe,z,Zielx,Zielhöhe,Zielz[,Bildwinkel]", auch mehrfach
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { selectCameras } from './lib/cameras.ts';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

const { values } = parseArgs({ options: { ...gameFlags, at: { type: 'string', multiple: true } } });
const cameras = values.at && !values.cam ? [] : selectCameras(values.cam);
const views = (values.at ?? []).map((text) => {
  const [name, numbers = ''] = text.split(':') as [string, string?];
  const [x, h, z, tx, th, tz, fov = 55] = numbers.split(',').map(Number) as [number, number, number, number, number, number, number?];
  if (![x, h, z, tx, th, tz, fov].every(Number.isFinite)) throw new Error(`--at erwartet Name:x,h,z,x,h,z, nicht "${text}"`);
  return { name, point: { position: [x, h, z], target: [tx, th, tz], fov } as const };
});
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
    for (const { name, point } of views) {
      await page.evaluate(([p, n]) => window.__game!.view({ position: [...p.position], target: [...p.target], fov: p.fov }, n), [point, frames] as const);
      const path = join(out, `${name}.${backend}.png`);
      await page.screenshot({ path });
      console.log(path);
    }
  },
);
