import { describe, expect, it, test } from 'vitest';
import { TERRAIN_SAMPLES } from '../src/world/grid.ts';
import type { Building } from '../src/world/schema.ts';
import { settled } from '../src/world/settle.ts';
import { decodeTerrain, sampleTerrain } from '../src/world/terrain.ts';

const scale = { heightMin: -10, heightStep: 0.01 };

function encode(raw: (col: number, row: number) => number): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(TERRAIN_SAMPLES ** 2 * 2));
  for (let row = 0; row < TERRAIN_SAMPLES; row++) {
    for (let col = 0; col < TERRAIN_SAMPLES; col++) {
      view.setUint16((row * TERRAIN_SAMPLES + col) * 2, raw(col, row), true);
    }
  }
  return view.buffer;
}

test('liest Rohwerte als Little Endian mit Versatz und Schrittweite', () => {
  expect(decodeTerrain(encode(() => 1234), scale)[0]).toBeCloseTo(2.34, 5);
});

test('lehnt falsche Dateigrößen ab', () => {
  expect(() => decodeTerrain(new ArrayBuffer(10), scale)).toThrow('10 Bytes');
});

test('Zeilen laufen nach z, Spalten nach x, auch in negativen Kacheln', () => {
  const heights = decodeTerrain(encode((col, row) => col + 100 * row), scale);
  const tile = { ix: -3, iz: -2 };
  expect(sampleTerrain(heights, tile, -750 + 7, -500 + 3)).toBeCloseTo(-10 + 3.07, 4);
  expect(sampleTerrain(heights, tile, -750 + 7.5, -500 + 3.25)).toBeCloseTo(-10 + 3.325, 4);
  expect(sampleTerrain(heights, tile, -500, -250)).toBeCloseTo(-10 + 252.5, 3);
});

test('folgt den Dreiecken des Meshes statt bilinear zu mitteln', () => {
  // Nur die Südostecke des ersten Quads ist erhöht.
  const heights = decodeTerrain(encode((col, row) => (col === 1 && row === 1 ? 100 : 0)), {
    heightMin: 0,
    heightStep: 0.01,
  });
  expect(sampleTerrain(heights, { ix: 0, iz: 0 }, 0.4, 0.4)).toBe(0);
  expect(sampleTerrain(heights, { ix: 0, iz: 0 }, 0.75, 0.75)).toBeCloseTo(0.5, 5);
});

describe('Hausfuß', () => {
  const house = { id: 'h', kind: 'building', baseY: 0, eaveY: 4, footprint: [[0, 0], [10, 0], [10, 10], [0, 10]] } as unknown as Building;

  it('steht auf dem Gelände neben der Wand', () => {
    expect(settled(house, (x, z) => (x > 0 && x < 10 && z > 0 && z < 10 ? 9 : 0.3)).baseY).toBe(0.3);
    expect(settled(house, () => 0.05).baseY).toBe(0);
  });

  it('lässt am Hang keine Lücke unter der Wand und Platz bis zur Traufe', () => {
    expect(settled(house, (x) => x * 0.3).baseY).toBeLessThan(0.3);
    expect(settled({ ...house, eaveY: 2.5 }, () => 1).baseY).toBeCloseTo(0.3);
  });
});
