/** Prüfansicht der Vögel auf ebenem Boden. Gesteuert von tools/birds/bild.ts */
import * as THREE from 'three/webgpu';
import { App } from '../../src/core/app.ts';
import { Effects } from '../../src/effects/pipeline.ts';
import { loadBirds, type Look } from '../../src/birds/bird-model.ts';
import { Bird, SPARROW } from '../../src/birds/flock.ts';
import { Daylight } from '../../src/sky/daylight.ts';

export interface Scene {
  look: Look;
  /** Zustand des Vogels, `way` im Flug */
  bird: Partial<Bird>;
  /** Sekunden, die er in dem Zustand schon ist */
  after?: number;
  position: number[];
  target: number[];
  fov: number;
  distance?: number;
}

const app = await App.create({ gl: true, pixelRatio: 1, renderScale: null, mood: 'dunst', without: new Set() } as never, document.body);
const daylight = new Daylight(app);
await app.add(() => daylight);
await app.add(() => new Effects(app, daylight));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(250, 250, 10, 10).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x8a8478, roughness: 1 }));
ground.receiveShadow = true;
app.scene.add(ground);
const birds = await loadBirds();
const site = { random: Math.random, feeding: () => 0, perch: () => null, sees: () => true, clear: () => true };

async function show(scene: Scene): Promise<void> {
  const body = birds.body(scene.look);
  const bird = Object.assign(new Bird(SPARROW, site), { state: 'feed', act: 'look' }, scene.bird);
  app.scene.add(body.object);
  body.object.visible = true;
  body.object.rotation.y = bird.yaw;
  for (let t = 0; t < (scene.after ?? 0.8); t += 1 / 60) body.update(1 / 60, bird, scene.distance ?? 1);
  app.camera.near = 0.03;
  app.camera.fov = scene.fov;
  app.camera.updateProjectionMatrix();
  app.camera.position.fromArray(scene.position);
  app.camera.lookAt(new THREE.Vector3().fromArray(scene.target));
  app.camera.updateMatrixWorld();
  for (let i = 0; i < 12; i++) {
    app.step(1 / 60);
    await new Promise((r) => requestAnimationFrame(r));
  }
  await new Promise((r) => setTimeout(r, 50));
  Object.assign(window, { clear: () => app.scene.remove(body.object) });
}

Object.assign(window, { show, ready: true });
