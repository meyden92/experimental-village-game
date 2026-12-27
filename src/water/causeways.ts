import causeways from '../../data/causeways.json' with { type: 'json' };
import { TERRAIN_SAMPLES, TILE_SIZE, type TileIndex } from '../world/grid.ts';

/** Trägt die Fahrbahn großer Straßen über einen Graben (data/causeways.json: Mittellinie als x, z, Höhe und halbe Breite). */
export function raiseCauseways(heights: Float32Array, { ix, iz }: TileIndex): Float32Array {
  for (const { line, half } of causeways) {
    const [[ax, az, ah], [bx, bz, bh]] = line as [[number, number, number], [number, number, number]];
    const [dx, dz] = [bx - ax, bz - az];
    const long = Math.hypot(dx, dz);
    const span = (a: number, b: number, zero: number) => [Math.max(Math.ceil(Math.min(a, b) - half - zero), 0), Math.min(Math.floor(Math.max(a, b) + half - zero), TERRAIN_SAMPLES - 1)] as const;
    const [x0, x1] = span(ax, bx, ix * TILE_SIZE);
    const [z0, z1] = span(az, bz, iz * TILE_SIZE);
    for (let row = z0; row <= z1; row++) {
      for (let col = x0; col <= x1; col++) {
        const [px, pz] = [ix * TILE_SIZE + col - ax, iz * TILE_SIZE + row - az];
        const along = (px * dx + pz * dz) / long;
        if (along < 0 || along > long || Math.abs(px * dz - pz * dx) / long > half) continue;
        const i = row * TERRAIN_SAMPLES + col;
        heights[i] = Math.max(heights[i]!, ah + ((bh - ah) * along) / long);
      }
    }
  }
  return heights;
}
