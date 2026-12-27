import { expect, test } from 'vitest';
import { RIPPLES } from '../src/water/ripples.ts';

test('jeder Ring verklingt, bevor sein Platz einen neuen bekommt', () => {
  expect(RIPPLES.rings / RIPPLES.strokes[1]!).toBeGreaterThan(RIPPLES.life);
});
