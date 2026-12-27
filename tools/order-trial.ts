/** Bringt die Reihenfolge der Pflanzen etwas, und ruckelt es, wenn die Museumsbauten nachladen? Aufruf: node tools/order-trial.ts [gl] */
import { withGame } from './lib/game.ts';

const gl = process.argv[2] === 'gl';
const n = gl ? 3 : 90;
await withGame({ gl, width: gl ? 320 : 1600, height: gl ? 180 : 900, scale: gl ? 1 : 2, uncapped: true }, async (page) => {
  for (const cam of ['ort-3-wiese-hinter-19a', 'start-hof-katze', 'ort-2-neuburger-strasse']) {
    console.log(cam);
    console.table(await page.evaluate(async ([view, frames]: readonly [string, number]) => {
      const game = window.__game!;
      const { NearFirst } = await import(/* @vite-ignore */ '/src/ground/plants/groups.ts' as string);
      const add = NearFirst.prototype.add;
      await game.goTo(view, frames);
      const rows = [];
      for (const sorted of [false, true, false, true]) {
        // Ein einziges Fach heißt: Reihenfolge wie im Bestand.
        NearFirst.prototype.add = sorted ? add : function (this: unknown, item: unknown, i: number) { add.call(this, item, i, 0); };
        await game.measure(6);
        const { gpuMs, frameMs, cpuMs } = await game.measure(frames);
        rows.push({ sortiert: sorted, 'Bild ms': +frameMs.median.toFixed(2), 'GPU ms': gpuMs && +gpuMs.median.toFixed(2), 'JS ms': +cpuMs.median.toFixed(2) });
      }
      NearFirst.prototype.add = add;
      return rows;
    }, [cam, n] as const));
  }
  console.log('Fahrt an die Museumsbauten heran, Bilder über 50 ms');
  console.log(JSON.stringify(await page.evaluate(async (frames: number) => {
    const game = window.__game!;
    const at = (x: number) => ({ position: [x, 3, 740] as [number, number, number], target: [x + 30, 2, 742] as [number, number, number], fov: 60 });
    await game.look(at(1950), frames);
    const slow = [];
    let last = performance.now(), sum = 0;
    const steps = frames * 5;
    for (let i = 0; i < steps; i++) {
      const x = 1950 + (i * 300) / steps;
      await game.look(at(x), 1);
      const now = performance.now();
      if (now - last > 50) slow.push([Math.round(x), Math.round(now - last)]);
      sum += now - last;
      last = now;
    }
    return { mittel: +(sum / steps).toFixed(1), langsam: slow };
  }, n)));
});
