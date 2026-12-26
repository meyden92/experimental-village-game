import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clearRoads } from '../src/world/clear-roads.ts';
import { TERRAIN_SAMPLES } from '../src/world/grid.ts';
import block1 from '../data/survey/block-1.json';
import type { Tile } from '../src/world/schema.ts';
import { distanceToLine, withSurvey } from '../src/world/survey.ts';

const heights = new Float32Array(TERRAIN_SAMPLES ** 2).fill(0.5);
const TILE = { ix: 0, iz: 0 };
const road = { id: 'r', cls: 'residential', name: null, width: 6, surface: 'asphalt', sidewalk: [0, 1.5], line: [[0, 0, 100], [250, 0, 100]] };
const house = { footprint: [[90, 90], [110, 90], [110, 97], [90, 97]] };
const make = (more: object): Tile => ({ roads: [road], buildings: [house], trees: [], hedges: [], plots: [], waters: [], ...more }) as unknown as Tile;
const tree = (x: number, z: number, type = 'deciduous') => ({ x, y: 0, z, h: 9, r: 3, type });

describe('Straßen frei von Pflanzen', () => {
  it('rückt Bäume auf ihrer Seite an den Rand, hinter den Gehweg', () => {
    const { trees } = clearRoads(make({ trees: [tree(50, 98), tree(60, 101), tree(70, 80)] }), heights, TILE);
    expect(trees.map((t) => [t.x, +t.z.toFixed(1), t.y])).toEqual([[50, 96.3, 0.5], [60, 105.2, 0.5], [70, 80, 0]]);
  });

  it('stellt keinen Baum in ein Haus', () => {
    const [only] = clearRoads(make({ trees: [tree(100, 99)] }), heights, TILE).trees;
    expect(only!.z).toBeGreaterThan(105);
  });

  it('streicht Sträucher mitten auf der Fahrbahn', () => {
    expect(clearRoads(make({ trees: [tree(50, 100, 'shrub')] }), heights, TILE).trees).toHaveLength(0);
  });

  it('unterbricht Hecken an der Straße', () => {
    const { hedges } = clearRoads(make({ hedges: [{ line: [[30, 0, 80], [30, 0, 120]], w: 1, h: 1 }, { line: [[30, 0, 96], [60, 0, 96]], w: 1, h: 1 }] }), heights, TILE);
    expect(hedges).toHaveLength(3);
    expect(hedges[0]!.line.at(-1)![2]).toBeLessThan(98);
    expect(hedges[1]!.line[0]![2]).toBeGreaterThan(102);
  });

  // Die Kacheln liegen nicht im Repository.
  it.skipIf(!existsSync('public/world/tiles'))('lässt im ganzen Ort keinen Baum auf einer Straße', () => {
    const [minX, minZ, maxX, maxZ] = block1.bounds;
    const wrong: string[] = [];
    for (const id of readdirSync('public/world/tiles')) {
      const [ix, iz] = id.split('_').map(Number) as [number, number];
      // Wie tile-source.ts: Erst der Bestandsplan macht die Pflanzen der erfassten Blöcke fertig.
      const tile = withSurvey(clearRoads(JSON.parse(readFileSync(`public/world/tiles/${id}/tile.json`, 'utf8')) as Tile, heights, { ix, iz }), heights, { ix, iz });
      for (const { x, z } of tile.trees) {
        // In Block 1 sind auch die Wege erfasst, die amtliche Linie der Zufahrt zur 17 liegt dort daneben.
        if (x >= minX! && x <= maxX! && z >= minZ! && z <= maxZ!) continue;
        if (tile.roads.some((r) => distanceToLine(x, z, r.line.map(([a, , b]) => [a, b])) < r.width / 2)) wrong.push(`${x} ${z}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});
