import { TERRAIN_SAMPLES, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import pads from '../../data/pads.json' with { type: 'json' };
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
  levelPads(heights, { ix, iz });
  return heights;
}

/** Mitte, Drehung in Grad, Länge und Breite in Metern; `level` gibt die Höhe vor, sonst gilt die mittlere */
interface Pad {
  at: number[];
  yaw: number;
  size: number[];
  level?: number;
}

/**
 * Ebnet den Boden unter eingelassenen Becken (data/pads.json) auf seine mittlere Höhe, sonst ragt er über das Wasser.
 * Mit `level` verschwinden auch Erdhaufen, die nur noch im Höhenmodell stehen.
 */
function levelPads(heights: Float32Array, { ix, iz }: TileIndex): void {
  for (const { at, yaw, size, level } of pads as Pad[]) {
    const [x, z] = at as [number, number];
    const [length, width] = size as [number, number];
    const [left, near] = [x - ix * TILE_SIZE, z - iz * TILE_SIZE];
    const [cos, sin] = [Math.cos((yaw * Math.PI) / 180), Math.sin((yaw * Math.PI) / 180)];
    const reach = Math.hypot(length, width) / 2;
    const inside: number[] = [];
    for (let row = Math.max(Math.ceil(near - reach), 0); row <= Math.min(near + reach, TERRAIN_SAMPLES - 1); row++) {
      for (let col = Math.max(Math.ceil(left - reach), 0); col <= Math.min(left + reach, TERRAIN_SAMPLES - 1); col++) {
        const [dx, dz] = [col - left, row - near];
        if (Math.abs(dx * cos - dz * sin) <= length / 2 && Math.abs(dx * sin + dz * cos) <= width / 2) inside.push(row * TERRAIN_SAMPLES + col);
      }
    }
    const target = level ?? inside.reduce((sum, i) => sum + heights[i]!, 0) / inside.length;
    for (const i of inside) heights[i] = target;
  }
}
