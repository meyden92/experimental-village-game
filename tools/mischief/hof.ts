/** Unfug im echten Hof: node tools/mischief/hof.ts <Ordner> [Bild,Bild] [Breite x Höhe]. In der Cloud einige Minuten je Bild. */
import { mkdirSync } from 'node:fs';
import type { CatPlayer } from '../../src/cat/player.ts';
import type { MischiefSystem } from '../../src/mischief/index.ts';
import { hasGraphicsCard, parseSize, slowClock, withGame } from '../lib/game.ts';

type Vec = readonly [number, number, number];
/** Katze und Blickpunkt; `keys`: Zeitpunkte (s) der Taste; `run`: läuft so lange (s) geradeaus; `lens`: Kamera seitlich, hoch, voraus und wohin */
interface Scene { cat: readonly [number, number]; look: readonly [number, number]; on?: number; keys?: readonly number[]; run?: number; at: number; lens?: Vec; to?: Vec }
const SCENES: Record<string, Scene> = {
  tisch: { cat: [-606.6, -497.2], look: [-604.41, -494.99], at: 0.5 },
  klauen: { cat: [-604.64, -495.14], look: [-604.35, -494.62], on: 0.75, keys: [0.3], at: 2.2, lens: [-0.9, 0.5, 0.9], to: [0, 0.2, 0.2] },
  hieb: { cat: [-592.3, -505.5], look: [-593.0, -505.15], keys: [0.1], at: 0.75, lens: [-1.2, 0.5, 0.5], to: [0, 0.15, 0.35] },
  gekippt: { cat: [-592.3, -505.5], look: [-593.0, -505.15], keys: [0.1], at: 3, lens: [-1.2, 0.6, 0.6], to: [0, 0.1, 0.45] },
  rennen: { cat: [-590.2, -507.2], look: [-593.2, -504.8], run: 0.95, at: 2.6, lens: [-1.4, 0.8, -0.6], to: [0, 0.1, 0.4] },
  napf: { cat: [-589.9, -505.2], look: [-590.9, -503.95], at: 0.5, lens: [0.5, 0.35, 0.1], to: [0, 0.05, 1.3] },
};
const [out = 'shots/unfug', names = Object.keys(SCENES).join(','), size = '1280x720'] = process.argv.slice(2);
/** Klein geladen und gerechnet, groß nur für das fertige Bild: Der Prozessor zeichnet jeden Bildpunkt einzeln. */
const LOADING = parseSize('320x180');
mkdirSync(out, { recursive: true });

await withGame({ gl: !hasGraphicsCard, scale: 1, ...LOADING }, async (page) => {
  await slowClock(page);
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { app } = window.__game!;
    const [{ createCat }, { CatPlayer: Player }, { MischiefSystem: System }] = await Promise.all(['/src/cat/model/index.ts', '/src/cat/player.ts', '/src/mischief/index.ts'].map(load));
    app.mover!.visible = false;
    app.mover!.removeFromParent();
    const player: CatPlayer = new Player(app, { model: await createCat(app), spawn: { x: -592, z: -510, lookAt: { x: -568, z: -548 } }, playable: true });
    const mischief: MischiefSystem = await System.create(app, player);
    const told: string[] = [];
    mischief.listeners.add((e) => told.push(e.type === 'knock' ? `knock ${e.stuff} ${e.strength.toFixed(2)}` : `${e.type} ${e.model}`));
    Object.assign(window, { unfug: { player, mischief, told } });
  });
  for (const name of names.split(',')) {
    await page.setViewportSize(LOADING);
    const told = await page.evaluate(async (scene) => {
      const { player, mischief, told } = (window as never as { unfug: { player: CatPlayer; mischief: MischiefSystem; told: string[] } }).unfug;
      const { app } = window.__game!;
      told.length = 0;
      const [x, z] = scene.cat;
      const lookAt = { x: scene.look[0], z: scene.look[1] };
      const yaw = Math.atan2(lookAt.x - x, lookAt.z - z);
      let time = 0;
      player.pilot = () => (time < (scene.run ?? 0) ? { x: Math.sin(yaw), z: Math.cos(yaw), run: true, sneak: false, jump: false } : { x: 0, z: 0, run: false, sneak: false, jump: false });
      player.place({ x, z, lookAt });
      for (let i = 0; i < 4; i++) {
        app.step(1 / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      player.place({ x, z, lookAt });
      if (scene.on) player.motion.position.y = app.ground.heightAt(-604.41, -494.99) + scene.on + 0.02;
      const keys = [...(scene.keys ?? [])];
      const offers: string[] = [];
      for (; time < scene.at; time += 1 / 60) {
        if (keys.length && time >= keys[0]!) {
          keys.shift();
          told.push(`act ${mischief.act()}`);
        }
        player.update(1 / 60);
        mischief.update(1 / 60);
        const verb = mischief.offer?.verb;
        if (verb && offers.at(-1) !== verb) offers.push(verb);
      }
      if (scene.lens) {
        const { position, yaw: turn } = player.motion;
        const at = ([s, h, a]: readonly [number, number, number]) => [position.x + Math.cos(turn) * s + Math.sin(turn) * a, position.y + h, position.z - Math.sin(turn) * s + Math.cos(turn) * a] as const;
        app.camera.fov = 45;
        app.camera.updateProjectionMatrix();
        app.camera.position.set(...at(scene.lens));
        app.camera.lookAt(...at(scene.to ?? [0, 0.2, 0]));
        app.camera.updateMatrixWorld();
      }
      return { told: [...told], offers, cat: player.motion.position.toArray().map((n) => Math.round(n * 100) / 100), mode: player.motion.mode, items: mischief.loose.items.size };
    }, SCENES[name]!);
    await page.setViewportSize(parseSize(size));
    await page.evaluate(async () => {
      const { app } = window.__game!;
      app.still = true;
      for (let i = 0; i < 10; i++) {
        app.step(1 / 60);
        await new Promise((r) => requestAnimationFrame(r));
      }
      app.still = false;
    });
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(name, JSON.stringify(told));
  }
});
