import * as THREE from 'three/webgpu';
import { If, float, uniform, uniformArray } from 'three/tsl';

/**
 * Dunkle Stellen, wo die Katze den Boden berührt. Die Umgebungsverdeckung des Bildes arbeitet mit einem Umkreis von
 * über einem Meter und übersieht Pfoten. Hier verdecken wenige Kugeln (Pfoten, Brust, Becken) den Himmel, genau gerechnet.
 */
export const GROUNDING = { spheres: 6, strength: 0.85, /** So weit von der Kamera wird gerechnet */ reach: 14 };

/** Mitte und Halbmesser in der Welt, Halbmesser 0 schaltet eine Kugel ab. */
const spheres = Array.from({ length: GROUNDING.spheres }, () => new THREE.Vector4());
const active = uniform(0);

export function setGrounding(index: number, center: THREE.Vector3, radius: number): void {
  spheres[index]!.set(center.x, center.y, center.z, radius);
  active.value = 1;
}

export function clearGrounding(): void {
  active.value = 0;
}

/** Rest des Lichts an diesem Punkt der Welt, 1 heißt frei. Aufruf innerhalb einer `Fn`. */
export function grounded(point: THREE.Node<'vec3'>, distance: THREE.Node<'float'>): THREE.Node<'float'> {
  const light = float(1).toVar();
  const list = uniformArray(spheres, 'vec4');
  If(distance.lessThan(GROUNDING.reach).and(active.greaterThan(0)), () => {
    for (let i = 0; i < GROUNDING.spheres; i++) {
      const sphere = list.element(i) as unknown as THREE.Node<'vec4'>;
      const way = sphere.xyz.sub(point).toVar();
      const far = way.length().max(0.001).toVar();
      const covered = way.y.div(far).max(0).mul(sphere.w.div(far).pow(2).min(1));
      light.mulAssign(covered.mul(GROUNDING.strength).oneMinus());
    }
  });
  return light;
}
