/** Schwalben und Tauben über der Straße vor der 19a: node tools/birds/himmel.ts <Ordner> [Bild,Bild] [Breite x Höhe]. In der Cloud rund eine Minute je Bild. */
import { mkdirSync } from 'node:fs';
import type { SkyBirds } from '../../src/birds/sky.ts';
import { hasGraphicsCard, parseSize, slowClock, withGame } from '../lib/game.ts';

const [out = 'shots/voegel-himmel', names = 'strasse,schwalbe,taube,ohne', size = '1280x720'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

await withGame({ gl: !hasGraphicsCard, scale: 1, ...parseSize(size) }, async (page) => {
  await slowClock(page);
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { app } = window.__game!;
    const { SkyBirds: System } = await load('/src/birds/sky.ts');
    Object.assign(window, { himmel: new System(app) });
  });
  for (const name of names.split(',')) {
    const told = await page.evaluate(async (scene) => {
      const { app } = window.__game!;
      const sky = (window as never as { himmel: SkyBirds }).himmel;
      const { camera, ground } = app;
      const lens = (from: [number, number, number], to: [number, number, number], fov: number) => {
        camera.fov = fov;
        camera.position.set(...from);
        camera.lookAt(...to);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
      };
      const [x, z] = [-568, -548];
      const eye = ground.heightAt(x, z) + 1.2;
      lens([x, eye, z], [x, eye, z + 1], 55);
      if (scene !== 'ohne') for (let t = 0; t < 12; t += 1 / 60) sky.update(1 / 60);
      // Dorthin schauen, wo gerade die meisten fliegen
      const all = sky.flocks.flatMap((flock) => flock.birds);
      const seen = (angle: number) => all.filter((b) => Math.cos(Math.atan2(b.x - x, b.z - z) - angle) > 0.8 && (b.y - eye) / Math.hypot(b.x - x, b.z - z) < 0.6).length;
      const best = Array.from({ length: 24 }, (_, i) => (i / 12) * Math.PI).reduce((a, b) => (seen(b) > seen(a) ? b : a));
      lens([x, eye, z], [x + Math.sin(best) * 38, eye + 9, z + Math.cos(best) * 38], 55);
      app.scene.getObjectByName('Vögel am Himmel')!.visible = scene !== 'ohne';
      const model = scene === 'taube' ? sky.flocks[1]!.birds[0]! : sky.flocks[0]!.birds[0]!;
      app.still = true;
      for (let i = 0; i < 20; i++) {
        if (scene !== 'ohne') sky.update(1 / 60);
        if (scene === 'schwalbe' || scene === 'taube') lens([model.x + 3, model.y + (scene === 'taube' ? 1.2 : -1), model.z + 2], [model.x, model.y, model.z], scene === 'taube' ? 20 : 11);
        app.step(1 / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      app.still = false;
      return sky.flocks.map((flock) => flock.birds.map((b) => [b.x - x, b.y - eye, b.z - z].map((v) => +v.toFixed(1))));
    }, name);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(name, JSON.stringify(told));
  }
});
