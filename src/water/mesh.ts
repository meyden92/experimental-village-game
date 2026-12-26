/** Dateiformat von public/water/lakes.bin: Zahl der Ecken und Indizes, Ecken als x, y, z und Abstand vom Ufer, Indizes. */
export function packMesh(vertices: Float32Array, index: Uint32Array): ArrayBuffer {
  const out = new ArrayBuffer(8 + vertices.byteLength + index.byteLength);
  new Uint32Array(out, 0, 2).set([vertices.length / 4, index.length]);
  new Float32Array(out, 8, vertices.length).set(vertices);
  new Uint32Array(out, 8 + vertices.byteLength).set(index);
  return out;
}

export function unpackMesh(data: ArrayBuffer): { vertices: Float32Array; index: Uint32Array } {
  const [count, indices] = new Uint32Array(data, 0, 2) as unknown as [number, number];
  return { vertices: new Float32Array(data, 8, count * 4), index: new Uint32Array(data, 8 + count * 16, indices) };
}
