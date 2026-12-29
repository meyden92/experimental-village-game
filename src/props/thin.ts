import * as THREE from 'three/webgpu';
import { mix, vec3 } from 'three/tsl';
import { shared } from '../core/shared.ts';

/**
 * Dünne Stäbe und Leitungen vor dem Himmel. Der Shader hält sie so breit, dass das zeitliche
 * Glätten sie auch in der Ferne noch trifft, sonst zerfielen sie in Punkte und Striche.
 */

/** Mindestbreite eines Stabs in Bildpunkten der Ausgabe */
const MIN_PIXELS = 1.15;
/** So weit hellt ein Stab auf, der breiter gezeichnet wird, als er ist: Himmel, der daneben durchschiene */
const THIN = { color: [0.42, 0.46, 0.5], amount: 0.55 } as const;

export class ThinBars {
  /** Lage der Kamera in demselben Raum wie die Ecken */
  private readonly eye = shared(new THREE.Vector3());
  /** Breite eines Bildpunkts in 1 m Entfernung */
  private readonly pixel = shared(0.001);
  private readonly size = new THREE.Vector2();

  /** Vor jedem Bild aufrufen. `origin` ist der Nullpunkt der Ecken in der Welt. */
  update(camera: THREE.PerspectiveCamera, renderer: THREE.WebGPURenderer, origin?: THREE.Vector3): void {
    this.eye.value.copy(camera.position);
    if (origin) this.eye.value.sub(origin);
    renderer.getDrawingBufferSize(this.size);
    this.pixel.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / this.size.y;
  }

  /** Halbe Breite, die ein Stab an dieser Stelle mindestens braucht */
  private least(at: THREE.Node<'vec3'>): THREE.Node<'float'> {
    return at.sub(this.eye).length().mul(this.pixel).mul(MIN_PIXELS / 2);
  }

  /** Halbe Breite, in der ein Stab mit halber Dicke `radius` gezeichnet wird */
  radius(at: THREE.Node<'vec3'>, radius: THREE.Node<'float'>): THREE.Node<'float'> {
    return radius.max(this.least(at));
  }

  /** Je dünner der Stab gegen seine gezeichnete Breite ist, desto mehr Himmel mischt sich hinein. */
  color(at: THREE.Node<'vec3'>, radius: THREE.Node<'float'>, color: THREE.Node<'vec3'>, amount: number = THIN.amount): THREE.Node<'vec3'> {
    const cover = radius.div(this.least(at)).min(1);
    return mix(color, vec3(...THIN.color), cover.oneMinus().mul(amount));
  }
}
