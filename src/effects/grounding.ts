import * as THREE from 'three/webgpu';
import { If, Loop, float, smoothstep, vec2 } from 'three/tsl';
import { shared, sharedList } from '../core/shared.ts';
import type { Driving } from '../core/app.ts';

/**
 * Dunkle Stellen, wo die Katze den Boden berührt. Die Umgebungsverdeckung des Bildes arbeitet mit einem Umkreis von
 * über einem Meter und übersieht Pfoten. Hier verdecken wenige Kugeln (Pfoten, Brust, Becken) den Himmel, genau gerechnet.
 */
export const GROUNDING = { spheres: 6, strength: 0.85, /** So viele Kugeln am Anfang sind Pfoten. Darüber steht ein Bein, das ringsum weiteren Himmel nimmt. */ paws: 4, leg: 0.85, /** So weit von der Kamera wird gerechnet */ reach: 14 };

/** Mitte und Halbmesser in der Welt, Halbmesser 0 schaltet eine Kugel ab. */
const spheres = Array.from({ length: GROUNDING.spheres }, () => new THREE.Vector4());
const active = shared(0);

export function setGrounding(index: number, center: THREE.Vector3, radius: number): void {
  spheres[index]!.set(center.x, center.y, center.z, radius);
  active.value = 1;
}

export function clearGrounding(): void {
  active.value = 0;
}

/** Dunkel unter fahrenden Autos: Unter stehenden liegt es in den Karten des Bodens, die sich nicht bewegen. */
const UNDER = { cars: 8, strength: 0.88, /** Rand innen und außen vom Umriss (m) */ from: -0.5, to: 0.42, /** So hoch (m) über der Fahrbahn reicht es */ height: 0.3, reach: 90 };
const carAt = Array.from({ length: UNDER.cars }, () => new THREE.Vector4());
const carShape = Array.from({ length: UNDER.cars }, () => new THREE.Vector4());
const carCount = shared(0, 'int');

export function setDriving(cars: readonly Driving[]): void {
  carCount.value = Math.min(cars.length, UNDER.cars);
  cars.slice(0, UNDER.cars).forEach(({ object, half, yaw }, i) => {
    const { x, y, z } = object.position;
    carAt[i]!.set(x, y, z, 0);
    carShape[i]!.set(...half, Math.cos(yaw), Math.sin(yaw));
  });
}

/** Rest des Lichts an diesem Punkt der Welt, 1 heißt frei. Aufruf innerhalb einer `Fn`. */
export function grounded(point: THREE.Node<'vec3'>, distance: THREE.Node<'float'>): THREE.Node<'float'> {
  const light = float(1).toVar();
  const list = sharedList(spheres, 'vec4');
  If(distance.lessThan(GROUNDING.reach).and(active.greaterThan(0)), () => {
    for (let i = 0; i < GROUNDING.spheres; i++) {
      const sphere = list.element(i) as unknown as THREE.Node<'vec4'>;
      const way = sphere.xyz.sub(point).toVar();
      const far = way.length().max(0.001).toVar();
      // Läuft in der Mitte sanft gegen 1. Eine harte Grenze zeichnet dort eine Scheibe.
      const near = sphere.w.div(far.mul(far).add(sphere.w.mul(sphere.w).mul(0.4)).sqrt().max(0.001)).min(1).toVar();
      const above = way.y.div(far).max(0).toVar();
      const covered = above.mul(near.pow(2)).toVar();
      // Nur am Boden: Die Oberfläche der Pfote liegt höher. Nach dem Abstand zu trennen ließ unter der Pfote einen hellen Ring.
      if (i < GROUNDING.paws) covered.assign(covered.oneMinus().mul(near.pow(1.5).mul(GROUNDING.leg).mul(smoothstep(0.45, 0.72, way.y.div(sphere.w.max(0.001)))).oneMinus()).oneMinus());
      light.mulAssign(covered.min(0.95).mul(GROUNDING.strength).oneMinus());
    }
  });
  If(carCount.greaterThan(0).and(distance.lessThan(UNDER.reach)), () => {
    const [spots, shapes] = [sharedList(carAt, 'vec4'), sharedList(carShape, 'vec4')];
    Loop(carCount, ({ i }: { i: THREE.Node<'int'> }) => {
      const way = point.sub((spots.element(i) as unknown as THREE.Node<'vec4'>).xyz).toVar();
      const shape = (shapes.element(i) as unknown as THREE.Node<'vec4'>).toVar();
      const beside = vec2(way.x.mul(shape.z).sub(way.z.mul(shape.w)), way.x.mul(shape.w).add(way.z.mul(shape.z))).abs().sub(shape.xy).toVar();
      const outside = beside.max(0).length().add(beside.x.max(beside.y).min(0));
      const dark = smoothstep(UNDER.to, UNDER.from, outside).pow(1.5).mul(smoothstep(UNDER.height, UNDER.height * 0.3, way.y.abs()));
      light.mulAssign(dark.mul(UNDER.strength).oneMinus());
    });
  });
  return light;
}
