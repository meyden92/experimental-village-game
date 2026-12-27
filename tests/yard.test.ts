import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GROUND_PIXELS, TERRAIN_SAMPLES } from '../src/world/grid.ts';
import { COVER } from '../src/ground/cover.ts';
import { KIND } from '../src/ground/kinds.ts';
import { applyYardCover, applyYardKinds, DRIVE_LINE, inYard, LAWN_SIZE, SINK, sunkenHeights, YARD, yardOffset, yardRootOffset } from '../src/ground/yard-data.ts';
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

  it('kennt dieselbe Mitte der Zufahrt wie das Hofmodell', () => {
    const line = /^DRIVE_LINE = (.+)$/m.exec(readFileSync('tools/yard/ground/layout.py', 'utf8'))![1]!;
    expect(DRIVE_LINE).toEqual(JSON.parse(line.replaceAll('(', '[').replaceAll(')', ']')));
  });

  it('hat in der Zufahrt zwei eingedrückte Spuren neben einer höheren Mitte', () => {
    const data = { heights, lawn: new Uint8Array(LAWN_SIZE ** 2) };
    const [[ax, az], [bx, bz]] = DRIVE_LINE.slice(1, 3) as [[number, number], [number, number]];
    const length = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / length, nz = (bx - ax) / length;
    const along = Array.from({ length: 20 }, (_, i) => 0.2 + i * 0.03);
    const mean = (off: number) => along.reduce((sum, t) => sum + yardOffset(data, ax + (bx - ax) * t + nx * off, az + (bz - az) * t + nz * off), 0) / along.length;
    const track = (side: number) => Math.min(...Array.from({ length: 11 }, (_, i) => mean(side * (0.5 + i * 0.05))));
    for (const side of [-1, 1]) expect(mean(0) - track(side)).toBeGreaterThan(0.03);
  });

  it('stellt das Gras auf die Höhe der bewachsenen Fläche', () => {
    const raised = { heights: new Int16Array(heights.length).fill(400), lawn: new Uint8Array(LAWN_SIZE ** 2) };
    expect(yardRootOffset(raised, -592, -510)).toBe(0);
    raised.lawn.fill(255);
    expect(yardRootOffset(raised, -592, -510)).toBeCloseTo(0.04, 4);
    expect(yardRootOffset(raised, YARD.x - 1, -510)).toBe(0);
  });

  it('macht den Streifen zwischen den Fahrspuren niedrig und zum Rand hin lichter', () => {
    const lawn = new Uint8Array(LAWN_SIZE ** 2), cover = new Uint8Array(GROUND_PIXELS ** 2 * 4).fill(200);
    const at = pixelAt(-589.1, -525.5) * 4;
    applyYardCover(cover, TILE, lawn.fill(255));
    const [density, height] = cover.slice(at, at + 2);
    expect(cover[at + 2]).toBe(COVER.lawn);
    expect(height).toBeLessThan(40);
    applyYardCover(cover, TILE, lawn.fill(110));
    expect(cover[at]!).toBeLessThan(density!);
    expect(cover[at + 1]!).toBeLessThan(height!);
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
