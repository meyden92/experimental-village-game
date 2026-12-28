import { describe, expect, it } from 'vitest';
import list from '../data/laubbaeume.json';
import { withBroadleaves } from '../src/world/broadleaves.ts';
import type { Tile } from '../src/world/schema.ts';

describe('Laubbäume statt Nadelbäume', () => {
  it('ändert nur die Art der Bäume aus der Liste', () => {
    const [x, z] = list[0]!;
    const own = { x, y: 0, z, h: 12, r: 4, type: 'conifer' };
    const other = { ...own, x: x! + 3 };
    const { trees } = withBroadleaves({ trees: [own, other] } as unknown as Tile);
    expect(trees).toEqual([{ ...own, type: 'deciduous' }, other]);
  });
});
