import { describe, expect, it } from 'vitest';
import places from '../src/props/pylons.json';
import { clearPylons } from '../src/world/clear-pylons.ts';
import type { Tile } from '../src/world/schema.ts';

const [[ax, , az], [bx, , bz]] = places.towers as [number[], number[]] as [[number, number, number], [number, number, number]];

describe('Hochspannungsleitungen', () => {
  it('nennen in jeder Linie nur vorhandene Masten in glaubhaftem Abstand', () => {
    for (const line of places.lines) {
      for (const [i, to] of line.slice(1).entries()) {
        const [a, b] = [places.towers[line[i]!]!, places.towers[to]!];
        const span = Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!);
        expect(span, `${line[i]} bis ${to}`).toBeGreaterThan(20);
        expect(span, `${line[i]} bis ${to}`).toBeLessThan(500);
      }
    }
  });

  it('haben keinen Baum im Mast und nur niedrige unter den Seilen', () => {
    const tree = (x: number, z: number, h: number) => ({ x, y: 0, z, h, r: 3, type: 'deciduous' });
    const middle = [(ax + bx) / 2, (az + bz) / 2] as const;
    const tile = { trees: [tree(ax + 2, az, 24), tree(...middle, 20), tree(...middle, 5), tree(middle[0], middle[1] + 40, 20)], hedges: [] } as unknown as Tile;
    expect(clearPylons(tile).trees.map((t) => t.h)).toEqual([9, 5, 20]);
  });
});
