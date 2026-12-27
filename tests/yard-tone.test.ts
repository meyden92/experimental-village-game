import { expect, it } from 'vitest';
import { GROUND_PIXELS } from '../src/world/grid.ts';
import { KIND } from '../src/ground/kinds.ts';
import { buildRoadField, edgesAt } from '../src/ground/roads.ts';
import { surveyRoads } from '../src/world/survey.ts';
import { TONE_SIZE, yardTone } from '../src/ground/yard-tone.ts';
import type { Road } from '../src/world/schema.ts';

const N = TONE_SIZE;
const image = (paint: (c: number, r: number) => [number, number, number]) => {
  const data = new Uint8ClampedArray(N * N * 4);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) data.set([...paint(c, r), 255], (r * N + c) * 4);
  return { size: N, data };
};
const at = (tone: Uint8Array, c: number, r: number) => [...tone.subarray((r * N + c) * 4, (r * N + c) * 4 + 3)];

it('Autos und Baumschatten verschwinden aus dem Ton des Hofs, der Belag behält ihn', () => {
  const kinds = new Uint8Array(GROUND_PIXELS ** 2).fill(KIND.pavers);
  const tone = yardTone(kinds, image((c, r) => {
    if (Math.hypot(c - 60, r - 60) < 3) return [40, 44, 52]; // Schatten
    if (c === 40 && r > 38 && r < 42) return [250, 250, 250]; // weißes Auto
    return [180, 172, 155];
  }));
  for (const [c, r] of [[60, 60], [40, 40], [90, 20]] as const) {
    at(tone, c, r).forEach((value, i) => expect(Math.abs(value - [180, 172, 155][i]!)).toBeLessThan(6));
  }
});

it('Über eine Kachelgrenze hinweg bleibt der Ton gleich, auch wenn dort ein Auto steht', () => {
  const kinds = new Uint8Array(GROUND_PIXELS ** 2).fill(KIND.pavers);
  const lot = (left: number) => image((c, r) => {
    const x = c + left;
    if (Math.abs(x - N) < 3 && Math.abs(r - 60) < 2) return [150, 60, 50]; // rotes Auto auf der Grenze
    return x < N ? [180, 172, 155] : [170, 163, 148];
  });
  const [west, east] = [lot(0), lot(N)];
  const beside = (at: number, other: typeof west) => Array.from({ length: 9 }, (_, i) => (i === at ? other : null));
  const [a, b] = [yardTone(kinds, west, beside(5, east)), yardTone(kinds, east, beside(3, west))];
  for (const r of [60, 90]) {
    at(a, N - 1, r).forEach((value, i) => expect(Math.abs(value - at(b, 0, r)[i]!)).toBeLessThan(11));
    at(a, N - 1, r).forEach((value, i) => expect(Math.abs(value - [175, 167, 151][i]!)).toBeLessThan(9));
  }
});

it('Ein Hof ganz im Schatten wird nicht schwarz', () => {
  const tone = yardTone(new Uint8Array(GROUND_PIXELS ** 2).fill(KIND.asphalt), image(() => [38, 42, 50]));
  expect(at(tone, 50, 50)[1]).toBeGreaterThan(90);
});

const road = { id: 'r', name: 'Probeweg', cls: 'residential', width: 6, surface: 'asphalt', line: [[-20, 0, 60], [150, 0, 60]], sidewalk: [3, 3] } as unknown as Road;

it('Eine Grüninsel unterbricht den Gehweg, nicht die Fahrbahn', () => {
  const tile = { ix: 0, iz: 0 };
  const island: [number, number][] = [[40, 62], [60, 62], [60, 65.4], [40, 65.4]];
  const plain = buildRoadField([road], tile)!, cut = buildRoadField([road], tile, { verges: [island] })!;
  expect(edgesAt(plain, tile, 50, 64.5).paved).toBeLessThan(0);
  expect(edgesAt(cut, tile, 50, 64.5).paved).toBeGreaterThan(0);
  expect(edgesAt(cut, tile, 50, 62.5).road).toBeLessThan(0);
  expect(edgesAt(cut, tile, 80, 64.5).paved).toBeLessThan(0);
});

it('Der Weg neben der 25 entfällt, die Zufahrt dort bleibt', () => {
  const line = [[-626.57, 0, -571.1], [-634.05, 0, -577.21]] as Road['line'];
  expect(surveyRoads([{ ...road, cls: 'path', line }])).toHaveLength(0);
  expect(surveyRoads([{ ...road, cls: 'service', line }])).toHaveLength(1);
});
