import type { Node } from 'three/webgpu';
import { float, mix, select, sin, smoothstep, time, vec3 } from 'three/tsl';
import { shared } from '../core/shared.ts';

/** Licht in den Fenstern: Wann in welchem Zimmer Licht brennt und wie hell Zimmer vom Tag sind. */

/** Tageslicht draußen im Verhältnis zur Stimmung `dunst`; danach richtet sich, was durchs Fenster ins Zimmer fällt. */
export const daylightIndoors = shared(1);
/** 0 am Tag bis 1 in der Nacht */
export const nightfall = shared(0);
/** Uhrzeit, nach Mitternacht über 24 weitergezählt, von 12 bis 36 */
export const lateHour = shared(19.5);

const HOURS = {
  /** Anteil der Zimmer, in denen abends und morgens Licht brennt, und die ganze Nacht */
  evening: 0.46, morning: 0.3, always: 0.02,
  /** Ab dieser Dunkelheit schalten die ersten ein, die letzten so viel später */
  from: 0.22, spread: 0.5,
  /** Schlafenszeit und Aufstehen, jeweils früheste und wie viel später die letzten */
  off: [21.9, 2.9], up: [29.1, 1.8],
} as const;

/** Leuchtdichte weißer Wände im beleuchteten Zimmer, im Verhältnis zu INTERIOR_LIGHT */
const LIT = 1.25;

export function setIndoors(hour: number, dark: number, outside: number): void {
  lateHour.value = hour < 12 ? hour + 24 : hour;
  nightfall.value = dark;
  daylightIndoors.value = outside;
}

type F = Node<'float'>;
type V3 = Node<'vec3'>;
/** Der Zufallswert liegt als Byte in der Farbe der Scheibe. Gerundet, sonst würfelte jeder Bildpunkt derselben Scheibe neu. */
const own = (seed: F, factor: number): F => seed.mul(255).round().div(255).mul(factor).add(factor * 0.137).sin().mul(43758.5453).fract();

/** 1, wenn in dem Zimmer mit diesem Zufallswert Licht brennt */
export function roomLit(seed: F): F {
  const h = own(seed, 91.7);
  const dark = smoothstep(0, 0.02, nightfall.sub(own(seed, 37.1).mul(HOURS.spread)).sub(HOURS.from));
  const evening = h.lessThan(HOURS.evening).and(lateHour.lessThan(own(seed, 53.3).mul(HOURS.off[1]).add(HOURS.off[0])));
  const morning = h.greaterThan(1 - HOURS.morning).and(lateHour.greaterThan(own(seed, 71.9).mul(HOURS.up[1]).add(HOURS.up[0])));
  return dark.mul(select(evening.or(morning).or(h.lessThan(HOURS.always)), float(1), float(0)));
}

/** Farbe und Stärke des Zimmerlichts: meist warm, manchmal neutral, hier und da ein Fernseher */
export function roomLight(seed: F): V3 {
  const kind = own(seed, 17.3);
  const warm = mix(vec3(1, 0.6, 0.27), vec3(1, 0.77, 0.49), own(seed, 29.9)).mul(own(seed, 11.7).mul(0.75).add(0.5));
  const beat = sin(time.mul(1.9).add(seed.mul(60))).mul(sin(time.mul(4.7).add(seed.mul(90)))).mul(0.3).add(sin(time.mul(0.63).add(seed.mul(20))).mul(0.2)).add(0.6);
  const screen = vec3(0.3, 0.46, 0.85).mul(beat).mul(0.55);
  return select(kind.greaterThan(0.9), screen, select(kind.greaterThan(0.8), vec3(0.95, 0.92, 0.82), warm)).mul(LIT);
}

/** Zimmerlicht aus der Ferne, wo man nur noch eine leuchtende Fläche sieht */
export const farRoom = (seed: F): V3 => roomLight(seed).mul(roomLit(seed)).mul(0.36);

/** Licht einer Lampe neben der Haustür */
export const porchLight = (): V3 => vec3(1, 0.7, 0.38).mul(smoothstep(0.35, 0.5, nightfall)).mul(5);
