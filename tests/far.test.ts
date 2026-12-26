import { readFileSync, statSync } from 'node:fs';
import { expect, it } from 'vitest';
import route from '../data/route.json';
import { along } from '../src/core/ride.ts';
import { FAR_SAMPLES, FAR_TREE, FAR_VERSION, HOUSE_VERTEX, type FarIndex } from '../src/world/far-format.ts';

it('far.bin passt zu far.json', () => {
  const index = JSON.parse(readFileSync('public/far/far.json', 'utf8')) as FarIndex;
  expect(index.version).toBe(FAR_VERSION);
  const bytes = index.tiles.reduce(
    (n, t) => n + FAR_SAMPLES ** 2 * 2 + t.corners * HOUSE_VERTEX.bytes + t.trees * FAR_TREE.bytes,
    0,
  );
  expect(statSync('public/far/far.bin').size).toBe(bytes);
});

it('die Messstrecke läuft stetig und bleibt am Ende stehen', () => {
  const points = route as [number, number][];
  let last = along(points, 0);
  for (let m = 5; m < 7000; m += 5) {
    const next = along(points, m);
    expect(Math.hypot(next[0] - last[0], next[1] - last[1])).toBeLessThanOrEqual(5.001);
    last = next;
  }
  expect(last).toEqual(points.at(-1));
});
