/**
 * Schaltet das laufende Spiel durch alle Wetterlagen wie mit der Taste V und meldet, was dabei schiefgeht:
 * node tools/weather.ts [--gl] [--size 1280x720] [--quick]
 * Zuerst schnell in Echtzeit, dann mit schneller Uhr jeder Wechsel bis zum Ende, am Tag und in der Nacht.
 */
import { parseArgs } from 'node:util';
import type { App } from '../src/core/app.ts';
import { gameFlags, parseSize, withGame } from './lib/game.ts';

const { values } = parseArgs({ options: { gl: gameFlags.gl, size: { type: 'string', default: '1280x720' }, quick: { type: 'boolean', default: false } } });

await withGame({ gl: values.gl, ...parseSize(values.size), scale: 1, live: true }, async (page) => {
  page.setDefaultTimeout(900_000);
  page.on('crash', () => console.log('FEHLER Die Seite ist abgestürzt.'));
  page.on('pageerror', (error) => console.log('FEHLER', error.stack));
  page.on('console', (message) => message.type() === 'error' && console.log('FEHLER', message.text().slice(0, 800)));
  await page.evaluate(() => {
    const { device } = (window.__live!.player as unknown as { app: App }).app.renderer.backend as unknown as { device?: GPUDevice };
    void device?.lost.then(({ reason, message }) => console.error(`Grafikgerät verloren: ${reason} ${message}`));
    device?.addEventListener('uncapturederror', ({ error }) => console.error(`Grafikfehler: ${error.message}`));
  });
  await page.keyboard.press('Enter');

  /** Rechnet und zeichnet `frames` Bilder mit je `dt` Sekunden und prüft alle Zahlen von Licht und Wetter. */
  const run = (frames: number, dt: number) => page.evaluate(async ([frames, dt]) => {
    const { cycle, player } = window.__live!;
    const { app } = player as unknown as { app: App };
    const { device } = app.renderer.backend as unknown as { device?: GPUDevice };
    const broken = new Set<string>();
    const walk = (at: object, path: string): void => {
      for (const [key, value] of Object.entries(at)) {
        if (typeof value === 'number' && !Number.isFinite(value)) broken.add(path + key);
        else if (value && typeof value === 'object') walk(value as object, `${path}${key}.`);
      }
    };
    for (let i = 0; i < frames; i++) {
      app.step(dt);
      walk(cycle.weather.now, 'wetter.');
      await (device ? device.queue.onSubmittedWorkDone() : new Promise((done) => setTimeout(done)));
    }
    if (broken.size) console.error(`Keine Zahl: ${[...broken].join(', ')}`);
    const { textures, geometries } = app.renderer.info.memory;
    return `${cycle.weather.sort.padEnd(9)} regen ${cycle.weather.now.rain.toFixed(2)} schnee ${cycle.weather.now.snow.toFixed(2)} weiß ${cycle.weather.now.white.toFixed(2)}, ${textures} Texturen, ${geometries} Formen`;
  }, [frames, dt] as const);

  if (!values.quick) {
    console.log('Schnell hintereinander in Echtzeit');
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press('KeyV');
      await page.waitForTimeout(i % 8 === 7 ? 9000 : 350);
    }
  }
  for (const hour of [15, 23.5]) {
    console.log(`Jeder Wechsel bis zum Ende, ${hour} Uhr`);
    await page.evaluate((hour) => {
      const { cycle, player } = window.__live!;
      void (player as unknown as { app: App }).app.renderer.setAnimationLoop(null);
      cycle.setHour(hour);
    }, hour);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('KeyV');
      console.log(await run(values.quick ? 5 : 100, 0.1));
    }
    console.log(await run(values.quick ? 5 : 300, 0.1));
  }
});
