/**
 * Fahrspuren für die Autos: node tools/traffic/build.ts [--plan Datei.json]
 * Braucht die Kacheln. Neu laufen lassen, wenn sich Straßen, Verkehrsinseln oder parkende Autos ändern.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { catalog, expandFence, expandItem, type TileProps } from '../../src/props/format.ts';
import type { Road, Tile, WorldIndex } from '../../src/world/schema.ts';
import { surveyRoads } from '../../src/world/survey.ts';
import { ROAD_PARTS } from '../../src/ground/survey-kinds.ts';
import { levelTerrain } from '../../src/landmarks/level.ts';
import { carveWaters } from '../../src/water/waters.ts';
import { TILE_SIZE, tileId } from '../../src/world/grid.ts';
import { decodeTerrain, sampleTerrain } from '../../src/world/terrain.ts';
import { buildNetwork, decksOf, Obstacles, packNetwork, type Point } from './network.ts';

const { values } = parseArgs({ options: { plan: { type: 'string' } } });
const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
/** Niedriger als das (m) fährt jedes Auto darüber: Kanaldeckel, Laub. */
const FLAT = 0.12;
/** Brücken stehen als Bauwerk in den Gebäudedaten, darüber wird gefahren. */
const BRIDGE = /^53001_/;

const obstacles = new Obstacles();
for (const ring of ROAD_PARTS.islands ?? []) obstacles.add(ring.map(([x, z]): Point => [x, z]));
const roads: Road[] = [];
const houses: Point[] = [];
const index = read<WorldIndex>('public/world/index.json');
for (const { id } of index.tiles) {
  const file = `public/world/tiles/${id}/tile.json`;
  if (!existsSync(file)) continue;
  const tile = read<Tile>(file);
  roads.push(...surveyRoads(tile.roads));
  for (const { footprint, kind, use } of tile.buildings) {
    if (BRIDGE.test(use ?? '')) continue;
    obstacles.add(footprint);
    if (kind === 'building') houses.push(footprint[0]!);
  }
  const props = `public/props/${id}.json`;
  if (!existsSync(props)) continue;
  const all = read<TileProps>(props);
  for (const { model, x, z, yaw, length, scale } of [...all.items.map((row) => expandItem(all, row)), ...all.fences.flatMap((row) => expandFence(all, row))]) {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    for (const [cx, cy, cz, w, h, d, turn] of catalog[model]!.boxes) {
      if (cy + h / 2 < FLAT || cy - h / 2 > 2.2) continue;
      const a = (turn * Math.PI) / 180;
      obstacles.add(([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, k]): Point => {
        const [u, v] = [(i * w) / 2, (k * d) / 2];
        const [lx, lz] = [(cx + u * Math.cos(a) + v * Math.sin(a)) * length, (cz - u * Math.sin(a) + v * Math.cos(a)) * scale];
        return [x + lx * c + lz * s, z - lx * s + lz * c];
      }));
    }
  }
}

const network = buildNetwork({ roads, houses, obstacles });
const terrain = new Map<string, (x: number, z: number) => number>();
const heightAt = (x: number, z: number): number => {
  const id = tileId({ ix: Math.floor(x / TILE_SIZE), iz: Math.floor(z / TILE_SIZE) });
  let at = terrain.get(id);
  if (!at) {
    const entry = index.tiles.find((t) => t.id === id);
    const file = `public/world/tiles/${id}/terrain.bin`;
    if (entry && existsSync(file)) {
      const heights = carveWaters(levelTerrain(decodeTerrain(new Uint8Array(readFileSync(file)).buffer, index), entry), entry);
      at = (u, v) => sampleTerrain(heights, entry, u, v);
    } else at = () => NaN;
    terrain.set(id, at);
  }
  return at(x, z);
};
const decks = decksOf(network.lanes, heightAt);
console.log(network.report.join('\n'));
console.log(`${decks.length} Brücken über Gräben`);
mkdirSync('public/traffic', { recursive: true });
const text = JSON.stringify(packNetwork(network, decks));
writeFileSync('public/traffic/lanes.json', text);
console.log(`public/traffic/lanes.json: ${(text.length / 1024).toFixed(0)} KB`);
if (values.plan) writeFileSync(values.plan, JSON.stringify({ lanes: network.lanes, obstacles: obstacles.list }));
