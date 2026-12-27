/** Woher kommen lange Bilder nachts? Wechselt die Laternenkarte am selben Ort. Aufruf: node tools/night-trial.ts [gl] */
import { withGame } from './lib/game.ts';

const gl = process.argv[2] === 'gl';
const frames = gl ? 3 : 100;
for (const wetter of ['regen', 'klar']) {
  await withGame({ gl, width: gl ? 320 : 1280, height: gl ? 180 : 720, scale: gl ? 1 : 2, query: { uhr: '23:30', wetter } }, async (page) => {
    const rows = await page.evaluate(async (n: number) => {
      const game = window.__game!;
      const { LEVEL } = await import(/* @vite-ignore */ '/src/night/level.ts' as string);
      await game.goTo('start-hof-katze', n);
      const rows = [];
      for (const [name, every] of [['jedes 2.', 2], ['nie', 1e9], ['jedes', 1], ['jedes 2.', 2], ['nie', 1e9]] as const) {
        LEVEL.mapEvery = every;
        await game.measure(4);
        const { frameMs, cpuMs, gpuMs, drawCalls } = await game.measure(n);
        rows.push({ Karte: name, 'Bild Median': +frameMs.median.toFixed(1), 'Bild p95': +frameMs.p95.toFixed(1), 'Bild max': +frameMs.max.toFixed(1), 'JS Median': +cpuMs.median.toFixed(1), 'JS p95': +cpuMs.p95.toFixed(1), 'GPU Median': gpuMs && +gpuMs.median.toFixed(1), 'GPU p95': gpuMs && +gpuMs.p95.toFixed(1), Aufrufe: drawCalls });
      }
      LEVEL.mapEvery = 2;
      return rows;
    }, frames);
    console.log(wetter);
    console.table(rows);
  });
}
