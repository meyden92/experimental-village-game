import { describe, expect, it } from 'vitest';
import { reachOf, TUFT_GAIN } from '../src/ground/cover.ts';
import { buildBlades, cutFor, densityAt, GRASS_END, GRASS_LEVELS, indexCountAt, PATCH, reachAt } from '../src/ground/grass-geometry.ts';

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

  it('richten sich auch danach, wie dicht es am Ort wächst', () => {
    const full = GRASS_LEVELS[0]!.density * PATCH * PATCH;
    for (const [i, level] of GRASS_LEVELS.entries()) {
      const perBlade = (level.size / PATCH) ** 2 * (level.segments * 2 - 1) * 3;
      for (const distance of [level.from, level.from + 1, level.from + 5]) {
        for (const reach of [0.01, 0.1, 0.3, 0.7, 1]) {
          const blades = indexCountAt(i, [level.from, ...level.cuts][cutFor(i, distance, reach)]!) / perBlade;
          const wanted = Math.min(densityAt(i, distance) * PATCH * PATCH, reach * full);
          expect(blades).toBeGreaterThanOrEqual(wanted - 1e-6);
        }
      }
    }
  });

  it('sind für Wiesen kürzer als für Rasen, aber nie zu kurz', () => {
    const full = GRASS_LEVELS[0]!.density;
    for (const level of GRASS_LEVELS.keys()) {
      const { from } = GRASS_LEVELS[level]!;
      for (const distance of [from, from + 2, from + 6]) {
        expect(reachAt(level, distance, 0, 1) * full).toBeCloseTo(densityAt(level, distance, false));
        expect(reachAt(level, distance, 0.9, 1)).toBeGreaterThanOrEqual(0.9);
      }
    }
    expect(densityAt(1, 6, false)).toBeLessThan(densityAt(1, 6) * 0.6);
  });

  it('kennen den dichtesten Bewuchs samt dem, was der Shader daneben liest', () => {
    const size = 24, per = 8;
    const cover = new Uint8Array(size * size * 4);
    cover[(10 * size + 10) * 4] = 51;
    const reach = reachOf(cover, size, per);
    expect(reach[4]).toBeCloseTo(0.2 * TUFT_GAIN);
    // Zelle links oben liegt 3 Pixel entfernt, rechts unten 6.
    expect(reach[0]).toBeCloseTo(0.2 * TUFT_GAIN);
    expect(reach[8]).toBe(0);
  });
});
