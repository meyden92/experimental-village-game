import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCanopy, buildVerge, clip, type CanopyMesh, type VergeMesh } from '../src/fields/canopy.ts';
import { contains, edgeDistance, FIELDS, inTramline, offRow, RIDGE, ridgeAt, ROW, type Field, type Point } from '../src/fields/data.ts';
import { applyFieldCover, applyFieldKinds } from '../src/fields/margin.ts';
import { CLODS, PLANT_SETS, scatterClods, scatterPlants, scatterRidges, scatterWild, STRIDE, WILD } from '../src/fields/scatter.ts';
import { COVER } from '../src/ground/cover.ts';
import { KIND } from '../src/ground/kinds.ts';
import { GROUND_PIXELS } from '../src/world/grid.ts';

const flat = () => 0;
const field = (crop: Field['crop'], angle = 0.6, ring: Point[] = [[2, 3], [46, 8], [50, 44], [6, 40]]): Field => ({
  index: 0, crop, dx: Math.cos(angle), dz: Math.sin(angle), rings: [ring],
  x0: Math.min(...ring.map(([x]) => x)), x1: Math.max(...ring.map(([x]) => x)),
  z0: Math.min(...ring.map(([, z]) => z)), z1: Math.max(...ring.map(([, z]) => z)),
});
const areaOf = (ring: readonly Point[]) => Math.abs(ring.reduce((sum, [x, z], i) => {
  const [px, pz] = ring.at(i - 1)!;
  return sum + px * z - x * pz;
}, 0)) / 2;
const all = (list: Float32Array) => Array.from({ length: list.length / STRIDE }, (_, i) => [list[i * STRIDE]!, list[i * STRIDE + 2]!] as const);

describe('Felder', () => {
  it('hat hinter dem Hof der 19a einen Kartoffelacker', () => {
    const behind = FIELDS.find((f) => contains(f, -700, -465));
    expect(behind?.crop).toBe('potato');
    expect(FIELDS.some((f) => contains(f, -592, -510))).toBe(false);
  });

  it('sät nichts auf Bäume und Dinge aus dem Bestandsplan', () => {
    type Item = { id: string; at?: number[] };
    const items = readdirSync('data/survey').flatMap((file) => [JSON.parse(readFileSync(`data/survey/${file}`, 'utf8')) as { items: Item[] } | { items: Item[] }[]].flat().flatMap((block) => block.items));
    const sown = items.filter(({ at }) => at && FIELDS.some((f) => at[0]! > f.x0 && at[0]! < f.x1 && at[1]! > f.z0 && at[1]! < f.z1 && contains(f, at[0]!, at[1]!)));
    // Bricht das nach einem neuen Block: python tools/fields/build.py
    expect(sown.map(({ id }) => id)).toEqual([]);
  });

  it('stellt Pflanzen nur ins Feld und ohne Doppel an den Nähten der Stücke', () => {
    for (const set of PLANT_SETS) {
      const own = field(set.crop);
      const seen = new Set<string>();
      let count = 0;
      for (let z = 0; z < 64; z += set.patch) {
        for (let x = 0; x < 64; x += set.patch) {
          for (const [px, pz] of all(scatterPlants(set, [own], x, z, flat))) {
            expect(contains(own, px, pz)).toBe(true);
            seen.add(`${px.toFixed(3)}_${pz.toFixed(3)}`);
            count++;
          }
        }
      }
      expect(seen.size).toBe(count);
      const expected = areaOf(own.rings[0]!) / (set.row * set.along);
      expect(count).toBeGreaterThan(expected * 0.8);
      expect(count).toBeLessThan(expected * 1.05);
    }
  });

  it('setzt Kartoffeln auf die Dämme und lässt Fahrgassen frei', () => {
    const potatoes = field('potato');
    for (const [x, z] of all(scatterPlants(PLANT_SETS[0]!, [potatoes], 16, 16, flat))) expect(offRow(potatoes, x, z)).toBeLessThan(RIDGE.crown + 0.06);
    const wheat = PLANT_SETS.find(({ crop }) => crop === 'wheat')!;
    const own = field('wheat');
    for (const [x, z] of all(scatterPlants(wheat, [own], 16, 16, flat))) expect(inTramline(z * own.dx - x * own.dz)).toBe(false);
  });

  it('hebt den Boden unter den Pfoten nur auf Kartoffelfeldern', () => {
    let high = 0;
    for (let i = 0; i < 80; i++) high = Math.max(high, ridgeAt(-700 + i * 0.05, -465));
    expect(high).toBeGreaterThan(RIDGE.height * 0.95);
    expect(ridgeAt(-592, -510)).toBe(0);
  });

  it('legt Dämme lückenlos aneinander', () => {
    const ridges = [0, 16, 32, 48].flatMap((z) => [0, 16, 32, 48].flatMap((x) => all(scatterRidges([field('potato')], x, z, 16, flat))));
    const area = areaOf(field('potato').rings[0]!);
    expect(ridges.length * 2 * ROW.potato).toBeGreaterThan(area);
    expect(ridges.length * 2 * ROW.potato).toBeLessThan(area * 1.15);
  });

  it('baut die ferne Fläche so groß wie das Feld, nach oben gerichtet', () => {
    for (const angle of [0, 1]) {
      const own = field('wheat', angle);
      const mesh: CanopyMesh = { position: [], normal: [], row: [], index: [] };
      buildCanopy(own, 0, 0, 125, flat, mesh);
      let area = 0;
      for (let i = 0; i < mesh.index.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => mesh.index[i + k]!) as [number, number, number];
        if ([a, b, c].some((k) => mesh.row[k * 4 + 3] === 0)) continue;
        const at = (k: number) => [mesh.position[k * 3]!, mesh.position[k * 3 + 2]!] as const;
        const [p, q, r] = [at(a), at(b), at(c)];
        const up = ((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1])) / 2;
        expect(up).toBeGreaterThan(-1e-3);
        area += up;
      }
      expect(area).toBeCloseTo(areaOf(own.rings[0]!), 0);
    }
    expect(areaOf(clip([[0, 0], [10, 0], [10, 10], [0, 10]], 5, 5, 20, 20))).toBeCloseTo(25);
  });

  it('macht aus dem Rand des Ackers einen hohen Feldrain', () => {
    const tile = { ix: -3, iz: -2 };
    const kinds = new Uint8Array(GROUND_PIXELS ** 2).fill(KIND.crop);
    applyFieldKinds(kinds, tile);
    const at = (x: number, z: number) => Math.floor((z + 500) * 4) * GROUND_PIXELS + Math.floor((x + 750) * 4);
    expect(kinds[at(-700, -465)]).toBe(KIND.peat);
    expect(kinds[at(-600, -480)]).toBe(KIND.meadow);
    const cover = new Uint8Array(GROUND_PIXELS ** 2 * 4);
    for (let i = 0; i < kinds.length; i++) if (kinds[i] === KIND.meadow) cover.set([255, 30, COVER.meadow, 0], i * 4);
    applyFieldCover(cover, tile);
    const acre = FIELDS.find((f) => contains(f, -700, -465))!;
    let raised = 0;
    for (let x = -749; x < -501; x += 1) {
      for (let z = -499; z < -251; z += 1) {
        const i = at(x, z);
        if (cover[i * 4 + 1]! < 45) continue;
        raised++;
        expect(Math.min(...FIELDS.filter((f) => f.x1 > x - 5 && f.x0 < x + 5 && f.z1 > z - 5 && f.z0 < z + 5).map((f) => edgeDistance(f, x, z)))).toBeLessThan(2);
      }
    }
    expect(raised).toBeGreaterThan(50);
    expect(cover[at(-700, -465) * 4]).toBe(0);
    expect(edgeDistance(acre, -700, -465)).toBeGreaterThan(3);
  });

  it('pflanzt Stauden am Rain und am Fuß freier Bäume', () => {
    const own = field('wheat');
    const total = (lists: ReturnType<typeof scatterWild>) => WILD.reduce((n, name) => n + lists[name].length / STRIDE, 0);
    expect(total(scatterWild(0, 0, [], () => true, flat, [own]))).toBeGreaterThan(80);
    expect(total(scatterWild(0, 0, [], () => false, flat, [own]))).toBe(0);
    const tree = { x: 216, y: 0, z: 216, h: 9, r: 3, type: 'deciduous' as const };
    expect(total(scatterWild(200, 200, [tree], () => true, flat, [own]))).toBeGreaterThan(20);
  });

  it('streut Erdkrümel nur auf offenen Acker und liegt mit ihnen auf dem Boden', () => {
    const field = FIELDS.find(({ crop }) => crop === 'maize')!;
    const { patch, size } = CLODS;
    const [x0, z0] = [Math.floor((field.x0 + field.x1) / 2 / patch) * patch, Math.floor((field.z0 + field.z1) / 2 / patch) * patch];
    const list = scatterClods([field], x0, z0, () => 370);
    expect(list.length / STRIDE).toBeGreaterThan(100);
    for (let i = 0; i < list.length; i += STRIDE) {
      expect(contains(field, list[i]!, list[i + 2]!)).toBe(true);
      expect(list[i + 3]).toBeLessThanOrEqual(size[1]);
      expect(list[i + 1]! - 370).toBeLessThan(size[1]);
    }
    expect(scatterClods(FIELDS.filter(({ crop }) => crop === 'wheat'), x0, z0, () => 370)).toHaveLength(0);
  });

  it('säumt Felder in der Ferne außen mit einem durchgehenden Grasstreifen', () => {
    // Weit weg vom Ort, damit kein echtes Feld daneben liegt
    const far = field('potato', 0.6, [[90002, 90003], [90046, 90008], [90050, 90044], [90006, 90040]]);
    const verge: VergeMesh = { position: [], index: [], edge: [] };
    buildVerge(far, 90000, 90000, 64, flat, verge);
    expect(verge.index.length).toBeGreaterThan(100);
    expect(Math.max(...verge.index)).toBeLessThan(verge.position.length / 3);
    for (let i = 0; i < verge.position.length; i += 3) {
      const [x, z] = [verge.position[i]! + 90000, verge.position[i + 2]! + 90000];
      if (contains(far, x, z)) expect(edgeDistance(far, x, z)).toBeLessThan(0.6);
    }
  });
});
