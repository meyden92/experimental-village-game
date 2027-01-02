/** Prüfansicht: nur die Katze, Licht und ebener Boden. Gesteuert von tools/cat/bild.ts */
import * as THREE from 'three/webgpu';
import type { Rest } from '../../src/cat/model/animator.ts';
import { RED_CAT, type CatLook } from '../../src/cat/look.ts';
import { soaked } from '../../src/cat/model/fur.ts';
import { createCat } from '../../src/cat/model/index.ts';
import type { CatPose } from '../../src/cat/cat-model.ts';
import type { Controls } from '../../src/cat/input.ts';
import { CatPlayer } from '../../src/cat/player.ts';
import { App } from '../../src/core/app.ts';
import { Effects } from '../../src/effects/pipeline.ts';
import { Daylight } from '../../src/sky/daylight.ts';
import { Swipe } from '../../src/mischief/swipe.ts';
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

/** Was die Katze im Blick aus ihren Augen gerade tut */
export type EyeScene = 'gehen' | 'rennen' | 'springen' | 'klettern' | 'hauen' | 'liegen' | 'stehen' | 'stehen-unten' | 'gehen-unten' | 'rennen-unten' | 'satz' | 'satz-hinten';
let eyes: CatPlayer | null = null;
/** Die gedrückte Sprungtaste beim großen Satz */
let keys: Partial<Controls> = {};
const hand = { blocked: false, read: (): Controls => ({ right: 0, forward: 0, run: false, sneak: false, jump: false, hold: false, meow: false, rest: false, turn: 0, tilt: 0, zoom: 0, ...keys }), dispose() {} };
/** Zeichnet `scene` nach `seconds` Sekunden aus den Augen der Katze. Immer mit 60 Schritten je Sekunde, die letzten acht im Bild. */
async function look(scene: EyeScene, seconds: number): Promise<void> {
  if (!eyes) {
    eyes = new CatPlayer(app, { model: cat, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 10 } }, playable: true, input: hand as never });
    const trunk = new THREE.CylinderGeometry(0.16, 0.2, 3, 24).translate(0, 1.5, 0);
    const bark = new THREE.Mesh(trunk, new THREE.MeshStandardNodeMaterial({ color: 0x6b5b49, roughness: 1 }));
    bark.position.set(20, 0, 0.62);
    bark.castShadow = bark.receiveShadow = true;
    bark.updateMatrixWorld();
    app.scene.add(bark);
    app.colliders.add('stamm', trunk, { matrix: bark.matrixWorld, climbable: true });
    const stone = new THREE.BoxGeometry(6, 2.4, 3).translate(0, 1.2, 1.5);
    const wall = new THREE.Mesh(stone, new THREE.MeshStandardNodeMaterial({ color: 0xa79a86, roughness: 1 }));
    wall.position.set(40, 0, 1.3);
    wall.castShadow = wall.receiveShadow = true;
    wall.updateMatrixWorld();
    app.scene.add(wall);
    app.colliders.add('mauer', stone, { matrix: wall.matrixWorld });
  }
  const player = eyes;
  const spring = scene.startsWith('satz');
  player.firstPerson = scene !== 'satz-hinten';
  const x = scene === 'klettern' ? 20 : spring ? 40 : 0;
  player.place({ x, z: 0, lookAt: { x, z: 10 } });
  const middle = new THREE.Vector3();
  player.rester = scene === 'liegen' ? { pose: 'lie', act: () => false, stop() {} } : null;
  let t = -1;
  keys = {};
  player.pilot = spring ? null : (dt) => {
    if (t < 0) return { x: 0, z: 0, run: false, sneak: false, jump: false };
    t += dt;
    const go = { x: 0, z: scene === 'hauen' || scene === 'liegen' || scene.startsWith('stehen') ? 0 : 1, run: scene.startsWith('rennen'), sneak: false, jump: false };
    return { ...go, jump: (scene === 'springen' && t >= 1 && t < 1 + dt) || (scene === 'klettern' && t >= 0.25 && t < 0.25 + dt) };
  };
  const swipe = new Swipe(new THREE.Vector3(0.02, 0.1, 0.5), 0.03, { x: 0, z: 0 }, false);
  player.prankster = scene === 'hauen' ? { guide: swipe.guide, get paw() { return swipe.paw && { at: swipe.paw, side: swipe.side }; }, gaze: swipe.target, carrying: false, dip: 0, act: () => false, stop() {} } : null;
  player.update(0.5);
  t = 0;
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) {
    if (scene === 'hauen') swipe.update(STEP, player.motion.center(middle).setY(0));
    // Nach einer halben Sekunde drücken, eine Sekunde später loslassen
    if (spring) keys = { jump: i === 30, hold: i >= 30 && i < 90, tilt: player.firstPerson && i < 40 ? -0.012 : 0 };
    player.update(STEP);
    if (scene.endsWith('-unten')) (player as unknown as { eye: { tilt: number } }).eye.tilt = 1.25;
    if (i < frames - 8) continue;
    app.camera.updateMatrixWorld();
    app.step(STEP);
    await new Promise((r) => requestAnimationFrame(r));
  }
}

Object.assign(window, { show, next, look, cat, cam: app.camera, ready: true });
