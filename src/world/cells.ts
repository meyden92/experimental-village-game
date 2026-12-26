import { TILE_SIZE } from './grid.ts';
import type { Cell, Level } from './layer.ts';
import type { TileEntry } from './schema.ts';

/** Erst so viel weiter weg wird gröber gestellt, sonst wechselt die Stufe an der Grenze hin und her. */
const HYSTERESIS = { factor: 1.08, meters: 6 };

/** Abstand eines Punkts zu einem Quadrat, 0 im Inneren. */
export function distanceToSquare(px: number, pz: number, x: number, z: number, size: number): number {
  const dx = Math.max(x - px, 0, px - x - size);
  const dz = Math.max(z - pz, 0, pz - z - size);
  return Math.hypot(dx, dz);
}

export function splitTile(entry: TileEntry, size: number): Cell[] {
  const cells: Cell[] = [];
  const n = TILE_SIZE / size;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const x = entry.ix * TILE_SIZE + col * size;
      const z = entry.iz * TILE_SIZE + row * size;
      cells.push({
        id: n === 1 ? entry.id : `${entry.id}/${col}_${row}`,
        entry,
        x,
        z,
        size,
        contains: (px, pz) => px >= x && px < x + size && pz >= z && pz < z + size,
      });
    }
  }
  return cells;
}

/** Stufe für eine Entfernung, null jenseits der letzten. `current` ist die Stufe, die gerade gilt. */
export function levelFor(levels: readonly Level[], distance: number, current: number | null): number | null {
  const wanted = levels.findIndex((l) => distance <= l.until);
  const target = wanted < 0 ? null : wanted;
  if (current === null || (target !== null && target <= current)) return target;
  const limit = levels[current]!.until;
  return distance <= limit * HYSTERESIS.factor + HYSTERESIS.meters ? current : target;
}
