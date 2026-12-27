import listed from '../../data/false-solar.json' with { type: 'json' };
import type { Tile } from './schema.ts';

/**
 * Nimmt Modulfelder heraus, die keine sind: Die Kachelerkennung hält auch Schiefer, blaues Blech,
 * Glasdächer und Schatten auf Dächern dafür. data/false-solar.json nennt je Gebäude die Mitte [x, z]
 * jedes falschen Felds, von Hand am Luftbild geprüft.
 */
const FALSE_FIELDS = listed as unknown as Readonly<Record<string, readonly (readonly [number, number])[]>>;
/** Näher als so viele Meter ist dasselbe Feld gemeint. */
const SAME = 0.3;

export function withoutFalseSolar(tile: Tile): Tile {
  if (!tile.buildings.some(({ id }) => id in FALSE_FIELDS)) return tile;
  return {
    ...tile,
    buildings: tile.buildings.map((b) => {
      const wrong = FALSE_FIELDS[b.id];
      if (!wrong) return b;
      return {
        ...b,
        solar: b.solar.filter((ring) => {
          const x = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
          const z = ring.reduce((sum, p) => sum + p[2], 0) / ring.length;
          return !wrong.some(([wx, wz]) => Math.hypot(wx - x, wz - z) < SAME);
        }),
      };
    }),
  };
}
