/**
 * Vergleicht zwei Bilderordner von npm run shot: npm run compare -- <vorher> <nachher> [--out Ordner]
 * Zu jedem Paar, das sich sichtbar unterscheidet, entsteht ein Bild mit den Unterschieden in Rot.
 */
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import pixelmatch from 'pixelmatch';
import sharp from 'sharp';

/** Ab diesem Anteil lohnt ein Blick. Zwei Aufnahmen desselben Stands wichen um 0,04 % ab. */
const NOTABLE = 0.002;

const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string', default: 'shots/unterschied' } } });
const [before, after] = positionals;
if (!before || !after) throw new Error('Aufruf: npm run compare -- <vorher> <nachher> [--out Ordner]');

const images = async (folder: string) => (await readdir(folder)).filter((name) => name.endsWith('.png')).sort();
const read = (path: string) => sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

const [old, fresh] = await Promise.all([images(before), images(after)]);
const both = old.filter((name) => fresh.includes(name));
if (both.length === 0) throw new Error('Kein Bild kommt in beiden Ordnern vor.');
for (const name of old.filter((n) => !both.includes(n))) console.log(`${name}: fehlt in ${after}`);
for (const name of fresh.filter((n) => !both.includes(n))) console.log(`${name}: fehlt in ${before}`);

await mkdir(values.out, { recursive: true });
for (const name of both) {
  const [a, b] = await Promise.all([read(join(before, name)), read(join(after, name))]);
  const { width, height } = a.info;
  if (width !== b.info.width || height !== b.info.height) {
    console.log(`${name}: verschieden groß, nicht verglichen`);
    continue;
  }
  const marked = new Uint8Array(width * height * 4);
  const share = pixelmatch(a.data, b.data, marked, width, height, { threshold: 0.1 }) / (width * height);
  const percent = `${(share * 100).toLocaleString('de', { maximumFractionDigits: 2 })} %`;
  if (share < NOTABLE) {
    console.log(`${name}: gleich (${percent})`);
    continue;
  }
  const path = join(values.out, name);
  await sharp(marked, { raw: { width, height, channels: 4 } }).png().toFile(path);
  console.log(`${name}: ${percent} anders, siehe ${path}`);
}
