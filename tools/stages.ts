/**
 * Startet das Spiel in jeder Grafikstufe und prüft, dass ein Bild erscheint. Fehler in der Konsole brechen ab.
 * Aufruf: node tools/stages.ts [--gl] [--out Ordner] [stufe …]
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { QUALITY_NAMES } from '../src/core/quality.ts';
import { withGame } from './lib/game.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { gl: { type: 'boolean', default: false }, out: { type: 'string', default: 'shots/stufen' } } });
const { gl, out } = values;
await mkdir(out, { recursive: true });
for (const stage of positionals.length > 0 ? positionals : QUALITY_NAMES) {
  await withGame({ gl, live: true, query: { stufe: stage }, width: gl ? 480 : 1280, height: gl ? 270 : 720, scale: gl ? 1 : 2 }, async (page) => {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(gl ? 60_000 : 4000);
    const picture = await page.screenshot({ path: join(out, `${stage}.png`) });
    // Ein einfarbiges Bild ist als PNG winzig.
    if (picture.length < 60_000) throw new Error(`Stufe ${stage}: Bild ist leer (${picture.length} Byte)`);
    console.log(`${stage}: Bild da, ${Math.round(picture.length / 1000)} kB`);
  });
}
