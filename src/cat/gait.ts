import { MathUtils } from 'three/webgpu';

const { lerp, smoothstep } = MathUtils;

/**
 * Tempo in m/s und Weg je Schrittzyklus in Metern. Bis 1 m/s gemessen an Hauskatzen
 * (Gálvez-López u. a. 2011: Weg = 0,258 + 0,296 · Tempo), darüber fortgesetzt bis zum Galopp.
 */
const STRIDES = [[0, 0.26], [1, 0.554], [1.6, 0.7], [2.2, 0.86], [4, 1.2], [6.5, 1.56]] as const;
/** Darunter steht die Katze. */
export const STILL = 0.05;

/** 0 im Schritt, 1 im Trab */
export const trot = (speed: number): number => smoothstep(speed, 0.9, 1.5);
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
 * Im Schritt folgt die Vorderpfote der Hinterpfote derselben Seite nach einem Fünftel des Zyklus (ebenfalls gemessen),
 * im Trab gehen die Beine über Kreuz, im Galopp landen erst beide hinten, dann beide vorn (Muybridge, Tafel 716).
 */
const WALK = [0, 0.2, 0.5, 0.7] as const;
const TROT = [0, 0.5, 0.5, 1] as const;
const GALLOP = [0, 0.54, 0.06, 0.66] as const;

export function touchdown(foot: number, speed: number): number {
  return lerp(lerp(WALK[foot]!, TROT[foot]!, trot(speed)), GALLOP[foot]!, gallop(speed));
}

/** So weit trägt ein stehendes Bein den Körper, im Galopp hilft die Wirbelsäule mit. */
const TRAVEL = { walk: 0.33, trot: 0.3, gallop: 0.36 };

/** Anteil des Zyklus, den eine Pfote am Boden steht */
export const stance = (speed: number): number => Math.min(0.7, lerp(lerp(TRAVEL.walk, TRAVEL.trot, smoothstep(speed, 0.8, 1.2)), TRAVEL.gallop, gallop(speed)) / strideLength(speed));
