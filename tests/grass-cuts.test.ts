import { describe, expect, it } from 'vitest';
import { buildBlades, densityAt, GRASS_END, GRASS_LEVELS, indexCountAt, PATCH } from '../src/ground/grass-geometry.ts';

describe('gekürzte Halmlisten', () => {
  it('lassen nur Halme weg, die der Shader dort ohnehin ausblendet', () => {
    const full = GRASS_LEVELS[0]!.density;
    GRASS_LEVELS.forEach((level, i) => {
      const { index, blade } = buildBlades(level);
      const end = GRASS_LEVELS[i + 1]?.from ?? GRASS_END;
      for (const from of [level.from, ...level.cuts]) {
        const count = indexCountAt(i, from);
        expect(count).toBeLessThanOrEqual(index.length);
        // Der niedrigste weggelassene Rang liegt an jeder Stelle hinter der Grenze über der Dichte.
        const firstLeftOut = count < index.length ? blade[index[count]! * 4 + 2]! : 1;
        for (let d = from; d <= end; d += 0.25) expect(densityAt(i, d) / full).toBeLessThanOrEqual(firstLeftOut + 1 / (full * PATCH * PATCH));
      }
    });
  });
});
