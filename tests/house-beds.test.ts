import { describe, expect, it } from 'vitest';
import { planted, sow } from '../src/ground/garden-beds.ts';
import { houseBeds, vegetablePatches } from '../src/ground/house-beds.ts';
import { hash, KIND } from '../src/ground/kinds.ts';
import { inRing } from '../src/world/survey.ts';
import { surveySurfaces } from '../src/ground/survey-kinds.ts';
import type { Plot } from '../src/world/schema.ts';

const N = 1000, TILE = { ix: 4, iz: 4 };
const [LAWN, HOUSE] = [0, 1];
/** Ein Haus von 12 mal 10 m mitten auf dem Rasen */
const inHouse = (c: number, r: number) => c >= 400 && c < 448 && r >= 400 && r < 440;
const classes = Uint8Array.from({ length: N * N }, (_, i) => (inHouse(i % N, Math.floor(i / N)) ? HOUSE : LAWN));
const lawn = () => Uint8Array.from(classes, (c) => (c === HOUSE ? KIND['gravel-fine'] : KIND.lawn));
const id = Array.from({ length: 50 }, (_, i) => `g${i}`).find((name) => hash(`${name}beet`) < 0.2)!;
const plot = { id, use: 'residential', ring: [[1050, 1050], [1200, 1050], [1200, 1200], [1050, 1200]] } as unknown as Plot;

describe('Beete an der Hauswand', () => {
  it('liegen auf Rasen dicht am Haus und nicht unter Gegenständen', () => {
    const kinds = lawn();
    const start = performance.now();
    houseBeds(kinds, classes, HOUSE, [plot], null, TILE, () => false);
    expect(performance.now() - start).toBeLessThan(400);
    const beds = [...kinds.keys()].filter((i) => kinds[i] === KIND.bed);
    expect(beds.length).toBeGreaterThan(50);
    expect(beds.every((i) => i % N > 394 && i % N < 453 && i / N > 394 && i / N < 446 && classes[i] !== HOUSE)).toBe(true);

    const first = beds[0]!;
    const item = [0, 1000 + (first % N) / 4, 1000 + Math.floor(first / N) / 4, 0];
    const cleared = lawn();
    houseBeds(cleared, classes, HOUSE, [plot], { version: 1, models: ['eimer'], colors: [], items: [item], fences: [], signs: [], wires: [] } as never, TILE, () => false);
    expect(cleared[first]).toBe(KIND.lawn);
  });

  it('bleiben weg, wo der Bestandsplan gilt', () => {
    const kinds = lawn();
    houseBeds(kinds, classes, HOUSE, [plot], null, TILE, () => true);
    expect(kinds.includes(KIND.bed)).toBe(false);
  });

  it('bekommen Stauden, immer dieselben und nur im Beet', () => {
    const kinds = lawn();
    houseBeds(kinds, classes, HOUSE, [plot], null, TILE, () => false);
    let count = 0;
    for (let c = 180; c < 190; c++) for (let r = 180; r < 190; r++) {
      const field = planted(kinds, TILE, c, r, 6, () => 0);
      expect(planted(kinds, TILE, c, r, 6, () => 0)).toEqual(field);
      for (const own of field.values()) for (let i = 0; i < own.length; i += 8, count++) {
        expect(kinds[Math.floor((own[i + 2]! - 1000) * 4) * N + Math.floor((own[i]! - 1000) * 4)]).toBe(KIND.bed);
      }
    }
    expect(count).toBeGreaterThan(8);
  });
});

describe('Gemüsebeete', () => {
  const own = Array.from({ length: 50 }, (_, i) => `v${i}`).find((name) => hash(`${name}gemuese`) < 0.2)!;
  const garden = { ...plot, id: own } as Plot;

  it('liegen ganz auf dem Rasen und bekommen Reihen darin', () => {
    const kinds = lawn();
    const [patch, more] = vegetablePatches(kinds, null, [garden], null, [], TILE, () => false);
    expect(patch).toBeDefined();
    expect(more).toBeUndefined();
    expect(kinds.filter((k) => k === KIND['gravel-fine']).length).toBe(48 * 40);
    const plants = sow(patch!);
    expect(plants.length).toBeGreaterThan(10);
    expect(plants.every(({ x, z }) => inRing(x, z, patch!))).toBe(true);
  });

  it('weichen Bäumen und dem Bestandsplan', () => {
    const trees = [{ x: 1125, y: 0, z: 1125, h: 20, r: 120, type: 'deciduous' }] as never;
    expect(vegetablePatches(lawn(), null, [garden], null, trees, TILE, () => false)).toEqual([]);
    expect(vegetablePatches(lawn(), null, [garden], null, [], TILE, () => true)).toEqual([]);
  });
});

it('Flächen aus den Bestandsplänen: große zuerst, alle Blöcke', () => {
  expect(surveySurfaces.length).toBeGreaterThan(100);
  expect(surveySurfaces.map(({ id }) => id)).toEqual(expect.arrayContaining(['sandbeet', '30a-hof', '26b-beet']));
});
