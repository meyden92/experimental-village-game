import { expect, test } from 'vitest';
import { summarize } from '../src/core/metrics.ts';

test('fasst Messwerte zu Median, 95. Perzentil und Maximum zusammen', () => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  expect(summarize(values)).toEqual({ median: 50, p95: 95, max: 100 });
});

test('kommt mit einem einzigen Wert zurecht', () => {
  expect(summarize([7])).toEqual({ median: 7, p95: 7, max: 7 });
});
