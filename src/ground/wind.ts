import { cameraPosition, cos, float, If, positionPrevious, sin, smoothstep, texture, vec2, vec3 } from 'three/tsl';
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

/**
 * Wäsche und Fahnen. `give`: wie viel leichter Stoff ausweicht als eine Halmspitze; `stiff`: Rest der Bewegung, der in der
 * Stofffläche liegt, sie zerrt sonst; `wave`: Falten, die durch den Stoff laufen, in Radiant je Meter (waagrecht, abwärts) und
 * je Sekunde, `depth` ihre Tiefe je Meter Abstand vom Halt.
 */
const CLOTH = { give: 2.2, stiff: 0.3, wave: [3.4, 2.6], pace: 4.6, depth: 0.11 } as const;

/** Der Teil der Bodentexturen, den der Wind liest */
type Gusts = Pick<GroundTextures, 'noise'>;

/** Auslenkung in x und z an einer Weltposition, in Anteilen der Pflanzenhöhe. `way` ist der Weg der Böen. */
export function windAt(textures: Gusts, at: N, way: N = air.travel): N {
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
 * `shift`: Versatz nach einem Weg der Böen; `world`: Ort in der Welt, wenn `position` in einem verschobenen Objekt liegt
 */
export function swaying(position: N, shift: (way: N) => N, world: N = position): N {
  const now = position.add(shift(air.travel)).toVar();
  const before = now.toVar();
  If(world.sub(cameraPosition).length().lessThan(TRACKED), () => {
    before.assign(position.add(shift(air.before)));
  });
  (positionPrevious as N).assign(before);
  return now;
}

/**
 * Stoff, der an einer Kante festhängt und im selben Wind schwingt wie Gras und Bäume. Er pendelt um seinen Halt, wird also
 * nicht länger, und kleine Falten laufen durch.
 * `at` und `normal`: Ort und Richtung der Ecke in der Welt; `hang`: Abstand vom Halt in m
 */
export function clothAt(textures: Gusts, at: N, normal: N, hang: N): { shift: (way: N) => N; normal: N } {
  const [across, down] = CLOTH.wave;
  const run = vec3(across * WIND.direction[0], down, across * WIND.direction[1]);
  const phase = (way: N) => at.dot(run).sub(way.div(GUSTS).mul(CLOTH.pace));
  const strength = air.wind.min(2).mul(CLOTH.depth);
  const shift = (way: N) => {
    const push = windAt(textures, at.xz, way).mul(CLOTH.give).toVar();
    const lean = push.mul(CLOTH.stiff).add(normal.xz.mul(normal.xz.dot(push)).mul(1 - CLOTH.stiff)).toVar();
    // Pendel der Länge 1: Je weiter es ausschlägt, desto höher steigt sein Ende.
    const upright = lean.dot(lean).add(1).inverseSqrt().toVar();
    const swing = vec3(lean.x.mul(upright), float(1).sub(upright), lean.y.mul(upright));
    return swing.add(normal.mul(sin(phase(way)).mul(strength))).mul(hang);
  };
  const slope = run.sub(normal.mul(normal.dot(run))).mul(cos(phase(air.travel)).mul(strength).mul(hang));
  return { shift, normal: normal.sub(slope).normalize() };
}
