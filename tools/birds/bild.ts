/** Prüfbilder der Vögel auf ebenem Boden: node tools/birds/bild.ts <Ordner> [Szene,Szene] [Breite x Höhe] */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import type { Scene } from './ansicht.ts';

const side = { position: [0.45, 0.16, 0.12], target: [0, 0.065, 0], fov: 26 };
const front = { position: [0.2, 0.13, 0.42], target: [0, 0.07, 0], fov: 24 };
const flight = { position: [0.75, 1.15, 0.35], target: [0, 1.06, 0], fov: 27 };
const big = (view: typeof side) => ({ ...view, position: view.position.map((v) => v * 1.7), target: view.target.map((v) => v * 1.7) });
const SCENES: Record<string, Scene> = {
  spatz: { look: 'spatz', bird: {}, ...side },
  'spatz-vorn': { look: 'spatz', bird: {}, ...front },
  'spatz-hinten': { look: 'spatz', bird: {}, position: [-0.25, 0.22, -0.35], target: [0, 0.06, 0], fov: 25 },
  'spatz-pickt': { look: 'spatz', bird: { act: 'peck', phase: 0.5 }, ...side },
  'spatz-schaut': { look: 'spatz', bird: { alert: true }, ...side },
  'spatz-fliegt': { look: 'spatz', bird: { state: 'fly', way: 0.1, y: 1, climb: 0.5 }, after: 0.83, ...flight },
  'spatz-fern': { look: 'spatz', bird: {}, distance: 19, ...side },
  spaetzin: { look: 'spaetzin', bird: {}, ...side },
  amsel: { look: 'amsel', bird: {}, ...big(side) },
  'amsel-pickt': { look: 'amsel', bird: { act: 'peck', phase: 0.5 }, ...big(side) },
  'amsel-fliegt': { look: 'amsel', bird: { state: 'fly', way: 0.5, y: 1 }, after: 0.9, position: [1.1, 1.3, 0.6], target: [0, 1.1, 0], fov: 28 },
};
const [out = 'shots/voegel', names = Object.keys(SCENES).join(','), size = '560x420'] = process.argv.slice(2);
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
await page.goto(`http://127.0.0.1:${port}/tools/birds/ansicht.html`);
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
