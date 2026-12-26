import { MathUtils } from 'three/webgpu';

const { lerp, smoothstep } = MathUtils;

/** Tempo in m/s und Weg je Schrittzyklus in Metern: Schleichen, Gehen, Trab, Galopp */
const STRIDES = [[0, 0.3], [0.6, 0.42], [1.4, 0.64], [2.2, 0.84], [4, 1.2], [6.5, 1.7]] as const;
/** Darunter steht die Katze. */
export const STILL = 0.05;

/** 0 im Schritt, 1 im Trab */
export const trot = (speed: number): number => smoothstep(speed, 0.8, 1.6);
/** 0 beim Gehen und Traben, 1 im Galopp */
export const gallop = (speed: number): number => smoothstep(speed, 2.6, 5.5);

export function strideLength(speed: number): number {
  for (let i = 1; i < STRIDES.length; i++) {
    const [v0, l0] = STRIDES[i - 1]!;
    const [v1, l1] = STRIDES[i]!;
    if (speed < v1) return lerp(l0, l1, (speed - v0) / (v1 - v0));
  }
  return STRIDES.at(-1)![1];
}

/** Anteil des Schrittzyklus, den die Katze in dt zurücklegt. Modell und Pfotengeräusche laufen damit im Takt. */
export const strideCycles = (speed: number, dt: number): number => (speed * dt) / strideLength(speed);

/**
 * Aufsetzpunkte im Schrittzyklus: hinten links, vorn links, hinten rechts, vorn rechts.
 * Im Schritt nacheinander, im Trab über Kreuz, im Galopp erst hinten, dann vorn.
 */
const WALK = [0, 0.25, 0.5, 0.75] as const;
const TROT = [0, 0.5, 0.5, 1] as const;
const GALLOP = [0, 0.48, 0.1, 0.6] as const;

export function touchdown(foot: number, speed: number): number {
  return lerp(lerp(WALK[foot]!, TROT[foot]!, trot(speed)), GALLOP[foot]!, gallop(speed));
}

/** Weiter als das kommt ein Bein nicht nach vorn und hinten, ohne dass die Pfote rutscht. */
const STANCE_TRAVEL = 0.23;

/** Anteil des Zyklus, den eine Pfote am Boden steht */
export const stance = (speed: number): number => Math.min(0.66, STANCE_TRAVEL / strideLength(speed));
