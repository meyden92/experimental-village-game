/**
 * Startet das Spiel in jeder Grafikstufe und prüft, dass ein Bild erscheint. Fehler in der Konsole brechen ab.
 * Aufruf: node tools/stages.ts [--gl] [--out Ordner] [stufe …]
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { QUALITY_NAMES } from '../src/core/quality.ts';
import type { App } from '../src/core/app.ts';
import { withGame } from './lib/game.ts';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { gl: { type: 'boolean', default: false }, out: { type: 'string', default: 'shots/stufen' } } });
const { gl, out } = values;
await mkdir(out, { recursive: true });
for (const stage of positionals.length > 0 ? positionals : QUALITY_NAMES) {
  await withGame({ gl, live: true, query: { stufe: stage }, width: gl ? 480 : 1280, height: gl ? 270 : 720, scale: gl ? 1 : 2 }, async (page) => {
    const start = await page.evaluate(() => performance.now());
    await page.keyboard.press('Enter');
    await page.waitForTimeout(gl ? 60_000 : 4000);
    const picture = await page.screenshot({ path: join(out, `${stage}.png`) });
    // Ein einfarbiges Bild ist als PNG winzig.
    if (picture.length < 60_000) throw new Error(`Stufe ${stage}: Bild ist leer (${picture.length} Byte)`);
    // Beide Zahlen sagen, ob das Aussortieren und die Auflösung nach Bildrate laufen (docs/entwicklung.md).
    const { hidden, share } = await page.evaluate(() => {
      const { app } = window.__live!.player as unknown as { app: App };
      return { hidden: app.world!.hiddenCount, share: app.pixelShare };
    });
    console.log(`${stage}: Bild da nach ${(start / 1000).toFixed(1)} s, ${Math.round(picture.length / 1000)} kB, ${hidden} Netze verdeckt, ${Math.round(share * 100)} % der Bildpunkte`);
  });
}
