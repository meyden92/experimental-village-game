import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAP_UNIT, MAP_VERSION, pack, type LandUse, type MapFile, type RoadKind } from '../../src/ui/map-data.ts';
import type { Road, Tile, WorldIndex } from '../../src/world/schema.ts';
import type { Footing } from '../../src/world/terrain.ts';

type Point = [number, number];

const KINDS: Record<string, RoadKind> = {
  motorway: 'main', trunk: 'main', primary: 'main', secondary: 'main', tertiary: 'main',
  residential: 'street', unclassified: 'street', living_street: 'street', pedestrian: 'street', road: 'street',
  service: 'drive', track: 'drive',
};
const LAND: Partial<Record<string, LandUse>> = {
  residential: 'built', farm: 'built', commercial: 'built', public: 'public', sport: 'public', meadow: 'meadow', forest: 'forest',
};
const SURFACES: Record<string, Footing> = {
  asphalt: 'asphalt', concrete: 'asphalt', paved: 'asphalt', 'concrete:plates': 'stone', 'concrete:lanes': 'stone',
  paving_stones: 'stone', sett: 'stone', cobblestone: 'stone', bricks: 'stone',
  gravel: 'gravel', fine_gravel: 'gravel', compacted: 'gravel', pebblestone: 'gravel', unpaved: 'gravel',
  ground: 'soil', dirt: 'soil', earth: 'soil', mud: 'soil', sand: 'soil',
  grass: 'grass', grass_paver: 'grass', wood: 'wood', metal: 'metal',
};
/** Belag, wenn OpenStreetMap keinen nennt */
const USUAL: Record<RoadKind, Footing> = { main: 'asphalt', street: 'asphalt', drive: 'gravel', path: 'gravel' };

/** Verdichtet alle Kacheln eines Weltordners zu map.json. */
export function buildMap(world: string): MapFile {
  const index = JSON.parse(readFileSync(join(world, 'index.json'), 'utf8')) as WorldIndex;
  const map: MapFile = {
    version: MAP_VERSION, boundary: index.boundary.map(pack), land: {}, water: [], ditches: [], roads: [], buildings: [], trees: [],
  };
  const roads: Road[] = [];
  for (const { id } of index.tiles) {
    const file = join(world, 'tiles', id, 'tile.json');
    if (!existsSync(file)) continue;
    const tile = JSON.parse(readFileSync(file, 'utf8')) as Tile;
    for (const plot of tile.plots) {
      const use = LAND[plot.use ?? ''];
      if (use) (map.land[use] ??= []).push(pack(plot.ring));
    }
    for (const water of tile.waters) {
      if (water.kind === 'area') map.water.push(pack(water.ring));
      else map.ditches.push({ w: water.width, p: pack(water.line) });
    }
    for (const building of tile.buildings) map.buildings.push(pack(building.footprint));
    for (const { x, z, r } of tile.trees) map.trees.push(...[x, z, r].map((v) => Math.round(v / MAP_UNIT)));
    roads.push(...tile.roads);
  }
  map.roads = joinRoads(roads);
  return map;
}

/** Hängt an Kachelgrenzen und Kreuzungen geschnittene Stücke gleicher Art wieder zusammen. */
export function joinRoads(roads: readonly Road[]): MapFile['roads'] {
  const groups = new Map<string, { road: MapFile['roads'][number]; lines: Point[][] }>();
  for (const road of roads) {
    const k = KINDS[road.cls.replace(/_link$/, '')] ?? 'path';
    const f = SURFACES[road.surface ?? ''] ?? USUAL[k];
    const w = Math.round(road.width * 10) / 10;
    const key = [road.name ?? '', k, f, w].join('|');
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { road: { k, w, f, ...(road.name && { n: road.name }), p: [] }, lines: [] }));
    group.lines.push(road.line.map(([x, , z]) => [x, z]));
  }
  return [...groups.values()].flatMap(({ road, lines }) => chain(lines).map((line) => ({ ...road, p: pack(line) })));
}

const keyOf = ([x, z]: Point) => `${Math.round(x / MAP_UNIT)}_${Math.round(z / MAP_UNIT)}`;

function chain(lines: Point[][]): Point[][] {
  const open = new Map<string, Set<Point[]>>();
  const ends = (line: Point[]) => [keyOf(line[0]!), keyOf(line.at(-1)!)];
  for (const line of lines) for (const end of ends(line)) open.set(end, (open.get(end) ?? new Set()).add(line));
  const left = new Set(lines);
  const take = (at: Point): Point[] | undefined => {
    const next = [...(open.get(keyOf(at)) ?? [])].find((line) => left.has(line));
    if (next) left.delete(next);
    return next;
  };
  const result: Point[][] = [];
  for (const line of lines) {
    if (!left.delete(line)) continue;
    const joined = [...line];
    for (let next = take(joined.at(-1)!); next; next = take(joined.at(-1)!)) {
      joined.push(...(keyOf(next[0]!) === keyOf(joined.at(-1)!) ? next : next.toReversed()).slice(1));
    }
    for (let next = take(joined[0]!); next; next = take(joined[0]!)) {
      joined.unshift(...(keyOf(next.at(-1)!) === keyOf(joined[0]!) ? next : next.toReversed()).slice(0, -1));
    }
    result.push(joined);
  }
  return result;
}

export function writeMap(world: string): number {
  const text = JSON.stringify(buildMap(world));
  writeFileSync(join(world, 'map.json'), text);
  return text.length;
}
