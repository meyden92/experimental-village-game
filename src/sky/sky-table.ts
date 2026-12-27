import * as THREE from 'three/webgpu';
import type { Mood } from './moods.ts';

/**
 * Der Himmel kommt als kleine Tabelle über Azimut und Höhe von der CPU, damit
 * Himmelsbild, Dunst und indirektes Licht garantiert dieselben Farben benutzen.
 */
const SIZE = { width: 128, height: 64 };
/** Raster, über das die Bestrahlungsstärke summiert wird */
const IRRADIANCE = { rows: 48, cols: 96 };
/** Auf so viele Bilder verteilt `LiveSky` einen neuen Himmel */
const STEPS = 16;
/** Unter dem Horizont geht der Himmel in diese Bodenfarbe über, sichtbar nur in Spiegelungen. */
const GROUND = [0.62, 0.66, 0.55];

const henyeyGreenstein = (cos: number, g: number) => (1 - g * g) / (1 + g * g - 2 * g * cos) ** 1.5;

/** Leuchtdichte des Himmels ohne Wolkenzeichnung in einer Richtung (Länge 1). */
export function clearSky(
  sky: Mood['sky'], direction: THREE.Vector3, sun: THREE.Vector3, out = new THREE.Vector3(),
): THREE.Vector3 {
  const up = Math.max(direction.y, 0);
  // Weg durch die Luft nach Kasten und Young, im Zenit 1
  const degrees = THREE.MathUtils.radToDeg(Math.asin(Math.min(1, up)));
  const airMass = 1 / (up + 0.50572 * (degrees + 6.07995) ** -1.6364);
  const cos = direction.dot(sun);
  const phase = 0.75 * (1 + cos * cos);
  const glow = sky.glow.reduce((sum, { strength, g }) => sum + strength * henyeyGreenstein(cos, g), 0);
  const near = Math.max(cos, 0) ** 7;
  const channel = (i: 0 | 1 | 2) => {
    const scatter = sky.rayleigh[i]! * phase + sky.haze;
    const filled = 1 - Math.exp(-scatter * airMass);
    const ember = 1 - near * (1 - (sky.ember?.[i] ?? 1));
    return sky.saturated[i]! * ember * filled + glow * sky.glowColor[i]! * (0.35 + 0.65 * (1 - Math.exp(-0.25 * airMass)));
  };
  out.set(channel(0), channel(1), channel(2));
  const { deck } = sky;
  if (!deck) return out;
  const cover = deck.amount * THREE.MathUtils.smoothstep(up, deck.from, deck.to);
  // Unter der Decke scheint die Sonne noch schwach durch.
  const lit = 1 + 0.9 * Math.max(cos, 0) ** 4;
  return out.lerp(new THREE.Vector3(...deck.color).multiplyScalar(lit), cover);
}

/** Zeile der Tabelle zu einer Höhe (y der Richtung): am Horizont dicht, zum Zenit hin gröber. */
export const elevationToV = (y: number): number => 0.5 + 0.5 * Math.sign(y) * Math.sqrt(Math.abs(y));
const vToElevation = (v: number): number => Math.sign(v - 0.5) * (2 * v - 1) ** 2;

/** Füllt die Zeilen `from` bis vor `to` der Tabelle. u = Azimut / 2π mit atan2(z, x), v siehe elevationToV. */
function fillRows(data: Uint16Array, sky: Mood['sky'], sun: THREE.Vector3, from: number, to: number): void {
  const { width, height } = SIZE;
  const direction = new THREE.Vector3();
  const color = new THREE.Vector3();
  const half = THREE.DataUtils.toHalfFloat;
  for (let row = from; row < to; row++) {
    // Die oberste Zeile ist der Zenit selbst, sonst träfen sich dort die Farben aller Richtungen in einem Fächer.
    const y = row === height - 1 ? 1 : vToElevation((row + 0.5) / height);
    const flat = Math.sqrt(1 - y * y);
    for (let col = 0; col < width; col++) {
      const angle = ((col + 0.5) / width) * 2 * Math.PI;
      clearSky(sky, direction.set(Math.cos(angle) * flat, y, Math.sin(angle) * flat), sun, color);
      const below = THREE.MathUtils.smoothstep(-y, 0.02, 0.4);
      const at = (row * width + col) * 4;
      data[at] = half(THREE.MathUtils.lerp(color.x, GROUND[0]!, below));
      data[at + 1] = half(THREE.MathUtils.lerp(color.y, GROUND[1]!, below));
      data[at + 2] = half(THREE.MathUtils.lerp(color.z, GROUND[2]!, below));
      data[at + 3] = half(1);
    }
  }
}

export function skyTable(sky: Mood['sky'], sun: THREE.Vector3): THREE.DataTexture {
  const { width, height } = SIZE;
  const data = new Uint16Array(width * height * 4);
  fillRows(data, sky, sun, 0, height);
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
export function skyIrradiance(sky: Mood['sky'], sun: THREE.Vector3): THREE.SphericalHarmonics3 {
  const sh = new THREE.SphericalHarmonics3();
  addRows(sh, sky, sun, 0, IRRADIANCE.rows);
  return sh;
}

function addRows(sh: THREE.SphericalHarmonics3, sky: Mood['sky'], sun: THREE.Vector3, from: number, to: number): void {
  const basis: number[] = new Array<number>(9).fill(0);
  const direction = new THREE.Vector3();
  const color = new THREE.Vector3();
  const { rows, cols } = IRRADIANCE;
  const solidAngle = (2 * Math.PI) / (rows * cols);
  for (let row = from; row < to; row++) {
    const y = (row + 0.5) / rows;
    const flat = Math.sqrt(1 - y * y);
    for (let col = 0; col < cols; col++) {
      const angle = ((col + 0.5) / cols) * 2 * Math.PI;
      clearSky(sky, direction.set(Math.cos(angle) * flat, y, Math.sin(angle) * flat), sun, color);
      THREE.SphericalHarmonics3.getBasisAt(direction, basis);
      for (let i = 0; i < 9; i++) sh.coefficients[i]!.addScaledVector(color, basis[i]! * solidAngle);
    }
  }
}

/**
 * Himmelstabelle und Himmelslicht, die sich im laufenden Spiel ändern. Das Neurechnen verteilt sich auf `STEPS` Bilder;
 * bis es fertig ist, gilt der alte Himmel, damit nie ein halber zu sehen ist.
 */
export class LiveSky {
  readonly table: THREE.DataTexture;
  /** Für getShIrradianceAt; die Vektoren bleiben dieselben. */
  readonly coefficients: THREE.Vector3[];
  private readonly next: Uint16Array;
  private sum = new THREE.SphericalHarmonics3();
  /** Himmel und Sonne, für die gerade gerechnet wird */
  private job: { sky: Mood['sky']; sun: THREE.Vector3; step: number } | null = null;
  private wanted: { sky: Mood['sky']; sun: THREE.Vector3 } | null = null;
  private key: string;

  constructor(sky: Mood['sky'], sun: THREE.Vector3) {
    this.table = skyTable(sky, sun);
    this.coefficients = skyIrradiance(sky, sun).coefficients;
    this.next = new Uint16Array(SIZE.width * SIZE.height * 4);
    this.key = keyOf(sky, sun);
  }

  /** Dieser Himmel soll gelten. Gleicht er dem jetzigen, geschieht nichts. */
  want(sky: Mood['sky'], sun: THREE.Vector3): void {
    const key = keyOf(sky, sun);
    if (key === this.key) return;
    this.key = key;
    this.wanted = { sky: structuredClone(sky), sun: sun.clone() };
  }

  /** Einmal je Bild; `all` rechnet alles sofort. Sagt, ob jetzt ein neuer Himmel gilt. */
  update(all = false): boolean {
    if (all && this.wanted) this.job = null;
    if (!this.job) {
      if (!this.wanted) return false;
      this.job = { ...this.wanted, step: 0 };
      this.wanted = null;
      this.sum.zero();
    }
    const { job } = this;
    do {
      const share = (rows: number, step: number) => Math.round((rows * step) / STEPS);
      fillRows(this.next, job.sky, job.sun, share(SIZE.height, job.step), share(SIZE.height, job.step + 1));
      addRows(this.sum, job.sky, job.sun, share(IRRADIANCE.rows, job.step), share(IRRADIANCE.rows, job.step + 1));
      job.step++;
    } while (all && job.step < STEPS);
    if (job.step < STEPS) return false;
    this.job = null;
    (this.table.image.data as unknown as Uint16Array).set(this.next);
    this.table.needsUpdate = true;
    this.coefficients.forEach((c, i) => c.copy(this.sum.coefficients[i]!));
    return true;
  }

  dispose(): void {
    this.table.dispose();
  }
}

/** Ab der dritten Nachkommastelle sieht man der Sonne nicht an, dass sie gewandert ist. */
const keyOf = (sky: Mood['sky'], sun: THREE.Vector3): string => JSON.stringify(sky) + sun.toArray().map((v) => v.toFixed(3)).join();
