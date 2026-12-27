/** Mäusejagd im echten Hof, mit der Kamera des Spiels: node tools/hunt/hof.ts <Ordner> [Bild,Bild] [Breite x Höhe]. In der Cloud zwei bis vier Minuten je Bild. */
import { mkdirSync } from 'node:fs';
import type { CatPlayer } from '../../src/cat/player.ts';
import type { HuntSystem } from '../../src/hunt/index.ts';
import { hasGraphicsCard, parseSize, slowClock, withGame } from '../lib/game.ts';

const [out = 'shots/jagd-hof', names = 'lauern,satz,tragen,tuer,heimweg', size = '1280x720'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
type Tools = { player: CatPlayer; system: HuntSystem };

await withGame({ gl: !hasGraphicsCard, scale: 1, ...parseSize(size) }, async (page) => {
  await slowClock(page);
  const homes = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { app } = window.__game!;
    const [{ createCat }, { CatPlayer: Player }, { HuntSystem: System }] = await Promise.all(['/src/cat/model/index.ts', '/src/cat/player.ts', '/src/hunt/index.ts'].map(load));
    // Die Katze, die im Bild nur dasteht, verschwindet; an ihre Stelle tritt eine mit Kamera.
    app.mover!.visible = false;
    app.mover!.removeFromParent();
    const player: CatPlayer = new Player(app, { model: await createCat(app), spawn: { x: -592, z: -510, lookAt: { x: -568, z: -548 } }, playable: true });
    const system: HuntSystem = await System.create(app, player, { caught: 0, brought: 0, gifts: [] });
    Object.assign(window, { jagd: { player, system } });
    const { hunt } = system;
    const found: string[] = [];
    for (let i = 0; i < 400 && found.length < 12; i++) {
      hunt.update(0.41, system.cat());
      for (const v of hunt.voles.splice(0)) found.push(`${v.home.x.toFixed(1)} ${v.home.z.toFixed(1)}`);
    }
    return found;
  });
  console.log('Löcher am Hof:', homes.join(' | '));
  for (const name of names.split(',')) {
    const told = await page.evaluate(async (scene) => {
      const { player, system } = (window as never as { jagd: Tools }).jagd;
      const { hunt } = system;
      const { app } = window.__game!;
      const step = (seconds: number, how: { sneak?: boolean; jump?: boolean; z?: number } = {}) => {
        let jump = how.jump ?? false;
        player.pilot = () => {
          const intent = { x: 0, z: 0, run: false, sneak: how.sneak ?? false, jump };
          jump = false;
          return intent;
        };
        for (let t = 0; t < seconds; t += 1 / 60) {
          player.update(1 / 60);
          system.update(1 / 60);
        }
      };
      hunt.voles.length = 0;
      if (scene === 'lauern' || scene === 'satz') {
        // Eine Maus im Rasen vor der Katze, die in Richtung Sonne schaut
        for (let i = 0; i < 400 && hunt.voles.length === 0; i++) hunt.update(0.41, system.cat());
        const vole = hunt.voles[0]!;
        hunt.voles.length = 1;
        const { x, z } = vole.home;
        await app.prepare(x, z);
        // Von dort anschleichen, wo hinter der Katze Platz für die Kamera ist
        const { inFoliage } = await ((path: string) => import(/* @vite-ignore */ path))('/src/cat/landing.ts');
        const room = (angle: number) => [1, 1.6, 2.2, 2.8].filter((far) => {
          const [px, pz] = [x + Math.sin(angle) * far, z + Math.cos(angle) * far];
          return !inFoliage({ tileAt: (u: number, v: number) => app.world!.tileAt(u, v) }, px, pz) && !app.colliders.overlaps({ x: px, y: app.ground.heightAt(px, pz) + 0.7, z: pz } as never, 0.35);
        }).length;
        const from = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).sort((a, b) => room(b) - room(a))[0]!;
        player.place({ x: x + Math.sin(from) * 1.06, z: z + Math.cos(from) * 1.06, lookAt: { x, z } });
        Object.assign(vole, { state: 'graze', out: 1, wait: 99, x: x - Math.sin(from) * 0.12, z: z - Math.cos(from) * 0.12, yaw: from + 2 });
        step(1.6, { sneak: true });
        if (scene === 'satz') step(0.32, { jump: true });
      } else {
        hunt.carrying = scene !== 'heimweg-ohne';
        hunt.dipped = Infinity;
        const door = { x: -591.37, z: -504.32 };
        player.place({ x: door.x + 0.28, z: door.z - 0.28, lookAt: door });
        if (scene === 'tuer') {
          for (const [x, z, yaw] of [[0.12, 0.2, 0.4], [-0.16, 0.04, 2.2]] as const) hunt.laid.push({ x: door.x + x, z: door.z + z, yaw, gift: true });
          step(0.5);
          player.hunter!.act();
          step(1);
        } else step(0.6);
        if (scene.startsWith('heimweg')) {
          // Von der Haustür aus gesehen, die Katze kommt über den Hof
          player.place({ x: door.x + 0.6, z: door.z - 1.5, lookAt: { x: door.x + 0.1, z: door.z } });
          step(1.2);
          const { x, y, z } = player.motion.position;
          app.camera.position.set(x - 0.75, y + 0.2, z + 0.85);
          app.camera.lookAt(x, y + 0.19, z + 0.05);
          app.camera.updateMatrixWorld();
        }
      }
      app.still = true;
      for (let i = 0; i < 26; i++) {
        app.step(1 / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      app.still = false;
      const { x, y, z } = player.motion.position;
      return { x, y, z, mode: player.motion.mode, low: player.motion.low, voles: hunt.voles.map((v) => [v.state, v.x, v.z, v.alarm]), carrying: hunt.carrying };
    }, name);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(name, JSON.stringify(told));
  }
});
