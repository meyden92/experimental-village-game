/** Ruckler beim Nachladen: npm run ride -- [--gl] [--scale 2] [--from 0] [--speed 6.5] [--seconds 25] [--along "1900,740 2280,740"] [--out Datei.json] */
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';

const { cam: _, frames: __, ...flags } = gameFlags;
const { values } = parseArgs({
  options: { ...flags, from: { type: 'string' }, speed: { type: 'string' }, seconds: { type: 'string' }, along: { type: 'string' } },
});
const seconds = parsePositive('seconds', values.seconds ?? '25');
/** Eigene Strecke als x,z in Metern */
const points = values.along?.trim().split(/\s+/).map((point) => point.split(',').map(Number) as [number, number]);
/** Vorgabe: Rennen im Ort, dann sechsfaches Tempo hinaus ins Moos. */
const legs = values.speed || values.along
  ? [{ from: Number(values.from ?? 0), speed: parsePositive('speed', values.speed ?? '6.5') }]
  : [{ from: 300, speed: 6.5 }, { from: 500, speed: 40 }];

const report = await withGame(
  { gl: values.gl, scale: parsePositive('scale', values.scale), ...parseSize(values.size) },
  async (page) => {
    const backend = await page.evaluate(() => window.__game!.backend);
    const results = [];
    for (const { from, speed } of legs) {
      const r = await page.evaluate(([f, v, s, p]) => window.__game!.ride(f, v, s, p), [from, speed, seconds, points] as const);
      results.push({ from, speed, ...r });
    }
    return { backend, size: values.size, scale: values.scale, results };
  },
);

console.log(`${report.backend}, ${report.size} bei ${report.scale}x`);
for (const r of report.results) {
  console.table({
    [`${r.speed} m/s, ${r.meters} m`]: {
      Bilder: r.frames,
      'Bild ms': +r.frameMs.median.toFixed(1),
      'Bild p95': +r.frameMs.p95.toFixed(1),
      'Bild max': +r.frameMs.max.toFixed(1),
      Ruckler: r.hitches,
      'CPU ms': +r.cpuMs.median.toFixed(1),
      'CPU max': +r.cpuMs.max.toFixed(1),
      'GPU ms': r.gpuMs ? +r.gpuMs.median.toFixed(1) : null,
      'GPU p95': r.gpuMs ? +r.gpuMs.p95.toFixed(1) : null,
      Aufrufe: r.peakDrawCalls,
      Dreiecke: r.peakTriangles,
      'Grafik MB': Math.round(r.gpuMemoryMB),
    },
  });
  console.log(`Vorab ${(r.warmUpMs / 1000).toFixed(1)} s Shader übersetzt. Unterwegs ${r.pipelines.length} Shader, ${r.uploadedMB} MB zur Grafikkarte. Längste Bilder:`);
  console.table(r.worst.map((w) => ({
    Sekunde: w.second, ms: w.frameMs, CPU: w.cpuMs, 'längste Aufgabe': w.longTasksMs, Shader: w.pipelines.length,
    'im Hintergrund': w.background, 'Netze MB': w.geometryMB, 'Texturen MB': w.textureMB,
  })));
}
if (values.out) await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`);
