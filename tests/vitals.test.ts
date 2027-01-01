import { expect, test } from 'vitest';
import { Group, PerspectiveCamera, Scene } from 'three/webgpu';
import { Colliders } from '../src/cat/collision.ts';
import type { Input } from '../src/cat/input.ts';
import { SPEED } from '../src/cat/motion.ts';
import { CatPlayer } from '../src/cat/player.ts';
import { parseStand, Vitals, VITALS, VitalsSystem, type VitalsEvent } from '../src/cat/vitals.ts';
import { Hunt, HUNT, type CatState } from '../src/hunt/hunt.ts';
import { flatGround } from '../src/world/terrain.ts';

const DT = 1 / 60;
const run = (vitals: Vitals, seconds: number, running: boolean) => {
  for (let t = 0; t < seconds; t += DT) vitals.step(DT, running);
};

test('Rennen leert die Ausdauer, Gehen bringt sie zurück', () => {
  const vitals = new Vitals();
  const events: VitalsEvent[] = [];
  vitals.tell = (event) => events.push(event);
  run(vitals, VITALS.sprint + 0.1, true);
  expect([vitals.stamina, vitals.canRun, events]).toEqual([0, false, ['tired']]);
  run(vitals, VITALS.breath + 1, false);
  expect(vitals.canRun).toBe(false);
  run(vitals, 3, false);
  expect(vitals.canRun).toBe(true);
  run(vitals, VITALS.recover, false);
  expect(vitals.stamina).toBe(1);
});

test('mit leerem Bauch kommt nichts zurück, bis sie frisst', () => {
  const vitals = new Vitals({ stamina: 0, food: 0 });
  run(vitals, 60, false);
  expect([vitals.stamina, vitals.canRun]).toEqual([0, false]);
  vitals.eat('maus');
  run(vitals, VITALS.recover + 1, false);
  expect(vitals.stamina).toBe(1);
});

test('der Hunger meldet sich einmal, und wer nichts frisst, hungert am Ende', () => {
  const vitals = new Vitals();
  const events: VitalsEvent[] = [];
  vitals.tell = (event) => events.push(event);
  run(vitals, VITALS.digest, false);
  expect([vitals.food, events]).toEqual([0, ['hungry', 'starving']]);
});

test('ein verdorbener Stand beginnt von vorn', () => {
  for (const text of [null, '{', '{"stamina":"x","food":1}']) expect(parseStand(text)).toEqual({ stamina: 1, food: VITALS.start });
  expect(parseStand('{"stamina":0.4,"food":7}')).toEqual({ stamina: 0.4, food: 1 });
});

test('eine hungrige Katze frisst ihre Maus, an der Haustür legt sie sie ab', () => {
  const cat: CatState = { x: 0, y: 0, z: 0, yaw: 0, mode: 'ground', speed: 0, low: false, swimming: false, leaping: false, bang: 0 };
  const hunt = new Hunt({ random: () => 0.5, soft: () => false, open: () => true }, { x: 0, z: -30 });
  const events: string[] = [];
  hunt.tell = (event) => events.push(event);
  hunt.carrying = true;
  hunt.act(cat, true);
  hunt.update(0.5, cat);
  // Losgelaufen: Die Maus bleibt im Maul.
  hunt.update(DT, { ...cat, speed: 2 });
  expect([hunt.meal, hunt.carrying]).toEqual([null, true]);
  hunt.act(cat, true);
  for (let t = 0; t < HUNT.meal + 0.1; t += DT) hunt.update(DT, cat);
  expect([hunt.carrying, hunt.laid.length, events.at(-1)]).toEqual([false, 0, 'eaten']);
  hunt.carrying = true;
  hunt.act({ ...cat, z: -30 }, true);
  expect([hunt.meal, hunt.score.brought]).toEqual([null, 1]);
});

test('im Spiel fällt die Katze ohne Ausdauer vom Rennen ins Gehen', () => {
  const app = { scene: new Scene(), camera: new PerspectiveCamera(), ground: flatGround, colliders: new Colliders() };
  const model = { object: new Group(), update() {}, dispose() {} };
  const input = { read: () => ({ right: 0, forward: 1, run: true, sneak: false, jump: false, meow: false, rest: false, turn: 0, tilt: 0, zoom: 0 }) } as unknown as Input;
  const player = new CatPlayer(app as never, { model: model as never, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 1 } }, playable: false, input });
  const system = new VitalsSystem(player, { stamina: 1, food: 0 });
  system.paused = () => false;
  const go = (seconds: number) => {
    for (let t = 0; t < seconds; t += DT) {
      player.update(DT);
      system.update(DT);
    }
    return player.motion.speed;
  };
  expect(go(3)).toBeCloseTo(SPEED.run, 1);
  expect(go(VITALS.sprint)).toBeCloseTo(SPEED.walk, 1);
  expect(system.vitals.stamina).toBe(0);
});
