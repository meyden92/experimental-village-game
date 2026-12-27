import { existsSync, readFileSync } from 'node:fs';
import { ROAD_PARTS } from '../../src/ground/survey-kinds.ts';
import { buildRoadField, type RoadField } from '../../src/ground/roads.ts';
import { levelTerrain } from '../../src/landmarks/level.ts';
import { clearRoads } from '../../src/world/clear-roads.ts';
import { TERRAIN_SAMPLES, TILE_SIZE, tileId } from '../../src/world/grid.ts';
import type { Building, Road, Tile, WorldIndex } from '../../src/world/schema.ts';
import { withExtraBuildings } from '../../src/world/extra-buildings.ts';
import { withSurvey } from '../../src/world/survey.ts';
import { decodeTerrain } from '../../src/world/terrain.ts';
import { carveWaters, clearWaters } from '../../src/water/waters.ts';
import { clearPylons } from '../../src/world/clear-pylons.ts';
import { decodeGrayPng } from '../lib/png.ts';

export type Vec = readonly [number, number];

/** Kantenlänge einer Rasterzelle in m, wie in ground.png */
export const CELL = 0.25;
export const PER_TILE = TILE_SIZE / CELL;

/** Was auf einer Rasterzelle liegt, als Bits */
export const FLAG = {
  building: 1,
  hedge: 2,
  trunk: 4,
  /** Fahrbahn und Gehweg öffentlicher Straßen */
  road: 8,
  item: 16,
  fence: 32,
  /** Zufahrten und Feldwege: Hier steht nichts im Weg, Autos dürfen */
  lane: 64,
  /** Vor Türen und Toren freihalten */
  keep: 128,
} as const;

const PAVED = new Set(['asphalt', 'paving', 'gravel']);
const GREEN = new Set(['lawn', 'pitch', 'meadow', 'bed', 'soil']);
/** Klassen, auf denen Autos fahren, ohne dass es eine Einfahrt wäre */
const STREETS = new Set(['secondary', 'tertiary', 'residential', 'unclassified', 'living_street']);

/** Platz einer Kachel in den Feldern */
const slot = (ix: number, iz: number): number => (ix + 64) * 128 + iz + 64;

function cellOf(x: number, z: number): number {
  const cx = Math.min(PER_TILE - 1, Math.floor((x - Math.floor(x / TILE_SIZE) * TILE_SIZE) / CELL));
  const cz = Math.min(PER_TILE - 1, Math.floor((z - Math.floor(z / TILE_SIZE) * TILE_SIZE) / CELL));
  return cz * PER_TILE + cx;
}

export const isStreet = (road: Road): boolean => STREETS.has(road.cls);

/** Grundstücke, die zusammen als ein Hof gelten */
export interface Yard {
  index: number;
  use: string;
  rings: Vec[][];
  buildings: Building[];
  /** Name der Kachel und Grundstücksnummer, Startwert des Zufalls */
  id: string;
  area: number;
}

/** Alle Kacheln als Raster von 0,25 m: Bodenart, Belegung und Hof. */
export class Land {
  readonly index: WorldIndex;
  readonly tiles = new Map<string, Tile>();
  readonly roads: Road[] = [];
  readonly buildings: Building[] = [];
  yards: Yard[] = [];
  /** Je Kachel ein Feld, Platz siehe slot(); Texte als Schlüssel wären hier zehnmal langsamer. */
  private readonly classes: (Uint8Array | undefined)[] = [];
  private readonly flags: (Uint8Array | undefined)[] = [];
  private readonly owners: (Uint16Array | undefined)[] = [];
  private readonly fields: (RoadField | null | undefined)[] = [];
  private readonly paved: boolean[];
  private readonly green: boolean[];

  /** `area` (x0, z0, x1, z1) lädt nur einen Ausschnitt, zum Ausprobieren. */
  constructor(area?: readonly [number, number, number, number], folder = 'public/world') {
    this.index = JSON.parse(readFileSync(`${folder}/index.json`, 'utf8')) as WorldIndex;
    this.paved = this.index.groundClasses.map((c) => PAVED.has(c));
    this.green = this.index.groundClasses.map((c) => GREEN.has(c));
    for (const entry of this.index.tiles) {
      const { id, ix, iz } = entry;
      const [x, z] = [ix * TILE_SIZE, iz * TILE_SIZE];
      if (area && (x + TILE_SIZE <= area[0] || z + TILE_SIZE <= area[1] || x >= area[2] || z >= area[3])) continue;
      const raw = JSON.parse(readFileSync(`${folder}/tiles/${id}/tile.json`, 'utf8')) as Tile;
      const heights = carveWaters(levelTerrain(decodeTerrain(new Uint8Array(readFileSync(`${folder}/tiles/${id}/terrain.bin`)).buffer, this.index), entry), entry);
      // Bäume und Hecken dort, wo das Spiel sie hinstellt (tile-source.ts)
      const tile = withSurvey(withExtraBuildings(clearWaters(clearRoads(clearPylons(raw), heights, entry), heights, entry), heights, entry), heights, entry);
      this.tiles.set(id, tile);
      const at = slot(ix, iz);
      this.classes[at] = decodeGrayPng(readFileSync(`${folder}/tiles/${id}/ground.png`)).pixels;
      this.flags[at] = new Uint8Array(PER_TILE ** 2);
      this.owners[at] = new Uint16Array(PER_TILE ** 2);
      this.buildings.push(...tile.buildings);
    }
    this.roads = joinRoads([...this.tiles.values()].flatMap((t) => t.roads));
    this.markWorld();
  }

  has(x: number, z: number): boolean {
    return this.classes[slot(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))] !== undefined;
  }

  /** Die rohen Felder aller Kacheln, zeilenweise von Nordwesten */
  *grids(): Generator<[string, { flags: Uint8Array; owners: Uint16Array; x: number; z: number }]> {
    for (const { id, ix, iz } of [...this.index.tiles].sort((a, b) => a.iz - b.iz || a.ix - b.ix)) {
      const at = slot(ix, iz);
      if (this.flags[at]) yield [id, { flags: this.flags[at], owners: this.owners[at]!, x: ix * TILE_SIZE, z: iz * TILE_SIZE }];
    }
  }

  /** Belegung; außerhalb der Daten gilt alles als verbaut. */
  flag(x: number, z: number): number {
    const flags = this.flags[slot(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))];
    return flags ? flags[cellOf(x, z)]! : FLAG.building;
  }

  mark(x: number, z: number, bit: number): void {
    const flags = this.flags[slot(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))];
    if (flags) flags[cellOf(x, z)]! |= bit;
  }

  unmark(x: number, z: number, bit: number): void {
    const flags = this.flags[slot(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))];
    if (flags) flags[cellOf(x, z)]! &= ~bit;
  }

  /** Nummer des Hofs an einer Stelle, 0 ohne Flurstück */
  yardAt(x: number, z: number): number {
    const owners = this.owners[slot(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))];
    return owners ? owners[cellOf(x, z)]! : 0;
  }

  /** Füllt zeilenweise, denn die Flurstücke bedecken das ganze Gebiet. */
  private setOwner(ring: readonly Vec[], owner: number): void {
    fillRows(ring, CELL, (from, to, z) => {
      const count = Math.max(0, Math.ceil((to - from) / CELL - 1e-9));
      for (let done = 0; done < count; ) {
        const x = from + done * CELL;
        const start = cellOf(x, z);
        const run = Math.min(count - done, PER_TILE - (start % PER_TILE));
        this.owners[slot(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))]?.fill(owner, start, start + run);
        done += run;
      }
    });
  }

  private classAt(x: number, z: number): number {
    const classes = this.classes[slot(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))];
    return classes ? classes[cellOf(x, z)]! : -1;
  }

  className(x: number, z: number): string {
    return this.index.groundClasses[this.classAt(x, z)] ?? 'none';
  }

  isPaved(x: number, z: number): boolean {
    return this.paved[this.classAt(x, z)] ?? false;
  }

  isGreen(x: number, z: number): boolean {
    return this.green[this.classAt(x, z)] ?? false;
  }

  /** Abstand zur Kante der gezeichneten Fahrbahn oder, mit `walk`, von Fahrbahn und Gehweg; innen negativ. */
  toRoad(x: number, z: number, walk = true): number {
    const [ix, iz] = [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
    const at = slot(ix, iz);
    let field = this.fields[at];
    if (field === undefined) {
      const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dz) => this.tiles.get(tileId({ ix: ix + dx, iz: iz + dz }))?.roads ?? []));
      field = this.fields[at] = buildRoadField(around, { ix, iz }, ROAD_PARTS);
    }
    if (!field) return Infinity;
    const values = walk ? field.paved : field.road;
    const [u, v] = [x - ix * TILE_SIZE, z - iz * TILE_SIZE];
    const [c, r] = [Math.min(Math.floor(u), TERRAIN_SAMPLES - 2), Math.min(Math.floor(v), TERRAIN_SAMPLES - 2)];
    const [a, b] = [u - c, v - r];
    const value = (dc: number, dr: number) => values[(r + dr) * TERRAIN_SAMPLES + c + dc]!;
    return (value(0, 0) * (1 - a) + value(1, 0) * a) * (1 - b) + (value(0, 1) * (1 - a) + value(1, 1) * a) * b;
  }

  /** Liegt eines der Bits im Umkreis r? */
  near(x: number, z: number, r: number, bits: number): boolean {
    for (let dx = -r; dx <= r + 1e-6; dx += CELL) {
      for (let dz = -r; dz <= r + 1e-6; dz += CELL) {
        if (dx * dx + dz * dz <= r * r + 0.02 && this.flag(x + dx, z + dz) & bits) return true;
      }
    }
    return false;
  }

  /** Füllt ein Vieleck Zelle für Zelle, auf Wunsch gröber. */
  fill(ring: readonly Vec[], visit: (x: number, z: number) => void, step = CELL): void {
    fillRows(ring, step, (from, to, z) => {
      for (let x = from; x < to; x += step) visit(x, z);
    });
  }

  /** Markiert einen Streifen der halben Breite r um eine Linie. */
  stroke(line: readonly Vec[], r: number, bit: number): void {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1]!;
      const [bx, bz] = line[i]!;
      const length = Math.hypot(bx - ax, bz - az);
      if (length < 1e-6) continue;
      const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
      const e = r;
      const corner = (s: number, t: number): Vec => [
        (s < 0 ? ax - ux * e : bx + ux * e) - uz * t * r,
        (s < 0 ? az - uz * e : bz + uz * e) + ux * t * r,
      ];
      this.fill([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], (x, z) => this.mark(x, z, bit));
    }
  }

  private markWorld(): void {
    for (const b of this.buildings) this.fill(b.footprint, (x, z) => this.mark(x, z, FLAG.building));
    for (const tile of this.tiles.values()) {
      for (const h of tile.hedges) this.stroke(h.line.map(flat), Math.max(h.w / 2, 0.3), FLAG.hedge);
      for (const t of tile.trees) {
        const r = t.type === 'shrub' ? Math.min(t.r, 1) : 0.4;
        this.stroke([[t.x - 0.01, t.z], [t.x + 0.01, t.z]], r, FLAG.trunk);
      }
    }
    for (const road of this.roads) {
      const line = road.line.map(flat);
      if (isStreet(road)) {
        this.stroke(line, road.width / 2 + Math.max(...(road.sidewalk ?? [0])), FLAG.road);
      } else {
        this.stroke(line, Math.max(1.2, Math.min(road.width / 2, 1.6)), FLAG.lane);
      }
    }
    for (const { id } of this.index.tiles) {
      const file = `public/houses/${id}.json`;
      if (!existsSync(file)) continue;
      const houses = JSON.parse(readFileSync(file, 'utf8')) as Record<string, { openings?: Opening[] }>;
      for (const { openings = [] } of Object.values(houses)) {
        for (const o of openings) {
          const out = o.kind === 'garage' ? 1 : 1.5;
          this.stroke([[o.x, o.z], [o.x + o.nx * out, o.z + o.nz * out]], o.width / 2, FLAG.keep);
        }
      }
    }
    this.buildYards();
  }

  /** Fasst Flurstücke zu Höfen zusammen: Teilstücke unter einem Haus und schmale Reste daneben. */
  private buildYards(): void {
    const plots = [...this.tiles.entries()].flatMap(([id, t]) => t.plots.map((p) => ({ ...p, tile: id })));
    const parent = plots.map((_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
    plots.forEach((p, i) => {
      this.setOwner(p.ring, i + 1);
    });
    const livable = (i: number) => ['residential', 'farm', 'commercial', 'other', undefined].includes(plots[i]!.use);
    const cover = this.buildings.map((b) => {
      const count = new Map<number, number>();
      this.fill(b.footprint, (x, z) => {
        const y = this.yardAt(x, z);
        if (y) count.set(y - 1, (count.get(y - 1) ?? 0) + 1);
      }, 0.5);
      return count;
    });
    const built = new Set<number>();
    cover.forEach((count, k) => {
      const total = [...count.values()].reduce((a, b) => a + b, 0);
      const parts = [...count].filter(([, n]) => n > total * 0.15 && n > 10).map(([i]) => i);
      for (const i of parts) {
        if (this.buildings[k]!.kind === 'building') built.add(i);
        if (livable(i) && livable(parts[0]!)) parent[root(i)] = root(parts[0]!);
      }
    });
    const areaOf = plots.map((p) => Math.abs(ringArea(p.ring)));
    plots.forEach((p, i) => {
      if (built.has(i) || !livable(i) || areaOf[i]! > 1200 || root(i) !== i) return;
      const shared = new Map<number, number>();
      walkRing(p.ring, 1, (x, z, nx, nz) => {
        const o = this.yardAt(x + nx * 0.5, z + nz * 0.5);
        if (o && built.has(o - 1) && livable(o - 1)) shared.set(o - 1, (shared.get(o - 1) ?? 0) + 1);
      });
      const best = [...shared].sort((a, b) => b[1] - a[1])[0];
      if (best && best[1] > 6) parent[root(i)] = root(best[0]);
    });

    const numbers = new Map<number, number>();
    this.yards = [];
    plots.forEach((p, i) => {
      const r = root(i);
      let n = numbers.get(r);
      if (n === undefined) {
        n = this.yards.length;
        numbers.set(r, n);
        this.yards.push({ index: n + 1, use: plots[r]!.use ?? 'other', rings: [], buildings: [], id: `${plots[r]!.tile}/${plots[r]!.id}`, area: 0 });
      }
      this.yards[n]!.rings.push(clean(p.ring));
      this.yards[n]!.area += areaOf[i]!;
    });
    for (const owners of this.owners) {
      if (!owners) continue;
      for (let k = 0; k < owners.length; k++) if (owners[k]) owners[k] = numbers.get(root(owners[k]! - 1))! + 1;
    }
    cover.forEach((count, k) => {
      const best = [...count].sort((a, b) => b[1] - a[1])[0];
      if (best) this.yards[numbers.get(root(best[0]))!]!.buildings.push(this.buildings[k]!);
    });
  }
}

interface Opening {
  kind: 'door' | 'garage' | 'terrace';
  x: number;
  z: number;
  nx: number;
  nz: number;
  width: number;
}

export const flat = (p: readonly number[]): Vec => [p[0]!, p[p.length - 1]!];

/** Zeilen eines Vielecks: Mitte der ersten Zelle, Ende, Zeilenmitte */
function fillRows(ring: readonly Vec[], step: number, visit: (from: number, to: number, z: number) => void): void {
  let min = Infinity;
  let max = -Infinity;
  for (const [, z] of ring) {
    min = Math.min(min, z);
    max = Math.max(max, z);
  }
  for (let z = Math.floor(min / step) * step + step / 2; z < max; z += step) {
    const cuts: number[] = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[j]!;
      const [bx, bz] = ring[i]!;
      if (az > z !== bz > z) cuts.push(ax + ((z - az) * (bx - ax)) / (bz - az));
    }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      visit(Math.ceil(cuts[k]! / step - 0.5) * step + step / 2, cuts[k + 1]!, z);
    }
  }
}

export function ringArea(ring: readonly Vec[]): number {
  let sum = 0;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    sum += ax * bz - bx * az;
  });
  return sum / 2;
}

/** Läuft einen Ring ab. (nx, nz) zeigt nach außen. */
export function walkRing(
  ring: readonly Vec[],
  step: number,
  visit: (x: number, z: number, nx: number, nz: number, edge: number) => void,
): void {
  const side = Math.sign(ringArea(ring)) || 1;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-6) return;
    const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
    const count = Math.max(1, Math.round(length / step));
    for (let k = 0; k < count; k++) {
      const t = ((k + 0.5) / count) * length;
      visit(ax + ux * t, az + uz * t, uz * side, -ux * side, i);
    }
  });
}

/** Entfernt Punkte, die kaum von der Geraden abweichen; die Kataster-Ringe haben Treppen von 0,2 m. */
function clean(ring: readonly Vec[]): Vec[] {
  const out: Vec[] = [];
  const TOLERANCE = 0.3;
  const keep = simplify([...ring, ring[0]!], TOLERANCE);
  out.push(...keep.slice(0, -1));
  return out.length >= 3 ? out : [...ring];
}

export function simplify(line: readonly Vec[], tolerance: number): Vec[] {
  if (line.length < 3) return [...line];
  const [ax, az] = line[0]!;
  const [bx, bz] = line[line.length - 1]!;
  const length = Math.hypot(bx - ax, bz - az);
  let worst = 0;
  let at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const [x, z] = line[i]!;
    const d = length < 1e-6 ? Math.hypot(x - ax, z - az) : Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / length;
    if (d > worst) {
      worst = d;
      at = i;
    }
  }
  if (worst <= tolerance) return [line[0]!, line[line.length - 1]!];
  return [...simplify(line.slice(0, at + 1), tolerance), ...simplify(line.slice(at), tolerance).slice(1)];
}

/** Setzt Straßen wieder zusammen, die an den Kachelgrenzen geschnitten sind. */
function joinRoads(pieces: readonly Road[]): Road[] {
  const groups = Map.groupBy(pieces, (r) => `${r.id} ${r.bridge ?? false} ${r.width}`);
  const roads: Road[] = [];
  for (const group of groups.values()) {
    const open = group.map((r) => ({ ...r, line: [...r.line] }));
    while (open.length > 0) {
      const road = open.pop()!;
      for (let found = true; found; ) {
        found = false;
        for (let i = 0; i < open.length; i++) {
          const other = open[i]!.line;
          const same = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!) < 0.05;
          if (same(road.line.at(-1)!, other[0]!)) road.line.push(...other.slice(1));
          else if (same(other.at(-1)!, road.line[0]!)) road.line.unshift(...other.slice(0, -1));
          else continue;
          open.splice(i, 1);
          found = true;
          break;
        }
      }
      roads.push(road);
    }
  }
  return roads;
}
