import { expect, test } from 'vitest';
import { buildGround, DETAIL } from '../src/ground/ground-mesh.ts';
import { TERRAIN_SAMPLES } from '../src/world/grid.ts';

const ring: [number, number][] = [[20, 30], [23, 27], [28, 32], [25, 35]];
const heights = new Float32Array(TERRAIN_SAMPLES ** 2);

/** Fläche der Dreiecke von oben, ohne die senkrechte Schürze */
function area(level: number, pools: [number, number][][]): number {
  const { position: p, index } = buildGround(heights, null, 0, 0, 125, DETAIL[level]!, undefined, [], pools).terrain;
  let sum = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
    sum += Math.abs((p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!) - (p[c]! - p[a]!) * (p[b + 2]! - p[a + 2]!)) / 2;
  }
  return sum;
}

test('unter einem eingelassenen Becken ist der Boden offen, etwas weiter als der Umriss', () => {
  const hole = area(0, []) - area(0, [ring]);
  // Umriss 30 m², der Beckenrand deckt einen Meter ringsum
  expect(hole).toBeGreaterThan(30);
  expect(hole).toBeLessThan(45);
});

test('in der Ferne bleibt der Boden zu', () => {
  expect(area(2, [ring])).toBeCloseTo(area(2, []), 3);
});
