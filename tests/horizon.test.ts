import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { horizonGeometry } from '../src/sky/horizon.ts';

const bytes = readFileSync(new URL('../public/far/horizon.bin', import.meta.url));
const data = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));

/** Höchster Punkt über dem Horizont in Grad, gesehen aus 2 m Höhe */
const highest = (from: number, to: number): number => {
  let best = -90;
  for (let i = 0; i < data.length; i += 3) {
    const angle = ((i / 3) % 1440) / 4;
    if (angle >= from && angle < to) best = Math.max(best, (Math.atan2(data[i + 1]! / 10 - 2, data[i]! * 10) * 180) / Math.PI);
  }
  return best;
};

test('Im Südosten steht das Hügelland höher als im Nordosten das Donautal', () => {
  expect(highest(20, 80)).toBeGreaterThan(0.5);
  expect(highest(20, 80)).toBeLessThan(1.5);
  expect(highest(315, 325)).toBeLessThan(highest(20, 80) / 2);
});

test('Die Bänder schließen ringsum, das ferne wird zuerst gezeichnet', () => {
  const geometry = horizonGeometry(data);
  const ridge = geometry.getAttribute('ridge');
  const index = geometry.getIndex()!;
  expect(index.count).toBe(2 * 1440 * 6);
  expect(Math.max(...index.array)).toBe(ridge.count - 1);
  expect(ridge.getX(index.getX(0))).toBeGreaterThanOrEqual(9000);
  expect(ridge.getX(index.getX(index.count - 1))).toBeLessThanOrEqual(9000);
});
