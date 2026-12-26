import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GROUND_PIXELS, TERRAIN_SAMPLES } from '../src/world/grid.ts';
import { KIND } from '../src/ground/kinds.ts';
import { applyYardCover, applyYardKinds, inYard, LAWN_SIZE, SINK, sunkenHeights, YARD, yardOffset } from '../src/ground/yard-data.ts';
import { thinOut } from '../src/ground/yard-scatter.ts';

const TILE = { ix: -3, iz: -3 };
const pixelAt = (x: number, z: number) => Math.floor((z + 750) * 4) * GROUND_PIXELS + Math.floor((x + 750) * 4);

describe('Hof der 19a', () => {
  const heights = new Int16Array(new Uint8Array(readFileSync('public/yard/height.bin')).buffer);

  it('schließt am Rand bündig an das Gelände an', () => {
    const data = { heights, lawn: new Uint8Array(LAWN_SIZE ** 2) };
    for (let t = 0.05; t < YARD.size; t += 1.7) {
      expect(Math.abs(yardOffset(data, YARD.x + 0.001, YARD.z + t))).toBeLessThan(0.002);
      expect(Math.abs(yardOffset(data, YARD.x + t, YARD.z + YARD.size - 0.001))).toBeLessThan(0.002);
    }
    expect(yardOffset(data, YARD.x - 1, YARD.z + 5)).toBe(0);
  });

  it('bleibt überall deutlich über dem abgesenkten Kachelboden', () => {
    expect(heights.reduce((low, h) => Math.min(low, h), 0) / 10000).toBeGreaterThan(-SINK + 0.1);
    expect(heights.reduce((high, h) => Math.max(high, h), 0) / 10000).toBeLessThan(0.25);
  });

  it('senkt nur das Gelände unter dem Hof', () => {
    const flat = new Float32Array(TERRAIN_SAMPLES ** 2).fill(1);
    const sunk = sunkenHeights(flat, TILE);
    const at = (x: number, z: number) => sunk[(z + 750) * TERRAIN_SAMPLES + x + 750]!;
    expect(at(-592, -510)).toBeLessThan(0.8);
    expect(at(YARD.x, -510)).toBe(1);
    expect(at(-640, -510)).toBe(1);
    expect(sunkenHeights(flat, { ix: 0, iz: 0 })).toBe(flat);
  });

  it('macht Rasen zu Rasen und lässt auf Kies kein Gras wachsen', () => {
    const lawn = new Uint8Array(LAWN_SIZE ** 2);
    lawn.fill(255, 0, LAWN_SIZE * 40);
    const kinds = new Uint8Array(GROUND_PIXELS ** 2).fill(KIND.pavers);
    const cover = new Uint8Array(GROUND_PIXELS ** 2 * 4).fill(200);
    applyYardKinds(kinds, TILE, lawn);
    applyYardCover(cover, TILE, lawn);
    expect(kinds[pixelAt(-600, YARD.z + 2)]).toBe(KIND.lawn);
    expect(kinds[pixelAt(-600, YARD.z + 20)]).toBe(KIND.gravel);
    expect(kinds[pixelAt(-640, YARD.z + 20)]).toBe(KIND.pavers);
    expect(cover[pixelAt(-600, YARD.z + 20) * 4]).toBe(0);
    expect(cover[pixelAt(-600, YARD.z + 2) * 4]).toBe(200);
  });

  it('hat zu jedem Stück ein Modell und eine Lage im Hof', () => {
    const { models, sheets } = JSON.parse(readFileSync('public/yard/scatter.json', 'utf8')) as {
      sheets: string[];
      models: { model: string; start: number; count: number; sheet?: number }[];
    };
    const data = new Int16Array(new Uint8Array(readFileSync('public/yard/scatter.bin')).buffer);
    const last = models.at(-1)!;
    expect(data.length).toBe((last.start + last.count) * 7);
    for (const name of sheets) expect(existsSync(`public/yard/scatter/${name}_a.webp`)).toBe(true);
    for (let i = 0; i < data.length; i += 7) {
      const inside = inYard(YARD.x + YARD.size / 2 + data[i]! / 1000, YARD.z + YARD.size / 2 + data[i + 2]! / 1000);
      if (!inside) throw new Error(`Stück ${i / 7} liegt außerhalb`);
    }
  });
});

describe('Pflanzen in der Ferne', () => {
  // 200 lose Dreiecke, je zwei teilen sich eine Kante.
  const index = Array.from({ length: 200 }, (_, i) => [i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3]).flat();

  it('behalten ganze Halme und ungefähr den verlangten Anteil', () => {
    const kept = thinOut(index, 800, 0.45);
    expect(kept.length / index.length).toBeCloseTo(0.45, 1);
    const blades = new Map<number, number>();
    for (let i = 0; i < kept.length; i += 3) blades.set(kept[i]! >> 2, (blades.get(kept[i]! >> 2) ?? 0) + 1);
    expect([...blades.values()].every((n) => n === 2)).toBe(true);
  });
});
