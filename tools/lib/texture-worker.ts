/** Packt eine Ebene einer Textur samt allen Verkleinerungen in UASTC-Blöcke. Läuft im Worker, siehe textures.ts. */
import { parentPort } from 'node:worker_threads';
import { join } from 'node:path';
import { read } from 'ktx-parse';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';
import type { TextureSet } from '../../src/core/texture-sets.ts';

export interface LayerJob {
  root: string;
  set: TextureSet;
  layer: number;
}

/** Sorgfalt des Packers, 0 bis 4. Stufe 2 dauert viermal so lange und trifft die Bilder nur um 0,3 dB besser. */
const QUALITY = 1;
/** Der Packer nimmt höchstens 12 Millionen Bildpunkte auf einmal. */
const MOST_ROWS = 2048;

export async function pixelsOf({ root, set, layer }: LayerJob): Promise<Uint8Array> {
  const { size, sheet } = set;
  const cut = async (file: string) => {
    const image = sharp(join(root, 'public', file), { limitInputPixels: false });
    if (sheet) {
      const { width, height } = await image.metadata();
      if (width !== sheet.columns * size || height !== sheet.rows * size) throw new Error(`${file}: ${width}x${height} passt nicht zu ${sheet.columns}x${sheet.rows} Ebenen von ${size}`);
      image.extract({ left: (layer % sheet.columns) * size, top: Math.floor(layer / sheet.columns) * size, width: size, height: size });
    }
    const { data, info } = await image.toColorspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (info.width !== size || info.height !== size || info.channels !== 4) throw new Error(`${file}: ${info.width}x${info.height}, erwartet ${size}x${size}`);
    return new Uint8Array(data);
  };
  const pick = (files: readonly string[]) => files[sheet ? 0 : layer]!;
  const pixels = await cut(pick(set.images));
  if (set.alpha) {
    const cover = await cut(pick(set.alpha));
    for (let i = 0; i < cover.length; i += 4) pixels[i + 3] = cover[i]!;
  }
  return pixels;
}

const toLinear = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const toSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255;

/** Halbe Kante, gemittelt wie auf der Grafikkarte: Farben als Lichtmenge. Uint8ClampedArray rundet selbst. */
export function halve(from: Uint8Array | Uint8ClampedArray, size: number, srgb: boolean): Uint8ClampedArray {
  const half = size / 2;
  const to = new Uint8ClampedArray(half * half * 4);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const a = (y * 2 * size + x * 2) * 4;
      const four = [a, a + 4, a + size * 4, a + size * 4 + 4] as const;
      for (let c = 0; c < 4; c++) {
        const [p, q, r, s] = [from[four[0] + c]!, from[four[1] + c]!, from[four[2] + c]!, from[four[3] + c]!];
        to[(y * half + x) * 4 + c] = srgb && c < 3 ? toSrgb((toLinear[p]! + toLinear[q]! + toLinear[r]! + toLinear[s]!) / 4) : (p + q + r + s) / 4;
      }
    }
  }
  return to;
}

async function pack(pixels: Uint8Array | Uint8ClampedArray, size: number, srgb: boolean): Promise<Uint8Array[]> {
  const parts: Uint8Array[] = [];
  for (let top = 0; top < size; top += MOST_ROWS) {
    const height = Math.min(MOST_ROWS, size - top);
    const data = new Uint8Array(pixels.subarray(top * size * 4, (top + height) * size * 4));
    const file = await encodeToKTX2(data, {
      isUASTC: true, generateMipmap: false, needSupercompression: false, uastcLDRQualityLevel: QUALITY,
      isPerceptual: srgb, isSetKTX2SRGBTransferFunc: srgb,
      imageDecoder: () => Promise.resolve({ data, width: size, height }),
    });
    parts.push(new Uint8Array(read(file).levels[0]!.levelData));
  }
  return parts;
}

parentPort?.on('message', async (job: LayerJob) => {
  try {
    const { set } = job;
    const levels: Uint8Array[] = [];
    let pixels: Uint8Array | Uint8ClampedArray = await pixelsOf(job);
    for (let { size } = set; ; size /= 2) {
      levels.push(new Uint8Array(Buffer.concat(await pack(pixels, size, set.srgb))));
      if (size === 1) break;
      pixels = halve(pixels, size, set.srgb);
    }
    parentPort!.postMessage({ levels }, levels.map((level) => level.buffer as ArrayBuffer));
  } catch (error) {
    parentPort!.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
});
