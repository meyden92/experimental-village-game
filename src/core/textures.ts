import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { startKey, TEXTURE_FOLDER, TEXTURE_SETS, type TextureIndex, type TextureSet } from './texture-sets.ts';

/**
 * Lädt die Texturen aus texture-sets.ts, gepackt oder aus den Bildern. Gepackt behält die Grafikkarte sie in
 * Blöcken von 4x4 Bildpunkten: ein Viertel des Speichers, und jeder Zugriff liest weniger.
 *
 * Im Spiel laden zuerst alle kleinen Fassungen gleichzeitig (`preloadTextures`). `sharpenTextures` holt danach die
 * großen, sobald sonst nichts mehr auf eine Datei wartet. Prüfbilder und Messungen laden gleich die großen.
 */

const BASE = import.meta.env.BASE_URL;
/** Fertige Blöcke entstehen in Workern aus den Dateien. */
const WORKERS = 4;

interface Packed {
  map: THREE.Texture;
  /** Datei mit allen Bildpunkten, falls `map` nur die kleine Fassung ist */
  full: string | null;
}

let loader: KTX2Loader | null = null;
let index: Promise<TextureIndex> | null = null;
/** Im Voraus begonnene kleine Fassungen, bis jemand sie abholt */
const early = new Map<string, Promise<Packed | null>>();
let startSmall = false;
/** Texturen, die noch in der kleinen Fassung zu sehen sind */
const blurred: { map: THREE.Texture; file: string }[] = [];
/** Diese werden zuerst scharf: Hof und Häuser am Startpunkt, dann der Boden und die Häuser überall. */
const SHARP_FIRST = ['yard-mask', 'house-19-mask', 'house-mask', 'ground-color', 'ground-normal', 'houses-albedo', 'houses-surface'];
/** Während eine Textur entpackt wird, lädt schon die nächste. */
const SHARP_AT_ONCE = 2;

/** Einmal nach dem Start der Grafik. Kann sie keine der beiden Blockarten, bleibt es bei den Bildern. */
export function setupTextures(renderer: THREE.WebGPURenderer): void {
  if (!renderer.hasFeature('texture-compression-astc') && !renderer.hasFeature('texture-compression-bc')) return;
  loader = new KTX2Loader().setWorkerLimit(WORKERS).detectSupport(renderer);
}

// Ohne die Datei antwortet der Entwicklungsserver mit der Startseite, darum zählt nur gültiges JSON.
const readIndex = (): Promise<TextureIndex> =>
  (index ??= fetch(`${BASE}${TEXTURE_FOLDER}/index.json`).then((r) => r.json() as Promise<TextureIndex>).catch(() => ({})));

/** `null`, wenn es zu dieser Textur keine passende gepackte Datei gibt. */
async function loadPacked(id: string): Promise<Packed | null> {
  if (!loader) return null;
  const files = await readIndex();
  const [full, small] = [files[id], startSmall ? files[startKey(id)] : undefined];
  if (!full) return null;
  const map = await loader.loadAsync(`${BASE}${TEXTURE_FOLDER}/${small ?? full}`);
  return { map, full: small ? full : null };
}

/** Beginnt mit allen Texturen zugleich, statt dass jede wartet, bis ihr Baustein an der Reihe ist. */
export function preloadTextures(): void {
  startSmall = true;
  if (!loader) return;
  for (const id of Object.keys(TEXTURE_SETS)) {
    const job = loadPacked(id);
    // Einen Fehler sieht, wer die Textur abholt.
    job.catch(() => {});
    early.set(id, job);
  }
}

/** Ersetzt die kleinen Fassungen nach und nach durch die großen. Eine fehlende lässt die kleine stehen. */
export async function sharpenTextures(): Promise<void> {
  startSmall = false;
  if (!loader) return;
  const source = loader.setPriority('low');
  const rank = ({ map }: { map: THREE.Texture }) => (SHARP_FIRST.indexOf(map.name) + SHARP_FIRST.length + 1) % (SHARP_FIRST.length + 1);
  const waiting = blurred.splice(0).sort((a, b) => rank(a) - rank(b));
  await Promise.all(Array.from({ length: SHARP_AT_ONCE }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const { map, file } = next;
      try {
        replacePixels(map, await source.loadAsync(`${BASE}${TEXTURE_FOLDER}/${file}`));
      } catch (error) {
        console.warn(`Textur ${map.name} bleibt unscharf:`, error);
      }
    }
  }));
}

type Level = ReturnType<typeof uniform<'float', number>>;
const levels = new WeakMap<THREE.Texture, { texels: number; level: Level }[]>();
const levelWith = (map: THREE.Texture, texels: number): number => Math.max(0, Math.log2((map.image as { width: number }).width / texels));

/** Verkleinerungsstufe mit `texels` Bildpunkten Kante für `.level()`. Stimmt auch, solange noch die kleine Fassung gilt. */
export function fixedLevel(map: THREE.Texture, texels: number): Level {
  const level = uniform(levelWith(map, texels));
  levels.set(map, [...(levels.get(map) ?? []), { texels, level }]);
  return level;
}

/** Andere Bildgröße im selben Objekt: Die Materialien behalten ihre Textur, die Grafikkarte bekommt eine neue. */
export function replacePixels(map: THREE.Texture, { image, mipmaps }: THREE.Texture): void {
  map.dispose();
  map.image = image;
  map.mipmaps = mipmaps;
  map.needsUpdate = true;
  for (const { texels, level } of levels.get(map) ?? []) level.value = levelWith(map, texels);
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
  const packed = await (early.get(id) ?? loadPacked(id));
  early.delete(id);
  const map = packed?.map ?? (await loadImages(set));
  map.name = id;
  map.colorSpace = set.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.wrapS = map.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = !packed;
  map.anisotropy = anisotropy;
  map.onUpdate = () => dropPixels(map);
  if (packed?.full) blurred.push({ map, file: packed.full });
  return map;
}
