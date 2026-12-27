import { describe, expect, it } from 'vitest';
import { COVER, COVER_HEIGHT, LINE, packLine, PITCH_HEIGHT } from '../src/ground/cover.ts';
import { buildGround, DETAIL, PART } from '../src/ground/ground-mesh.ts';
import { KIND } from '../src/ground/kinds.ts';
import { localPaint } from '../src/ground/roads.ts';
import { applySurveyCover, applySurveyKinds, ROAD_PARTS } from '../src/ground/survey-kinds.ts';
import { GROUND_PIXELS, TERRAIN_SAMPLES, TILE_SIZE } from '../src/world/grid.ts';
import type { Road } from '../src/world/schema.ts';
import { surveyRoads } from '../src/world/survey.ts';

const per = GROUND_PIXELS / TILE_SIZE;
const pixel = ({ ix, iz }: { ix: number; iz: number }, x: number, z: number) => Math.floor((z - iz * TILE_SIZE) * per) * GROUND_PIXELS + Math.floor((x - ix * TILE_SIZE) * per);
const PITCH = { ix: -3, iz: -1 }, COURT = { ix: -2, iz: 0 };

describe('Sportplatz', () => {
  const cover = new Uint8Array(GROUND_PIXELS ** 2 * 4).fill(90);
  applySurveyCover(cover, PITCH);
  const at = (x: number, z: number) => [...cover.subarray(pixel(PITCH, x, z) * 4, pixel(PITCH, x, z) * 4 + 4)];

  it('hat überall gleich kurzen, dichten Rasen ohne Trockenheit', () => {
    expect(at(-560, -8)).toEqual([255, Math.round((PITCH_HEIGHT / COVER_HEIGHT) * 255), COVER.lawn, 0]);
    expect(at(-600, -200)).toEqual([90, 90, 90, 90]);
  });

  it('trägt in den Pixeln der Mittellinie deren Richtung und Lage', () => {
    const [x, z] = [-535.5, -15.75];
    const [, code, type, mark] = at(x, z);
    expect([type, mark]).toEqual([COVER.lawn, LINE.mark]);
    const angle = ((Math.floor(code! / LINE.steps) + 0.5) * Math.PI) / LINE.steps, offset = (((code! % LINE.steps) + 0.5) / LINE.steps - 0.5) * 2 * LINE.reach;
    const middle = [x, z].map((v) => (Math.floor(v * per) + 0.5) / per) as [number, number];
    const on = [middle[0] + Math.cos(angle) * offset, middle[1] + Math.sin(angle) * offset] as const;
    // Abstand des Punkts von der Linie (-547,4 | -27,5) bis (-499,9 | 19,5)
    expect(Math.abs((on[0] + 547.4) * 47 - (on[1] + 27.5) * 47.5) / Math.hypot(47, 47.5)).toBeLessThan(0.04);
  });

  it('packt Richtung und Lage in ein Byte', () => {
    expect(packLine(0, -LINE.reach)).toBe(0);
    expect(packLine(Math.PI, LINE.reach)).toBe(255);
  });
});

describe('Roter Platz', () => {
  it('hat Kunststoff statt Asphalt', () => {
    const kinds = new Uint8Array(GROUND_PIXELS ** 2);
    applySurveyKinds(kinds, COURT);
    expect(kinds[pixel(COURT, -384, 58)]).toBe(KIND.tartan);
    expect(kinds[pixel(COURT, -430, 150)]).toBe(KIND.tartan);
  });

  it('bekommt seine Linien auch ohne Straße in der Kachel', () => {
    const lines = localPaint(ROAD_PARTS.paint!, COURT).filter(({ look }) => look !== 'road');
    const { paved } = buildGround(new Float32Array(TERRAIN_SAMPLES ** 2), null, 0, 0, 125, DETAIL[0]!, undefined, lines);
    const parts = new Set(Array.from({ length: paved!.part.length / 4 }, (_, i) => paved!.part[i * 4 + 3]));
    expect(parts).toEqual(new Set([PART.turf, PART.court, PART.yellow]));
    expect(Math.max(...paved!.position.filter((_, i) => i % 3 === 1))).toBeLessThan(0.01);
  });
});

it('Die Schulstraße hinter der Schule hat keinen Gehweg', () => {
  const lane = { id: 'a', cls: 'living_street', name: 'Schulstraße', width: 4.25, surface: 'asphalt', sidewalk: [0, 1], line: [[-314, 0, 107], [-275, 0, 68], [-250, 0, 43]] } as unknown as Road;
  const [road] = surveyRoads([lane]);
  expect(road!.cls).toBe('service');
  expect(road!.sidewalk).toBeUndefined();
});
