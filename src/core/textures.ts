import * as THREE from 'three/webgpu';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { TEXTURE_FOLDER, TEXTURE_SETS, type TextureIndex, type TextureSet } from './texture-sets.ts';

/**
 * Lädt die Texturen aus texture-sets.ts, gepackt oder aus den Bildern. Gepackt behält die Grafikkarte sie in
 * Blöcken von 4x4 Bildpunkten: ein Viertel des Speichers, und jeder Zugriff liest weniger.
 */

const BASE = import.meta.env.BASE_URL;
/** Fertige Blöcke entstehen in Workern aus den Dateien. */
const WORKERS = 4;

let loader: KTX2Loader | null = null;
let index: Promise<TextureIndex> | null = null;

/** Einmal nach dem Start der Grafik. Kann sie keine der beiden Blockarten, bleibt es bei den Bildern. */
export function setupTextures(renderer: THREE.WebGPURenderer): void {
  if (!renderer.hasFeature('texture-compression-astc') && !renderer.hasFeature('texture-compression-bc')) return;
  loader = new KTX2Loader().setWorkerLimit(WORKERS).detectSupport(renderer);
}

/** `null`, wenn es zu dieser Textur keine passende gepackte Datei gibt. */
async function loadPacked(id: string): Promise<THREE.Texture | null> {
  if (!loader) return null;
  // Ohne die Datei antwortet der Entwicklungsserver mit der Startseite, darum zählt nur gültiges JSON.
  index ??= fetch(`${BASE}${TEXTURE_FOLDER}/index.json`).then((r) => r.json() as Promise<TextureIndex>).catch(() => ({}));
  const file = (await index)[id];
  return file ? loader.loadAsync(`${BASE}${TEXTURE_FOLDER}/${file}`) : null;
}

export async function loadPixels(url: string, width?: number, height = width): Promise<ImageData> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const context = new OffscreenCanvas(width ?? bitmap.width, height ?? bitmap.height).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0, context.canvas.width, context.canvas.height);
  bitmap.close();
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height);
}

async function loadImages({ images, alpha, size: full, looseSize: size = full, sheet, single }: TextureSet): Promise<THREE.Texture> {
  // Der Umweg über eine Zeichenfläche verfälscht Farben unter durchsichtigen Stellen, Bilder mit eigener Deckung laden direkt.
  if (single && !alpha) {
    const map = await new THREE.TextureLoader().loadAsync(`${BASE}${images[0]}`);
    map.flipY = false;
    return map;
  }
  const { columns, rows } = sheet ?? { columns: 1, rows: 1 };
  const [width, height] = [columns * size, rows * size];
  const count = sheet ? columns * rows : images.length;
  const layer = size * size * 4;
  const data = new Uint8Array(count * layer);
  await Promise.all(images.map(async (image, i) => {
    const [color, cover] = await Promise.all([image, alpha?.[i]].map((file) => (file ? loadPixels(`${BASE}${file}`, width, height) : null)));
    const pixels = color!.data;
    // Deckung kommt aus einem eigenen Bild, weil WebP Farben unter durchsichtigen Stellen verwirft.
    if (cover) for (let k = 0; k < pixels.length; k += 4) pixels[k + 3] = cover.data[k]!;
    if (columns === 1) return data.set(pixels, i * layer);
    for (let y = 0; y < height; y++) {
      for (let c = 0; c < columns; c++) {
        const from = (y * width + c * size) * 4;
        const target = (Math.floor(y / size) * columns + c) * layer + (y % size) * size * 4;
        data.set(pixels.subarray(from, from + size * 4), target);
      }
    }
  }));
  const map = single ? new THREE.DataTexture(data, size, size) : new THREE.DataArrayTexture(data, size, size, count);
  map.needsUpdate = true;
  return map;
}

/**
 * Wirft die Bildpunkte im Arbeitsspeicher weg, sobald die Grafikkarte sie hat. Sonst liegt jede Textur doppelt im
 * Speicher, zusammen mehrere hundert MB. Größe und Zahl der Verkleinerungen bleiben stehen, three.js liest sie weiter.
 */
export function dropPixels(map: THREE.Texture): void {
  for (const level of [map.image, ...(map.mipmaps ?? [])] as ({ data?: unknown } | null)[]) if (level && ArrayBuffer.isView(level.data)) level.data = null;
}

/** Fertig zum Zeichnen: scharf bei flachem Blick, mit weichen Übergängen zwischen den Verkleinerungen. */
export async function loadTexture(id: string, { repeat = true, anisotropy = 8 } = {}): Promise<THREE.Texture> {
  const set = TEXTURE_SETS[id];
  if (!set) throw new Error(`Textur "${id}" fehlt in texture-sets.ts`);
  const packed = await loadPacked(id);
  const map = packed ?? (await loadImages(set));
  map.name = id;
  map.colorSpace = set.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.wrapS = map.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = !packed;
  map.anisotropy = anisotropy;
  map.onUpdate = () => dropPixels(map);
  return map;
}
