import { expect, it } from 'vitest';
import { buildGround, DETAIL, NO_LID, PART } from '../src/ground/ground-mesh.ts';
import { buildRoadField } from '../src/ground/roads.ts';
import { TERRAIN_SAMPLES } from '../src/world/grid.ts';
import type { Road } from '../src/world/schema.ts';

const heights = new Float32Array(TERRAIN_SAMPLES ** 2);
/** Anteil der Gehwegpunkte, auf denen ein Deckel erlaubt ist */
const allowed = (line: [number, number][]): number => {
  const road = { id: 'r', name: 'Probeweg', cls: 'residential', width: 6, surface: 'asphalt', line: line.map(([x, z]) => [x, 0, z]), sidewalk: [2.5, 2.5] } as unknown as Road;
  const { paved } = buildGround(heights, buildRoadField([road], { ix: 0, iz: 0 }), 0, 0, 125, DETAIL[1]!);
  const parts = Array.from({ length: paved!.part.length / 4 }, (_, i) => paved!.part[i * 4 + 3]!).filter((p) => p === PART.sidewalk || p === PART.sidewalk + NO_LID);
  expect(parts.length).toBeGreaterThan(100);
  return parts.filter((p) => p === PART.sidewalk).length / parts.length;
};

it('Schachtdeckel liegen nur, wo der Gehweg glatt durchläuft', () => {
  expect(allowed([[-20, 60], [150, 60]])).toBeGreaterThan(0.8);
  // Zickzack: alle 2,5 m ein Knick, dort schnitte eine Dreieckskante den Deckel durch
  expect(allowed(Array.from({ length: 70 }, (_, i) => [-20 + i * 2.5, 60 + (i % 2) * 1.2]))).toBeLessThan(0.35);
});
