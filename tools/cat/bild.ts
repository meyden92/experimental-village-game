/** Prüfbilder der Katze: node tools/cat/bild.ts <Ordner> [Ansicht,Ansicht] [Breite x Höhe]. `rennen@2.1` zeigt den Augenblick nach 2,1 Sekunden.
 * `seite+Siamkatze` zieht ihr eine Vorlage aus src/cat/look.ts an, `seite+color=grey+white=60` einzelne Werte.
 * Mit Grafikkarte zeichnet WebGPU. Ein viertes Wort wählt die Grafikstufe: `node tools/cat/bild.ts <Ordner> halb 1600x900 max`.
 * `node tools/cat/bild.ts <Ordner> augen:gehen@1.5,springen@1.3 960x540` zeigt das Bild aus ihren Augen nach so vielen Sekunden: gehen, rennen, springen, klettern, hauen, liegen, satz (großer Sprung auf eine Mauer) und satz-hinten (derselbe von hinten).
 * `node tools/cat/bild.ts <Ordner> film:seite 960x540` nimmt die Vorführung aus spiel.ts Bild für Bild auf, 30 je Sekunde. */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { hasGraphicsCard } from '../lib/game.ts';
import { PRESETS, type CatLook } from '../../src/cat/look.ts';
import type { EyeScene, Shot } from './ansicht.ts';

function lookOf(words: string[]): Partial<CatLook> {
  const look: Record<string, unknown> = {};
  for (const word of words) {
    const [key = '', value] = word.split('=');
    const preset = PRESETS.find(({ name }) => name === word);
    if (value === undefined && !preset) throw new Error(`Vorlage ${word} gibt es nicht`);
    Object.assign(look, preset?.look ?? { [key]: Number.isNaN(Number(value)) ? value : Number(value) });
  }
  return look;
}

const side = { position: [1.5, 0.35, 0.05], target: [0, 0.19, -0.02], fov: 30 };
const chase = { position: [0.35, 0.75, -1.45], target: [0, 0.25, 0.1], fov: 40 };
const front = { position: [0.75, 0.45, 1.15], target: [0, 0.18, 0], fov: 30 };
const VIEWS: Record<string, Shot> = {
  hof: { position: [0, 0.85, -2.6], target: [0, 0.25, 0.3], fov: 45 },
  gesicht: { position: [0, 0.36, 1.05], target: [0, 0.32, 0.2], fov: 14 },
  maul: { position: [0.12, 0.31, 0.75], target: [0, 0.31, 0.27], fov: 14 },
  pfoten: { position: [0.28, 0.16, 0.6], target: [0, 0.03, 0.12], fov: 16 },
  halb: { position: [0.55, 0.42, 0.95], target: [0, 0.31, 0.18], fov: 15 },
  /** So weit weg wie im Bild vom Hof der 19a, die Sonne steht auf ihrer Seite. */
  fern: { position: [-13, 1.4, 5], target: [0, 0.2, 0], fov: 50 },
  /** Rücken und Kopf gegen die Sonne, zeigt das Licht durch die Haare */
  gegenlicht: { position: [1.1, 0.34, 0.25], target: [0, 0.27, 0.05], fov: 24 },
  seite: side,
  vorn: front,
  hinten: chase,
  weit: { position: [-1.9, 0.42, 0.3], target: [0, 0.25, 0], fov: 27 },
  nah: { position: [0.5, 0.45, -0.35], target: [0, 0.25, 0], fov: 20 },
  sitzen2: { ...side, rest: 'sit', seconds: 5 },
  liegen2: { ...side, rest: 'lie', seconds: 5 },
  sitzen: { ...front, rest: 'sit', seconds: 5 },
  liegen: { ...front, rest: 'lie', seconds: 5 },
  putzen: { ...front, rest: 'groom', seconds: 6.2 },
  liegt: { ...side, rest: 'lie', seconds: 9 },
  liegt2: { position: [0.62, 0.32, 0.62], target: [0, 0.09, 0.14], fov: 26, rest: 'lie', seconds: 5 },
  nahs: { position: [0.62, 0.32, 0.62], target: [0, 0.09, 0.14], fov: 26, rest: 'sleep', seconds: 9 },
  kinn: { position: [-0.75, 0.16, 0.62], target: [-0.08, 0.07, 0.2], fov: 26, rest: 'sleep', seconds: 9 },
  schlafen: { ...front, rest: 'sleep', seconds: 9 },
  schlafen2: { ...side, rest: 'sleep', seconds: 9 },
  schlafen3: { position: [-0.6, 1.5, 0.3], target: [0, 0.1, 0.05], fov: 30, rest: 'sleep', seconds: 9 },
  schlafen4: { position: [-0.7, 0.35, 0.8], target: [-0.1, 0.08, 0.2], fov: 26, rest: 'sleep', seconds: 12 },
  lider: { position: [-0.55, 0.3, 0.75], target: [-0.18, 0.05, 0.13], fov: 9, rest: 'sleep', seconds: 12 },
  treten: { ...front, rest: 'knead', seconds: 2 },
  treten2: { ...side, rest: 'knead', seconds: 2.6 },
  nass: { ...side, wet: true },
  schleichen: { ...side, pose: { speed: 0.6, low: true }, seconds: 2.1 },
  gehen: { ...side, pose: { speed: 0.8 }, seconds: 2.1 },
  traben: { ...side, pose: { speed: 2.2 }, seconds: 2.1 },
  rennen: { ...side, pose: { speed: 6.5 }, seconds: 2.02 },
  rennen2: { ...side, pose: { speed: 6.5 }, seconds: 2.14 },
  kurve: { ...chase, pose: { speed: 1.4, yawRate: 2 }, seconds: 3.13, position: [0.3, 1.5, -1] },
  absprung: { ...side, pose: { mode: 'leap', speed: 2, verticalSpeed: 2.5 }, seconds: 0.2 },
  landung: { ...side, pose: { mode: 'air', speed: 2, verticalSpeed: -3 }, seconds: 0.4 },
  klettern: { ...side, pose: { mode: 'climb', speed: 0.8 }, seconds: 1.5 },
};
const [out = 'shots/katze', names = Object.keys(VIEWS).join(','), size = '900x900', stage = ''] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number) as [number, number];
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'warn', server: { port: 0, host: '127.0.0.1', hmr: false, watch: null } });
await server.listen();
const { port } = server.httpServer!.address() as { port: number };
const browser = await chromium.launch({
  ...(hasGraphicsCard ? { channel: 'chrome' } : { executablePath: '/opt/pw-browsers/chromium' }),
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', ...(hasGraphicsCard ? [] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])],
});
const page = await browser.newPage({ viewport: { width, height } });
page.on('pageerror', (e) => console.error('Fehler', e.message));
page.on('console', (m) => {
  if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels')) console.error(m.text().slice(0, 1500));
});
await page.goto(`http://127.0.0.1:${port}/tools/cat/ansicht.html?${new URLSearchParams({ ...(!hasGraphicsCard && { gl: '' }), ...(stage && { stufe: stage }) })}`);
await page.waitForFunction('window.ready', null, { timeout: 60_000 });
if (names.startsWith('film:')) {
  const view = VIEWS[names.slice(5)]!;
  for (let i = 0; i < 16 * 30; i++) {
    await page.evaluate((view: Shot) => (window as never as { next: (shot: Shot) => Promise<void> }).next(view), view);
    await page.screenshot({ path: `${out}/${String(i).padStart(4, '0')}.png` });
  }
} else if (names.startsWith('augen:')) {
  for (const name of names.slice(6).split(',')) {
    const [scene = '', seconds = '1'] = name.split('@');
    await page.evaluate(([scene, seconds]) => (window as never as { look: (scene: EyeScene, seconds: number) => Promise<void> }).look(scene, seconds), [scene as EyeScene, Number(seconds)] as const);
    await page.screenshot({ path: `${out}/augen-${name}.png` });
    console.log(name);
  }
} else for (const name of names.split(',')) {
  const [scene = '', ...words] = name.split('+');
  const [key = '', seconds] = scene.split('@');
  const view = VIEWS[key];
  if (!view) throw new Error(`Ansicht ${key} gibt es nicht`);
  await page.evaluate((view: Shot) => (window as never as { show: (shot: Shot) => Promise<void> }).show(view), { ...view, ...(seconds && { seconds: Number(seconds) }), look: lookOf(words) });
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name);
}
await browser.close();
await server.close();
