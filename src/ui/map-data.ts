/** Ortsplan: kompakte Fassung der Weltdaten für Karte, Straßenschilder und Klang. */
import type { Footing } from '../world/terrain.ts';

export type LandUse = 'built' | 'public' | 'meadow' | 'forest';
export type RoadKind = 'main' | 'street' | 'drive' | 'path';

/** Punkte als x0, z0, dann Unterschiede zum vorigen Punkt, in MAP_UNIT Metern gerundet. */
export type Packed = number[];
export const MAP_UNIT = 0.25;
export const MAP_VERSION = 1;

/** public/world/map.json, erzeugt von `npm run map` */
export interface MapFile {
  version: typeof MAP_VERSION;
  boundary: Packed[];
  land: Partial<Record<LandUse, Packed[]>>;
  water: Packed[];
  /** Gräben mit Breite */
  ditches: { w: number; p: Packed }[];
  roads: { k: RoadKind; w: number; f: Footing; n?: string; p: Packed }[];
  buildings: Packed[];
  /** x, z, Kronenradius hintereinander in MAP_UNIT */
  trees: number[];
}

export type Line = Float32Array;

export interface MapRoad {
  kind: RoadKind;
  width: number;
  footing: Footing;
  name: string | null;
  /** x, z abwechselnd in Metern */
  line: Line;
  bounds: [minX: number, minZ: number, maxX: number, maxZ: number];
}

export interface VillageMap {
  boundary: Line[];
  land: Partial<Record<LandUse, Line[]>>;
  water: Line[];
  ditches: { width: number; line: Line }[];
  roads: MapRoad[];
  buildings: Line[];
  trees: Float32Array;
}

export function pack(points: readonly (readonly number[])[]): Packed {
  const out: number[] = [];
  let [px, pz] = [0, 0];
  for (const point of points) {
    const x = Math.round(point[0]! / MAP_UNIT);
    const z = Math.round(point.at(-1)! / MAP_UNIT);
    if (out.length > 0 && x === px && z === pz) continue;
    out.push(x - px, z - pz);
    [px, pz] = [x, z];
  }
  return out;
}

export function unpack(packed: Packed): Line {
  const line = new Float32Array(packed.length);
  let [x, z] = [0, 0];
  for (let i = 0; i < packed.length; i += 2) {
    x += packed[i]!;
    z += packed[i + 1]!;
    line[i] = x * MAP_UNIT;
    line[i + 1] = z * MAP_UNIT;
  }
  return line;
}

function boundsOf(line: Line): MapRoad['bounds'] {
  const b: MapRoad['bounds'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < line.length; i += 2) {
    b[0] = Math.min(b[0], line[i]!);
    b[1] = Math.min(b[1], line[i + 1]!);
    b[2] = Math.max(b[2], line[i]!);
    b[3] = Math.max(b[3], line[i + 1]!);
  }
  return b;
}

export function readMap(file: MapFile): VillageMap {
  if (file.version !== MAP_VERSION) throw new Error(`map.json hat Fassung ${file.version}, erwartet ist ${MAP_VERSION}`);
  return {
    boundary: file.boundary.map(unpack),
    land: Object.fromEntries(Object.entries(file.land).map(([use, rings]) => [use, rings.map(unpack)])),
    water: file.water.map(unpack),
    ditches: file.ditches.map(({ w, p }) => ({ width: w, line: unpack(p) })),
    roads: file.roads.map(({ k, w, f, n, p }) => {
      const line = unpack(p);
      return { kind: k, width: w, footing: f, name: n ?? null, line, bounds: boundsOf(line) };
    }),
    buildings: file.buildings.map(unpack),
    trees: Float32Array.from(file.trees, (v) => v * MAP_UNIT),
  };
}

/** Lädt den Ortsplan. null, wenn in diesem Ordner noch keine Weltdaten liegen. */
export async function loadMap(url: string): Promise<VillageMap | null> {
  const response = await fetch(url);
  // Vite antwortet auf fehlende Dateien mit der Startseite.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) return null;
  return readMap((await response.json()) as MapFile);
}

function distanceTo(line: Line, x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const ax = line[i]!;
    const az = line[i + 1]!;
    const dx = line[i + 2]! - ax;
    const dz = line[i + 3]! - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

/** Nächster Stützpunkt einer Straße, auf der man stehen kann */
export function nearestRoadPoint(map: VillageMap, x: number, z: number): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let distance = Infinity;
  for (const { line } of map.roads) {
    for (let i = 0; i < line.length; i += 2) {
      const d = Math.hypot(line[i]! - x, line[i + 1]! - z);
      if (d < distance) [best, distance] = [{ x: line[i]!, z: line[i + 1]! }, d];
    }
  }
  return best;
}

/** Nächste Straße, deren Rand höchstens `reach` Meter entfernt ist. */
function nearestRoad(map: VillageMap, x: number, z: number, reach: number, accept: (road: MapRoad) => boolean): MapRoad | null {
  let best: MapRoad | null = null;
  let distance = reach;
  for (const road of map.roads) {
    const [minX, minZ, maxX, maxZ] = road.bounds;
    const pad = distance + road.width / 2;
    if (x < minX - pad || x > maxX + pad || z < minZ - pad || z > maxZ + pad || !accept(road)) continue;
    const d = distanceTo(road.line, x, z) - road.width / 2;
    if (d < distance) [best, distance] = [road, d];
  }
  return best;
}

/** Name der Straße, auf der oder neben der man steht */
export const streetAt = (map: VillageMap, x: number, z: number): string | null =>
  nearestRoad(map, x, z, 6, (road) => road.name !== null)?.name ?? null;

/** Belag laut Straßenkarte, abseits davon Gras */
export const footingAt = (map: VillageMap, x: number, z: number): Footing => nearestRoad(map, x, z, 0, () => true)?.footing ?? 'grass';

/** 0 im freien Feld, 1 zwischen Häusern */
export function villageAt(map: VillageMap, x: number, z: number): number {
  const reach = 150;
  let count = 0;
  for (const line of map.buildings) if (Math.hypot(line[0]! - x, line[1]! - z) < reach) count++;
  return Math.min(1, count / 25);
}
