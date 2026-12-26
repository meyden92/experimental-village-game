import * as THREE from 'three/webgpu';

const { lerp, clamp } = THREE.MathUtils;

/** So hoch steht das Wasser über den Pfoten der schwimmenden Katze, passend zu `SWIM` in src/water/waters.ts. */
export const WATERLINE = 0.18;
/** Anteil des Kraftschlags am Zyklus. Er ist kürzer als das Vorholen (Fish und Dinenno 2014, an Hunden gemessen). */
const POWER = 0.42;
/**
 * Beginn des Kraftschlags je Bein, Reihenfolge wie im Schrittzyklus: hinten links, vorn links, hinten rechts, vorn rechts.
 * Kein Trab: Auf die Vorderpfote folgt die Hinterpfote der anderen Seite mit Abstand, dann die andere Vorderpfote
 * (Fish und Dinenno 2014, Catavitello u. a. 2015).
 */
const START = [0.7, 0, 0.2, 0.5] as const;
/** Bahn einer Pfote in Modellachsen: nach vorn, nach oben, Beugung der Pfote. Die erste Hälfte ist der Kraftschlag. */
const FRONT = [[0.25, 0.035, 0.1], [0.215, -0.035, 0.1], [0.145, -0.07, 0.25], [0.07, -0.045, 0.7], [0.085, 0.025, 1.35], [0.175, 0.055, 0.9]] as const;
const HIND = [[-0.05, -0.045, 0.1], [-0.09, -0.08, 0.1], [-0.17, -0.085, 0.4], [-0.255, -0.04, 1], [-0.235, -0.005, 0.9], [-0.13, -0.02, 0.45]] as const;

/** Zyklen je Sekunde. Gemessen ist nur, dass kleine Tiere schneller paddeln; der Wert selbst ist geschätzt. */
export const paddleRate = (speed: number): number => lerp(1.35, 2.1, clamp(speed, 0, 1));

/** Lage der Pfote im Schwimmzug. Beim Wassertreten bleibt die Bahn enger. */
export function paddle(foot: number, front: boolean, phase: number, speed: number, out: THREE.Vector3): number {
  const raw = phase - START[foot]!;
  const at = raw - Math.floor(raw);
  const way = (at < POWER ? (at / POWER) * 0.5 : 0.5 + ((at - POWER) / (1 - POWER)) * 0.5) * 6;
  const path = front ? FRONT : HIND;
  const i = Math.floor(way);
  const t = way - i;
  const curve = (axis: 0 | 1 | 2) => {
    const [a, b, c, d] = [path[(i + 5) % 6]![axis], path[i % 6]![axis], path[(i + 1) % 6]![axis], path[(i + 2) % 6]![axis]];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  };
  const wide = lerp(0.6, 1, clamp(speed / 0.7, 0, 1));
  const middle = front ? 0.15 : -0.15;
  out.set(0, curve(1), middle + (curve(0) - middle) * wide);
  return curve(2);
}
