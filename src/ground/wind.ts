import { cameraPosition, If, positionPrevious, sin, smoothstep, texture, vec2 } from 'three/tsl';
import { air, GUSTS } from '../weather/air.ts';
import type { GroundTextures } from './textures.ts';

/**
 * Leichter Wind aus West. Böen ziehen über das Land (Tempo in src/weather/air.ts), in Flecken von `gust` / 8 Metern. `strength` ist
 * die Neigung einer Halmspitze in Anteilen der Höhe. Halme federn langsam nach, `swing` in Radiant je Sekunde: Alles
 * über etwa einer Schwingung je Sekunde sieht bei 30 Bildern wie Zittern aus.
 */
const WIND = { direction: [0.92, 0.39], gust: 60, strength: 0.22, swing: [2.9, 4.3] } as const;
/** Stufe des Rauschens, in der nur seine gröbsten Flecken übrig sind. Die feinen zögen viele Male je Sekunde vorbei. */
const COARSE = 4;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Auslenkung in x und z an einer Weltposition, in Anteilen der Pflanzenhöhe. `way` ist der Weg der Böen. */
export function windAt(textures: GroundTextures, at: N, way: N = air.travel): N {
  const [dx, dz] = WIND.direction;
  const noise = (texture(textures.noise, at.sub(vec2(dx, dz).mul(way)).div(WIND.gust)) as N).level(COARSE);
  const gust = smoothstep(0.3, 0.7, noise.r);
  const when = way.div(GUSTS);
  // Starker Wind biegt nicht beliebig weiter.
  const bend = air.wind.div(air.wind.mul(0.18).add(0.82));
  // Nachbarn schwingen fast gleich, ein paar Schritte weiter ist der Takt ein anderer.
  const place = at.x.mul(dx).add(at.y.mul(dz)).mul(1.1).add(sin(at.x.mul(0.8).sub(at.y.mul(1.7))).mul(1.6));
  const [slow, quick] = WIND.swing;
  const along = sin(place.sub(when.mul(slow))), across = sin(place.mul(1.7).add(2).sub(when.mul(quick)));
  const live = gust.mul(0.24).add(0.06);
  const push = gust.mul(0.8).add(0.05).add(along.mul(live));
  return vec2(dx, dz).mul(push).add(vec2(-dz, dx).mul(across.mul(live).mul(0.6).add(noise.g.sub(0.5).mul(0.4)))).mul(bend.mul(WIND.strength));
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

/**
 * Verschiebt eine Lage im Wind und meldet dem zeitlichen Hochskalieren, wo sie im Bild davor war.
 * `shift`: Versatz nach einem Weg der Böen
 */
export function swaying(position: N, shift: (way: N) => N): N {
  const now = position.add(shift(air.travel)).toVar();
  const before = now.toVar();
  If(position.sub(cameraPosition).length().lessThan(TRACKED), () => {
    before.assign(position.add(shift(air.before)));
  });
  (positionPrevious as N).assign(before);
  return now;
}
