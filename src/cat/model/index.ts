import * as THREE from 'three/webgpu';
import type { App } from '../../core/app.ts';
import { WALKABLE_NY } from '../collision.ts';
import { MOODS } from '../../sky/moods.ts';
import { sunDirection } from '../../sky/sun.ts';
import type { CatModel } from '../cat-model.ts';
import { Animator, type Rest } from './animator.ts';
import { loadCat } from './asset.ts';
import { shellCount } from './fur.ts';
import { hairRange } from './hairs.ts';
import { Rig } from './rig.ts';

/** So weit über und unter einer Pfote wird nach Boden gesucht. */
const FEEL = { up: 0.22, down: 0.24 };

/** Hals und Kopf etwas kräftiger als im gebauten Modell. Der Kopf erbt den Faktor des Halses. */
const PROPORTIONS = { neck2: 1.05, head: 1.03 };

export interface Cat extends CatModel {
  readonly animator: Animator;
  /** Legt das Verhalten im Stand fest, null überlässt es der Katze. */
  hold(rest: Rest | null): void;
}

/** Bodenhöhe unter einer Pfote: Gelände, Stufen und Dächer */
export function groundUnder({ ground, colliders }: Pick<App, 'ground' | 'colliders'>, x: number, z: number, y: number): number {
  const solid = colliders.surfacesBelow(x, z, y + FEEL.up, y - FEEL.down).find((s) => s.normal.y >= WALKABLE_NY);
  const terrain = ground.heightAt(x, z);
  const best = Math.max(solid?.y ?? -Infinity, terrain);
  // Über einer Kante bleibt die Pfote auf Höhe des Körpers.
  return best < y - FEEL.down ? y : best;
}

/** Die Katze: Modell, Fell und Bewegungen */
export async function createCat(app: App): Promise<Cat> {
  const { sun } = MOODS[app.params.mood];
  const asset = await loadCat(sunDirection(sun.elevation, sun.azimuth), Math.min(8, app.renderer.getMaxAnisotropy()));
  const object = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.matrixAutoUpdate = false;
  object.add(tilt);
  tilt.add(asset.root);
  app.mover = object;
  const rig = new Rig(asset.root, asset.bones);
  for (const [bone, scale] of Object.entries(PROPORTIONS)) asset.bones.get(bone)?.scale.setScalar(scale);
  const animator = new Animator(rig, { groundAt: (x, z, y) => groundUnder(app, x, z, y) });

  return {
    object,
    animator,
    hold(rest) {
      animator.hold = rest;
    },
    update(dt, pose) {
      animator.update(dt, pose, object);
      tilt.matrix.copy(animator.tilt);
      tilt.matrixWorldNeedsUpdate = true;
      const shells = shellCount(pose.viewDistance);
      asset.fur.count = shells;
      asset.hairs.geometry.setDrawRange(0, hairRange(pose.viewDistance));
      asset.furMaterial.shells.value = shells;
      asset.furMaterial.sway.value.copy(animator.sway);
    },
    dispose() {
      if (app.mover === object) app.mover = null;
      asset.dispose();
    },
  };
}
