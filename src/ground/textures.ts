import * as THREE from 'three/webgpu';

const ROOT = `${import.meta.env.BASE_URL}ground/`;
const SIZE = 1024;

/** Bilder in public/ground/, Reihenfolge = Ebene in den Texturstapeln. */
export const LAYERS = [
  'asphalt',
  'asphalt-fine',
  'slabs',
  'pavers',
  'pavers-bone',
  'gravel',
  'gravel-fine',
  'soil',
  'peat',
  'lawn',
  'meadow',
  'leaves',
  'cobbles',
  'concrete',
  'limestone',
  'pebbles',
  'slab-grey',
  'slab-red',
  'moss',
] as const;
export type Layer = (typeof LAYERS)[number];
export const layerIndex = (name: Layer): number => LAYERS.indexOf(name);
/** Mittlere Helligkeit aller Farbbilder, siehe tools/plants/ground_textures.py */
export const TEXTURE_MEAN = 0.3;

export async function loadPixels(url: string, size: number): Promise<Uint8ClampedArray> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();
  return context.getImageData(0, 0, size, size).data;
}

/** `alphaUrls`: graue Bilder, die zur Deckung der Ebenen werden. */
export async function loadStack(urls: readonly string[], size: number, srgb: boolean, alphaUrls?: readonly string[]): Promise<THREE.DataArrayTexture> {
  const data = new Uint8Array(size * size * 4 * urls.length);
  await Promise.all(urls.map(async (url, i) => {
    const [pixels, alpha] = await Promise.all([loadPixels(url, size), alphaUrls && loadPixels(alphaUrls[i]!, size)]);
    if (alpha) for (let k = 0; k < alpha.length; k += 4) pixels[k + 3] = alpha[k]!;
    data.set(pixels, i * size * size * 4);
  }));
  const stack = new THREE.DataArrayTexture(data, size, size, urls.length);
  stack.format = THREE.RGBAFormat;
  stack.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  stack.wrapS = stack.wrapT = THREE.RepeatWrapping;
  stack.minFilter = THREE.LinearMipmapLinearFilter;
  stack.magFilter = THREE.LinearFilter;
  stack.generateMipmaps = true;
  stack.anisotropy = 8;
  stack.needsUpdate = true;
  return stack;
}

export interface GroundTextures {
  color: THREE.DataArrayTexture;
  normal: THREE.DataArrayTexture;
  noise: THREE.DataTexture;
}

let shared: Promise<GroundTextures> | null = null;

/** Einmal geladen, von Boden, Gras und Pflanzen gemeinsam genutzt. */
export function groundTextures(): Promise<GroundTextures> {
  shared ??= Promise.all([
    loadStack(LAYERS.map((name) => `${ROOT}${name}_c.webp`), SIZE, true),
    loadStack(LAYERS.map((name) => `${ROOT}${name}_n.webp`), SIZE, false),
  ]).then(([color, normal]) => ({ color, normal, noise: noiseTexture() }));
  return shared;
}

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
