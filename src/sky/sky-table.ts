import * as THREE from 'three/webgpu';

/**
 * Wolkenloser Himmel als kleine Tabelle über Azimut und Höhe. Auf der CPU gerechnet, damit
 * Himmelsbild, Dunst und indirektes Licht garantiert dieselben Farben benutzen.
 */
const SKY = {
  /** Farbe, gegen die der Himmel am Horizont läuft */
  saturated: [1.62, 1.56, 1.46],
  /** Streuung an Luft im Zenit für Rot, Grün, Blau */
  rayleigh: [0.047, 0.116, 0.32],
  /** Trübung durch Dunst, farblos */
  haze: 0.016,
  /** Aufhellung um die Sonne: Stärke und Bündelung zweier Keulen */
  glow: [
    { strength: 0.055, g: 0.76 },
    { strength: 0.1, g: 0.35 },
  ],
  glowColor: [1, 0.86, 0.66],
};
const SIZE = { width: 128, height: 64 };
/** Unter dem Horizont geht der Himmel in diese Bodenfarbe über, sichtbar nur in Spiegelungen. */
const GROUND = [0.62, 0.66, 0.55];

const henyeyGreenstein = (cos: number, g: number) => (1 - g * g) / (1 + g * g - 2 * g * cos) ** 1.5;

/** Leuchtdichte des klaren Himmels in einer Richtung (Länge 1). */
export function clearSky(direction: THREE.Vector3, sun: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
  const up = Math.max(direction.y, 0);
  // Weg durch die Luft nach Kasten und Young, im Zenit 1
  const degrees = THREE.MathUtils.radToDeg(Math.asin(Math.min(1, up)));
  const airMass = 1 / (up + 0.50572 * (degrees + 6.07995) ** -1.6364);
  const cos = direction.dot(sun);
  const phase = 0.75 * (1 + cos * cos);
  const glow = SKY.glow.reduce((sum, { strength, g }) => sum + strength * henyeyGreenstein(cos, g), 0);
  const channel = (i: 0 | 1 | 2) => {
    const scatter = SKY.rayleigh[i]! * phase + SKY.haze;
    const filled = 1 - Math.exp(-scatter * airMass);
    return SKY.saturated[i]! * filled + glow * SKY.glowColor[i]! * (0.35 + 0.65 * (1 - Math.exp(-0.25 * airMass)));
  };
  return out.set(channel(0), channel(1), channel(2));
}

/** Zeile der Tabelle zu einer Höhe (y der Richtung): am Horizont dicht, zum Zenit hin gröber. */
export const elevationToV = (y: number): number => 0.5 + 0.5 * Math.sign(y) * Math.sqrt(Math.abs(y));
const vToElevation = (v: number): number => Math.sign(v - 0.5) * (2 * v - 1) ** 2;

/** u = Azimut / 2π mit atan2(z, x), v siehe elevationToV. */
export function skyTable(sun: THREE.Vector3): THREE.DataTexture {
  const { width, height } = SIZE;
  const data = new Uint16Array(width * height * 4);
  const direction = new THREE.Vector3();
  const color = new THREE.Vector3();
  const half = THREE.DataUtils.toHalfFloat;
  for (let row = 0; row < height; row++) {
    const y = vToElevation((row + 0.5) / height);
    const flat = Math.sqrt(1 - y * y);
    for (let col = 0; col < width; col++) {
      const angle = ((col + 0.5) / width) * 2 * Math.PI;
      clearSky(direction.set(Math.cos(angle) * flat, y, Math.sin(angle) * flat), sun, color);
      const below = THREE.MathUtils.smoothstep(-y, 0.02, 0.4);
      const at = (row * width + col) * 4;
      data[at] = half(THREE.MathUtils.lerp(color.x, GROUND[0]!, below));
      data[at + 1] = half(THREE.MathUtils.lerp(color.y, GROUND[1]!, below));
      data[at + 2] = half(THREE.MathUtils.lerp(color.z, GROUND[2]!, below));
      data[at + 3] = half(1);
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.name = 'Himmel / Tabelle';
  texture.wrapS = THREE.RepeatWrapping;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Bestrahlungsstärke durch die obere Himmelshälfte als Kugelfunktionen bis Grad 2.
 * Der Boden zählt nicht mit, sein Licht kommt aus dem Himmelslicht-Feld.
 */
export function skyIrradiance(sun: THREE.Vector3): THREE.SphericalHarmonics3 {
  const sh = new THREE.SphericalHarmonics3();
  const basis: number[] = new Array<number>(9).fill(0);
  const direction = new THREE.Vector3();
  const color = new THREE.Vector3();
  const rows = 48;
  const cols = 96;
  const solidAngle = (2 * Math.PI) / (rows * cols);
  for (let row = 0; row < rows; row++) {
    const y = (row + 0.5) / rows;
    const flat = Math.sqrt(1 - y * y);
    for (let col = 0; col < cols; col++) {
      const angle = ((col + 0.5) / cols) * 2 * Math.PI;
      clearSky(direction.set(Math.cos(angle) * flat, y, Math.sin(angle) * flat), sun, color);
      THREE.SphericalHarmonics3.getBasisAt(direction, basis);
      for (let i = 0; i < 9; i++) sh.coefficients[i]!.addScaledVector(color, basis[i]! * solidAngle);
    }
  }
  return sh;
}
