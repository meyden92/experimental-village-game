/** Prüfbilder der Schafe auf ebenem Boden: node tools/animals/bild.ts <Ordner> [Szene,Szene] [Breite x Höhe] */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import type { Scene } from './ansicht.ts';

const side = { position: [2.5, 0.75, 0.5], target: [0, 0.42, 0], fov: 36 };
const front = { position: [0.9, 0.7, 2.3], target: [0, 0.48, 0], fov: 32 };
const SCENES: Record<string, Scene> = {
  steht: { mode: 'stand', ...side },
  'steht-vorn': { mode: 'stand', ...front },
  'steht-gegen': { mode: 'stand', position: [-2.2, 0.7, -1.3], target: [0, 0.42, 0], fov: 36 },
  nah: { mode: 'stand', position: [0.9, 0.85, 0.75], target: [0, 0.6, 0.15], fov: 36 },
  schaut: { mode: 'stand', look: 1.1, after: 3, ...front },
  grast: { mode: 'graze', after: 2, ...side },
  geht: { mode: 'walk', after: 1.4, ...side },
  fern: { mode: 'stand', position: [8, 1.6, 6], target: [0, 0.4, 0], fov: 14 },
};
const [out = 'shots/schafe', names = Object.keys(SCENES).join(','), size = '800x560'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number) as [number, number];
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'warn', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
await server.listen();
const { port } = server.httpServer!.address() as { port: number };
const browser = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width, height } });
page.on('pageerror', (e) => console.error('Fehler', e.message));
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type()) && !/ReadPixels|GL Driver/.test(m.text())) console.error(m.text().slice(0, 1500));
});
await page.goto(`http://127.0.0.1:${port}/tools/animals/ansicht.html`);
await page.waitForFunction('window.ready', null, { timeout: 60_000 });
type Page = { show: (s: Scene) => Promise<void>; clear: () => void };
for (const name of names.split(',')) {
  const scene = SCENES[name];
  if (!scene) throw new Error(`Szene ${name} gibt es nicht`);
  await page.evaluate((s) => (window as never as Page).show(s), scene);
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.evaluate(() => (window as never as Page).clear());
}
await browser.close();
await server.close();
