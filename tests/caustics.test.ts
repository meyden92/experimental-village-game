import { describe, expect, it } from 'vitest';
import { causticSheet } from '../src/water/caustics.ts';

describe('Lichtnetz', () => {
  const light = causticSheet(256);
  const size = Math.sqrt(light.length);

  it('verteilt das Licht nur um', () => {
    expect(light.reduce((sum, v) => sum + v, 0) / light.length).toBeCloseTo(1, 3);
  });

  it('bündelt es zu wenigen hellen Linien', () => {
    const bright = light.filter((v) => v > 2).length / light.length;
    expect(bright).toBeGreaterThan(0.03);
    expect(bright).toBeLessThan(0.2);
  });

  it('lässt sich ohne Naht kacheln', () => {
    const jump = (a: number, b: number) => {
      let sum = 0;
      for (let row = 0; row < size; row++) sum += Math.abs(light[row * size + a]! - light[row * size + b]!);
      return sum / size;
    };
    expect(jump(size - 1, 0)).toBeLessThan(3 * jump(size / 2, size / 2 + 1) + 0.1);
  });
});
