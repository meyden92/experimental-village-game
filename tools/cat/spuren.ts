/**
 * Lässt die Katze im Spiel laufen und zeigt ihre Spuren: node tools/cat/spuren.ts --gl [--out Ordner] [--size 1280x720] [--part schnee] [--part nass] [--part gras]
 * Gelaufen wird ohne Bilder, deshalb geht es auch in der Cloud schnell. Je Ansicht einmal ohne und einmal mit Spuren.
 */
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { App } from '../../src/core/app.ts';
import { gameFlags, parsePositive, parseSize, withGame } from '../lib/game.ts';

const { values } = parseArgs({ options: { ...gameFlags, size: { type: 'string', default: '1280x720' }, part: { type: 'string', multiple: true } } });
const out = values.out ?? 'shots/spuren';
const frames = parsePositive('frames', values.frames ?? '20');
await mkdir(out, { recursive: true });

interface Walk {
  name: string;
  hour: string;
  sort: 'schnee' | 'klar';
  /** Nässe und Pfützen am Boden */
  wet: number;
  pools: number;
  from: readonly [number, number];
  to: readonly [number, number];
  seconds: number;
  /** Bogen in rad je Sekunde */
  bend: number;
  /** Spur im Gras statt Abdrücke */
  grass?: boolean;
}
const WALKS: Walk[] = [
  { name: 'schnee', hour: '10:30', sort: 'schnee', wet: 0, pools: 0, from: [-566, -556], to: [-530, -519], seconds: 7, bend: 0.1 },
  { name: 'nass', hour: '17:30', sort: 'klar', wet: 0.02, pools: 0.85, from: [-566, -556], to: [-530, -519], seconds: 8.3, bend: 0 },
  { name: 'gras', hour: '10:30', sort: 'klar', wet: 0, pools: 0, from: [-632, -487], to: [-650, -478], seconds: 6, bend: 0.12, grass: true },
];

await withGame({ gl: values.gl, live: true, query: { uhr: '10:30', wetter: 'schnee', ohne: 'autos', ...Object.fromEntries(new URLSearchParams(values.query)) }, scale: parsePositive('scale', values.scale), ...parseSize(values.size) }, async (page) => {
  page.setDefaultTimeout(600_000);
  await page.waitForFunction(() => window.__live !== undefined);
  await page.addStyleTag({ content: 'body > :not(canvas) { display: none !important }' });
  for (const walk of WALKS.filter(({ name }) => values.part?.includes(name) ?? true)) {
    const report = await page.evaluate((w) => {
      const { player, cycle, prints } = window.__live!;
      const { app } = player as unknown as { app: App };
      const held = window as unknown as { __step?: App['step'] };
      app.step = held.__step ??= app.step.bind(app);
      const [draw, step] = [app.draw, app.step];
      app.draw = () => {};
      app.step = () => {};
      const [h, m] = w.hour.split(':').map(Number) as [number, number];
      cycle.setHour(h + m / 60);
      cycle.setWeather(w.sort, true);
      const start = Math.atan2(w.to[0] - w.from[0], w.to[1] - w.from[1]);
      player.motion.place(...w.from, start);
      let yaw = start;
      player.pilot = (dt) => ({ x: Math.sin((yaw += w.bend * dt)), z: Math.cos(yaw), run: false, sneak: false, jump: false });
      const wets: string[] = [];
      for (let t = 0; t < w.seconds; t += 1 / 60) {
        Object.assign(cycle.weather.now, { wet: w.wet, pools: w.pools });
        step(1 / 60);
        if (Math.floor(t) !== Math.floor(t + 1 / 60)) wets.push(prints!.tread.wet.map((v) => v.toFixed(2)).join(' '));
      }
      player.pilot = null;
      app.draw = draw;
      const { x, z } = player.motion.position;
      const { mesh } = prints as unknown as { mesh: { count: number } };
      return { x, z, yaw, wets, count: mesh.count };
    }, walk);
    console.log(walk.name, report);
    const { x, z, yaw } = report;
    const [sx, sz] = [Math.sin(yaw), Math.cos(yaw)];
    const views = {
      spiel: { position: [x - sx * 2.1 + sz * 0.5, 0.75, z - sz * 2.1 - sx * 0.5], target: [x - sx * 0.4, 0.05, z - sz * 0.4], fov: 50 },
      nah: { position: [x - sx * 1.5 + sz * 0.35, 0.42, z - sz * 1.5 - sx * 0.35], target: [x - sx * 0.95, 0, z - sz * 0.95], fov: 40 },
    } as const;
    if (walk.grass) {
      await page.evaluate(async (file) => {
        const { trailMap } = (await import(file)) as { trailMap: { image: { data: Uint8Array } } };
        (window as unknown as { __trail: unknown }).__trail = { map: trailMap, bent: trailMap.image.data.slice() };
      }, '/src/ground/trail.ts');
    }
    for (const [view, point] of Object.entries(views)) {
      for (const shown of [false, true]) {
        await page.evaluate(async ([p, on, n]) => {
          const { player, prints } = window.__live!;
          const { app } = player as unknown as { app: App };
          const { mesh } = prints as unknown as { mesh: { visible: boolean } };
          const held = window as unknown as { __step: App['step'] };
          mesh.visible = on;
          const { __trail: trail } = window as unknown as { __trail?: { map: { image: { data: Uint8Array }; needsUpdate: boolean }; bent: Uint8Array } };
          if (trail) {
            if (on) trail.map.image.data.set(trail.bent);
            else trail.map.image.data.fill(128);
            trail.map.needsUpdate = true;
          }
          const aim = () => app.placeCamera(p as unknown as Parameters<App['placeCamera']>[0]);
          app.beforeDraw.add(aim);
          let left = n;
          await new Promise<void>((done) => {
            app.step = () => (left-- > 0 ? held.__step(0) : done());
          });
          app.beforeDraw.delete(aim);
        }, [point, shown, frames] as const);
        const path = join(out, `${walk.name}-${view}-${shown ? 'nachher' : 'vorher'}.png`);
        await page.screenshot({ path });
        console.log(path);
      }
    }
  }
});
