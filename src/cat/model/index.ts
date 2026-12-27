import * as THREE from 'three/webgpu';
import type { App } from '../../core/app.ts';
import { WALKABLE_NY } from '../collision.ts';
import { clearGrounding, setGrounding } from '../../effects/grounding.ts';
import { MOODS } from '../../sky/moods.ts';
import { sunDirection } from '../../sky/sun.ts';
import type { CatModel } from '../cat-model.ts';
import { Animator, type Rest } from './animator.ts';
import { loadCat } from './asset.ts';
import { shellCount, soaked } from './fur.ts';
import { hairRange } from './hairs.ts';

/** So weit über und unter einer Pfote wird nach Boden gesucht. */
const FEEL = { up: 0.22, down: 0.24 };

/** Sekunden, bis das Fell durchnässt ist, und bis nach dem Schütteln zwei Drittel der Nässe weg sind */
const WET = { soak: 0.5, dry: 22 };

/** Hals und Kopf etwas kräftiger als im gebauten Modell. Der Kopf erbt den Faktor des Halses. */
const PROPORTIONS = { neck2: 1.05, head: 1.03 };

/** Kugeln, die den Boden unter der Katze abdunkeln: Knochen, Halbmesser und Höhe der Mitte über dem Knochen. Die Knochen des Rumpfs liegen am Rücken, der Bauch darunter. */
const SHADE: [bone: string, radius: number, up: number][] = [['toesL', 0.026, 0.004], ['toesR', 0.026, 0.004], ['fingersL', 0.024, 0.007], ['fingersR', 0.024, 0.007], ['hips', 0.075, -0.04], ['chest', 0.075, -0.04]];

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
  for (const [bone, scale] of Object.entries(PROPORTIONS)) asset.bones.get(bone)?.scale.setScalar(scale);
  const shade = SHADE.map(([bone, radius, up]) => ({ bone: asset.bones.get(bone)!, radius, up }));
  const at = new THREE.Vector3();
  const animator = new Animator(asset.rig, { groundAt: (x, z, y) => groundUnder(app, x, z, y) });

  return {
    object,
    animator,
    hold(rest) {
      animator.hold = rest;
    },
    mouth: (target) => target.copy(animator.mouth).premultiply(tilt.matrix).premultiply(object.matrixWorld),
    update(dt, pose) {
      animator.update(dt, pose, object);
      asset.shapes.update();
      soaked.value = pose.swim ? Math.min(1, soaked.value + dt / WET.soak) : soaked.value * Math.exp(-dt / WET.dry);
      tilt.matrix.copy(animator.tilt);
      tilt.matrixWorldNeedsUpdate = true;
      const shells = shellCount(pose.viewDistance);
      asset.fur.count = shells;
      const hairs = hairRange(pose.viewDistance);
      asset.hairs.visible = hairs > 0;
      asset.hairs.geometry.setDrawRange(0, hairs);
      asset.furMaterial.shells.value = shells;
      asset.furMaterial.sway.value.copy(animator.sway);
      object.updateMatrixWorld(true);
      shade.forEach(({ bone, radius, up }, i) => {
        at.setFromMatrixPosition(bone.matrixWorld);
        at.y += up;
        setGrounding(i, at, radius);
      });
    },
    dispose() {
      if (app.mover === object) app.mover = null;
      clearGrounding();
      soaked.value = 0;
      asset.dispose();
    },
  };
}
