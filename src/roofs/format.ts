/**
 * Mündungen aller Schornsteine und Unterkanten aller Dachrinnen im Ort: public/roofs/roofs.bin.
 * Zwei Uint32 mit den Anzahlen, danach Float32: je Schornstein x, y, z, je Rinne x, z, x, z ihrer Enden und y.
 */
export interface RoofFile {
  chimneys: Float32Array;
  gutters: Float32Array;
}
export const CHIMNEY_SIZE = 3;
export const GUTTER_SIZE = 5;

export function encodeRoofs({ chimneys, gutters }: RoofFile): Uint8Array {
  const bytes = new Uint8Array(8 + chimneys.byteLength + gutters.byteLength);
  new Uint32Array(bytes.buffer, 0, 2).set([chimneys.length / CHIMNEY_SIZE, gutters.length / GUTTER_SIZE]);
  const values = new Float32Array(bytes.buffer, 8);
  values.set(chimneys);
  values.set(gutters, chimneys.length);
  return bytes;
}

export function decodeRoofs(buffer: ArrayBuffer): RoofFile {
  const [chimneys, gutters] = new Uint32Array(buffer, 0, 2) as unknown as [number, number];
  const start = 8 + chimneys * CHIMNEY_SIZE * 4;
  return { chimneys: new Float32Array(buffer, 8, chimneys * CHIMNEY_SIZE), gutters: new Float32Array(buffer, start, gutters * GUTTER_SIZE) };
}
