import { expect, it } from 'vitest';
import { KIND } from '../src/ground/kinds.ts';
import { roughenForest, tidyGaps } from '../src/ground/tidy.ts';
import { GROUND_PIXELS } from '../src/world/grid.ts';

const N = GROUND_PIXELS;
const tile = { ix: 0, iz: 0 };
const box = (map: Uint8Array, c0: number, r0: number, c1: number, r1: number, value: number) => {
  for (let r = r0; r < r1; r++) map.fill(value, r * N + c0, r * N + c1);
};
const at = (c: number, r: number) => r * N + c;
const empty = () => new Uint8Array(N * N);

it('Ein Rasenzipfel zwischen Pflaster und Hauswand wird Pflaster, eine Baumscheibe und ein erfasster Streifen bleiben', () => {
  const kinds = empty().fill(KIND.pavers), building = empty(), surveyed = empty();
  box(building, 100, 100, 200, 200, 1);
  box(kinds, 200, 120, 206, 160, KIND.lawn);
  box(kinds, 300, 300, 310, 310, KIND.lawn);
  box(kinds, 94, 120, 100, 160, KIND.lawn);
  box(surveyed, 94, 120, 100, 160, 1);
  tidyGaps(kinds, building, surveyed, tile, () => true);
  expect(kinds[at(203, 140)]).toBe(KIND.pavers);
  expect(kinds[at(305, 305)]).toBe(KIND.lawn);
  expect(kinds[at(96, 140)]).toBe(KIND.lawn);
});

it('Ein kleiner grauer Fleck im Rasen verschwindet nur in erfassten Blöcken, eine Terrasse am Haus bleibt', () => {
  const kinds = empty().fill(KIND.lawn), building = empty();
  box(building, 100, 100, 200, 200, 1);
  box(kinds, 200, 120, 210, 130, KIND.asphalt);
  box(kinds, 400, 400, 410, 410, KIND.asphalt);
  box(kinds, 800, 400, 810, 410, KIND.asphalt);
  tidyGaps(kinds, building, empty(), tile, (x) => x < 150);
  expect(kinds[at(205, 125)]).toBe(KIND.asphalt);
  expect(kinds[at(405, 405)]).toBe(KIND.lawn);
  expect(kinds[at(805, 405)]).toBe(KIND.asphalt);
});

it('Der Waldrand läuft in Buchten, weiter weg und am Pflaster ändert sich nichts', () => {
  const kinds = empty().fill(KIND.meadow);
  box(kinds, 0, 0, 500, N, KIND.leaves);
  box(kinds, 0, 0, N, 100, KIND.pavers);
  const before = kinds.slice();
  roughenForest(kinds, tile);
  const edge = Array.from({ length: 800 }, (_, r) => kinds.subarray(at(0, r + 150), at(N, r + 150)).lastIndexOf(KIND.leaves));
  expect(Math.max(...edge) - Math.min(...edge)).toBeGreaterThan(6);
  for (const i of [at(450, 500), at(550, 500), at(500, 50)]) expect(kinds[i]).toBe(before[i]);
});
