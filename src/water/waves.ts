import * as THREE from 'three/webgpu';
import { positionWorld, texture, time, vec2 } from 'three/tsl';
import { quality } from '../core/quality.ts';
import { causticSheet, packCaustic } from './caustics.ts';
import { rippleLean } from './ripples.ts';

/** Kachelbare Wellen: Kantenlänge in Pixeln, Zahl der Teilwellen, längste Teilwelle je Kachel */
const SHEET = { size: 256, waves: 60, highest: 26, seed: 11 };
/** Zwei Lagen: Kachelgröße (m), Zug (m/s) nach Ost und Süd, größte Neigung */
const LAYERS = [
  { size: 7.3, drift: [0.21, 0.09], tilt: 0.022 },
  { size: 2.9, drift: [-0.12, 0.15], tilt: 0.016 },
] as const;

/** Neigung der Wasserfläche als Bild, eine Summe von Sinuswellen mit ganzer Zahl von Perioden */
function waveSheet(): THREE.DataTexture {
  const { size, waves, highest } = SHEET;
  let seed = SHEET.seed;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const slopes = new Float32Array(size * size * 2);
  for (let i = 0; i < waves; i++) {
    const count = 2 + (highest - 2) * random() ** 1.6;
    // Der Wind gibt eine Hauptrichtung vor.
    const angle = 0.5 + (random() - 0.5) * 2.4;
    const [kx, kz] = [Math.round(Math.cos(angle) * count), Math.round(Math.sin(angle) * count)];
    const length = Math.hypot(kx, kz) || 1;
    const phase = random() * 2 * Math.PI;
    for (let row = 0, k = 0; row < size; row++) {
      for (let col = 0; col < size; col++, k += 2) {
        const lean = Math.cos(((kx * col + kz * row) / size) * 2 * Math.PI + phase) / Math.sqrt(length);
        slopes[k]! += (kx / length) * lean;
        slopes[k + 1]! += (kz / length) * lean;
      }
    }
  }
  const most = slopes.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const pixels = new Uint8Array(size * size * 4).fill(255);
  for (let i = 0; i < size * size; i++) for (const c of [0, 1]) pixels[i * 4 + c] = Math.round((slopes[i * 2 + c]! / most) * 127 + 128);
  // Das Lichtnetz fährt im Blaukanal mit: Dem klaren Wasser bleibt sonst keine der 16 Texturen frei, die WebGPU je Shader erlaubt.
  if (quality.name !== 'mac') causticSheet(size).forEach((v, i) => (pixels[i * 4 + 2] = packCaustic(v)));
  const map = new THREE.DataTexture(pixels, size, size);
  map.name = 'Wellen';
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

let sheet: THREE.DataTexture | null = null;
/** rg die Neigung, b das Lichtnetz */
export const sheetMap = (): THREE.DataTexture => (sheet ??= waveSheet());

/** Neigung der Wellen nach Ost und Süd, Aufruf innerhalb einer `Fn`. In der Ferne mitteln die kleineren Stufen des Bildes sie weg. */
export function waveLean(distance: THREE.Node<'float'>, spot: THREE.Node<'vec3'> = positionWorld): THREE.Node<'vec2'> {
  let sum: THREE.Node<'vec2'> = vec2(0);
  for (const { size, drift, tilt } of LAYERS) {
    const at = spot.xz.add(vec2(...drift).mul(time)).div(size);
    // Feste Stufe statt Ableitungen: Die Bildeffekte lesen in einem Zweig.
    const level = distance.mul((SHEET.size / size) * 0.0016).max(1).log2();
    sum = sum.add(texture(sheetMap(), at).level(level).rg.sub(128 / 255).mul(2 * tilt));
  }
  return sum.add(rippleLean(spot, distance));
}
