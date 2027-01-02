import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Colliders } from '../src/cat/collision.ts';
import { Animator } from '../src/cat/model/animator.ts';
import { groundUnder } from '../src/cat/model/under.ts';
import { Rig } from '../src/cat/model/rig.ts';
import type { CatModel } from '../src/cat/cat-model.ts';
import { CatPlayer } from '../src/cat/player.ts';
import { flatGround } from '../src/world/terrain.ts';
import { skeleton } from '../tools/cat/haltung.ts';
import { play } from '../tools/cat/spielen.ts';

/** Welliges Gelände mit bis zu 15 Grad Neigung, dazu eine Mauer und ein Dach */
const hills = { ...flatGround, heightAt: (x: number, z: number) => 0.6 * Math.sin(x * 0.4) + 0.4 * Math.cos(z * 0.35) };

/** Springt immer wieder, abwechselnd im Stand, im Gehen und im Rennen, und meldet die erste ungültige oder zerrissene Stelle. */
function jumpAround(frame: (n: number) => number): string {
  const colliders = new Colliders();
  colliders.add('mauer', new THREE.BoxGeometry(6, 0.6, 0.3).translate(0, 1, 6), { tags: [] } as never);
  const app = { ground: hills, colliders, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() };
  const { root, bones } = skeleton();
  const object = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.matrixAutoUpdate = false;
  object.add(tilt.add(root));
  const animator = new Animator(new Rig(root, bones), { groundAt: (x, z, y) => groundUnder(app, x, z, y), random: () => 0.5 });
  const model: CatModel = {
    object,
    update(dt, pose) {
      animator.update(dt, pose, object);
      tilt.matrix.copy(animator.tilt);
    },
    dispose() {},
  };
  const player = new CatPlayer(app as never, { model, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 10 } }, playable: false });
  let time = 0;
  let next = 0.5;
  let jumps = 0;
  player.pilot = (dt) => {
    time += dt;
    const jump = time >= next;
    if (jump) next += 1.3;
    if (jump) jumps++;
    const kind = jumps % 3;
    const way = Math.floor(jumps / 6) % 2 ? -1 : 1;
    return { x: kind === 2 ? 0.4 : 0, z: kind === 0 ? 0 : way, run: kind === 2, sneak: false, jump };
  };
  for (let n = 0; time < 40; n++) {
    player.update(frame(n));
    object.updateMatrixWorld(true);
    const where = `nach ${time.toFixed(2)} s, Sprung ${jumps}`;
    if (!object.position.toArray().every(Number.isFinite)) return `Lage ungültig ${where}`;
    if (!animator.sway.toArray().every(Number.isFinite)) return `Fell ungültig ${where}`;
    for (const [name, bone] of bones) {
      if (!bone.matrixWorld.elements.every(Number.isFinite)) return `${name} ungültig ${where}`;
      if (bone.getWorldPosition(new THREE.Vector3()).distanceTo(object.position) > 0.8) return `${name} reißt ab ${where}`;
    }
  }
  return '';
}

describe('Viele Sprünge hintereinander', () => {
  it.each([10, 14, 17, 20, 30, 60, 120])('halten bei %s Bildern je Sekunde', (rate) => {
    expect(jumpAround(() => 1 / rate)).toBe('');
  });
  it('halten bei schwankender Bildrate', () => {
    expect(jumpAround((n) => [0.016, 0.1, 0.033, 0.07, 0.008][n % 5]!)).toBe('');
  });
});

describe('Ein Sprung aus dem Lauf', () => {
  let time = 0;
  const steps: { arch: number; air: boolean; down: boolean }[] = [];
  play(3, (_t, _object, animator, bones) => {
    const turn = (name: string) => bones.get(name)!.getWorldQuaternion(new THREE.Quaternion());
    const { x, w } = turn('hips').invert().multiply(turn('chest'));
    const { mode, legs } = animator as unknown as { mode: string; legs: { foot: { planted: boolean } }[] };
    steps.push({ arch: THREE.MathUtils.radToDeg(2 * Math.atan2(x, w)), air: mode === 'air', down: legs.some(({ foot }) => foot.planted) });
  }, { pilot: (dt) => ({ x: 0, z: 1, run: false, sneak: false, jump: (time += dt) > 1 && time - dt <= 1 }) });
  const landed = steps.findLastIndex(({ air }) => air) + 1;

  it('biegt den Rücken ohne Ruck', () => {
    expect(landed).toBeGreaterThan(60);
    expect(Math.max(...steps.slice(1).map(({ arch }, i) => Math.abs(arch - steps[i]!.arch)))).toBeLessThan(6);
  });
  it('drückt sich nach der Landung ab, statt über den Boden zu gleiten', () => {
    let longest = 0;
    let gap = 0;
    for (const { down } of steps.slice(landed, landed + 30)) longest = Math.max(longest, (gap = down ? 0 : gap + 1));
    expect(longest).toBeLessThanOrEqual(5);
  });
});
