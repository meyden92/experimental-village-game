import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import dryPonds from '../data/dry-ponds.json' with { type: 'json' };
import causeways from '../data/causeways.json' with { type: 'json' };
import { raiseCauseways } from '../src/water/causeways.ts';
import { carveWaters, clearWaters, floatHeight, inLake, paintWaters, type Lake, type Waters, waters } from '../src/water/waters.ts';
import { unpackMesh } from '../src/water/mesh.ts';
import { GROUND_PIXELS, TERRAIN_SAMPLES } from '../src/world/grid.ts';
import type { Tile } from '../src/world/schema.ts';
import { sampleTerrain } from '../src/world/terrain.ts';

const tile = { ix: 0, iz: 0 };
const pond: Lake = { level: 1, rings: [[50, 50, 100, 50, 100, 100, 50, 100], [70, 70, 80, 70, 80, 80, 70, 80]], box: [50, 50, 100, 100] };
const only = (...lakes: Lake[]): Waters => ({ lakes, ditches: [] });
const ditch: Waters = { lakes: [], ditches: [{ half: 0.72, line: [50, 20, 0.2, 110, 80, 0.8], box: [48, 18, 112, 82] }] };
const flat = (height: number) => new Float32Array(TERRAIN_SAMPLES ** 2).fill(height);
const at = (heights: Float32Array, x: number, z: number) => sampleTerrain(heights, tile, x, z);

test('der Grund liegt unter dem Spiegel, das Ufer darüber', () => {
  for (const before of [0.9, 1.1]) {
    const heights = carveWaters(flat(before), tile, only(pond));
    expect(at(heights, 60, 60)).toBeLessThan(0);
    expect(at(heights, 52, 75)).toBeLessThan(0.7);
    expect(at(heights, 49, 75)).toBeGreaterThan(1.03);
    expect(at(heights, 72, 75)).toBeGreaterThan(1.03);
    expect(at(heights, 30, 75)).toBeCloseTo(before);
  }
});

test('ein schräger Graben führt überall Wasser und endet vor der Straße', () => {
  const heights = carveWaters(flat(1.5), tile, ditch);
  for (let t = 0.04; t < 0.96; t += 0.007) {
    const [x, z, level] = [50 + 60 * t, 20 + 60 * t, 0.2 + 0.6 * t];
    expect(at(heights, x, z)).toBeLessThan(level);
    expect(floatHeight(ditch, x, z, -1)).toBeCloseTo(level - 0.18);
  }
  expect(at(heights, 48, 18)).toBeCloseTo(1.5);
  expect(at(heights, 80, 53)).toBeCloseTo(1.5);
  expect(at(carveWaters(flat(-1), tile, ditch), 81, 49)).toBeGreaterThan(0.4);
});

test('an einem Knick bleibt die Uferkante des Grabens glatt, daneben wächst Wiese', () => {
  const bent: Waters = { lakes: [], ditches: [{ half: 1.25, line: [50, 50.2, 0, 57, 50.4, 0, 64, 50.2, 0], box: [48, 48, 66, 53] }] };
  const heights = carveWaters(flat(1.5), tile, bent);
  for (let x = 52; x <= 62; x++) {
    const shore = 50.2 + 0.2 * (1 - Math.abs(x - 57) / 7) + 1.25;
    expect(at(heights, x, 52)).toBeCloseTo((52 - shore) * 0.6, 1);
  }
  const classes = new Uint8Array(GROUND_PIXELS ** 2).fill(9);
  paintWaters(classes, tile, 9, 6, 5, bent);
  expect([50, 53, 60].map((z) => classes[z * 4 * GROUND_PIXELS + 57 * 4])).toEqual([9, 6, 6]);
});

test('ein See der Nachbarkachel formt das Ufer mit', () => {
  const beside: Lake = { level: 1, rings: [[-50, 50, -1, 50, -1, 100, -50, 100]], box: [-50, 50, -1, 100] };
  expect(at(carveWaters(flat(0.5), tile, only(beside)), 0, 75)).toBeGreaterThan(1.03);
});

test('Bodenart, Katze und Bäume kennen das Wasser', () => {
  const classes = new Uint8Array(GROUND_PIXELS ** 2);
  paintWaters(classes, tile, 9, 6, 5, only(pond));
  expect([classes[75 * 4 * GROUND_PIXELS + 60 * 4], classes[75 * 4 * GROUND_PIXELS + 75 * 4], classes[0]]).toEqual([9, 0, 0]);

  expect(floatHeight(only(pond), 60, 60, -0.6)).toBeCloseTo(0.82);
  expect(floatHeight(only(pond), 51, 60, 0.95)).toBe(0.95);
  expect(floatHeight(only(pond), 40, 60, 0)).toBe(0);

  const trees = [{ x: 53, z: 60 }, { x: 60, z: 60 }, { x: 40, z: 60 }];
  const kept = clearWaters({ trees } as unknown as Tile, flat(1.1), tile, only(pond)).trees;
  expect(kept.map(({ x }) => x)).toEqual([49.2, 40]);

  const [moved] = clearWaters({ trees: [{ x: 80, z: 50 }] } as unknown as Tile, flat(1.5), tile, ditch).trees;
  expect(Math.hypot(moved!.x - 80, moved!.z - 50)).toBeCloseTo(0.72 + 0.8);
});

test('am Teich wächst ein Rand Wiese, und ein zu großer Teich der Karte wird Wiese', () => {
  const lawn = new Uint8Array(GROUND_PIXELS ** 2).fill(5);
  paintWaters(lawn, tile, 9, 6, 5, only(pond));
  expect([49.7, 47].map((x) => lawn[75 * 4 * GROUND_PIXELS + x * 4 | 0])).toEqual([6, 5]);

  const small: Waters = only({ ...pond, bank: 9 });
  const wet = new Uint8Array(GROUND_PIXELS ** 2).fill(9);
  paintWaters(wet, tile, 9, 6, 5, small);
  expect([45, 60, 20].map((x) => wet[75 * 4 * GROUND_PIXELS + x * 4])).toEqual([6, 9, 6]);
  expect(at(carveWaters(flat(1), tile, small), 42, 75)).toBeCloseTo(1.3);
  expect(at(carveWaters(flat(1), tile, only(pond)), 42, 75)).toBeCloseTo(1);
});

test('das Netz der Wasserflächen passt zu den Umrissen', () => {
  const file = readFileSync('public/water/lakes.bin');
  const { vertices, index } = unpackMesh(new Uint8Array(file).buffer);
  let mesh = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[i + k]! * 4) as [number, number, number];
    mesh += Math.abs((vertices[b]! - vertices[a]!) * (vertices[c + 2]! - vertices[a + 2]!) - (vertices[c]! - vertices[a]!) * (vertices[b + 2]! - vertices[a + 2]!)) / 2;
  }
  let [area, shore] = [0, 0];
  for (const { rings } of waters.lakes) {
    rings.forEach((ring, k) => {
      let twice = 0;
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        twice += ring[j]! * ring[i + 1]! - ring[i]! * ring[j + 1]!;
        shore += Math.hypot(ring[j]! - ring[i]!, ring[j + 1]! - ring[i + 1]!);
      }
      area += ((k ? -1 : 1) * Math.abs(twice)) / 2;
    });
  }
  for (const { half, line } of waters.ditches) {
    for (let i = 3; i < line.length; i += 3) area += Math.hypot(line[i]! - line[i - 3]!, line[i + 1]! - line[i - 2]!) * 2 * (half + 0.8);
  }
  // 1,2 m reicht die Fläche rundum unter das Ufer.
  expect(mesh / (area + shore * 1.2)).toBeCloseTo(1, 1);
  expect(waters.lakes.some((lake) => inLake(lake, -1846.232, -1907.496))).toBe(true);
});

test('Mulden, die laut Luftbild trocken sind, haben kein Wasser', () => {
  for (const { at: [x, z] } of dryPonds) expect(waters.lakes.some((lake) => inLake(lake, x!, z!))).toBe(false);
});

test('Straßenbrücken tragen über den Graben, daneben bleibt er tief', () => {
  for (const { line: [[ax, az, ah], [bx, bz, bh]], half } of causeways as unknown as { line: [[number, number, number], [number, number, number]]; half: number }[]) {
    const [x, z] = [(ax + bx) / 2, (az + bz) / 2];
    const own = { ix: Math.floor(x / 250), iz: Math.floor(z / 250) };
    const heights = raiseCauseways(flat(-1), own);
    expect(sampleTerrain(heights, own, x, z)).toBeCloseTo((ah + bh) / 2, 1);
    const long = Math.hypot(bx - ax, bz - az);
    const [sx, sz] = [((bz - az) / long) * (half + 3), ((ax - bx) / long) * (half + 3)];
    expect(sampleTerrain(heights, own, x + sx, z + sz)).toBe(-1);
  }
});
