/** Vögel im echten Hof, mit der Kamera des Spiels: node tools/birds/hof.ts <Ordner> [Bild,Bild] [Breite x Höhe] [ohne]. Mit `ohne` folgt jedes Bild noch einmal ohne Vögel. In der Cloud einige Minuten je Bild. */
import { mkdirSync } from 'node:fs';
import type { BirdSystem } from '../../src/birds/index.ts';
import type { CatPlayer } from '../../src/cat/player.ts';
import { hasGraphicsCard, parseSize, slowClock, withGame } from '../lib/game.ts';

const [out = 'shots/voegel-hof', names = 'spatzen,auf,dach,amsel', size = '1280x720', compare] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

await withGame({ gl: !hasGraphicsCard, scale: 1, ...parseSize(size) }, async (page) => {
  await slowClock(page);
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { app } = window.__game!;
    const [{ createCat }, { CatPlayer: Player }, { BirdSystem: System }] = await Promise.all(['/src/cat/model/index.ts', '/src/cat/player.ts', '/src/birds/index.ts'].map(load));
    // Die Katze, die im Bild nur dasteht, verschwindet; an ihre Stelle tritt eine mit Kamera.
    app.mover!.visible = false;
    app.mover!.removeFromParent();
    const player: CatPlayer = new Player(app, { model: await createCat(app), spawn: { x: -592, z: -510, lookAt: { x: -568, z: -548 } }, playable: true });
    const system: BirdSystem = await System.create(app, player, null);
    Object.assign(window, { voegel: { player, system } });
  });
  for (const name of names.split(',')) {
    const told = await page.evaluate(async (scene) => {
      const { spotsOf }: typeof import('../../src/world/spots.ts') = await import(/* @vite-ignore */ ['/src/world/spots.ts'][0]!);
      const { player, system } = (window as never as { voegel: { player: CatPlayer; system: BirdSystem } }).voegel;
      const { app } = window.__game!;
      const { kind } = spotsOf(app);
      const flock = system.flocks[scene === 'amsel' ? 1 : 0]!;
      let sneak = true;
      player.pilot = () => ({ x: 0, z: 0, run: false, sneak, jump: false });
      const step = (seconds: number) => {
        for (let t = 0; t < seconds; t += 1 / 60) {
          player.update(1 / 60);
          system.update(1 / 60);
        }
      };
      const log: string[] = [];
      const listen = (event: string, look: string) => void (event === 'chirp' || log.push(`${event} ${look}`));
      system.listeners.add(listen);
      const [x0, z0] = [-592, -510];
      player.place({ x: x0, z: z0, lookAt: { x: -568, z: -548 } });
      // Auf Kies oder Pflaster, auch dort, wo die Kamera steht: Im hohen Gras verdecken die Halme die Vögel.
      const visible = () => {
        const { x, z } = flock.birds[0]!;
        const far = Math.hypot(x0 - x, z0 - z);
        return flock.state === 'feed' && [0, 2.2, 4].every((m) => {
          const [u, v] = [x + ((x0 - x) / far) * m, z + ((z0 - z) / far) * m];
          return kind(u, v) === (scene === 'amsel' ? 'lawn' : 'hard');
        });
      };
      for (let i = 0; i < 40000 && !visible(); i++) {
        if (flock.state === 'feed') Object.assign(flock, { state: 'gone', fresh: true, search: 0 });
        system.update(1 / 30);
      }
      const bird = flock.birds[0]!;
      const lens = (from: number[], to: number[], fov: number) => {
        app.camera.fov = fov;
        app.camera.updateProjectionMatrix();
        app.camera.position.fromArray(from);
        app.camera.lookAt(to[0]!, to[1]!, to[2]!);
        app.camera.updateMatrixWorld();
      };
      const angle = Math.atan2(x0 - bird.x, z0 - bird.z);
      if (scene === 'spatzen' || scene === 'amsel') {
        // Geduckt vor den Vögeln, Blick durch die Kamera des Spiels
        player.place({ x: bird.x + Math.sin(angle) * 2.6, z: bird.z + Math.cos(angle) * 2.6, lookAt: bird });
        flock.alarm = 0;
        step(0.5);
      } else if (scene === 'nah') {
        step(0.4);
        lens([bird.x + Math.sin(angle) * 1.3, bird.y + 0.22, bird.z + Math.cos(angle) * 1.3], [bird.x, bird.y + 0.07, bird.z], 30);
      } else {
        player.place({ x: bird.x + Math.sin(angle) * 2.2, z: bird.z + Math.cos(angle) * 2.2, lookAt: bird });
        sneak = false;
        step(0.1);
        // Über der Schwelle, weil sie sich im selben Bild schon wieder etwas beruhigen.
        flock.alarm = 2;
        step(scene === 'auf' ? 0.45 : 7);
        if (scene === 'dach') {
          const seat = flock.birds.find((b) => b.state === 'sit' && !b.hidden) ?? flock.birds[0]!;
          const back = Math.atan2(player.motion.position.x - seat.x, player.motion.position.z - seat.z);
          lens([seat.x + Math.sin(back) * 3, seat.y + 0.5, seat.z + Math.cos(back) * 3], [seat.x, seat.y, seat.z], 40);
        }
      }
      app.still = true;
      for (let i = 0; i < 26; i++) {
        app.step(1 / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      app.still = false;
      system.listeners.delete(listen);
      return { log, state: flock.state, alarm: flock.alarm, birds: flock.birds.map((b) => [b.state, b.hidden, +b.x.toFixed(1), +b.y.toFixed(2), +b.z.toFixed(1)]) };
    }, name);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(name, JSON.stringify(told));
    if (compare !== 'ohne') continue;
    await page.evaluate(async () => {
      const { app } = window.__game!;
      const group = app.scene.getObjectByName('Vögel')!;
      group.visible = false;
      app.still = true;
      for (let i = 0; i < 26; i++) {
        app.step(1 / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      app.still = false;
      group.visible = true;
    });
    await page.screenshot({ path: `${out}/${name}-ohne.png` });
  }
});
