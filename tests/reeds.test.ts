import { describe, expect, it } from 'vitest';
import { REED_STRIDE, reedsOf } from '../src/ground/reeds.ts';
import { waters } from '../src/water/waters.ts';
import { distanceToLine, reedBelts } from '../src/world/survey.ts';

describe('Schilf', () => {
  const [belt] = reedBelts;
  const everywhere = () => true;
  const found = reedsOf(belt!, waters.lakes, everywhere, () => -1);

  it('steht nur entlang der erfassten Linie', () => {
    expect(found.length / REED_STRIDE).toBeGreaterThan(150);
    for (let i = 0; i < found.length; i += REED_STRIDE) expect(distanceToLine(found[i]!, found[i + 2]!, belt!.line)).toBeLessThan(belt!.w * 0.6);
  });

  it('ragt im Teich so weit über den Spiegel wie an Land über den Boden', () => {
    const deep = reedsOf(belt!, waters.lakes, everywhere, () => -2);
    const tops = (list: number[]) => Array.from({ length: list.length / REED_STRIDE }, (_, i) => list[i * REED_STRIDE + 1]! + list[i * REED_STRIDE + 4]! * 2);
    const both = tops(found).map((top, i) => Math.abs(top - tops(deep)[i]!));
    // Einzelne Büschel stehen an Land und sinken mit dem Boden.
    expect(both.filter((d) => d < 0.001).length / both.length).toBeGreaterThan(0.7);
  });

  it('kommt an derselben Stelle immer gleich heraus', () => {
    expect(reedsOf(belt!, waters.lakes, everywhere, () => -1)).toEqual(found);
  });
});
