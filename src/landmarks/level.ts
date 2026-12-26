import { TERRAIN_SAMPLES, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import places from './orte.json' with { type: 'json' };

/**
 * Das amtliche Geländemodell enthält Treppen und Podeste der Wahrzeichen als weiche Hügel.
 * Hier wird der Boden dort auf die Höhe des Vorplatzes gesenkt, nie angehoben.
 */
export function levelTerrain(heights: Float32Array, { ix, iz }: TileIndex): Float32Array {
  for (const { position, rotationY, level } of places) {
    const [px, py, pz] = position as [number, number, number];
    const [cos, sin] = [Math.cos(rotationY), Math.sin(rotationY)];
    for (const [x0, x1, z0, z1, top] of level as [number, number, number, number, number][]) {
      const reach = Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1)) + 1;
      const at = (v: number) => Math.min(Math.max(v, 0), TERRAIN_SAMPLES - 1);
      const [left, near] = [px - ix * TILE_SIZE, pz - iz * TILE_SIZE];
      for (let row = at(Math.ceil(near - reach)); row <= at(near + reach); row++) {
        for (let col = at(Math.ceil(left - reach)); col <= at(left + reach); col++) {
          const [dx, dz] = [col - left, row - near];
          const [x, z] = [dx * cos - dz * sin, dx * sin + dz * cos];
          if (x < x0 || x > x1 || z < z0 || z > z1) continue;
          const i = row * TERRAIN_SAMPLES + col;
          heights[i] = Math.min(heights[i]!, py + top);
        }
      }
    }
  }
  return heights;
}
