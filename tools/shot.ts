/**
 * Bilder von den festen Kamerapunkten: npm run shot -- [--cam id] [--gl] [--size 1600x900] [--out Ordner]
 * Freie Stellen: --at "Name:x,Höhe,z,Zielx,Zielhöhe,Zielz[,Bildwinkel]", auch mehrfach
 * Ansichten einer Meldung aus dem Spiel: --meldung welt/meldungen/<id>/meldung.json
 * Uhrzeit und Wetter, auch mehrfach: --himmel 23:30/regen macht jede Ansicht einmal so
 * --jobs n rechnet auf n Browser verteilt, ohne Grafikkarte so viele, wie in den Speicher passen.
 */
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { availableParallelism, freemem } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Page } from 'playwright-core';
import type { Report } from '../src/report/format.ts';
import { selectCameras } from './lib/cameras.ts';
import { gameFlags, hasGraphicsCard, parsePositive, parseSize, slowClock, withGame } from './lib/game.ts';

const { values } = parseArgs({ options: { ...gameFlags, at: { type: 'string', multiple: true }, himmel: { type: 'string', multiple: true }, jobs: { type: 'string' }, meldung: { type: 'string' } } });
const report = values.meldung ? (JSON.parse(readFileSync(values.meldung, 'utf8')) as Report) : null;
// Bildausschnitt und Licht wie bei der Meldung
if (report?.views[0]) values.size = report.views[0].size.join('x');
const query = { ...(report && Object.fromEntries(new URLSearchParams(report.game.mood.includes('=') ? report.game.mood : { stimmung: report.game.mood }))), ...Object.fromEntries(new URLSearchParams(values.query)) };
const skies = values.himmel?.map((text) => text.split('/') as [string, string]) ?? [];
if (skies[0]) [query.uhr, query.wetter] = skies[0];
const cameras = (values.at || report) && !values.cam ? [] : selectCameras(values.cam);
const views = (values.at ?? []).map((text) => {
  const [name, numbers = ''] = text.split(':') as [string, string?];
  const [x, h, z, tx, th, tz, fov = 55] = numbers.split(',').map(Number) as [number, number, number, number, number, number, number?];
  if (![x, h, z, tx, th, tz, fov].every(Number.isFinite)) throw new Error(`--at erwartet Name:x,h,z,x,h,z, nicht "${text}"`);
  return { name, point: { position: [x, h, z], target: [tx, th, tz], fov } as const };
});
report?.views.forEach(({ camera }, i) => views.push({ name: `meldung-${report.id}-${i + 1}`, point: camera as (typeof views)[number]['point'] }));
const out = values.out ?? 'shots';
const frames = parsePositive('frames', values.frames ?? '32');
await mkdir(out, { recursive: true });

/** So viel braucht ein Browser ohne Grafikkarte mit dem ganzen Hof, in Bytes. */
const MEMORY = 5.5e9;

type Shot = (page: Page, backend: string) => Promise<void>;
const save = async (page: Page, name: string, backend: string) => {
  const path = join(out, `${name}.${backend}.png`);
  await page.screenshot({ path });
  console.log(path);
};
const shots: Shot[] = [
  ...cameras.map((cam): Shot => async (page, backend) => {
    await page.evaluate(([id, n]) => window.__game!.goTo(id, n), [cam, frames] as const);
    await save(page, cam, backend);
  }),
  ...views.map(({ name, point }): Shot => async (page, backend) => {
    await page.evaluate(([p, n]) => window.__game!.look({ position: [...p.position], target: [...p.target], fov: p.fov }, n), [point, frames] as const);
    await save(page, name, backend);
  }),
];

// Ein Start für alles: Der Himmel wechselt vor der Aufnahme.
const all = skies.length === 0 ? shots : skies.flatMap(([hour, sort]) => shots.map((take): Shot => async (page, backend) => {
  await page.evaluate(([h, s]) => window.__game!.sky(h, s), [hour, sort] as const);
  await take(page, `${hour.replace(':', '')}-${sort}.${backend}`);
}));

// Ohne Grafikkarte rechnet jeder Browser nur auf einem Kern: mehrere nebeneinander sind entsprechend schneller.
const jobs = Math.min(all.length, values.jobs ? parsePositive('jobs', values.jobs) : hasGraphicsCard ? 1 : Math.min(availableParallelism() - 1, Math.floor(freemem() / MEMORY)));
await Promise.all(Array.from({ length: Math.max(1, jobs) }, () => withGame(
  { gl: values.gl, query, scale: parsePositive('scale', values.scale), ...parseSize(values.size) },
  async (page) => {
    const backend = await page.evaluate(() => window.__game!.backend);
    await slowClock(page);
    for (let shot = all.shift(); shot; shot = all.shift()) await shot(page, backend);
  },
)));
