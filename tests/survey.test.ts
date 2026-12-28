import { describe, expect, it } from 'vitest';
import block1 from '../data/survey/block-1.json';
import block2 from '../data/survey/block-2.json';
import block3 from '../data/survey/block-3.json';
import block4 from '../data/survey/block-4.json';
import block5 from '../data/survey/block-5.json';
import block6 from '../data/survey/block-6.json';
import block7 from '../data/survey/block-7.json';
import block8 from '../data/survey/block-8.json';
import block9 from '../data/survey/block-9.json';
import block10 from '../data/survey/block-10.json';
import block11 from '../data/survey/block-11.json';
import block12 from '../data/survey/block-12.json';
import block28 from '../data/survey/block-28.json';
import block29 from '../data/survey/block-29.json';
import museum from '../data/survey/haus-im-moos.json';
import places from '../data/survey/ortsbauten.json';
import fronts from '../data/survey/vorgaerten.json';
import extras from '../data/survey/ergaenzungen.json';
import shops from '../data/survey/gewerbe.json';
import { applySurveyKinds } from '../src/ground/survey-kinds.ts';
import { KIND } from '../src/ground/kinds.ts';
import { GROUND_PIXELS, TERRAIN_SAMPLES } from '../src/world/grid.ts';
import type { Tile } from '../src/world/schema.ts';
import { isSurveyPlant, withSurvey } from '../src/world/survey.ts';

const NORTH = { ix: -3, iz: -3 };
const heights = new Float32Array(TERRAIN_SAMPLES ** 2).fill(0.5);
const tile = {
  trees: [
    { x: -597.5, y: 0, z: -528.1, h: 5, r: 2.6, type: 'deciduous' },
    { x: -695, y: 0, z: -515, h: 9, r: 3, type: 'deciduous' },
  ],
  hedges: [
    { line: [[-573.12, 0.83, -545.38], [-582.38, 0.62, -536.12], [-586.62, 0.53, -531.12]], w: 1.1, h: 0.8 },
    { line: [[-611.88, -0.29, -523.88], [-604.76, -0.19, -517.19]], w: 1.4, h: 0.8 },
    { line: [[-695, 0, -515], [-700, 0, -515]], w: 1, h: 1 },
  ],
} as unknown as Tile;

describe('Bestand von Block 1', () => {
  const result = withSurvey(tile, heights, NORTH);

  it('ersetzt die Esche und lässt Bäume außerhalb stehen', () => {
    expect(result.trees.filter((t) => Math.hypot(t.x + 597, t.z + 529.9) < 3)).toEqual([expect.objectContaining({ h: 8.7, r: 3.25, y: 0.5 })]);
    expect(result.trees.some((t) => t.x === -695)).toBe(true);
  });

  it('streicht Hecken, wo in Wahrheit ein Zaun steht, und zieht die Hecke der 21 bis zur Straße', () => {
    expect(result.hedges.some((h) => h.line[0]![0] === -611.88)).toBe(false);
    expect(result.hedges.filter((h) => h.line[0]![0] === -570.8)).toHaveLength(1);
    expect(result.hedges.some((h) => h.line[0]![0] === -573.12)).toBe(false);
    expect(result.hedges.some((h) => h.line[0]![0] === -695)).toBe(true);
  });

  it('setzt jede Pflanze in genau eine Kachel und ändert ferne Kacheln nicht', () => {
    const south = withSurvey({ trees: [], hedges: [] } as unknown as Tile, heights, { ix: -3, iz: -2 });
    expect(south.trees.every((t) => t.z >= -500)).toBe(true);
    expect(south.trees.length).toBeGreaterThan(0);
    expect(withSurvey(tile, heights, { ix: 30, iz: 30 })).toBe(tile);
  });

  it('färbt das Sandbeet an der Straße um', () => {
    const kinds = new Uint8Array(GROUND_PIXELS ** 2).fill(KIND.lawn);
    applySurveyKinds(kinds, NORTH);
    const at = (x: number, z: number) => kinds[Math.floor((z + 750) * 4) * GROUND_PIXELS + Math.floor((x + 750) * 4)];
    expect(at(-592, -562)).toBe(KIND.sand);
    expect(at(-650, -650)).toBe(KIND.lawn);
  });
});

describe('Gegenstände statt Sträucher', () => {
  it('streicht den Strauch, für den das Höhenmodell ein Becken hielt, aber keinen hohen Baum', () => {
    const pool = block2.items.find(({ id }) => id === '30-pool') as unknown as { at: [number, number] };
    const plant = (h: number) => ({ x: pool.at[0] + 0.4, y: 0, z: pool.at[1], h, r: 1.5, type: 'shrub' });
    const result = withSurvey({ trees: [plant(1.1), plant(8)], hedges: [] } as unknown as Tile, heights, NORTH);
    expect(result.trees.filter((t) => t.x === pool.at[0] + 0.4).map((t) => t.h)).toEqual([8]);
  });
});

describe('Vorgärten', () => {
  const items = fronts.items as { id: string; ring?: number[][]; at?: number[]; ground?: string }[];

  it('legt Wege und Beete an, aber nichts im Hof der 19a und bei ihren Nachbarn', () => {
    expect(items.filter(({ ground }) => ground === 'slabs').length).toBeGreaterThan(200);
    expect(items.filter(({ ground }) => ground === 'bed').length).toBeGreaterThan(150);
    // Zwei Häuser gleich hinter der Grenze von Block 1 haben ihren Weg noch darin.
    const inside = items.filter(({ at, ring }) => [...(at ? [at] : []), ...(ring ?? [])].some(([x, z]) => Math.hypot(x! + 594, z! + 506) < 40));
    expect(inside.map(({ id }) => id)).toEqual([]);
  });

  it('nennt jeden Eintrag einmal', () => {
    expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);
  });
});

describe('Bestand der Blöcke 2 und 3', () => {
  const blocks = [block1, block2, block3, block4, block5, block6, block7, block8, block9, block10, block11, block12, block28, block29, museum, ...places, ...shops, extras];
  const all = blocks.flatMap(({ items }) => items as { id: string; at?: number[]; line?: number[][]; ring?: number[][] }[]);

  it('nennt jeden Eintrag einmal und hält ihn in den Grenzen seines Blocks', () => {
    expect(all.map(({ id }) => id).filter((id, i, ids) => ids.indexOf(id) !== i)).toEqual([]);
    for (const { bounds, items } of [block2, block3, block4, block5, block6, block7, block8, block9, block10, block11, block12, block28, block29, museum, ...places, ...shops, extras]) {
      const [minX, minZ, maxX, maxZ] = bounds as [number, number, number, number];
      const out = (items as typeof all).filter(({ at, line, ring }) =>
        [...(at ? [at] : []), ...(line ?? []), ...(ring ?? [])].some(([x, z]) => x! < minX - 1 || x! > maxX + 1 || z! < minZ - 1 || z! > maxZ + 1));
      expect(out.map(({ id }) => id)).toEqual([]);
    }
  });

  it('pflanzt den Bestand, streicht falsche Hecken und Bäume im erfassten Gebüsch', () => {
    const [x, z] = [-735, -640];
    const result = withSurvey({
      trees: [{ x, y: 0, z, h: 9, r: 3, type: 'deciduous' }],
      hedges: [{ line: [[-655, 0, -688], [-659, 0, -688]], w: 1, h: 1 }],
    } as unknown as Tile, heights, NORTH);
    expect(result.trees.some((t) => t.x === x && t.z === z)).toBe(false);
    expect(result.trees.filter((t) => Math.hypot(t.x - x, t.z - z) < 3).every((t) => t.type === 'shrub')).toBe(true);
    expect(result.hedges.some((h) => h.line[0]![0] === -655)).toBe(false);
    const spruce = result.trees.find((t) => t.x === -625 && t.z === -709.8);
    expect(spruce).toMatchObject({ type: 'conifer', h: 11.2 });
    // Scans stehen nur in Block 1, alles andere zeichnet der Pflanzenbestand.
    expect(isSurveyPlant(spruce!.x, spruce!.z)).toBe(false);
  });

  it('streicht Bäume, die in Wahrheit eine Freileitung sind', () => {
    const tree = (x: number, z: number) => ({ x, y: 0, z, h: 9.1, r: 1, type: 'deciduous' });
    const result = withSurvey({ trees: [tree(-613.7, -1202.9), tree(-640, -1160)], hedges: [] } as unknown as Tile, heights, { ix: -3, iz: -5 });
    expect(result.trees.some((t) => t.x === -613.7)).toBe(false);
    expect(result.trees.some((t) => t.x === -640 && t.z === -1160)).toBe(true);
  });
});
