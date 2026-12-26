import { expect, test } from 'vitest';
import { summarize, type Measurement } from '../src/core/metrics.ts';
import { meetsTarget } from '../tools/lib/target.ts';

test('fasst Messwerte zu Median, 95. Perzentil und Maximum zusammen', () => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  expect(summarize(values)).toEqual({ median: 50, p95: 95, max: 100 });
});

test('kommt mit einem einzigen Wert zurecht', () => {
  expect(summarize([7])).toEqual({ median: 7, p95: 7, max: 7 });
});

test('eine zu langsame Grafikkarte verfehlt das Ziel auch bei kurzem Bildabstand', () => {
  const ms = (value: number) => summarize([value]);
  const fast: Measurement = {
    frames: 1, frameMs: ms(0.2), cpuMs: ms(0.1), gpuMs: ms(1.6), drawCalls: 12, triangles: 4717, gpuMemoryMB: 99,
  };
  expect(meetsTarget(fast)).toBe(true);
  expect(meetsTarget({ ...fast, gpuMs: ms(40) })).toBe(false);
  expect(meetsTarget({ ...fast, gpuMs: null, frameMs: ms(40) })).toBe(false);
});
