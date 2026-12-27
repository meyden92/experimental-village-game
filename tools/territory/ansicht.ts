/** Prüfansicht des Reibens und Kratzens auf ebenem Boden. Gesteuert von tools/territory/bild.ts */
import * as THREE from 'three/webgpu';
import { createCat } from '../../src/cat/model/index.ts';
import { CatPlayer } from '../../src/cat/player.ts';
import { App } from '../../src/core/app.ts';
import { Effects } from '../../src/effects/pipeline.ts';
import { Daylight } from '../../src/sky/daylight.ts';
import { TerritorySystem } from '../../src/territory/index.ts';
import { Marks } from '../../src/territory/marks.ts';

export interface Scene {
  /** Pfosten links, Pfosten rechts oder Stamm vor der Katze */
  at: 'links' | 'rechts' | 'stamm';
  times: number[];
  position: number[];
  target: number[];
  fov: number;
}

const STEP = 1 / 60;
const app = await App.create({ gl: true, pixelRatio: 1, renderScale: null, mood: 'dunst', without: new Set() } as never, document.body);
const daylight = new Daylight(app);
await app.add(() => daylight);
await app.add(() => new Effects(app, daylight));
const floor = new THREE.Mesh(new THREE.PlaneGeometry(250, 250, 10, 10).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x6f7a4a, roughness: 1 }));
floor.receiveShadow = true;
app.scene.add(floor);
const wood = new THREE.MeshStandardNodeMaterial({ color: 0x5f4a35, roughness: 0.9 });
const things = {
  links: [new THREE.BoxGeometry(0.1, 1, 0.1), [0.16, 0.5, 0.36]],
  rechts: [new THREE.BoxGeometry(0.1, 1, 0.1), [-0.16, 0.5, 0.36]],
  stamm: [new THREE.CylinderGeometry(0.15, 0.19, 3, 24), [0.04, 1.5, 0.6]],
} as const;
const cat = await createCat(app);
const player = new CatPlayer(app, { model: cat, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 10 } }, playable: false });
let system: TerritorySystem | null = null;
let thing: THREE.Mesh | null = null;
let time = 0;

function start({ at }: Scene): void {
  time = 0;
  system?.dispose();
  if (thing) app.scene.remove(thing);
  app.colliders.remove('ding');
  const [geometry, [x, y, z]] = things[at];
  thing = new THREE.Mesh(geometry, wood);
  thing.position.set(x, y, z);
  thing.castShadow = thing.receiveShadow = true;
  thing.updateMatrixWorld();
  app.scene.add(thing);
  app.colliders.add('ding', geometry, { matrix: thing.matrixWorld, climbable: at === 'stamm' });
  system = new TerritorySystem(app, player, new Marks());
  player.place({ x: 0, z: 0, lookAt: { x: 0, z: 10 } });
  cat.hold('stand');
}

async function play(scene: Scene, until: number): Promise<object> {
  while (time < until) {
    if (time < 0.5 && time + STEP >= 0.5 && !system!.act()) throw new Error('Keine Stelle gefunden');
    time += STEP;
    player.pilot = () => ({ x: 0, z: 0, run: false, sneak: false, jump: false });
    player.update(STEP);
    system!.update(STEP);
    app.camera.fov = scene.fov;
    app.camera.updateProjectionMatrix();
    app.camera.position.fromArray(scene.position);
    app.camera.lookAt(new THREE.Vector3().fromArray(scene.target));
    app.camera.updateMatrixWorld();
    if (time < until - 7 * STEP) continue;
    app.step(STEP);
    await new Promise((r) => requestAnimationFrame(r));
  }
  const { x, z } = player.motion.position;
  return { x, z, yaw: player.motion.yaw, rub: system!.rub, marks: system!.marks.list.length };
}

Object.assign(window, { start, play, ready: true });
