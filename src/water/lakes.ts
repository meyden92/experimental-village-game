import { GROUND_PIXELS, TERRAIN_SAMPLES, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Tile } from '../world/schema.ts';
import { sampleTerrain } from '../world/terrain.ts';
import data from './lakes.json' with { type: 'json' };

/**
 * Seen und Teiche des ganzen Dorfs, erzeugt von tools/water/build.ts. Ein See reicht über viele Kacheln,
 * gehört in den Kacheldaten aber nur zu einer; hier kennt ihn jede.
 */
export interface Lake {
  /** Höhe des Wasserspiegels in Metern */
  level: number;
  /** Ufer und Inseln, je Ring x und z abwechselnd */
  rings: number[][];
  box: [minX: number, minZ: number, maxX: number, maxZ: number];
  /** Farbe im Luftbild (sRGB, 0 bis 255), wenn sie bekannt ist */
  color?: [number, number, number];
}

export const lakes = data as unknown as readonly Lake[];

/** Tiefe des Grunds: je Meter vom Ufer `slope`, höchstens `most`. Die Katze schwimmt, tiefer sieht man nicht. */
const BED = { slope: 0.35, most: 1.6 };
/** So weit (m) um die Uferlinie wird das Gelände angepasst. */
const REACH = 6;
/**
 * Das Ufer steigt höchstens `slope` je Meter auf `high` über den Spiegel und läuft ab `keep` Metern wieder in das
 * Gelände aus. Steiler als `steep` wird es nicht, sonst wäre die Wasserlinie auf dem 1-m-Raster gezackt.
 */
const BANK = { slope: 0.35, high: 0.3, keep: 3, fall: 0.35, steep: 0.5, steepUntil: 1.5, beyond: 2 };
/** So weit (m) liegt der Boden unter den Pfoten einer schwimmenden Katze unter dem Spiegel, wie in den Becken. */
const SWIM = 0.18;
/** Bäume, die das Luftbild so weit (m) im See sieht, sind Schatten oder Pflanzen im Wasser; nähere stehen am Ufer. */
const OVERHANG = 7;
const ASHORE = 0.8;

const touches = ({ box }: Lake, x0: number, z0: number, x1: number, z1: number): boolean =>
  box[0] < x1 && box[2] > x0 && box[1] < z1 && box[3] > z0;

export const lakesNear = ({ ix, iz }: TileIndex, all: readonly Lake[] = lakes): Lake[] =>
  all.filter((lake) => touches(lake, ix * TILE_SIZE - REACH, iz * TILE_SIZE - REACH, (ix + 1) * TILE_SIZE + REACH, (iz + 1) * TILE_SIZE + REACH));

export function inLake({ rings }: Lake, x: number, z: number): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const az = ring[i + 1]!, bz = ring[j + 1]!;
      if (az > z !== bz > z && x < ((ring[j]! - ring[i]!) * (z - az)) / (bz - az) + ring[i]!) inside = !inside;
    }
  }
  return inside;
}

function eachEdge({ rings }: Lake, visit: (ax: number, az: number, bx: number, bz: number) => void): void {
  for (const ring of rings) for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) visit(ring[j]!, ring[j + 1]!, ring[i]!, ring[i + 1]!);
}

/** Wo auf einer Linie von West nach Ost Land und Wasser wechseln */
function shoresOn(lake: Lake, z: number): number[] {
  const cuts: number[] = [];
  eachEdge(lake, (ax, az, bx, bz) => {
    if (az > z !== bz > z) cuts.push(ax + ((bx - ax) * (z - az)) / (bz - az));
  });
  return cuts.sort((a, b) => a - b);
}

const clamp = (v: number, low: number, high: number): number => Math.min(Math.max(v, low), high);

/** Nächster Punkt der Uferlinie */
function shoreAt(lake: Lake, x: number, z: number): { x: number; z: number; distance: number } {
  let best = { x, z, distance: Infinity };
  eachEdge(lake, (ax, az, bx, bz) => {
    const [dx, dz] = [bx - ax, bz - az];
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const [px, pz] = [ax + dx * t, az + dz * t];
    const distance = Math.hypot(x - px, z - pz);
    if (distance < best.distance) best = { x: px, z: pz, distance };
  });
  return best;
}

/** Senkt den Grund unter den Wasserspiegel und hebt zu niedrige Ufer an. Ändert `heights`. */
export function carveLakes(heights: Float32Array, tile: TileIndex, all?: readonly Lake[]): Float32Array {
  const near = lakesNear(tile, all);
  if (near.length === 0) return heights;
  const [left, top] = [tile.ix * TILE_SIZE, tile.iz * TILE_SIZE];
  const last = TERRAIN_SAMPLES - 1;
  const away = new Float32Array(heights.length);
  const wet = new Uint8Array(heights.length);
  const banks: [at: number, distance: number, level: number][] = [];
  for (const lake of near) {
    away.fill(REACH);
    // Abstände nur entlang der Uferlinie rechnen, ein See hat bis zu 60000 Messpunkte je Kachel.
    eachEdge(lake, (ax, az, bx, bz) => {
      const [dx, dz] = [bx - ax, bz - az];
      const square = dx * dx + dz * dz || 1;
      const from = (v: number) => clamp(Math.ceil(v - REACH), 0, last + 1);
      const to = (v: number) => clamp(Math.floor(v + REACH), -1, last);
      for (let row = from(Math.min(az, bz) - top); row <= to(Math.max(az, bz) - top); row++) {
        for (let col = from(Math.min(ax, bx) - left); col <= to(Math.max(ax, bx) - left); col++) {
          const [px, pz] = [left + col - ax, top + row - az];
          const t = clamp((px * dx + pz * dz) / square, 0, 1);
          const k = row * TERRAIN_SAMPLES + col;
          away[k] = Math.min(away[k]!, Math.hypot(px - dx * t, pz - dz * t));
        }
      }
    });
    for (let row = 0; row <= last; row++) {
      const cuts = shoresOn(lake, top + row + 1e-4).map((x) => x - left);
      for (let col = 0, passed = 0; col <= last; col++) {
        while (passed < cuts.length && cuts[passed]! <= col) passed++;
        const k = row * TERRAIN_SAMPLES + col;
        const d = away[k]!;
        if (passed % 2 === 1) {
          heights[k] = Math.min(heights[k]!, lake.level - Math.min(d * BED.slope, BED.most));
          wet[k] = 1;
        } else if (d < REACH) banks.push([k, d, lake.level]);
      }
    }
  }
  // Ufer erst zum Schluss: Wo zwei Gewässer aneinanderstoßen, darf keines einen Damm in das andere bauen.
  for (const [k, d, level] of banks) {
    if (wet[k]) continue;
    const least = d < BANK.keep ? Math.min(d * BANK.slope, BANK.high) : BANK.high - (d - BANK.keep) * BANK.fall;
    const most = d * BANK.steep + Math.max(0, d - BANK.steepUntil) * BANK.beyond;
    heights[k] = level + clamp(heights[k]! - level, least, Math.max(least, most));
  }
  return heights;
}

/** Trägt die Seen als Wasser in die Bodenarten ein, damit am Grund nichts wächst. Ändert `classes`. */
export function paintLakes(classes: Uint8Array, tile: TileIndex, water: number, all?: readonly Lake[]): void {
  const perMeter = GROUND_PIXELS / TILE_SIZE;
  for (const lake of lakesNear(tile, all)) {
    for (let row = 0; row < GROUND_PIXELS; row++) {
      const cuts = shoresOn(lake, tile.iz * TILE_SIZE + (row + 0.5) / perMeter).map((x) =>
        clamp(Math.round((x - tile.ix * TILE_SIZE) * perMeter), 0, GROUND_PIXELS));
      for (let i = 0; i + 1 < cuts.length; i += 2) classes.fill(water, row * GROUND_PIXELS + cuts[i]!, row * GROUND_PIXELS + cuts[i + 1]!);
    }
  }
}

/** Bodenhöhe für die Katze: Wo der Grund tiefer liegt, schwimmt sie. */
export function floatHeight(near: readonly Lake[], x: number, z: number, height: number): number {
  for (const lake of near) {
    const swim = lake.level - SWIM;
    if (height < swim && touches(lake, x, z, x, z) && inLake(lake, x, z)) return swim;
  }
  return height;
}

/** Stellt Bäume, deren Krone über dem Wasser hängt, mit dem Stamm ans Ufer und streicht die mitten im See. */
export function clearLakes(tile: Tile, heights: Float32Array, index: TileIndex, all?: readonly Lake[]): Tile {
  const near = lakesNear(index, all);
  if (near.length === 0) return tile;
  const trees = tile.trees.flatMap((tree) => {
    const lake = near.find((l) => inLake(l, tree.x, tree.z));
    if (!lake) return [tree];
    const shore = shoreAt(lake, tree.x, tree.z);
    if (shore.distance > OVERHANG || shore.distance === 0) return [];
    const x = shore.x + ((shore.x - tree.x) / shore.distance) * ASHORE;
    const z = shore.z + ((shore.z - tree.z) / shore.distance) * ASHORE;
    return near.some((l) => inLake(l, x, z)) ? [] : [{ ...tree, x, y: sampleTerrain(heights, index, x, z), z }];
  });
  return { ...tile, trees };
}
