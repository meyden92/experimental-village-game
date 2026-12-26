/** Leistung an den festen Kamerapunkten: npm run measure -- [--cam id] [--gl] [--frames 300] [--out Datei.json] */
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { selectCameras } from './lib/cameras.ts';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

/** Zielwerte aus dem Plan */
const TARGET = { frameMs: 1000 / 60, drawCalls: 1000, triangles: 3_000_000 };
/** Einschwingen vor der Messung: Shader übersetzen, Schatten aufbauen */
const WARMUP_FRAMES = 60;

const { values } = parseArgs({ options: gameFlags });
const cameras = selectCameras(values.cam);
const frames = parsePositive('frames', values.frames ?? '300');
const size = parseSize(values.size);

const report = await withGame(
  { gl: values.gl, scale: parsePositive('scale', values.scale), ...size, uncapped: true },
  async (page) => {
    const backend = await page.evaluate(() => window.__game!.backend);
    const results = [];
    for (const cam of cameras) {
      await page.evaluate(([id, n]) => window.__game!.goTo(id, n), [cam, WARMUP_FRAMES] as const);
      const m = await page.evaluate((n) => window.__game!.measure(n), frames);
      results.push({ cam, ...m });
    }
    return { backend, size: values.size, scale: values.scale, results };
  },
);

console.log(`${report.backend}, ${report.size} bei ${report.scale}x, ${frames} Bilder je Punkt`);
console.table(
  Object.fromEntries(
    report.results.map((r) => [
      r.cam,
      {
        'Bild ms': +r.frameMs.median.toFixed(2),
        'Bild p95': +r.frameMs.p95.toFixed(2),
        'CPU ms': +r.cpuMs.median.toFixed(2),
        'GPU ms': r.gpuMs ? +r.gpuMs.median.toFixed(2) : null,
        Aufrufe: r.drawCalls,
        Dreiecke: r.triangles,
        'Grafik MB': +r.gpuMemoryMB.toFixed(1),
        Ziel:
          r.frameMs.p95 <= TARGET.frameMs && r.drawCalls <= TARGET.drawCalls && r.triangles <= TARGET.triangles
            ? 'ja'
            : 'nein',
      },
    ]),
  ),
);
if (values.out) await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`);
