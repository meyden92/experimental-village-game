import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { carveLakes, clearLakes, floatHeight, inLake, lakes, paintLakes, type Lake } from '../src/water/lakes.ts';
import { unpackMesh } from '../src/water/mesh.ts';
import { GROUND_PIXELS, TERRAIN_SAMPLES } from '../src/world/grid.ts';
import type { Tile } from '../src/world/schema.ts';
import { sampleTerrain } from '../src/world/terrain.ts';

const tile = { ix: 0, iz: 0 };
const pond: Lake = { level: 1, rings: [[50, 50, 100, 50, 100, 100, 50, 100], [70, 70, 80, 70, 80, 80, 70, 80]], box: [50, 50, 100, 100] };
const flat = (height: number) => new Float32Array(TERRAIN_SAMPLES ** 2).fill(height);
const at = (heights: Float32Array, x: number, z: number) => sampleTerrain(heights, tile, x, z);

test('der Grund liegt unter dem Spiegel, das Ufer darüber', () => {
  for (const before of [0.9, 1.1]) {
    const heights = carveLakes(flat(before), tile, [pond]);
    expect(at(heights, 60, 60)).toBeLessThan(0);
    expect(at(heights, 52, 75)).toBeLessThan(0.7);
    expect(at(heights, 49, 75)).toBeGreaterThan(1.03);
    expect(at(heights, 72, 75)).toBeGreaterThan(1.03);
    expect(at(heights, 30, 75)).toBeCloseTo(before);
  }
});

test('ein See der Nachbarkachel formt das Ufer mit', () => {
  const beside: Lake = { level: 1, rings: [[-50, 50, -1, 50, -1, 100, -50, 100]], box: [-50, 50, -1, 100] };
  expect(at(carveLakes(flat(0.5), tile, [beside]), 0, 75)).toBeGreaterThan(1.03);
});

test('Bodenart, Katze und Bäume kennen das Wasser', () => {
  const classes = new Uint8Array(GROUND_PIXELS ** 2);
  paintLakes(classes, tile, 9, [pond]);
  expect([classes[75 * 4 * GROUND_PIXELS + 60 * 4], classes[75 * 4 * GROUND_PIXELS + 75 * 4], classes[0]]).toEqual([9, 0, 0]);

  expect(floatHeight([pond], 60, 60, -0.6)).toBeCloseTo(0.82);
  expect(floatHeight([pond], 51, 60, 0.95)).toBe(0.95);
  expect(floatHeight([pond], 40, 60, 0)).toBe(0);

  const trees = [{ x: 53, z: 60 }, { x: 60, z: 60 }, { x: 40, z: 60 }];
  const kept = clearLakes({ trees } as unknown as Tile, flat(1.1), tile, [pond]).trees;
  expect(kept.map(({ x }) => x)).toEqual([49.2, 40]);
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
  for (const { rings } of lakes) {
    rings.forEach((ring, k) => {
      let twice = 0;
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        twice += ring[j]! * ring[i + 1]! - ring[i]! * ring[j + 1]!;
        shore += Math.hypot(ring[j]! - ring[i]!, ring[j + 1]! - ring[i + 1]!);
      }
      area += ((k ? -1 : 1) * Math.abs(twice)) / 2;
    });
  }
  // 1,2 m reicht die Fläche rundum unter das Ufer.
  expect(mesh / (area + shore * 1.2)).toBeCloseTo(1, 1);
  expect(lakes.some((lake) => inLake(lake, -1846.232, -1907.496))).toBe(true);
});
