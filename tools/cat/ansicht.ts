/** Prüfansicht: nur die Katze, Licht und ebener Boden. Gesteuert von tools/cat/bild.ts */
import * as THREE from 'three/webgpu';
import type { Rest } from '../../src/cat/model/animator.ts';
import { RED_CAT, type CatLook } from '../../src/cat/look.ts';
import { soaked } from '../../src/cat/model/fur.ts';
import { createCat } from '../../src/cat/model/index.ts';
import type { CatPose } from '../../src/cat/cat-model.ts';
import { CatPlayer } from '../../src/cat/player.ts';
import { App } from '../../src/core/app.ts';
import { Effects } from '../../src/effects/pipeline.ts';
import { Daylight } from '../../src/sky/daylight.ts';
import { demo } from './spiel.ts';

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
  /** eben aus dem Wasser gekommen */
  wet?: boolean;
  frames?: number;
  /** Abweichungen von der roten Katze */
  look?: Partial<CatLook>;
}

const STEP = 1 / 60;
const app = await App.create({ gl: new URLSearchParams(location.search).has('gl'), pixelRatio: 1, renderScale: null, mood: 'dunst', without: new Set() } as never, document.body);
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
  await cat.dress({ ...RED_CAT, ...shot.look });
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
  soaked.value = shot.wet ? 1 : 0;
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

let player: CatPlayer | null = null;
const focus = new THREE.Vector3();
/** Das nächste Bild der Vorführung, 30 je Sekunde. Die Kamera steht neben der Katze oder schräg dahinter. */
async function next(shot: Shot): Promise<void> {
  if (!player) {
    player = new CatPlayer(app, { model: cat, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 10 } }, playable: false });
    player.pilot = demo((rest) => cat.hold(rest));
    focus.copy(cat.object.position);
    app.camera.fov = shot.fov;
    app.camera.updateProjectionMatrix();
  }
  for (let i = 0; i < 2; i++) player.update(STEP);
  // In der Höhe folgt sie nur träge, damit man den Sprung sieht.
  const { x, y, z } = cat.object.position;
  focus.set(x, focus.y + (y - focus.y) * 0.12, z);
  app.camera.position.fromArray(shot.position).add(focus);
  app.camera.lookAt(new THREE.Vector3().fromArray(shot.target).add(focus));
  app.camera.updateMatrixWorld();
  app.step(STEP * 2);
  await new Promise((r) => requestAnimationFrame(r));
}

Object.assign(window, { show, next, cat, ready: true });
