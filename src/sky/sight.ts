import * as THREE from 'three/webgpu';
import { smoothstep } from 'three/tsl';
import { shared } from '../core/shared.ts';

type F = THREE.Node<'float'>;

/** Ferne Grenze der Kamera (m), wenn der Spieler die Sicht nicht begrenzt */
export const WHOLE = 8000;
/** Zwischen diesen Anteilen der Sichtweite schließt sich der Dunst. Der Rest verdeckt, was an der Grenze dazukommt. */
const CLOSING = [0.35, 0.94] as const;
/** Bis zu diesen Höhen (m) an der Grenze steht der Dunst auch vor dem Himmel, sonst zeichneten sich dort Umrisse ab. */
const BANK = [15, 70] as const;
/** So weit draußen, im Verhältnis zur Grenze, liegt ein begrenzter Himmel. */
const SKY = 0.97;
/** So viel vom Weg zur gewünschten Sichtweite legt sie je Sekunde zurück, als Exponent. */
const PACE = 3;

const far = shared(WHOLE);
/** 0 bei ganzer Sicht, 1 mit Dunst an der Grenze */
const closed = shared(0);

/** Werte der Sichtweite für die Shader */
export const sight = {
  far,
  closed,
  /** Dunst vor Dingen in dieser Entfernung (m), 0 bis 1 */
  haze: (distance: F): F => smoothstep(...CLOSING, distance.div(far)).mul(closed),
  /** Dunst vor dem Himmel in einer Richtung mit dieser Höhe, 0 bis 1 */
  bank: (up: F): F => smoothstep(BANK[0], BANK[1], up.mul(far)).oneMinus().mul(closed),
  /** Ab hier (m) ist Himmel. Ohne Grenze reichte dafür immer ein grober Wert. */
  sky: far.mul(closed.greaterThan(0).select(0.995, 0.9)) as unknown as F,
};

/** Verkleinert Himmelskörper im Abstand `reach` um die Kamera so, dass sie vor der Grenze liegen. */
export const shrink = (reach: number): number => Math.min(1, (far.value * SKY) / reach);
export const shrunk = (reach: number): F => far.mul(SKY / reach).min(1) as unknown as F;

/** Führt die Grenze der Kamera sanft zur gewählten Sichtweite; 0 ist die ganze Sicht. */
export function moveSight(camera: THREE.PerspectiveCamera, wanted: number, dt: number): void {
  const goal = wanted || WHOLE;
  if (camera.far !== goal) {
    const step = Math.log(goal / camera.far) * (1 - Math.exp(-PACE * dt));
    camera.far = Math.abs(Math.log(goal / camera.far)) < 0.01 ? goal : camera.far * Math.exp(step);
    camera.updateProjectionMatrix();
  }
  far.value = camera.far;
  closed.value = 1 - THREE.MathUtils.smoothstep(camera.far, WHOLE * 0.4, WHOLE);
}
