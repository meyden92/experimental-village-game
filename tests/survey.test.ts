import { describe, expect, it } from 'vitest';
import { applySurveyKinds } from '../src/ground/survey-kinds.ts';
import { KIND } from '../src/ground/kinds.ts';
import { GROUND_PIXELS, TERRAIN_SAMPLES } from '../src/world/grid.ts';
import type { Tile } from '../src/world/schema.ts';
import { withSurvey } from '../src/world/survey.ts';

const NORTH = { ix: -3, iz: -3 };
const heights = new Float32Array(TERRAIN_SAMPLES ** 2).fill(0.5);
const tile = {
  trees: [
    { x: -597.5, y: 0, z: -528.1, h: 5, r: 2.6, type: 'deciduous' },
    { x: -700, y: 0, z: -700, h: 9, r: 3, type: 'deciduous' },
  ],
  hedges: [
    { line: [[-573.12, 0.83, -545.38], [-582.38, 0.62, -536.12], [-586.62, 0.53, -531.12]], w: 1.1, h: 0.8 },
    { line: [[-611.88, -0.29, -523.88], [-604.76, -0.19, -517.19]], w: 1.4, h: 0.8 },
    { line: [[-700, 0, -700], [-705, 0, -700]], w: 1, h: 1 },
  ],
} as unknown as Tile;

describe('Bestand von Block 1', () => {
  const result = withSurvey(tile, heights, NORTH);

  it('ersetzt die Esche und lässt Bäume außerhalb stehen', () => {
    expect(result.trees.filter((t) => Math.hypot(t.x + 597, t.z + 529.9) < 3)).toEqual([expect.objectContaining({ h: 8.7, r: 3.25, y: 0.5 })]);
    expect(result.trees.some((t) => t.x === -700)).toBe(true);
  });

  it('streicht Hecken, wo in Wahrheit ein Zaun steht, und zieht die Hecke der 21 bis zur Straße', () => {
    expect(result.hedges.some((h) => h.line[0]![0] === -611.88)).toBe(false);
    expect(result.hedges.filter((h) => h.line[0]![0] === -570.8)).toHaveLength(1);
    expect(result.hedges.some((h) => h.line[0]![0] === -573.12)).toBe(false);
    expect(result.hedges.some((h) => h.line[0]![0] === -700)).toBe(true);
  });

  it('setzt jede Pflanze in genau eine Kachel und ändert ferne Kacheln nicht', () => {
    const south = withSurvey({ trees: [], hedges: [] } as unknown as Tile, heights, { ix: -3, iz: -2 });
    expect(south.trees.every((t) => t.z >= -500)).toBe(true);
    expect(south.trees.length).toBeGreaterThan(0);
    expect(withSurvey(tile, heights, { ix: 2, iz: 2 })).toBe(tile);
  });

  it('färbt das Sandbeet an der Straße um', () => {
    const kinds = new Uint8Array(GROUND_PIXELS ** 2).fill(KIND.lawn);
    applySurveyKinds(kinds, NORTH);
    const at = (x: number, z: number) => kinds[Math.floor((z + 750) * 4) * GROUND_PIXELS + Math.floor((x + 750) * 4)];
    expect(at(-592, -562)).toBe(KIND['gravel-fine']);
    expect(at(-650, -650)).toBe(KIND.lawn);
  });
});
