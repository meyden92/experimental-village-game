/**
 * Bilder von frei gewählten Punkten: node tools/houses/look.ts [--gl] [--size 1600x900] name:x,h,z:x,h,z[:fov] …
 * Position und Ziel in Weltmetern, h über Boden. Bilder landen in shots/haeuser.
 */
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { gameFlags, parsePositive, parseSize, withGame } from '../lib/game.ts';

const { values, positionals } = parseArgs({ options: gameFlags, allowPositionals: true });
const triple = (text = ''): [number, number, number] => {
  const p = text.split(',').map(Number);
  if (p.length !== 3 || p.some(Number.isNaN)) throw new Error(`Erwartet x,h,z statt "${text}"`);
  return p as [number, number, number];
};
const views = positionals.map((text) => {
  const [name = '', from, to, fov] = text.split(':');
  return { name, point: { position: triple(from), target: triple(to), fov: Number(fov ?? 55) } };
});
const out = values.out ?? 'shots/haeuser';
await mkdir(out, { recursive: true });
await withGame({ gl: values.gl, query: Object.fromEntries(new URLSearchParams(values.query)), scale: parsePositive('scale', values.scale), ...parseSize(values.size) }, async (page) => {
  for (const { name, point } of views) {
    const start = performance.now();
    await page.evaluate(([p, n]) => window.__game!.look(p, n), [point, Number(values.frames ?? 6)] as const);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(`${out}/${name}.png`, `${((performance.now() - start) / 1000).toFixed(1)} s`);
  }
});
