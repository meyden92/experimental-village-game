/** Prüfbilder vom Reiben und Kratzen auf ebenem Boden: node tools/territory/bild.ts <Ordner> [Szene,Szene] [Breite x Höhe] */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import type { Scene } from './ansicht.ts';

const post = [0.7, 1.1, 1.5, 1.9, 2.3, 2.8, 3.3, 4.2];
const SCENES: Record<string, Scene> = {
  links: { at: 'links', times: post, position: [-1.2, 0.5, 1.5], target: [0.05, 0.2, 0.3], fov: 32 },
  rechts: { at: 'rechts', times: post, position: [1.5, 0.45, 0.4], target: [0, 0.2, 0.3], fov: 32 },
  kratzen: { at: 'stamm', times: [0.8, 1.1, 1.4, 1.6, 1.8, 2, 3, 4.6], position: [1.5, 0.5, 0.1], target: [0, 0.32, 0.25], fov: 34 },
  ruecken: { at: 'stamm', times: [1.6, 1.8, 2, 5.4], position: [-0.5, 0.9, -1.1], target: [0, 0.35, 0.3], fov: 34 },
};
const [out = 'shots/revier', names = Object.keys(SCENES).join(','), size = '640x400'] = process.argv.slice(2);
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
await page.goto(`http://127.0.0.1:${port}/tools/territory/ansicht.html`);
await page.waitForFunction('window.ready', null, { timeout: 60_000 });
type Page = { start: (s: Scene) => void; play: (s: Scene, until: number) => Promise<object> };
for (const name of names.split(',')) {
  const scene = SCENES[name];
  if (!scene) throw new Error(`Szene ${name} gibt es nicht`);
  await page.evaluate((s) => (window as never as Page).start(s), scene);
  for (const at of scene.times) {
    const told = await page.evaluate(([s, t]) => (window as never as Page).play(s, t), [scene, at] as const);
    console.log(name, at, JSON.stringify(told));
    await page.screenshot({ path: `${out}/${name}-${at.toFixed(2)}.png` });
  }
}
await browser.close();
await server.close();
