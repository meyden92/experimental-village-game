import { GROUND_PIXELS } from './grid.ts';

/** Macht aus ground.png die reinen Bodenarten, abseits des Hauptthreads. */
const canvas = new OffscreenCanvas(GROUND_PIXELS, GROUND_PIXELS);
const context = canvas.getContext('2d', { willReadFrequently: true })!;

self.onmessage = async ({ data }: MessageEvent<{ id: number; file: Blob }>) => {
  try {
    const bitmap = await createImageBitmap(data.file, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const rgba = context.getImageData(0, 0, GROUND_PIXELS, GROUND_PIXELS).data;
    const classes = new Uint8Array(GROUND_PIXELS * GROUND_PIXELS);
    for (let i = 0; i < classes.length; i++) classes[i] = rgba[i * 4]!;
    self.postMessage({ id: data.id, classes }, { transfer: [classes.buffer] });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error) });
  }
};
