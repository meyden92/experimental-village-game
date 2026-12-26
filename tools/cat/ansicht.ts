/** Prüfansicht: nur die Katze, Licht und ebener Boden. Gesteuert von tools/cat/bild.ts */
import * as THREE from 'three/webgpu';
import type { Rest } from '../../src/cat/model/animator.ts';
import { createCat } from '../../src/cat/model/index.ts';
import type { CatPose } from '../../src/cat/placeholder.ts';
import { App } from '../../src/core/app.ts';
import { Effects } from '../../src/effects/pipeline.ts';
import { Daylight } from '../../src/sky/daylight.ts';

export interface Shot {
  /** Kamera und Blickpunkt, von der Katze aus */
  position: number[];
  target: number[];
  fov: number;
  yaw?: number;
  /** So lange bewegt sich die Katze vor dem Bild. */
  seconds?: number;
  rest?: Rest;
  pose?: Partial<CatPose>;
  frames?: number;
}

const STEP = 1 / 60;
const app = await App.create({ gl: true, pixelRatio: 1, renderScale: 1, mood: 'abend' } as never, document.body);
const daylight = new Daylight(app);
await app.add(() => daylight);
await app.add(() => new Effects(app, daylight));
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(250, 250, 10, 10).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x8d897c, roughness: 1 }),
);
ground.receiveShadow = true;
app.scene.add(ground);
const cat = await createCat(app);
app.scene.add(cat.object);

async function show(shot: Shot): Promise<void> {
  const { object } = cat;
  const pose: CatPose = {
    mode: 'ground', speed: 0, verticalSpeed: 0, yawRate: 0, low: false, pitch: 0, roll: 0, meow: false,
    viewDistance: Math.hypot(...shot.position.map((p, i) => p - shot.target[i]!)), ...shot.pose,
  };
  object.position.set(0, 0, 0);
  object.rotation.y = shot.yaw ?? 0;
  cat.hold(shot.rest ?? 'stand');
  const walk = () => {
    object.rotation.y += pose.yawRate * STEP;
    if (pose.mode === 'climb') object.position.y += pose.speed * STEP;
    else object.position.add(new THREE.Vector3(Math.sin(object.rotation.y), 0, Math.cos(object.rotation.y)).multiplyScalar(pose.speed * STEP));
    if (pose.mode === 'air' || pose.mode === 'leap') object.position.y = 0.4;
    cat.update(STEP, pose);
  };
  for (let t = 0; t < (shot.seconds ?? 1); t += STEP) walk();
  app.camera.fov = shot.fov;
  app.camera.updateProjectionMatrix();
  // Die Kamera fährt mit, damit das zeitliche Hochskalieren wie im Spiel arbeitet.
  for (let i = 0; i < (shot.frames ?? 8); i++) {
    walk();
    app.camera.position.fromArray(shot.position).add(object.position);
    app.camera.lookAt(new THREE.Vector3().fromArray(shot.target).add(object.position));
    app.camera.updateMatrixWorld();
    app.step(STEP);
    await new Promise((r) => requestAnimationFrame(r));
  }
}

Object.assign(window, { show, cat, ready: true });
