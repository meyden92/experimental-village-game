/** Leistung an den festen Kamerapunkten: npm run measure -- [--cam id] [--at x,Höhe,z,Zielx,Zielhöhe,Zielz] [--gl] [--frames 300] [--out Datei.json] [--parts: Kosten je Gruppe der Szene] [--passes: GPU-Zeit je Durchgang] */
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { selectCameras } from './lib/cameras.ts';
import { gameFlags, parsePositive, parseSize, withGame } from './lib/game.ts';
import { meetsTarget } from './lib/target.ts';

/** Einschwingen vor der Messung: Shader übersetzen, Schatten aufbauen */
const WARMUP_FRAMES = 60;

const { values } = parseArgs({ options: { ...gameFlags, at: { type: 'string', multiple: true }, parts: { type: 'boolean', default: false }, passes: { type: 'boolean', default: false } } });
const cameras = [...(values.at ?? []), ...(values.at && !values.cam ? [] : selectCameras(values.cam))];
const frames = parsePositive('frames', values.frames ?? '300');
const size = parseSize(values.size);

const report = await withGame(
  { gl: values.gl, query: Object.fromEntries(new URLSearchParams(values.query)), scale: parsePositive('scale', values.scale), ...size, uncapped: true },
  async (page) => {
    const backend = await page.evaluate(() => window.__game!.backend);
    const results = [];
    for (const cam of cameras) {
      await page.evaluate(([at, n]) => {
        const [x, y, z, tx, ty, tz] = at.split(',').map(Number) as [number, number, number, number, number, number];
        return window.__game!.goTo(at.includes(',') ? { position: [x, y, z], target: [tx, ty, tz], fov: 55 } : at, n);
      }, [cam, WARMUP_FRAMES] as const);
      const m = await page.evaluate((n) => window.__game!.measure(n), frames);
      results.push({ cam, ...m });
      if (values.passes) {
        const passes = await page.evaluate((n) => window.__game!.passes(n), frames);
        console.log(cam);
        console.table(passes.map((p) => ({ Nr: p.order, Durchgang: p.name, 'je Bild': +p.perFrame.toFixed(2), 'GPU ms': +p.gpuMs.toFixed(2) })));
      }
      if (values.parts) {
        const parts = await page.evaluate((n) => window.__game!.parts(n), frames);
        console.log(cam);
        console.table(parts.map((p) => ({ ...p, cpuMs: +p.cpuMs.toFixed(2), gpuMs: p.gpuMs === null ? null : +p.gpuMs.toFixed(2) })));
      }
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
        'GPU p95': r.gpuMs ? +r.gpuMs.p95.toFixed(2) : null,
        Aufrufe: r.drawCalls,
        Dreiecke: r.triangles,
        'Grafik MB': +r.gpuMemoryMB.toFixed(1),
        Ziel: meetsTarget(r) ? 'ja' : 'nein',
      },
    ]),
  ),
);
if (values.out) await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`);
