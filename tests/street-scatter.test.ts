import { describe, expect, it } from 'vitest';
import { edgesAt, buildRoadField } from '../src/ground/roads.ts';
import { chanceOf, litter } from '../src/ground/street-scatter.ts';

const TILE = { ix: 0, iz: 0 };
const road = { id: 'r', cls: 'residential', name: null, width: 6, surface: 'asphalt', sidewalk: [0, 1.5], line: [[0, 0, 100], [250, 0, 100]] };

describe('Kleinteile am Straßenrand', () => {
  const field = buildRoadField([road] as never, TILE)!;

  it('liegen nur auf Fahrbahn und Gehweg, vor allem an deren Kanten', () => {
    const places: { model: string; road: number; paved: number }[] = [];
    for (let column = 4; column < 40; column++) {
      for (let row = 22; row < 29; row++) {
        for (const [model, own] of litter(field, TILE, column, row, () => 0)) {
          for (let i = 0; i < own.length; i += 8) places.push({ model, ...edgesAt(field, TILE, own[i]!, own[i + 2]!) });
        }
      }
    }
    expect(places.length).toBeGreaterThan(300);
    expect(places.every(({ paved }) => paved < 0)).toBe(true);
    // Mitten auf der Fahrbahn wächst nichts.
    const plants = places.filter(({ model }) => /bermuda|tuft|dandelion|moss/.test(model));
    expect(plants.length).toBeGreaterThan(10);
    expect(plants.every((p) => p.road > 0)).toBe(true);
    expect(places.filter((p) => p.road < -1).length / places.length).toBeLessThan(0.15);
  });

  it('sind an derselben Stelle immer gleich', () => {
    expect(litter(field, TILE, 10, 25, () => 0)).toEqual(litter(field, TILE, 10, 25, () => 0));
  });

  it('lassen den Boden neben der Straße frei', () => {
    expect(chanceOf('leaf', { road: 1, paved: 0.5 }, 1)).toBe(0);
  });
});
