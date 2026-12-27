import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { LEVEL_COUNT, pebblesAt, radiusAt } from '../src/ground/pebbles.ts';

test('weiter weg bleiben weniger, dafür die größeren Steine', () => {
  const counts = [0, 2, 3, 4, 5, 6, 7.5].map(pebblesAt);
  expect(counts).toEqual([...counts].sort((a, b) => b - a));
  expect(counts[0]).toBeGreaterThan(1500);
  expect(counts.at(-1)).toBe(0);
  expect(radiusAt(0)).toBeGreaterThan(radiusAt(0.5));
});

test('Höhen des Hofs passen zum Raster der Steine', () => {
  const file = readFileSync('public/yard/level.bin');
  const levels = new Int16Array(file.buffer, file.byteOffset, file.length / 2);
  expect(levels.length).toBe(LEVEL_COUNT ** 2);
  // Zehntelmillimeter: der Hof liegt zwischen −1 und 2 m
  expect(levels.reduce((a, b) => Math.min(a, b))).toBeGreaterThan(-10000);
  expect(levels.reduce((a, b) => Math.max(a, b))).toBeLessThan(20000);
});
