import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildGround, dabs, DETAIL, PART } from '../src/ground/ground-mesh.ts';
import { buildRoadField, edgesAt } from '../src/ground/roads.ts';
import { ROAD_PARTS } from '../src/ground/survey-kinds.ts';
import { TERRAIN_SAMPLES } from '../src/world/grid.ts';
import type { Road, Tile } from '../src/world/schema.ts';
import { surveyRoads } from '../src/world/survey.ts';

const TILE = { ix: -2, iz: -2 };
const file = 'public/world/tiles/-2_-2/tile.json';
const lane = (extra: Partial<Road>): Road => ({ id: 'a', cls: 'residential', name: null, width: 5, surface: 'asphalt', line: [[0, 0, 0], [100, 0, 0]], ...extra }) as Road;

describe('Markierungen', () => {
  it('sind so lang wie ihre Striche, auch über einen Knick', () => {
    const length = (dash?: [number, number]) => dabs({ line: [[0, 0], [10, 0], [10, 10]], w: 0.2, dash }).reduce((sum, [a, b]) => sum + b.s - a.s, 0);
    expect(length()).toBeCloseTo(20);
    expect(length([3, 2])).toBeCloseTo(12);
  });
});

describe('Straßen nach dem Bestand', () => {
  it('machen aus der Bürgermeister-Seitle-Straße eine Zufahrt ohne Gehweg', () => {
    const [road] = surveyRoads([lane({ sidewalk: [1.75, 1], line: [[-465, 0, -476], [-444, 0, -500]] })]);
    expect(road!.cls).toBe('service');
    expect(road!.sidewalk).toBeUndefined();
  });
  it('unterbrechen eine Zufahrtslinie an der Hecke und lassen ihre Enden stehen', () => {
    const parts = surveyRoads([lane({ cls: 'service', line: [[-399, 0, -360], [-399, 0, -300]] })]);
    expect(parts.map(({ line }) => [line[0]![2], line.at(-1)![2]])).toEqual([[-360, -335], [-325, -300]]);
  });
});

// Die Kacheln liegen nicht im Repository.
describe.skipIf(!existsSync(file))('Kreisverkehr', () => {
  const roads = surveyRoads((JSON.parse(readFileSync(file, 'utf8')) as Tile).roads);
  const field = buildRoadField(roads, TILE, ROAD_PARTS)!;
  const at = (x: number, z: number) => edgesAt(field, TILE, x, z);

  it('hat eine grüne Mitte mit schmalem Rand und ringsum Fahrbahn', () => {
    for (let k = 0; k < 16; k++) {
      const [x, z] = [Math.cos((k * Math.PI) / 8), Math.sin((k * Math.PI) / 8)];
      const on = (r: number) => at(-368.5 + x * r, -357.7 + z * r);
      expect(on(8).paved).toBeGreaterThan(0);
      expect(on(11).road).toBeLessThan(0);
      expect(on(15).road).toBeLessThan(0);
    }
  });

  it('hat vier Verkehrsinseln mit Beet zwischen den Fahrstreifen', () => {
    for (const [x, z] of [[-381.4, -372.9], [-356.9, -372.7], [-385.5, -349.2], [-353, -346.2]] as const) expect(at(x, z).paved).toBeGreaterThan(0);
  });

  it('hat keinen Asphalt mehr auf dem Parkplatz der Neuburger Straße 2', () => {
    expect(at(-352, -420).paved).toBeGreaterThan(0);
  });

  it('malt Wartelinien nur auf die Fahrbahn', () => {
    const { paved } = buildGround(new Float32Array(TERRAIN_SAMPLES ** 2), field, 125, 125, 125, DETAIL[0]!);
    const painted = Array.from({ length: paved!.part.length / 4 }, (_, i) => i).filter((i) => paved!.part[i * 4 + 3] === PART.paint);
    expect(painted.length).toBeGreaterThan(200);
    for (const i of painted) expect(paved!.position[i * 3 + 1]).toBeLessThan(0.01);
    // Von oben sichtbar: gegen den Uhrzeigersinn, x nach Osten, z nach Süden
    const at = painted.indexOf(paved!.index.find((i) => painted.includes(i))!);
    const [a, b, c] = [0, 1, 2].map((k) => paved!.index[paved!.index.indexOf(painted[at]!) + k]! * 3) as [number, number, number];
    const p = paved!.position;
    expect((p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) - (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!)).toBeGreaterThan(0);
  });

  it('hat an der Zellgrenze keine Kante quer über die Fahrbahn', () => {
    // x = -375 schneidet die Kreisfahrbahn bei z = -345
    const { terrain } = buildGround(new Float32Array(TERRAIN_SAMPLES ** 2), field, 125, 125, 125, DETAIL[0]!);
    const used = new Set(terrain.index);
    for (const i of used) {
      const [x, y, z] = [0, 1, 2].map((k) => terrain.position[i * 3 + k]!) as [number, number, number];
      if (x === 0 && z >= 27 && z <= 31) expect(y).toBeLessThan(-0.02);
    }
  });
});
