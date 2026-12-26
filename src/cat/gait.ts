import { MathUtils } from 'three/webgpu';

/** Weg pro Schrittzyklus in Metern beim Gehen und beim Rennen */
const STRIDE = { walk: 0.42, run: 1.5 };

/** 0 beim Gehen, 1 im Galopp */
export const gallop = (speed: number): number => MathUtils.smoothstep(speed, 2.6, 5.5);

/** Anteil des Schrittzyklus, den die Katze in dt zurücklegt. Modell und Pfotengeräusche laufen damit im Takt. */
export const strideCycles = (speed: number, dt: number): number =>
  (speed * dt) / MathUtils.lerp(STRIDE.walk, STRIDE.run, gallop(speed));
