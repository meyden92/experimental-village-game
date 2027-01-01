/** Anfang und Ende jedes Bilds der Kameraszenen: node tools/mischief/szenen.ts <Ordner> [Szene,Szene] [Breite x Höhe] */
import { mkdirSync } from 'node:fs';
import type { CatPlayer } from '../../src/cat/player.ts';
import { HOMES } from '../../src/home/index.ts';
import { hasGraphicsCard, parseSize, slowClock, withGame } from '../lib/game.ts';

/** Gezeigt wird der erste Startplatz, denn den nehmen alle Werkzeuge. */
const { cat: [CX, CZ], bowl: [BX, BZ] } = HOMES[0]!;
const AT_HOME = [CX, CZ, BX, BZ] as const;
/** Wo die Katze steht, wenn die Szene beginnt */
const CAT: Record<string, readonly [x: number, z: number, lookX: number, lookZ: number]> = {
  anfang: AT_HOME, feder: AT_HOME, dorf: AT_HOME, nest: [-72.5, -127.5, -71.4, -130], gloeckchen: [-73, -128, -71.4, -130], ende: AT_HOME,
};
const [out = 'shots/szenen', names = Object.keys(CAT).join(','), size = '960x540'] = process.argv.slice(2);
const LOADING = parseSize('320x180');
mkdirSync(out, { recursive: true });

await withGame({ gl: !hasGraphicsCard, scale: 1, ...LOADING }, async (page) => {
  await slowClock(page);
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { app } = window.__game!;
    const [{ createCat }, { CatPlayer: Player }, { Scene }, { SCENES }] = await Promise.all(['/src/cat/model/index.ts', '/src/cat/player.ts', '/src/story/scene.ts', '/src/story/scenes.ts'].map(load));
    app.mover!.visible = false;
    app.mover!.removeFromParent();
    const player: CatPlayer = new Player(app, { model: await createCat(app), spawn: { x: -592, z: -510, lookAt: { x: -568, z: -548 } }, playable: true });
    player.pilot = () => ({ x: 0, z: 0, run: false, sneak: false, jump: false });
    Object.assign(window, { szenen: { player, Scene, SCENES } });
  });
  for (const name of names.split(',')) {
    const [x, z, lookX, lookZ] = CAT[name]!;
    const count = await page.evaluate(async ({ name, x, z, lookX, lookZ }) => {
      const own = (window as never as { szenen: any }).szenen;
      const { app } = window.__game!;
      await app.prepare(x, z, 150);
      own.player.place({ x, z, lookAt: { x: lookX, z: lookZ } });
      for (let i = 0; i < 90; i++) own.player.update(1 / 60);
      own.script = own.SCENES.find((s: { id: string }) => s.id === name);
      return own.script.shots.length as number;
    }, { name, x, z, lookX, lookZ });
    for (let i = 0; i < count; i++) for (const part of [0, 1]) {
      await page.setViewportSize(LOADING);
      await page.evaluate(async ({ i, part }) => {
        const { player, Scene, script } = (window as never as { szenen: any }).szenen;
        const { app } = window.__game!;
        const { motion } = player as CatPlayer;
        const shot = script.shots[i];
        // Das Bild allein, ohne Schwenk vom vorigen
        const scene = new Scene({ ...script, shots: [{ ...shot, glide: false }] }, {
          camera: app.camera, groundAt: (u: number, v: number) => app.ground.heightAt(u, v), homeView: () => player.homeView(),
          cat: () => ({ ...motion.position, yaw: motion.yaw, size: motion.size }),
        });
        scene.update(part ? shot.seconds - 0.01 : 0.01, { jump: false, meow: false });
        app.camera.updateMatrixWorld();
        // Zweimal, denn erst nach ein paar Bildern steht fest, was aus der Ferne in die nahe Stufe wechselt, etwa Türen und Fenster.
        for (let round = 0; round < 2; round++) {
          await app.prepare(app.camera.position.x, app.camera.position.z);
          for (let k = 0; k < 3; k++) {
            app.step(1 / 60);
            await new Promise((r) => requestAnimationFrame(r));
          }
        }
      }, { i, part });
      await page.setViewportSize(parseSize(size));
      await page.evaluate(async () => {
        const { app } = window.__game!;
        app.still = true;
        for (let k = 0; k < 8; k++) {
          app.step(1 / 60);
          await new Promise((r) => requestAnimationFrame(r));
        }
        app.still = false;
      });
      await page.screenshot({ path: `${out}/${name}-${i + 1}${part ? 'b' : 'a'}.jpg`, quality: 85 });
      console.log(name, i + 1, part);
    }
  }
});
