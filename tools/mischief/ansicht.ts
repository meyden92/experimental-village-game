/** Prüfansicht des Unfugs auf ebenem Boden. Gesteuert von tools/mischief/bild.ts */
import * as THREE from 'three/webgpu';
import { createCat } from '../../src/cat/model/index.ts';
import { CatPlayer } from '../../src/cat/player.ts';
import { App } from '../../src/core/app.ts';
import { Effects } from '../../src/effects/pipeline.ts';
import { MischiefSystem } from '../../src/mischief/index.ts';
import type { Placed } from '../../src/props/format.ts';
import { actor, type Actor } from '../../src/mischief/stage.ts';
import { LooseProps } from '../../src/props/loose.ts';
import { Daylight } from '../../src/sky/daylight.ts';

export interface Scene {
  /** Modell, quer, voraus, Höhe über dem Boden */
  things: readonly (readonly [model: string, x: number, z: number, y?: number])[];
  /** Tischplatte in dieser Höhe, sonst nur Boden */
  table?: number;
  /** Zeitpunkte (s), zu denen E gedrückt wird */
  keys?: readonly number[];
  /** Läuft bis dahin (s) geradeaus los */
  run?: number;
  back?: number;
  times: readonly number[];
  position: readonly number[];
  target: readonly number[];
  fov: number;
}

const STEP = 1 / 60;
const app = await App.create({ gl: true, pixelRatio: 1, renderScale: null, mood: 'dunst', without: new Set() } as never, document.body);
const daylight = new Daylight(app);
await app.add(() => daylight);
await app.add(() => new Effects(app, daylight));
const floor = new THREE.Mesh(new THREE.PlaneGeometry(250, 250, 10, 10).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x8d8a82, roughness: 1 }));
floor.receiveShadow = true;
app.scene.add(floor);
const wood = new THREE.MeshStandardNodeMaterial({ color: 0x6b513a, roughness: 0.8 });
const board = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.7), wood);
board.castShadow = board.receiveShadow = true;
app.scene.add(board);
const world = { heightAt: () => 0 };
Object.defineProperty(app, 'world', { value: world, configurable: true });
Object.defineProperty(app.ground, 'footingAt', { value: () => 'stone', configurable: true });
const player = new CatPlayer(app, { model: await createCat(app), spawn: { x: 0, z: 0, lookAt: { x: 0, z: 10 } }, playable: false });
let system: MischiefSystem | null = null;
let leave = () => {};
let solids: string[] = [];
let time = 0;
let told: string[] = [];

async function start({ things, table, back = 0 }: Scene): Promise<void> {
  time = 0;
  told = [];
  leave();
  for (const id of solids) app.colliders.remove(id);
  app.colliders.remove('tisch');
  system?.dispose();
  system = await MischiefSystem.create(app, player);
  system!.listeners.add((e) => told.push(e.type === 'knock' ? `knock ${e.stuff} ${e.strength.toFixed(2)}` : `${e.type} ${e.model}`));
  board.visible = table !== undefined;
  if (table !== undefined) {
    board.position.set(0, table - 0.02, 0.25);
    board.updateMatrixWorld();
    app.colliders.add('tisch', board.geometry, { matrix: board.matrixWorld });
  }
  const placed: Placed[] = things.map(([model, x, z, y]) => ({ model, x, z, yaw: 0.4, length: 1, scale: 1, color: null, span: 0, ...(y !== undefined && { on: { x, z, y } }) }));
  // Statt der Zellen zeichnet hier der Unfug auch das, was noch unberührt dasteht.
  const still = new Map<string, Actor>(placed.map((p) => {
    const one = actor(p.model);
    one.position.set(p.x, p.on?.y ?? 0, p.z);
    one.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
    return [`${p.model} ${p.x}`, one];
  }));
  const loose = LooseProps.of(world as never);
  loose.field = { hide: (p: Placed, away: boolean) => (still.get(`${p.model} ${p.x}`)!.hidden = away) } as never;
  Object.assign(system!, { shown: [...still.values()] });
  loose.colliders = app.colliders;
  const entered = loose.enter({ id: '0', x: 0, z: 0 }, 'test', placed);
  leave = entered.leave;
  solids = entered.solids.map((s) => (app.colliders.add(`test:${s.id}`, s.geometry, { matrix: s.matrix }), `test:${s.id}`));
  player.place({ x: 0, z: -back, lookAt: { x: 0, z: 10 } });
  if (table !== undefined) player.motion.position.y = table + 0.01;
}

async function play(scene: Scene, until: number): Promise<object> {
  while (time < until) {
    for (const key of scene.keys ?? []) if (time < key && time + STEP >= key) told.push(`E ${system!.act()}`);
    time += STEP;
    const running = time < (scene.run ?? 0);
    player.pilot = () => ({ x: 0, z: running ? 1 : 0, run: running, sneak: false, jump: false });
    player.update(STEP);
    system!.update(STEP);
    app.camera.fov = scene.fov;
    app.camera.updateProjectionMatrix();
    app.camera.position.fromArray(scene.position as number[]);
    app.camera.lookAt(new THREE.Vector3().fromArray(scene.target as number[]));
    app.camera.updateMatrixWorld();
    if (time < until - 4 * STEP) continue;
    app.step(STEP);
    await new Promise((r) => requestAnimationFrame(r));
  }
  const { x, y, z } = player.motion.position;
  return { cat: [x, y, z].map((n) => +n.toFixed(2)), offer: system!.offer?.verb, told: told.splice(0) };
}

Object.assign(window, { start, play, ready: true });
