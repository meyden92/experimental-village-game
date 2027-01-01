/** Prüfbilder der Mäusejagd auf ebenem Boden: node tools/hunt/bild.ts <Ordner> [Szene,Szene] [Breite x Höhe] */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import type { Scene } from './ansicht.ts';

const side = { position: [2.1, 0.45, 0.55], target: [0, 0.16, 0.45], fov: 34 };
const front = { position: [0.45, 0.4, 1.15], target: [0, 0.24, 0.15], fov: 24 };
const SCENES: Record<string, Scene> = {
  maus: { mouse: [2, 0], at: [1], position: [0.32, 0.16, 0.28], target: [0, 0.02, 0], fov: 24, on: 'mouse' },
  lauern: { mouse: [1.1, 0], sneak: true, at: [1.5, 1.6, 1.7], ...side },
  blick: { mouse: [0.9, 1.1], at: [1.2], position: [0.5, 0.55, 2], target: [0.2, 0.18, 0.2], fov: 32 },
  satz: { mouse: [1.1, 0], sneak: true, jump: 1.2, at: [1.35, 1.5, 1.62, 1.8, 1.92, 2.2, 2.6], ...side },
  tragen: { mouse: [20, 0], carrying: true, at: [1], ...front },
  profil: { mouse: [20, 0], carrying: true, at: [1], position: [1, 0.33, 0.25], target: [0, 0.25, 0.2], fov: 24 },
  traben: { mouse: [20, 0], carrying: true, go: 0.1, at: [1.5], ...side, target: [0, 0.18, 0.1] },
  fressen: { mouse: [20, 0], carrying: true, hungry: true, act: 1, at: [1.2, 1.6, 2.4, 3.3, 4], ...side },
  ablegen: { mouse: [20, 0], carrying: true, act: 1, at: [1.2, 1.35, 1.8], ...side },
};
const [out = 'shots/jagd', names = Object.keys(SCENES).join(','), size = '640x400'] = process.argv.slice(2);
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
  if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels')) console.error(m.text().slice(0, 1500));
});
await page.goto(`http://127.0.0.1:${port}/tools/hunt/ansicht.html`);
await page.waitForFunction('window.ready', null, { timeout: 60_000 });
type Page = { start: (s: Scene) => void; play: (s: Scene, until: number) => Promise<void> };
for (const name of names.split(',')) {
  const scene = SCENES[name];
  if (!scene) throw new Error(`Szene ${name} gibt es nicht`);
  await page.evaluate((s) => (window as never as Page).start(s), scene);
  for (const at of scene.at) {
    await page.evaluate(([s, t]) => (window as never as Page).play(s, t), [scene, at] as const);
    await page.screenshot({ path: `${out}/${name}-${at.toFixed(2)}.png` });
  }
  console.log(name);
}
await browser.close();
await server.close();
