import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Hedge } from '../world/schema.ts';
import { drift } from './drift.ts';
import { KIND } from './kinds.ts';

/** Erde unter Hecken und der Abstand zu ihrer Außenkante. Läuft auch im Worker, deshalb ohne three.js. */

const N = GROUND_PIXELS;
const PER = N / TILE_SIZE;

export type Stretch = readonly [ax: number, az: number, bx: number, bz: number, half: number];
export const stretches = (hedges: readonly Hedge[]): Stretch[] => hedges.flatMap(({ line, w }) =>
  line.slice(1).map(([bx, , bz], i): Stretch => [line[i]![0], line[i]![2], bx, bz, Math.max(w, 0.45) / 2]));
export const near = (all: readonly Stretch[], x: number, z: number, reach: number): Stretch[] =>
  all.filter(([ax, az, bx, bz, half]) => {
    const r = reach + half;
    return Math.max(ax, bx) > x - r && Math.min(ax, bx) < x + r && Math.max(az, bz) > z - r && Math.min(az, bz) < z + r;
  });

/** Meter bis zur Außenkante der nächsten Hecke, darunter negativ */
export function besideHedge(all: readonly Stretch[], x: number, z: number): number {
  let best = Infinity;
  for (const [ax, az, bx, bz, half] of all) {
    const [ux, uz] = [bx - ax, bz - az];
    const t = Math.min(Math.max(((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz || 1), 0), 1);
    best = Math.min(best, Math.hypot(x - ax - ux * t, z - az - uz * t) - half);
  }
  return best;
}

/** Legt Erde unter die Hecken, mit ungleichem Rand. Fahrbahnen und Wasser bleiben. */
export function soilUnderHedges(kinds: Uint8Array, { ix, iz }: TileIndex, hedges: readonly Hedge[]): void {
  const [x0, z0] = [ix * TILE_SIZE, iz * TILE_SIZE];
  for (const stretch of stretches(hedges)) {
    const [ax, az, bx, bz, half] = stretch;
    const cell = (v: number) => Math.min(Math.max(Math.floor(v * PER), 0), N);
    for (let r = cell(Math.min(az, bz) - half - 0.3 - z0); r < cell(Math.max(az, bz) + half + 0.3 - z0); r++) {
      for (let c = cell(Math.min(ax, bx) - half - 0.3 - x0); c < cell(Math.max(ax, bx) + half + 0.3 - x0); c++) {
        const kind = kinds[r * N + c]!;
        if (kind === KIND.asphalt || kind === KIND.water || kind === KIND.bed) continue;
        const [x, z] = [x0 + (c + 0.5) / PER, z0 + (r + 0.5) / PER];
        if (besideHedge([stretch], x, z) < (drift(x, z, 0.7) - 0.5) * 0.3) kinds[r * N + c] = KIND.soil;
      }
    }
  }
}
