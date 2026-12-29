import * as THREE from 'three/webgpu';
import { GROUND_LAYERS } from '../core/texture-sets.ts';
import { loadTexture } from '../core/textures.ts';

/** Reihenfolge = Ebene in den Texturstapeln. */
export const LAYERS = GROUND_LAYERS;
export type Layer = (typeof LAYERS)[number];
export const layerIndex = (name: Layer): number => LAYERS.indexOf(name);
/** Mittlere Helligkeit aller Farbbilder, siehe tools/plants/ground_textures.py */
export const TEXTURE_MEAN = 0.3;

export interface GroundTextures {
  color: THREE.Texture;
  normal: THREE.Texture;
  noise: THREE.DataTexture;
}

let shared: Promise<GroundTextures> | null = null;

/** Einmal geladen, von Boden, Gras und Pflanzen gemeinsam genutzt. */
export function groundTextures(): Promise<GroundTextures> {
  shared ??= Promise.all([
    loadTexture('ground-color'),
    loadTexture('ground-normal'),
  ]).then(([color, normal]) => ({ color, normal, noise: groundNoise() }));
  return shared;
}

let noise: THREE.DataTexture | null = null;
/** Allein für alles, was nur den Wind braucht und nicht auf die großen Texturen warten soll */
export const groundNoise = (): THREE.DataTexture => (noise ??= noiseTexture());

/** Vier unabhängige weiche Rauschfelder, nahtlos wiederholbar, Mittel 0,5. */
function noiseTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let seed = 1337;
  const random = () => ((seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0) >>> 0) / 4294967296;
  for (let channel = 0; channel < 4; channel++) {
    const field = new Float32Array(size * size);
    let total = 0;
    for (let cells = 8, weight = 1; cells <= 128; cells *= 2, weight *= 0.5) {
      const grid = Float32Array.from({ length: cells * cells }, random);
      const at = (c: number, r: number) => grid[(r % cells) * cells + (c % cells)]!;
      const step = size / cells;
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          const x = c / step, y = r / step;
          const c0 = Math.floor(x), r0 = Math.floor(y);
          const fx = (x - c0) ** 2 * (3 - 2 * (x - c0)), fy = (y - r0) ** 2 * (3 - 2 * (y - r0));
          const top = at(c0, r0) + fx * (at(c0 + 1, r0) - at(c0, r0));
          const low = at(c0, r0 + 1) + fx * (at(c0 + 1, r0 + 1) - at(c0, r0 + 1));
          field[r * size + c]! += weight * (top + fy * (low - top));
        }
      }
      total += weight;
    }
    field.forEach((v, i) => (data[i * 4 + channel] = Math.min(Math.max((v / total - 0.5) * 1.7 + 0.5, 0), 1) * 255));
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}
