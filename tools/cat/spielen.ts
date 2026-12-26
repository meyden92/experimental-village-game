import * as THREE from 'three/webgpu';
import { Colliders } from '../../src/cat/collision.ts';
import type { CatModel } from '../../src/cat/cat-model.ts';
import { Animator } from '../../src/cat/model/animator.ts';
import { Rig } from '../../src/cat/model/rig.ts';
import { CatPlayer } from '../../src/cat/player.ts';
import { flatGround, type Ground } from '../../src/world/terrain.ts';
import { skeleton, type Trial } from './haltung.ts';
import { demo } from './spiel.ts';

/** Steuert die Katze wie ein Spieler, ohne `ground` auf ebenem Boden. */
export function play(seconds: number, each: NonNullable<Trial['each']>, { pilot, rate = 60, ground = flatGround }: { pilot?: CatPlayer['pilot']; rate?: number; ground?: Ground } = {}): void {
  const app = { ground, colliders: new Colliders(), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() };
  const { root, bones } = skeleton();
  const object = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.matrixAutoUpdate = false;
  object.add(tilt.add(root));
  const animator = new Animator(new Rig(root, bones), { groundAt: (x, z) => ground.heightAt(x, z), random: () => 0.5 });
  const model: CatModel = {
    object,
    update(dt, pose) {
      animator.update(dt, pose, object);
      tilt.matrix.copy(animator.tilt);
    },
    dispose() {},
  };
  const player = new CatPlayer(app as never, { model, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 10 } }, playable: false });
  player.pilot = pilot ?? demo((rest) => (animator.hold = rest));
  for (let t = 0; t < seconds; t += 1 / rate) {
    player.update(1 / rate);
    object.updateMatrixWorld(true);
    each(t, object, animator, bones);
  }
}
