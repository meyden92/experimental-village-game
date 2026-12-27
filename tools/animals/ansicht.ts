/** Prüfansicht des Schafs auf ebenem Boden. Gesteuert von tools/animals/bild.ts */
import * as THREE from 'three/webgpu';
import { App } from '../../src/core/app.ts';
import { Effects } from '../../src/effects/pipeline.ts';
import { Sheep, type Mode } from '../../src/animals/herd.ts';
import { loadSheep } from '../../src/animals/sheep-model.ts';
import { Daylight } from '../../src/sky/daylight.ts';

export interface Scene {
  mode: Mode;
  /** Sekunden, die es in dem Verhalten schon ist */
  after?: number;
  yaw?: number;
  /** Blick zur Seite (rad) */
  look?: number;
  position: number[];
  target: number[];
  fov: number;
}

const app = await App.create({ gl: true, pixelRatio: 1, renderScale: null, mood: 'dunst', without: new Set() } as never, document.body);
const daylight = new Daylight(app);
await app.add(() => daylight);
await app.add(() => new Effects(app, daylight));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(250, 250, 10, 10).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x5f6b3a, roughness: 1 }));
ground.receiveShadow = true;
app.scene.add(ground);
const asset = await loadSheep();
const half = () => 0.5;

async function show(scene: Scene): Promise<void> {
  const sheep = new Sheep({ x: 0, z: 0, yaw: scene.yaw ?? 0 }, half);
  const body = asset.body(sheep, half);
  app.scene.add(body.object);
  app.camera.fov = scene.fov;
  app.camera.updateProjectionMatrix();
  app.camera.position.fromArray(scene.position);
  app.camera.lookAt(new THREE.Vector3().fromArray(scene.target));
  app.camera.updateMatrixWorld();
  const far = app.camera.position.length();
  const step = (dt: number) => body.update(dt, sheep, 0, 0, far, scene.look ?? null);
  step(0);
  sheep.mode = scene.mode;
  for (let t = 0; t < (scene.after ?? 1); t += 1 / 60) step(1 / 60);
  for (let i = 0; i < 16; i++) {
    app.step(1 / 60);
    await new Promise((r) => requestAnimationFrame(r));
  }
  await new Promise((r) => setTimeout(r, 50));
  Object.assign(window, { clear: () => app.scene.remove(body.object) });
}

Object.assign(window, { show, ready: true });
