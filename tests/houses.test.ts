import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { siteOf } from '../src/houses/context.ts';
import { planHouse, repaired, type Override } from '../src/houses/plan.ts';
import { topAt, wallsOf } from '../src/houses/walls.ts';
import type { Building, Tile } from '../src/world/schema.ts';

/** Satteldach 10 x 8 m, First entlang x, Traufe 3 m, First 7 m. */
const house: Building = {
  id: 'test', kind: 'building', use: '31001_1000', roof: 'gable', baseY: 0, eaveY: 3, ridgeY: 7,
  footprint: [[0, 0], [10, 0], [10, 8], [0, 8]],
  surfaces: [
    { t: 'roof', ring: [[0, 3, 8], [10, 3, 8], [10, 7, 4], [0, 7, 4]] },
    { t: 'roof', ring: [[10, 3, 0], [0, 3, 0], [0, 7, 4], [10, 7, 4]] },
    { t: 'wall', ring: [[0, 0, 8], [10, 0, 8], [10, 3, 8], [0, 3, 8]] },
    { t: 'wall', ring: [[10, 0, 0], [0, 0, 0], [0, 3, 0], [10, 3, 0]] },
    { t: 'wall', ring: [[10, 0, 8], [10, 0, 0], [10, 3, 0], [10, 7, 4], [10, 3, 8]] },
    { t: 'wall', ring: [[0, 0, 0], [0, 0, 8], [0, 3, 8], [0, 7, 4], [0, 3, 0]] },
  ],
} as unknown as Building;

const wallFacing = (b: Building, nx: number, nz: number) => wallsOf(b).filter((w) => w.n[0] * nx + w.n[1] * nz > 0.99);

describe('Vorgaben aus dem Luftbild', () => {
  it('Quergiebel hebt die Wand bis zum First des Giebels', () => {
    const [wall, ...rest] = wallFacing(repaired(house, { gables: [{ line: [[5, 5], [5, 8]], width: 4 }] }), 0, 1);
    expect(rest).toHaveLength(0);
    expect(wall!.top).toBeCloseTo(6);
    expect(topAt(wall!, 5)).toBeCloseTo(6);
    expect(topAt(wall!, 2.9)).toBeCloseTo(3);
  });

  it('Schnitt rückt Wand und Grundriss zurück und lässt das Dach enden', () => {
    const cut = repaired(house, { cuts: [[[-1, 7], [11, 7]]] });
    const [wall] = wallFacing(cut, 0, 1);
    expect(wall!.chain[0]![2]).toBeCloseTo(7);
    expect(wall!.top).toBeCloseTo(4);
    expect(Math.max(...cut.footprint.map(([, z]) => z))).toBeCloseTo(7);
  });

  it('Gaube steht auf dem Dach', () => {
    const [front] = wallFacing(repaired(house, { dormers: [{ ring: [[4, 7.5], [6, 7.5], [6, 5], [4, 5]], height: 5.5 }] }), 0, 1).filter((w) => !w.grounded);
    expect(front!.bottom).toBeCloseTo(3.5);
    expect(front!.top).toBeCloseTo(5.5);
  });

  it('jede vorgegebene Öffnung findet ihren Platz', async () => {
    const overrides = JSON.parse(await readFile('data/houses.json', 'utf8')) as Record<string, Override>;
    const index = JSON.parse(await readFile('public/world/index.json', 'utf8')) as { tiles: { id: string }[] };
    const near = index.tiles.filter(({ id }) => /^-[23]_-[23]$/.test(id));
    const tiles = await Promise.all(near.map(async ({ id }) => JSON.parse(await readFile(`public/world/tiles/${id}/tile.json`, 'utf8')) as Tile));
    const all = tiles.flatMap((t) => t.buildings);
    const missing = all.flatMap((b) => {
      const override = overrides[b.id];
      if (!override?.openings) return [];
      const house = repaired(b, override);
      const plan = planHouse(house, siteOf(house, all, override.front ?? [0, 1]), override);
      return override.openings.filter((o) => !plan.items.some((i) => i.kind === o.kind && i.w === o.w && i.h === o.h)).map((o) => `${b.id} ${o.kind} ${o.at}`);
    });
    expect(missing).toEqual([]);
  });
});
