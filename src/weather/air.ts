import { shared } from '../core/shared.ts';

/** Wetter, wie es Shader lesen. DayCycle setzt die Werte vor jedem Bild; ohne ihn gilt trockenes, ruhiges Wetter. */
export const air = {
  /** Windstärke, 1 ist der leichte Westwind der Vorgabe */
  wind: shared(1),
  /** Weg der Böen in m, jetzt und im Bild davor. Als Summe, damit ein Wechsel der Stärke keinen Sprung macht. */
  travel: shared(0),
  before: shared(0),
  rain: shared(0),
  snow: shared(0),
  /** Schneedecke auf allem, was nach oben zeigt */
  white: shared(0),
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
