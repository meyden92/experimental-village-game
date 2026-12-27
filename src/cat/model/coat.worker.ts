/** Mischt Felltexturen neben dem Spiel, damit es beim Verstellen im Katzen-Editor weiterläuft. */
import type { CatLook } from '../look.ts';
import { mixCoat, readMaps, type CoatMaps } from './coat-mix.ts';

export interface CoatJob {
  id: number;
  path: string;
  look: CatLook;
}
export type CoatResult = { id: number; image: ImageBitmap } | { id: number; error: string };

let maps: Promise<CoatMaps> | null = null;

async function pixels(url: string): Promise<ImageData> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  image.close();
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height);
}

async function load(path: string): Promise<CoatMaps> {
  const [coat, patterns] = await Promise.all([pixels(`${path}coat.webp`), pixels(`${path}muster.webp`)]);
  return readMaps(coat.data, patterns.data, coat.width);
}

addEventListener('message', async ({ data: { id, path, look } }: MessageEvent<CoatJob>) => {
  try {
    maps ??= load(path);
    const ready = await maps;
    const canvas = new OffscreenCanvas(ready.size, ready.size);
    const context = canvas.getContext('2d')!;
    const image = context.createImageData(ready.size, ready.size);
    mixCoat(ready, look, image.data);
    context.putImageData(image, 0, 0);
    const bitmap = canvas.transferToImageBitmap();
    postMessage({ id, image: bitmap } satisfies CoatResult, { transfer: [bitmap] });
  } catch (error) {
    maps = null;
    postMessage({ id, error: String(error) } satisfies CoatResult);
  }
});
