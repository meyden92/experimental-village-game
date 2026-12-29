import { uniform } from 'three/tsl';

/** Wetter, wie es Shader lesen. DayCycle setzt die Werte vor jedem Bild; ohne ihn gilt trockenes, ruhiges Wetter. */
export const air = {
  /** Windstärke, 1 ist der leichte Westwind der Vorgabe */
  wind: uniform(1),
  /** Weg der Böen in m, jetzt und im Bild davor. Als Summe, damit ein Wechsel der Stärke keinen Sprung macht. */
  travel: uniform(0),
  before: uniform(0),
  rain: uniform(0),
  snow: uniform(0),
  /** Schneedecke auf allem, was nach oben zeigt */
  white: uniform(0),
};

/** Richtung, in die der Wind weht, x und z: leichter Westwind */
export const WEST = [0.92, 0.39] as const;
/** Schneller als hier (Vielfaches der Vorgabe) wandern Böen nicht und schwingen Halme nicht, sonst zitterten Wiesen. */
const FASTEST = 1.5;
/** Tempo der Böen beim leichten Westwind in m/s */
export const GUSTS = 3;

/** Lässt die Böen wandern. Die Stärke wirkt auf das Biegen voll, auf das Tempo nur mit der Wurzel. */
export function blow(dt: number, strength: number): void {
  air.wind.value = strength;
  air.before.value = air.travel.value;
  air.travel.value += dt * GUSTS * Math.min(FASTEST, Math.sqrt(strength));
}
