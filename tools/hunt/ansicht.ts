/** Prüfansicht der Mäusejagd auf ebenem Boden. Gesteuert von tools/hunt/bild.ts */
import * as THREE from 'three/webgpu';
import { createCat } from '../../src/cat/model/index.ts';
import type { Intent } from '../../src/cat/motion.ts';
import { CatPlayer } from '../../src/cat/player.ts';
import { App } from '../../src/core/app.ts';
import { Effects } from '../../src/effects/pipeline.ts';
import { HuntSystem } from '../../src/hunt/index.ts';
import { Vole } from '../../src/hunt/vole.ts';
import { Daylight } from '../../src/sky/daylight.ts';

export interface Scene {
  /** Abstand der Maus vor der Katze in Metern und seitlich */
  mouse: [ahead: number, aside: number];
  sneak?: boolean;
  /** Sekunde des Sprungs und der Taste E */
  jump?: number;
  act?: number;
  /** Läuft ab dieser Sekunde los */
  go?: number;
  carrying?: boolean;
  /** Frisst mit E, statt abzulegen */
  hungry?: boolean;
  /** Bilder zu diesen Sekunden */
  at: number[];
  /** Kamera und Blickpunkt von der Katze aus, `on: 'mouse'` von der Maus aus */
  position: number[];
  target: number[];
  fov: number;
  on?: 'mouse';
}

const STEP = 1 / 60;
const app = await App.create({ gl: true, pixelRatio: 1, renderScale: null, mood: 'dunst', without: new Set() } as never, document.body);
const daylight = new Daylight(app);
await app.add(() => daylight);
await app.add(() => new Effects(app, daylight));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(250, 250, 10, 10).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x6f7a4a, roughness: 1 }));
ground.receiveShadow = true;
app.scene.add(ground);
const cat = await createCat(app);
const player = new CatPlayer(app, { model: cat, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 10 } }, playable: false });
// Nur die eine Maus der Szene, es graben keine neuen.
const system = await HuntSystem.create(app, player, { caught: 0, brought: 0, gifts: [] }, { random: () => 0.5, soft: () => false, open: () => true });

let time = 0;
let vole: Vole;
function start(scene: Scene): void {
  time = 0;
  const { hunt } = system;
  player.place({ x: 0, z: 0, lookAt: { x: 0, z: 10 } });
  cat.hold('stand');
  hunt.voles.length = hunt.laid.length = 0;
  hunt.carrying = scene.carrying ?? false;
  hunt.dipped = Infinity;
  hunt.meal = null;
  system.hungry = () => scene.hungry ?? false;
  const [z, x] = scene.mouse;
  vole = new Vole({ x: x + 0.35, z: z + 0.15 }, { random: () => 0.5, open: () => false }, 99);
  Object.assign(vole, { x, z, yaw: 2.2, state: 'graze', out: 1 });
  hunt.voles.push(vole);
}

const none: Intent = { x: 0, z: 0, run: false, sneak: false, jump: false };
/** Spielt die Szene bis zur Sekunde `until` und zeichnet dabei die letzten Bilder. */
async function play(scene: Scene, until: number): Promise<void> {
  while (time < until) {
    const now = time;
    time += STEP;
    const once = (t?: number) => t !== undefined && now < t && time >= t;
    let jump = once(scene.jump);
    if (once(scene.act)) player.hunter!.act();
    player.pilot = () => {
      const intent = { ...none, sneak: (scene.sneak ?? false) && now < (scene.jump ?? 99) + 0.3, jump, z: scene.go !== undefined && now > scene.go ? 1 : 0 };
      jump = false;
      return intent;
    };
    player.update(STEP);
    system.update(STEP);
    const { x, z } = scene.on === 'mouse' ? vole : cat.object.position;
    app.camera.fov = scene.fov;
    app.camera.updateProjectionMatrix();
    app.camera.position.fromArray(scene.position).add(new THREE.Vector3(x, 0, z));
    app.camera.lookAt(new THREE.Vector3().fromArray(scene.target).add(new THREE.Vector3(x, 0, z)));
    app.camera.updateMatrixWorld();
    if (time < until - 7 * STEP) continue;
    app.step(STEP);
    await new Promise((r) => requestAnimationFrame(r));
  }
}

Object.assign(window, { start, play, ready: true });
