/** Prüfbilder: node tools/landmarks/bild.ts <Ansichten.json> <Ordner> [Filter]. Ansichten: {name: [id, [x,y,z], [x,y,z], fov, breite, höhe]} */
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

type View = [string, number[], number[], number, number, number];
const [file, out, filter = ''] = process.argv.slice(2) as [string, string, string?];
const views = Object.entries(JSON.parse(readFileSync(file, 'utf8')) as Record<string, View>).filter(([n]) => n.includes(filter));
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'warn', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
await server.listen();
const { port } = server.httpServer!.address() as { port: number };
const browser = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('Fehler', e.message));
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && console.error(m.text().slice(0, 600)));
await page.goto(`http://127.0.0.1:${port}/tools/landmarks/ansicht.html`);
await page.waitForFunction('window.ready', null, { timeout: 40_000 });
for (const [name, [id, position, target, fov, width, height]] of views) {
  await page.setViewportSize({ width, height });
  const info = await page.evaluate(([a, b, c, d]) => (window as never as { show: Function }).show(a, b, c, d, 3), [id, position, target, fov] as const);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name, JSON.stringify(info));
}
await browser.close();
await server.close();
