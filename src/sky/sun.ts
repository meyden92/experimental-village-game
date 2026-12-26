import * as THREE from 'three/webgpu';

/** Hauptstimmung laut docs/stil/stil.md: Karlshuld, 5. Juni, 18:10 Uhr Sommerzeit. */
export const SUN = {
  elevation: 27,
  azimuth: 274,
  color: new THREE.Color(1, 0.81, 0.585),
  /** Bestrahlungsstärke senkrecht zur Sonne. Alle anderen Lichtwerte beziehen sich darauf. */
  intensity: 10,
  /** Himmelslicht im Verhältnis zum gezeigten Himmel. Unter 1, damit Schatten wie im Stilblatt klar stehen. */
  skylight: new THREE.Color(0.86, 0.76, 0.64),
  /** Halber Öffnungswinkel der Sonnenscheibe in rad, bestimmt die Weichheit der Schatten. */
  angularRadius: 0.0047,
};

/** Richtung zur Sonne. Azimut im Uhrzeigersinn ab Norden, x = Ost, z = Süd. */
export function sunDirection(elevation: number, azimuth: number): THREE.Vector3 {
  const el = THREE.MathUtils.degToRad(elevation);
  const az = THREE.MathUtils.degToRad(azimuth);
  return new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
}
