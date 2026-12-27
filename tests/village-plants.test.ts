import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { buildGrown, buildPlant, FORMS, readGrown, SPECIES_NAMES } from '../src/ground/plants/shape.ts';

const bytes = readFileSync('public/ground/plants.bin');
const grown = readGrown(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);

test('plants.bin passt zu den Wuchsformen', () => {
  expect(grown).toHaveLength(FORMS.filter(({ shape }) => shape.crown !== 'box').length);
  const built = new Set(FORMS.filter((_, i) => grown[i]).map(({ species }) => species));
  expect(SPECIES_NAMES.filter((name) => !built.has(name) && !name.startsWith('hedge')).sort()).toEqual(['cushion', 'thuja', 'yew']);
});

test('gewachsene Pflanzen haben die Maße ihrer Art und halten das Dreiecksbudget', () => {
  FORMS.forEach(({ species, shape, seed }, i) => {
    const plant = grown[i];
    if (!plant) return;
    const [near, middle] = buildGrown(shape, seed, plant);
    const { position, index } = near!.leaves;
    let top = 0, wide = 0;
    for (let k = 0; k < position.length; k += 3) {
      top = Math.max(top, position[k + 1]!);
      wide = Math.max(wide, Math.hypot(position[k]!, position[k + 2]!));
    }
    expect(top / shape.height, species).toBeGreaterThan(0.9);
    expect(top / shape.height, species).toBeLessThan(1.15);
    expect(wide / shape.radius, species).toBeGreaterThan(0.8);
    expect(wide / shape.radius, species).toBeLessThan(1.75);
    // Große Kronen brauchen viele kleine Zweige, sonst sind die Blätter über der Katze zu groß.
    expect(index.length / 3, species).toBeLessThan(shape.height > 14 ? 14_500 : 9000);
    expect(near!.wood!.index.length / 3, species).toBeLessThan(9000);
    expect((middle!.leaves.index.length + (middle!.wood?.index.length ?? 0)) / 3, species).toBeLessThan(5200);
    expect(position.every(Number.isFinite), species).toBe(true);
  });
});

test('ohne plants.bin steht für jede Form eine Ersatzpflanze', () => {
  for (const { species, shape, seed } of FORMS) {
    const [near] = buildPlant(shape, seed);
    expect(near!.leaves.index.length, species).toBeGreaterThan(0);
    expect(near!.leaves.position.every(Number.isFinite), species).toBe(true);
    if (shape.branches > 0) expect(near!.wood, species).not.toBeNull();
  }
});
