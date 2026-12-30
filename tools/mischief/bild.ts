/** Prüfbilder vom Unfug auf ebenem Boden, je Szene in Sekunden: node tools/mischief/bild.ts <Ordner> [Szene,Szene] [Breite x Höhe] */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import type { Scene } from './ansicht.ts';

const side = { position: [-1.35, 0.5, 0.35], target: [0, 0.18, 0.35], fov: 36 } as const;
const SCENES: Record<string, Scene> = {
  topf: { things: [['tontopf-geranie', 0, 0.62]], keys: [0.3], times: [0.5, 0.7, 0.8, 0.9, 1.1, 1.4, 2.4], ...side },
  zwerg: { things: [['gartenzwerg', 0.05, 0.5]], keys: [0.3], times: [0.6, 0.8, 1, 2.4], ...side },
  tasse: { things: [['tasse', 0.05, 0.42, 0.7], ['krug', 0.35, 0.3, 0.7]], table: 0.7, keys: [0.3, 3], times: [0.6, 0.85, 1.4, 1.7, 1.9, 2.1, 2.6], position: [-1.5, 1.1, 1.1], target: [0, 0.6, 0.35], fov: 42 },
  wurst: { things: [['teller', 0, 0.45, 0.7], ['wurst', 0, 0.45, 0.709]], table: 0.7, keys: [0.3, 1.8], times: [0.5, 0.65, 0.8, 1.6, 2.3, 3.2, 5.4], position: [-0.95, 1, 0.75], target: [0, 0.82, 0.25], fov: 34 },
  rennen: { things: [['tontopf-immergruen', 0.03, 1.2], ['eimer', -0.32, 1.5], ['gartenzwerg', 0.28, 1.8]], back: 0.6, run: 0.75, times: [0.4, 0.5, 0.7, 0.9, 2.6], position: [-2.4, 1.1, 1.4], target: [0, 0.15, 1.6], fov: 42 },
  ball: { things: [['fussball', 0.02, 0.9]], run: 0.4, times: [0.3, 0.6, 1.2], position: [-2.4, 0.9, 1.4], target: [0, 0.1, 1.6], fov: 48 },
  fund: { things: [['gloeckchen', 0, 0.4]], keys: [0.3], times: [0.5, 0.7, 1.2, 3], position: [-0.8, 0.35, 0.6], target: [0, 0.16, 0.2], fov: 34 },
};
const [out = 'shots/unfug', names = Object.keys(SCENES).join(','), size = '640x400'] = process.argv.slice(2);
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
page.on('pageerror', (e) => console.error('Fehler', e.stack));
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type()) && !/ReadPixels|GL_CLOSE_PATH/.test(m.text())) console.error(m.text().slice(0, 1500));
});
await page.goto(`http://127.0.0.1:${port}/tools/mischief/ansicht.html`);
await page.waitForFunction('window.ready', null, { timeout: 120_000 });
type Page = { start: (s: Scene) => Promise<void>; play: (s: Scene, until: number) => Promise<object> };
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
