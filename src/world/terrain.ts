import { TERRAIN_SAMPLES, TILE_SIZE, type TileIndex } from './grid.ts';

/** Worauf die Katze läuft. Bestimmt den Klang der Pfoten. */
export type Footing = 'asphalt' | 'stone' | 'gravel' | 'soil' | 'grass' | 'water' | 'wood' | 'tile' | 'metal';

const FOOTINGS: Record<string, Footing> = {
  building: 'stone',
  asphalt: 'asphalt',
  paving: 'stone',
  gravel: 'gravel',
  soil: 'soil',
  field: 'soil',
  bed: 'soil',
  forest: 'soil',
  lawn: 'grass',
  meadow: 'grass',
  water: 'water',
};

/** Klang zu einer Bodenart aus `groundClasses` */
export const footingOf = (groundClass: string): Footing | null => FOOTINGS[groundClass] ?? null;

/** Alles, was die Bodenhöhe an einer Stelle kennt. */
export interface Ground {
  heightAt(x: number, z: number): number;
  /** Belag aus den Bodenarten der Kachel. Fehlt er, rät der Ton anhand der Straßenkarte. */
  footingAt?(x: number, z: number): Footing | null;
  /** Ist das Wasser hier so tief, dass die Katze schwimmt? `heightAt` nennt dort die Höhe ihrer Pfoten. */
  swimsAt?(x: number, z: number): boolean;
}

/** Ebener Boden, solange keine Geländedaten geladen sind. */
export const flatGround: Ground = { heightAt: () => 0 };

/** Wandelt terrain.bin (Uint16, Little Endian) in Höhen in Metern um. */
export function decodeTerrain(
  data: ArrayBuffer,
  { heightMin, heightStep }: { heightMin: number; heightStep: number },
): Float32Array {
  const count = TERRAIN_SAMPLES * TERRAIN_SAMPLES;
  if (data.byteLength !== count * 2) {
    throw new Error(`terrain.bin hat ${data.byteLength} Bytes, erwartet sind ${count * 2}`);
  }
  const view = new DataView(data);
  const heights = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    heights[i] = heightMin + heightStep * view.getUint16(i * 2, true);
  }
  return heights;
}

/**
 * Bodenhöhe innerhalb einer Kachel, x und z in Weltmetern.
 * Rechnet auf denselben Dreiecken wie das Gelände-Mesh, wenn dessen Quads von
 * (x+1, z) nach (x, z+1) geteilt sind, wie bei PlaneGeometry. So sinken Pfoten nicht ein.
 */
export function sampleTerrain(heights: Float32Array, { ix, iz }: TileIndex, x: number, z: number): number {
  const last = TERRAIN_SAMPLES - 1;
  const u = Math.min(Math.max(x - ix * TILE_SIZE, 0), last);
  const v = Math.min(Math.max(z - iz * TILE_SIZE, 0), last);
  const col = Math.min(Math.floor(u), last - 1);
  const row = Math.min(Math.floor(v), last - 1);
  const fu = u - col;
  const fv = v - row;
  const at = (c: number, r: number) => heights[r * TERRAIN_SAMPLES + c]!;
  const ne = at(col + 1, row);
  const sw = at(col, row + 1);
  if (fu + fv <= 1) {
    const nw = at(col, row);
    return nw + fu * (ne - nw) + fv * (sw - nw);
  }
  const se = at(col + 1, row + 1);
  return se + (1 - fu) * (sw - se) + (1 - fv) * (ne - se);
}
