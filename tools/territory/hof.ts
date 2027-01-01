/** Reiben und Kratzen im echten Hof, mit der Kamera des Spiels: node tools/territory/hof.ts <Ordner> [Bild,Bild] [Breite x Höhe]. In der Cloud einige Minuten je Bild. */
import { mkdirSync } from 'node:fs';
import type { CatPlayer } from '../../src/cat/player.ts';
import type { TerritorySystem } from '../../src/territory/index.ts';
import { hasGraphicsCard, parseSize, slowClock, withGame } from '../lib/game.ts';

/** Ziel, Richtung von dort zur Katze (rad), Sekunden nach dem Tastendruck; `lens`: Kamera von der Katze aus statt der des Spiels */
const SCENES = {
  linde: { x: -571.2, z: -492.7, from: 3.9, at: 2.05 },
  'linde-vorher': { x: -571.2, z: -492.7, from: 3.9, at: 0 },
  spur: { x: 0, z: 0, from: 0.8, at: 6, lens: [-0.35, 0.75, -0.3] },
  linde2: { x: -597, z: -529.9, from: 2, at: 2.05, lens: [1.3, 0.45, 0.1] },
  'dorfbaum-vorher': { x: 0, z: 0, from: 0.8, at: 0, lens: [1.3, 0.45, 0.1] },
  dorfbaum: { x: 0, z: 0, from: 0.8, at: 2.05, lens: [1.3, 0.45, 0.1] },
  seite: { x: -571.2, z: -492.7, from: 3.9, at: 2.05, lens: [1.3, 0.45, 0.1] },
  nah: { x: -571.2, z: -492.7, from: 0.8, at: 6, lens: [0.45, 0.6, -0.1] },
} as const;
const [out = 'shots/revier-hof', names = Object.keys(SCENES).join(','), size = '1280x720'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

await withGame({ gl: !hasGraphicsCard, scale: 1, ...parseSize(size) }, async (page) => {
  await slowClock(page);
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { app } = window.__game!;
    const [{ createCat }, { CatPlayer: Player }] = await Promise.all(['/src/cat/model/index.ts', '/src/cat/player.ts'].map(load));
    // Die Katze, die im Bild nur dasteht, verschwindet; an ihre Stelle tritt eine mit Kamera.
    app.mover!.visible = false;
    app.mover!.removeFromParent();
    const player: CatPlayer = new Player(app, { model: await createCat(app), spawn: { x: -592, z: -510, lookAt: { x: -568, z: -548 } }, playable: true });
    Object.assign(window, { revier: { player } });
  });
  for (const name of names.split(',') as (keyof typeof SCENES)[]) {
    const told = await page.evaluate(async (given) => {
      const { player } = (window as never as { revier: { player: CatPlayer } }).revier;
      const { app } = window.__game!;
      const scene = { ...given } as { x: number; z: number; from: number; at: number; lens?: readonly [number, number, number] };
      if (!scene.x) {
        // Der nächste Laubbaum aus den Daten des Dorfs
        const trees = [...Array(5).keys()].flatMap((i) => app.world!.tileAt(-592 + (i - 2) * 60, -400)?.tile.trees ?? []).filter((t) => t.h > 6 && Math.hypot(t.x + 592, t.z + 510) > 90);
        const tree = trees.sort((a, b) => Math.hypot(a.x + 592, a.z + 510) - Math.hypot(b.x + 592, b.z + 510))[0]!;
        Object.assign(scene, { x: tree.x, z: tree.z });
      }
      const load = (path: string) => import(/* @vite-ignore */ path);
      const [{ TerritorySystem: System }, { Marks }] = await Promise.all(['/src/territory/index.ts', '/src/territory/marks.ts'].map(load));
      const system: TerritorySystem = new System(app, player, new Marks());
      const STAY = { x: 0, z: 0, run: false, sneak: false, jump: false };
      player.pilot = () => STAY;
      const step = (seconds: number) => {
        for (let t = 0; t < seconds; t += 1 / 60) {
          player.update(1 / 60);
          system.update(1 / 60);
        }
      };
      // Die Stämme im Hof werden erst fest, wenn der Boden darunter gerechnet ist.
      player.place({ x: scene.x + 1.5, z: scene.z + 1.5, lookAt: scene });
      await app.prepare(scene.x, scene.z, 30);
      for (let i = 0; i < 12; i++) {
        player.update(1 / 60);
        app.step(1 / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      let started = false;
      // Wie im Spiel: auf den Stamm zugehen, bis er sie aufhält, dann die Taste
      const [dx, dz] = [Math.sin(scene.from), Math.cos(scene.from)];
      player.place({ x: scene.x + dx * 1.2, z: scene.z + dz * 1.2, lookAt: scene });
      const { position } = player.motion;
      player.pilot = () => ({ ...STAY, x: -dx, z: -dz });
      for (let i = 0, last = Infinity; i < 180; i++) {
        player.update(1 / 60);
        const far = Math.hypot(position.x - scene.x, position.z - scene.z);
        if (i > 30 && last - far < 0.002) break;
        last = far;
      }
      player.pilot = () => STAY;
      step(0.5);
      started = system.act();
      const reached = Math.hypot(position.x - scene.x, position.z - scene.z);
      const solid = app.colliders.closest(position.clone().setY(position.y + 0.24), 1, 'climbable', true);
      if (scene.at) step(scene.at);
      else {
        system.stop();
        step(1);
      }
      if (scene.lens) {
        const { position, yaw } = player.motion;
        const [side, up, ahead] = scene.lens;
        const at = (s: number, h: number, a: number) => [position.x + Math.cos(yaw) * s + Math.sin(yaw) * a, position.y + h, position.z - Math.sin(yaw) * s + Math.cos(yaw) * a] as const;
        app.camera.fov = 40;
        app.camera.updateProjectionMatrix();
        app.camera.position.set(...at(side, up, ahead));
        app.camera.lookAt(...at(0, 0.36, 0.3));
        app.camera.updateMatrixWorld();
      }
      app.still = true;
      for (let i = 0; i < 26; i++) {
        app.step(1 / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      app.still = false;
      const told = { started, reached, solid: solid && { id: solid.id, distance: solid.distance }, claws: system.claws !== null, marks: system.marks.list, x: scene.x, z: scene.z };
      window.addEventListener('naechstes', () => system.dispose(), { once: true });
      return told;
    }, SCENES[name]);
    await page.screenshot({ path: `${out}/${name}.png` });
    await page.evaluate(() => window.dispatchEvent(new Event('naechstes')));
    console.log(name, JSON.stringify(told));
  }
});
