/**
 * Sucht die Mündungen aller Schornsteine und die Unterkanten aller Dachrinnen:
 * node tools/roofs/build.ts → public/roofs/roofs.bin. Nach Änderungen an Häusern neu starten.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { centerOf, frontOf, siteOf } from '../../src/houses/context.ts';
import { buildHouse } from '../../src/houses/house.ts';
import { parseKit } from '../../src/houses/kit.ts';
import { MeshBuilder } from '../../src/houses/mesh.ts';
import { planHouse, repaired, withNumbers, type Override } from '../../src/houses/plan.ts';
import { encodeRoofs } from '../../src/roofs/format.ts';
import { withExtraBuildings } from '../../src/world/extra-buildings.ts';
import type { Tile, WorldIndex } from '../../src/world/schema.ts';
import { decodeTerrain } from '../../src/world/terrain.ts';

const WORLD = 'public/world';
type Point = [number, number, number];
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const mean = (points: readonly Point[], k: 0 | 1 | 2): number => points.reduce((sum, p) => sum + p[k], 0) / points.length;

/** Enden und Höhe der untersten Linie einer Rinne */
function lowestLine(points: readonly Point[]): number[] {
  const least = Math.min(...points.map((p) => p[1]));
  const low = points.filter((p) => p[1] < least + 0.02);
  const farthest = ([x, , z]: Point): Point => low.reduce((best, p) => (Math.hypot(p[0] - x, p[2] - z) > Math.hypot(best[0] - x, best[2] - z) ? p : best));
  const end = farthest(low[0]!);
  const around = ([x, , z]: Point): Point[] => low.filter((p) => Math.hypot(p[0] - x, p[2] - z) < 0.12);
  const [a, b] = [around(end), around(farthest(end))];
  return [mean(a, 0), mean(a, 2), mean(b, 0), mean(b, 2), least];
}

const index = json<WorldIndex>(`${WORLD}/index.json`);
const bin = readFileSync('public/houses/kit.bin');
const kit = parseKit(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);
const overrides = withNumbers(json<Record<string, Override>>('data/houses.json'), json<Record<string, string>>('data/house-numbers.json'));
const landmarks = json<object>('data/landmarks.json');
const tiles = new Map(index.tiles.map((entry) => {
  const terrain = decodeTerrain(new Uint8Array(readFileSync(`${WORLD}/tiles/${entry.id}/terrain.bin`)).buffer, index);
  return [entry.id, withExtraBuildings(json<Tile>(`${WORLD}/tiles/${entry.id}/tile.json`), terrain, entry)] as const;
}));

const chimneys: number[] = [];
const gutters: number[] = [];
for (const { id, ix, iz } of index.tiles) {
  const around = [-1, 0, 1].flatMap((dz) => [-1, 0, 1].flatMap((dx) => tiles.get(`${ix + dx}_${iz + dz}`) ?? []));
  const buildings = around.flatMap((t) => t.buildings);
  const roads = around.flatMap((t) => t.roads);
  for (const raw of tiles.get(id)!.buildings) {
    if (raw.id in landmarks) continue;
    const override = overrides[raw.id];
    const building = repaired(raw, override);
    const [cx, cz] = centerOf(building);
    const near = buildings.filter((o) => o.footprint.some(([x, z]) => Math.hypot(x - cx, z - cz) < 60));
    const site = siteOf(building, near, override?.front ?? frontOf(building, roads));
    const mesh = new MeshBuilder([0, 0], true);
    const plan = planHouse(building, site, override);
    buildHouse(mesh, plan, site, kit, 'near');
    const { position, index: corners } = mesh.finish();
    mesh.groups!.forEach(({ name, triangle }, i) => {
      const top = /^(chimney(Cap|Hood|Cowl|Pots)|flueTop)$/.test(name);
      if (!top && name !== 'gutter') return;
      const end = mesh.groups![i + 1]?.triangle ?? corners.length / 3;
      const points = [...new Set(corners.slice(triangle * 3, end * 3))].map((v): Point => [position[v * 3]!, position[v * 3 + 1]!, position[v * 3 + 2]!]);
      // Unter einer Haube quillt der Rauch seitlich hervor, sonst kommt er oben heraus.
      const heights = points.map((p) => p[1]);
      const covered = /Hood|flue/.test(name);
      if (top) chimneys.push(mean(points, 0), covered ? Math.min(...heights) + 0.08 : Math.max(...heights), mean(points, 2));
      else gutters.push(...lowestLine(points));
    });
  }
}
mkdirSync('public/roofs', { recursive: true });
writeFileSync('public/roofs/roofs.bin', encodeRoofs({ chimneys: new Float32Array(chimneys), gutters: new Float32Array(gutters) }));
console.log(`${chimneys.length / 3} Schornsteine, ${gutters.length / 5} Dachrinnen`);
