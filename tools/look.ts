/**
 * Bilder von beliebigen Stellen: npm run look -- [--gl] [--size 1600x900] [--out Ordner] name=x,Höhe,z,x,Höhe,z[,Bildwinkel] …
 * Die Höhen zählen ab Boden, zuerst die Kamera, dann ihr Ziel. Ein Name aus data/cameras.json geht auch.
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gameFlags, parsePositive, parseSize, slowClock, withGame } from './lib/game.ts';

const { values, positionals } = parseArgs({ options: gameFlags, allowPositionals: true });
const views = positionals.map((text) => {
  const [name, numbers] = text.split('=') as [string, string | undefined];
  if (!numbers) return { name, at: name };
  const n = numbers.split(',').map(Number);
  if (n.length < 6 || n.some(Number.isNaN)) throw new Error(`Ansicht unlesbar: ${text}`);
  const [x, y, z, tx, ty, tz, fov = 60] = n as [number, number, number, number, number, number, number?];
  return { name, at: { position: [x, y, z] as [number, number, number], target: [tx, ty, tz] as [number, number, number], fov } };
});
const out = values.out ?? 'shots';
const frames = parsePositive('frames', values.frames ?? '6');
await mkdir(out, { recursive: true });

await withGame({ gl: values.gl, scale: parsePositive('scale', values.scale), ...parseSize(values.size), query: Object.fromEntries(new URLSearchParams(values.query)) }, async (page) => {
  await slowClock(page);
  for (const { name, at } of views) {
    await page.evaluate(([view, n]) => (typeof view === 'string' ? window.__game!.goTo(view, n) : window.__game!.look(view, n)), [at, frames] as const);
    const path = join(out, `${name}.png`);
    await page.screenshot({ path });
    console.log(path);
  }
});
