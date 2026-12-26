/** Seitenbilder der Katze auf dem Testparcours: node tools/cat/treppe.ts <Ordner> <z,z,…> */
import { mkdirSync } from 'node:fs';
import { withGame } from '../lib/game.ts';

const [out = 'shots/katze', places = '7.4,7.8,8.2,9.8,10.2'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
await withGame({ gl: true, scale: 1, width: 700, height: 500, query: { course: '' } }, async (page) => {
  for (const z of places.split(',')) {
    const state = await page.evaluate((at) => window.__course!.beside(at, 6), Number(z));
    await page.screenshot({ path: `${out}/z${z}.png` });
    console.log(z, state);
  }
});
