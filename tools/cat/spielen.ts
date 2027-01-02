import * as THREE from 'three/webgpu';
import { Colliders } from '../../src/cat/collision.ts';
import type { CatModel } from '../../src/cat/cat-model.ts';
import { Animator } from '../../src/cat/model/animator.ts';
import { groundUnder } from '../../src/cat/model/under.ts';
import { Rig } from '../../src/cat/model/rig.ts';
import { CatPlayer, type PlayerOptions } from '../../src/cat/player.ts';
import { flatGround, type Ground } from '../../src/world/terrain.ts';
import { skeleton, type Trial } from './haltung.ts';
import { demo } from './spiel.ts';

/** Steuert die Katze wie ein Spieler, ohne `ground` auf ebenem Boden. */
export function play(seconds: number, each: NonNullable<Trial['each']>, { pilot, rate = 60, ground = flatGround, colliders = new Colliders(), input, step }: {
  pilot?: CatPlayer['pilot']; rate?: number; ground?: Ground; colliders?: Colliders;
  /** Statt `pilot`: Tasten wie vom Spieler */
  input?: PlayerOptions['input']; step?: (t: number, player: CatPlayer, camera: THREE.PerspectiveCamera) => void;
} = {}): void {
  const app = { ground, colliders, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() };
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
  const player = new CatPlayer(app as never, { model, spawn: { x: 0, z: 0, lookAt: { x: 0, z: 10 } }, playable: false, input });
  player.pilot = input ? null : pilot ?? demo((rest) => (animator.hold = rest));
  for (let t = 0; t < seconds; t += 1 / rate) {
    step?.(t, player, app.camera);
    player.update(1 / rate);
    object.updateMatrixWorld(true);
    each(t, object, animator, bones);
  }
}
