import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { Mood } from './moods.ts';
import { sunDirection } from './sun.ts';

/**
 * Alles vom Licht, was Shader lesen und was sich mit Uhrzeit und Wetter ändert. `Daylight.apply` setzt die Werte.
 * Auf der CPU liest man `.value`, etwa `sunlight.direction.value`.
 */
export const sunlight = {
  /** Richtung zur Sonne, nachts zum Mond. Sie bleibt immer mindestens `LOWEST` über dem Horizont. */
  direction: uniform(new THREE.Vector3(0, 1, 0)),
  /** Farbe ohne Stärke */
  hue: uniform(new THREE.Color()),
  /** Farbe mal Stärke */
  color: uniform(new THREE.Color()),
  skylight: uniform(new THREE.Vector3()),
  /** Halber Öffnungswinkel der Scheibe in rad */
  angularRadius: uniform(0.005),
  /** Anteil, zu dem eine geschlossene Wolkendecke den Himmel bedeckt */
  overcast: uniform(0),
  haze: { from: uniform(0), half: uniform(1000), max: uniform(0) },
  /** Flacher Nebel über offenem Land, 0 bis 1, siehe src/weather/ground-fog.ts */
  groundFog: uniform(0),
  /** Flimmernde Hitze über dem Boden, 0 bis 1, siehe src/weather/heat.ts */
  heat: uniform(0),
  /** Schwere Wolken vor der Sonne: Anteil des Sonnenlichts, den ihre Schatten nehmen, siehe `Sky.cloudShadow` */
  cloudShade: uniform(0),
  /** Streulicht im Dunst, schon mit der Sonnenstärke verrechnet */
  shafts: uniform(0),
  /** Belichtung der Stimmung im Verhältnis zu `USUAL`. Damit rechnen die Bildeffekte, deren Schwellen in Lichtwerten stehen. */
  exposed: uniform(1),
  /** 1, solange es eine deutliche Sonne gibt; Mond und Dämmerung werfen keine Kontaktschatten */
  sharp: uniform(1),
  look: { contrast: uniform(1), saturation: uniform(1), shadows: uniform(new THREE.Vector3(1, 1, 1)), highlights: uniform(new THREE.Vector3(1, 1, 1)) },
};

/** Belichtung, auf die Glanz und Glättung in den Bildeffekten abgestimmt sind */
export const USUAL = 0.9;
/** Tiefer (Grad) steht das Licht nie, sonst würden die Schattenkarten Kilometer tief. Vorher blendet die Stimmung die Sonne aus. */
export const LOWEST = 4;
/** So viel Sonne nimmt die Mitte eines Wolkenschattens */
const CLOUD_SHADE = 0.86;
/** Unter dieser Stärke verblassen die Kontaktschatten */
const SHARP_FROM = 1;

export function setSunlight({ sun, skylight, sky, haze, heavy, groundFog, heat, shafts, look }: Mood): void {
  const at = sunlight;
  at.direction.value.copy(sunDirection(Math.max(sun.elevation, LOWEST), sun.azimuth));
  at.hue.value.setRGB(...sun.color);
  at.color.value.setRGB(...sun.color).multiplyScalar(sun.intensity);
  at.skylight.value.set(...skylight);
  at.angularRadius.value = sun.angularRadius;
  at.overcast.value = sky.deck?.amount ?? 0;
  at.haze.from.value = haze.from;
  at.haze.half.value = haze.half;
  at.haze.max.value = haze.max;
  at.groundFog.value = groundFog ?? 0;
  at.heat.value = heat ?? 0;
  // Unter einer geschlossenen Decke gibt es keine Sonne mehr, in der Schatten zu sehen wären. Der Mond ist zu schwach dafür.
  at.cloudShade.value = heavy ? CLOUD_SHADE * Math.min(1, heavy.opacity / 0.6) * (1 - (sky.deck?.amount ?? 0)) * Math.min(1, sun.intensity / 2) ** 2 : 0;
  at.shafts.value = shafts * sun.intensity;
  at.exposed.value = look.exposure / USUAL;
  at.sharp.value = Math.min(sun.intensity / SHARP_FROM, 1);
  at.look.contrast.value = look.contrast;
  at.look.saturation.value = look.saturation;
  at.look.shadows.value.set(...look.shadows);
  at.look.highlights.value.set(...look.highlights);
}
