import * as THREE from 'three/webgpu';
import { OWN_ARMS, type App } from '../../core/app.ts';
import { WALKABLE_NY } from '../collision.ts';
import { clearGrounding, setGrounding } from '../../effects/grounding.ts';
import { sunlight } from '../../sky/sunlight.ts';
import type { CatModel, CatPose } from '../cat-model.ts';
import { RED_CAT, type CatLook } from '../look.ts';
import { Animator, type Rest } from './animator.ts';
import { Arms } from './arms.ts';
import { loadCat } from './asset.ts';
import { scaledPose } from './scale.ts';
import { shellCount, soaked } from './fur.ts';
import { WATERLINE } from './paddle.ts';
import { hairRange } from './hairs.ts';

/** So weit über und unter einer Pfote wird nach Boden gesucht. */
const FEEL = { up: 0.22, down: 0.24 };

/** Sekunden, bis das Fell durchnässt ist, und bis nach dem Schütteln zwei Drittel der Nässe weg sind */
const WET = { soak: 0.5, dry: 22 };

/** Hals und Kopf etwas kräftiger als im gebauten Modell. Der Kopf erbt den Faktor des Halses. */
const PROPORTIONS = { neck2: 1.05, head: 1.03 };

const ONE = new THREE.Vector3(1, 1, 1);

/** Kugeln, die den Boden unter der Katze abdunkeln: Knochen, Halbmesser und Höhe der Mitte über dem Knochen. Die Knochen des Rumpfs liegen am Rücken, der Bauch darunter. */
const SHADE: [bone: string, radius: number, up: number][] = [['toesL', 0.031, 0.006], ['toesR', 0.031, 0.006], ['fingersL', 0.029, 0.01], ['fingersR', 0.029, 0.01], ['hips', 0.075, -0.04], ['chest', 0.075, -0.04]];

/** Die Pfoten vor dem Auge sind größer, siehe arms.ts */
const ARM_SHADE = 1.25;

/** So weit hängen die Spitzen von langem Fell durch, in Haarlängen je zusätzlicher Felllänge */
const DROOP = 0.28;

export interface Cat extends CatModel {
  readonly animator: Animator;
  /** Größe gegenüber der gebauten Katze */
  readonly size: number;
  /** Aussehen aus dem Katzen-Editor. Fertig, sobald es zu sehen ist. */
  dress(look: CatLook): Promise<void>;
  /** Gibt frei, was nur der Editor braucht. */
  settle(): void;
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
  const asset = await loadCat(sunlight.direction.value, Math.min(8, app.renderer.getMaxAnisotropy()));
  const object = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.matrixAutoUpdate = false;
  object.add(tilt);
  tilt.add(asset.root);
  app.mover = object;
  for (const [bone, scale] of Object.entries(PROPORTIONS)) asset.bones.get(bone)?.scale.setScalar(scale);
  const shade = SHADE.map(([bone, radius, up]) => ({ bone: asset.bones.get(bone)!, radius, up }));
  const at = new THREE.Vector3();
  let size = 1;
  let look: CatLook = RED_CAT;
  /** Lage der Katze in der Welt des Animators */
  const model = new THREE.Object3D();
  const animator = new Animator(asset.rig, { groundAt: (x, z, y) => groundUnder(app, x * size, z * size, y * size) / size });
  const armsObject = new THREE.Group();
  armsObject.name = 'vorderbeine';
  armsObject.add(asset.arms.root);
  armsObject.visible = false;
  // Kein Kind der Katze: Sie hängt am Auge, nicht am Körper.
  app.scene.add(armsObject);
  app.camera.layers.enable(OWN_ARMS);
  const arms = new Arms(asset.arms.rig, (x, z, y) => groundUnder(app, x, z, y));
  let pose: CatPose | null = null;
  let afloat = 0;
  const [spot, turn, scale] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];

  return {
    object,
    animator,
    get size() {
      return size;
    },
    async dress(wanted) {
      look = wanted;
      if (size !== wanted.size / 100) {
        size = wanted.size / 100;
        object.scale.setScalar(size);
        // Sonst zögen die Pfoten von ihren alten Stellen herüber.
        animator.replant();
      }
      await asset.dress(wanted);
    },
    settle: () => asset.settle(),
    hold(rest) {
      animator.hold = rest;
    },
    mouth(target) {
      target.copy(animator.mouth).premultiply(tilt.matrix).premultiply(object.matrixWorld).decompose(spot, turn, scale);
      return target.compose(spot, turn, ONE);
    },
    lookOut(dt, eye, inside) {
      asset.hide(inside !== null);
      armsObject.visible = inside !== null;
      if (!inside || !pose) return;
      const before = armsObject.position.distanceTo(eye) > 1 ? 1 : dt;
      arms.update(before, pose, animator.feet, { ...inside, eye, size }, armsObject);
      asset.arms.fur.count = asset.fur.count;
      armsObject.updateMatrixWorld(true);
      // Der Boden wird unter den Pfoten dunkel, die zu sehen sind.
      arms.arms.forEach(({ world }, i) => setGrounding(2 + i, at.copy(world).setY(world.y + 0.01 * size), SHADE[2]![1] * size * ARM_SHADE));
    },
    update(dt, now) {
      pose = now;
      // Kleine Katzen liegen im Wasser höher über dem Grund, große tiefer.
      afloat = THREE.MathUtils.damp(afloat, now.swim ? 1 : 0, 9, dt);
      object.position.y += WATERLINE * (1 - size) * afloat;
      model.position.copy(object.position).divideScalar(size);
      model.rotation.copy(object.rotation);
      animator.update(dt, size === 1 ? now : scaledPose(now, size), model);
      asset.shapes.update();
      soaked.value = now.swim ? Math.min(1, soaked.value + dt / WET.soak) : soaked.value * Math.exp(-dt / WET.dry);
      tilt.matrix.copy(animator.tilt);
      tilt.matrixWorldNeedsUpdate = true;
      const shells = shellCount(now.viewDistance, look.fur / 100);
      asset.fur.count = shells;
      const hairs = hairRange(now.viewDistance);
      asset.hairs.visible = hairs > 0;
      asset.hairs.geometry.setDrawRange(0, hairs);
      asset.furMaterial.shells.value = shells;
      asset.furMaterial.sway.value.copy(animator.sway);
      asset.furMaterial.sway.value.y -= DROOP * Math.max(0, look.fur / 100 - 1);
      object.updateMatrixWorld(true);
      shade.forEach(({ bone, radius, up }, i) => {
        at.setFromMatrixPosition(bone.matrixWorld);
        at.y += up * size;
        setGrounding(i, at, radius * size);
      });
    },
    dispose() {
      if (app.mover === object) app.mover = null;
      clearGrounding();
      app.scene.remove(armsObject);
      soaked.value = 0;
      asset.dispose();
    },
  };
}
