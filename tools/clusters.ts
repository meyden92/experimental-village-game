/** Versuch ?netze: Bild, Dreiecke und Zerlegezeit je Kamera. node tools/clusters.ts [--cam id] [--query netze=] [--out Ordner] */
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { selectCameras } from './lib/cameras.ts';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

const { values } = parseArgs({ options: gameFlags });
const out = values.out ?? 'shots/netze';
await mkdir(out, { recursive: true });
const query = Object.fromEntries(new URLSearchParams(values.query));
await withGame({ gl: values.gl, query, scale: parsePositive('scale', values.scale), ...parseSize(values.size) }, async (page) => {
  for (const cam of selectCameras(values.cam)) {
    await page.evaluate((id) => window.__game!.goTo(id, 240), cam);
    const m = await page.evaluate(() => window.__game!.measure(30));
    const info = await page.evaluate(() => {
      const { renderer, clusters } = window.__game!.app;
      const built = clusters?.built ?? [];
      return {
        ...(renderer.drawingPipeline as unknown as { info?: object }).info,
        zerlegt: built.length,
        zerlegtDreiecke: built.reduce((n, b) => n + b.triangles, 0),
        zerlegtMs: Math.round(built.reduce((n, b) => n + b.ms, 0)),
        laengsteMs: Math.round(Math.max(0, ...built.map((b) => b.ms))),
      };
    });
    console.log(cam, JSON.stringify({ gpuMs: m.gpuMs?.median, cpuMs: m.cpuMs.median, aufrufe: m.drawCalls, dreiecke: m.triangles, MB: m.gpuMemoryMB, ...info }));
    await page.screenshot({ path: `${out}/${cam}.${values.query.replace(/\W/g, '') || 'ohne'}.png` });
  }
});
