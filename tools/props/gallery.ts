/** Bilder einzelner Ausstattungsteile: node tools/props/gallery.ts [--gl] [--only text] [--angle 35] [--distance 1.6] [--out Ordner] */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gameFlags, parsePositive, parseSize, withGame } from '../lib/game.ts';

const { values } = parseArgs({
  options: { ...gameFlags, only: { type: 'string' }, angle: { type: 'string', default: '35' }, distance: { type: 'string', default: '1.6' } },
});
const out = values.out ?? 'shots/teile';
await mkdir(out, { recursive: true });
const wanted = values.only?.split(',');
const angle = (Number(values.angle) * Math.PI) / 180;
const distance = parsePositive('distance', values.distance);

await withGame({ gl: values.gl, scale: 1, ...parseSize(values.size === '1600x900' ? '480x360' : values.size), query: { teile: '' } }, async (page) => {
  const names = await page.evaluate(() => window.__gallery!.names);
  for (const name of names.filter((n) => !wanted || wanted.some((w) => n.includes(w)))) {
    await page.evaluate(([n, d, a]) => window.__gallery!.look(n, d, a), [name, distance, angle] as const);
    await page.screenshot({ path: join(out, `${name}.png`) });
  }
});
