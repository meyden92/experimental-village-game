import { If, positionPrevious, texture, vec2 } from 'three/tsl';
import { air } from '../weather/air.ts';
import type { GroundTextures } from './textures.ts';

/** Wind aus West und wie weit er die Böen trägt. Tempo und Stärke stehen in src/weather/air.ts. */
const WIND = { direction: [0.92, 0.39], gust: 13, strength: 0.22 } as const;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Auslenkung in x und z an einer Weltposition, in Anteilen der Pflanzenhöhe. `way` ist der Weg der Böen. */
export function windAt(textures: GroundTextures, at: N, way: N = air.travel): N {
  const [dx, dz] = WIND.direction;
  const travel = vec2(dx, dz).mul(way);
  const gust = (texture(textures.noise, at.sub(travel).div(WIND.gust)) as N).level(0);
  const flutter = (texture(textures.noise, at.sub(travel.mul(1.7)).div(1.9)) as N).level(0);
  const push = gust.r.mul(0.9).add(flutter.g.sub(0.5).mul(0.5)).mul(WIND.strength);
  // Starker Wind biegt nicht beliebig weiter.
  const bend = air.wind.div(air.wind.mul(0.18).add(0.82));
  return vec2(dx, dz).mul(push).add(flutter.ba.sub(0.5).mul(WIND.strength * 0.5)).mul(bend);
}

/** So nah an der Kamera (m) wandert eine Halmspitze im Wind je Bild um mehr als einen Bildpunkt. */
const TRACKED = 14;

/**
 * Wie viel anders der Wind im Bild davor stand. Damit weiß das zeitliche Hochskalieren, wo ein naher Halm herkommt,
 * statt eine Spur aus Punkten hinter ihm stehen zu lassen. Weiter weg null, das spart das Nachschlagen.
 */
export function windBefore(textures: GroundTextures, at: N, now: N, distance: N): N {
  const change = (vec2(0) as N).toVar();
  If(distance.lessThan(TRACKED), () => {
    change.assign(windAt(textures, at, air.before).sub(now));
  });
  return change;
}

/**
 * Meldet dem zeitlichen Hochskalieren eine im Shader berechnete Lage als unbewegt.
 * Ohne das gälte die rohe Geometrie am Nullpunkt als Lage im Bild davor, und alles verschmierte.
 * `change`: Versatz im Bild davor, wo der Wind einen Halm sichtbar bewegt
 */
export function still(position: N, change?: N): N {
  const at = position.toVar();
  (positionPrevious as N).assign(change ? at.add(change) : at);
  return at;
}
