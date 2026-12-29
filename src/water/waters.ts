import { GROUND_PIXELS, TERRAIN_SAMPLES, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import { raiseCauseways } from './causeways.ts';
import type { Tile } from '../world/schema.ts';
import { sampleTerrain } from '../world/terrain.ts';
import ditchData from './ditches.json' with { type: 'json' };
import data from './lakes.json' with { type: 'json' };

/**
 * Seen, Teiche und Gräben des ganzen Dorfs, erzeugt von tools/water/build.ts. Ein See reicht über viele Kacheln,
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
  /** So weit (m) hält das Ufer seine Höhe, wenn der Teich kleiner ist als seine Mulde im Geländemodell, sonst BANK.keep */
  bank?: number;
}

/** Ein Graben, so weit er Wasser führt. An Rohren unter Straßen hört er auf und dahinter beginnt der nächste. */
export interface Ditch {
  /** Halbe Breite des Wassers in Metern */
  half: number;
  /** x, z und Wasserspiegel abwechselnd */
  line: number[];
  box: Lake['box'];
}

export interface Waters {
  lakes: readonly Lake[];
  ditches: readonly Ditch[];
}

export const waters: Waters = { lakes: data as unknown as Lake[], ditches: ditchData as unknown as Ditch[] };

/** Tiefe des Grunds: je Meter vom Ufer `slope`, höchstens `most`. Die Katze schwimmt, tiefer sieht man nicht. */
const BED = { slope: 0.35, most: 1.6 };
/** So weit (m) um die Uferlinie wird das Gelände angepasst. */
const REACH = 6;
/**
 * Das Ufer steigt höchstens `slope` je Meter auf `high` über den Spiegel und läuft ab `keep` Metern wieder in das
 * Gelände aus. Steiler als `steep` wird es nicht, sonst wäre die Wasserlinie auf dem 1-m-Raster gezackt.
 */
const BANK = { slope: 0.35, high: 0.3, keep: 3, fall: 0.35, steep: 0.5, steepUntil: 1.5, beyond: 2 };
/**
 * Grabensohle und Böschung: Beide laufen mit derselben Neigung `slope` durch den Wasserspiegel, erst ab `until` Metern
 * neben dem Wasser darf es steiler werden. Sonst wäre die Uferkante auf dem 1-m-Raster gezackt.
 */
const DITCH = { least: 0.02, slope: 0.6, most: 0.45, reach: 2, high: 0.15, until: 1.2, beyond: 2 };
/** So weit (m) liegt der Boden unter den Pfoten einer schwimmenden Katze unter dem Spiegel, wie in den Becken. */
const SWIM = 0.18;
/** Bäume, die das Luftbild so weit (m) im See sieht, sind Schatten oder Pflanzen im Wasser; nähere stehen am Ufer. */
const OVERHANG = 7;
const ASHORE = 0.8;

/** Rand (m) aus ungemähter Wiese um Seen und Teiche, ungleich breit */
const FRINGE = { least: 0.5, more: 1.4 };
/** Neben dem neuen Ufer (m) wird das Wasser der Karte zu Wiese. */
const DRIED = 12;

const reachOf = ({ bank = BANK.keep }: Lake): number => REACH - BANK.keep + bank;

const touches = ({ box }: Lake | Ditch, x0: number, z0: number, x1: number, z1: number): boolean =>
  box[0] < x1 && box[2] > x0 && box[1] < z1 && box[3] > z0;

export function watersNear({ ix, iz }: TileIndex, all: Waters = waters): Waters {
  const here = (water: Lake | Ditch) => {
    const reach = 'half' in water ? REACH : Math.max(reachOf(water), water.bank ? DRIED : 0);
    return touches(water, ix * TILE_SIZE - reach, iz * TILE_SIZE - reach, (ix + 1) * TILE_SIZE + reach, (iz + 1) * TILE_SIZE + reach);
  };
  return { lakes: all.lakes.filter(here), ditches: all.ditches.filter(here) };
}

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

/** Besucht alle Punkte eines Rasters bis `reach` Meter neben einem Graben, mit Abstand zur Mitte und Wasserspiegel dort. */
function alongDitch({ line }: Ditch, reach: number, spacing: number, left: number, top: number, count: number, visit: (at: number, distance: number, level: number) => void): void {
  const from = (v: number) => clamp(Math.ceil((v - reach) / spacing), 0, count);
  const to = (v: number) => clamp(Math.floor((v + reach) / spacing), -1, count - 1);
  for (let i = 3; i < line.length; i += 3) {
    const [ax, az, ay, bx, bz, by] = line.slice(i - 3, i + 3) as [number, number, number, number, number, number];
    const [dx, dz] = [bx - ax, bz - az];
    for (let row = from(Math.min(az, bz) - top); row <= to(Math.max(az, bz) - top); row++) {
      for (let col = from(Math.min(ax, bx) - left); col <= to(Math.max(ax, bx) - left); col++) {
        const [px, pz] = [left + col * spacing - ax, top + row * spacing - az];
        const along = (px * dx + pz * dz) / (dx * dx + dz * dz || 1);
        const t = clamp(along, 0, 1);
        const distance = Math.hypot(px - dx * t, pz - dz * t);
        // Am Ende hört das Wasser gerade auf, sonst grübe es sich unter die Straße.
        if (distance > reach || (i === 3 && along < 0) || (i === line.length - 3 && along > 1)) continue;
        visit(row * count + col, distance, ay + (by - ay) * t);
      }
    }
  }
}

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
export function carveWaters(heights: Float32Array, tile: TileIndex, all?: Waters): Float32Array {
  const near = watersNear(tile, all);
  if (near.lakes.length + near.ditches.length === 0) return raiseCauseways(heights, tile);
  const [left, top] = [tile.ix * TILE_SIZE, tile.iz * TILE_SIZE];
  const last = TERRAIN_SAMPLES - 1;
  const away = new Float32Array(heights.length);
  const wet = new Uint8Array(heights.length);
  const banks: [at: number, distance: number, level: number, keep: number][] = [];
  for (const lake of near.lakes) {
    const reach = reachOf(lake);
    away.fill(reach);
    // Abstände nur entlang der Uferlinie rechnen, ein See hat bis zu 60000 Messpunkte je Kachel.
    eachEdge(lake, (ax, az, bx, bz) => {
      const [dx, dz] = [bx - ax, bz - az];
      const square = dx * dx + dz * dz || 1;
      const from = (v: number) => clamp(Math.ceil(v - reach), 0, last + 1);
      const to = (v: number) => clamp(Math.floor(v + reach), -1, last);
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
        } else if (d < reach) banks.push([k, d, lake.level, lake.bank ?? BANK.keep]);
      }
    }
  }
  const dug = new Float32Array(near.ditches.length ? heights.length : 0).fill(Infinity);
  // Nur das nächste Grabenstück zählt, sonst hebt an jedem Knick das Nachbarstück das Ufer an.
  const beside = new Map<number, [distance: number, level: number]>();
  for (const ditch of near.ditches) {
    alongDitch(ditch, ditch.half + DITCH.reach, 1, left, top, TERRAIN_SAMPLES, (k, distance, level) => {
      const d = distance - ditch.half;
      if (d > 0) {
        if (d < (beside.get(k)?.[0] ?? Infinity)) beside.set(k, [d, level]);
      }
      else dug[k] = Math.min(dug[k]!, level - Math.min(DITCH.least - d * DITCH.slope, DITCH.most));
    });
  }
  dug.forEach((height, k) => {
    if (height === Infinity || wet[k]) return;
    heights[k] = Math.min(heights[k]!, height);
    wet[k] = 1;
  });
  for (const [k, [d, level]] of beside) {
    if (wet[k]) continue;
    const least = Math.min(d * DITCH.slope, DITCH.high);
    const most = d * DITCH.slope + Math.max(0, d - DITCH.until) * DITCH.beyond;
    heights[k] = level + clamp(heights[k]! - level, least, most);
  }
  // Ufer erst zum Schluss: Wo zwei Gewässer aneinanderstoßen, darf keines einen Damm in das andere bauen.
  for (const [k, d, level, keep] of banks) {
    if (wet[k]) continue;
    const least = d < keep ? Math.min(d * BANK.slope, BANK.high) : BANK.high - (d - keep) * BANK.fall;
    const most = d * BANK.steep + Math.max(0, d - BANK.steepUntil) * BANK.beyond;
    heights[k] = level + clamp(heights[k]! - level, least, Math.max(least, most));
  }
  return raiseCauseways(heights, tile);
}

/** Trägt Seen und Gräben als Wasser in die Bodenarten ein, damit am Grund nichts wächst. Ändert `classes`. */
export function paintWaters(classes: Uint8Array, tile: TileIndex, water: number, meadow: number, lawn: number, all?: Waters): void {
  const perMeter = GROUND_PIXELS / TILE_SIZE;
  const near = watersNear(tile, all);
  const paint = (ditch: Ditch, reach: number, visit: (k: number) => void) =>
    alongDitch(ditch, reach, 1 / perMeter, tile.ix * TILE_SIZE + 0.5 / perMeter, tile.iz * TILE_SIZE + 0.5 / perMeter, GROUND_PIXELS, visit);
  // Die Karte zeichnet Gräben auch dort ein, wo sie trocken sind, und bis zu anderthalb Meter neben ihrer Sohle.
  classes.forEach((kind, k) => { if (kind === water) classes[k] = meadow; });
  // Bis ans Wasser mäht niemand.
  const most = FRINGE.least + FRINGE.more;
  for (const lake of near.lakes) {
    eachEdge(lake, (ax, az, bx, bz) => {
      const [dx, dz] = [bx - ax, bz - az];
      const square = dx * dx + dz * dz || 1;
      const from = (v: number) => clamp(Math.floor((v - most) * perMeter), 0, GROUND_PIXELS);
      const to = (v: number) => clamp(Math.ceil((v + most) * perMeter), 0, GROUND_PIXELS);
      for (let row = from(Math.min(az, bz) - tile.iz * TILE_SIZE); row < to(Math.max(az, bz) - tile.iz * TILE_SIZE); row++) {
        for (let col = from(Math.min(ax, bx) - tile.ix * TILE_SIZE); col < to(Math.max(ax, bx) - tile.ix * TILE_SIZE); col++) {
          const k = row * GROUND_PIXELS + col;
          if (classes[k] !== lawn) continue;
          const [x, z] = [tile.ix * TILE_SIZE + (col + 0.5) / perMeter, tile.iz * TILE_SIZE + (row + 0.5) / perMeter];
          const t = clamp(((x - ax) * dx + (z - az) * dz) / square, 0, 1);
          const wide = FRINGE.least + FRINGE.more * (0.5 + 0.25 * Math.sin(x * 0.8 + z * 0.3) + 0.25 * Math.sin(z * 1.1 - x * 0.45));
          if (Math.hypot(x - ax - dx * t, z - az - dz * t) < wide) classes[k] = meadow;
        }
      }
    });
  }
  for (const ditch of near.ditches) paint(ditch, ditch.half, (k) => { classes[k] = water; });
  for (const lake of near.lakes) {
    for (let row = 0; row < GROUND_PIXELS; row++) {
      const cuts = shoresOn(lake, tile.iz * TILE_SIZE + (row + 0.5) / perMeter).map((x) =>
        clamp(Math.round((x - tile.ix * TILE_SIZE) * perMeter), 0, GROUND_PIXELS));
      for (let i = 0; i + 1 < cuts.length; i += 2) classes.fill(water, row * GROUND_PIXELS + cuts[i]!, row * GROUND_PIXELS + cuts[i + 1]!);
    }
  }
}

/** Bodenhöhe für die Katze: Wo der Grund tiefer liegt, schwimmt sie. */
export function floatHeight(near: Waters, x: number, z: number, height: number): number {
  for (const lake of near.lakes) {
    const swim = lake.level - SWIM;
    if (height < swim && touches(lake, x, z, x, z) && inLake(lake, x, z)) return swim;
  }
  let best = height;
  for (const { ax, az, ay, dx, dz, dy, square, reach, first, last } of stretchesAt(near, x, z)) {
    const along = ((x - ax) * dx + (z - az) * dz) / square;
    // Am Ende hört das Wasser gerade auf, wie in alongDitch.
    if ((first && along < 0) || (last && along > 1)) continue;
    const t = clamp(along, 0, 1);
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= reach) best = Math.max(best, ay + dy * t - SWIM);
  }
  return best;
}

/** Ein gerades Stück Graben von `a` aus, `reach` ist der Abstand zur Mitte, bis zu dem dort Wasser steht. */
interface Stretch { ax: number; az: number; ay: number; dx: number; dz: number; dy: number; square: number; reach: number; first: boolean; last: boolean }

/** Kantenlänge (m) der Felder, für die feststeht, welche Grabenstücke hineinreichen */
const PLOT = 8;
const plots = new WeakMap<Waters, Map<string, Stretch[]>>();

/**
 * Die Bodenhöhe fragt das Spiel tausendfach je Bild, und ein Graben hat Hunderte Stücke. Darum merkt sich jedes Feld
 * beim ersten Mal, welche Stücke hineinreichen.
 */
function stretchesAt(near: Waters, x: number, z: number): readonly Stretch[] {
  if (near.ditches.length === 0) return [];
  let known = plots.get(near);
  if (!known) plots.set(near, (known = new Map()));
  const [column, row] = [Math.floor(x / PLOT), Math.floor(z / PLOT)];
  const key = `${column},${row}`;
  const found = known.get(key);
  if (found) return found;
  const [x0, z0] = [column * PLOT, row * PLOT];
  const result: Stretch[] = [];
  for (const ditch of near.ditches) {
    if (!touches(ditch, x0, z0, x0 + PLOT, z0 + PLOT)) continue;
    const { line } = ditch;
    const reach = ditch.half + 0.3;
    for (let i = 3; i < line.length; i += 3) {
      const [ax, az, ay, bx, bz, by] = [line[i - 3]!, line[i - 2]!, line[i - 1]!, line[i]!, line[i + 1]!, line[i + 2]!];
      if (Math.min(ax, bx) - reach > x0 + PLOT || Math.max(ax, bx) + reach < x0 || Math.min(az, bz) - reach > z0 + PLOT || Math.max(az, bz) + reach < z0) continue;
      const [dx, dz] = [bx - ax, bz - az];
      result.push({ ax, az, ay, dx, dz, dy: by - ay, square: dx * dx + dz * dz || 1, reach, first: i === 3, last: i === line.length - 3 });
    }
  }
  known.set(key, result);
  return result;
}

/** Nächster Punkt auf der Mitte eines Grabens, wenn er näher als `reach` liegt */
function middleOf({ line }: Ditch, x: number, z: number, reach: number): { x: number; z: number; distance: number; nx: number; nz: number } | null {
  let best: ReturnType<typeof middleOf> = null;
  for (let i = 3; i < line.length; i += 3) {
    const [ax, az, bx, bz] = [line[i - 3]!, line[i - 2]!, line[i]!, line[i + 1]!];
    const [dx, dz] = [bx - ax, bz - az];
    const length = Math.hypot(dx, dz) || 1;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (length * length), 0, 1);
    const [px, pz] = [ax + dx * t, az + dz * t];
    const distance = Math.hypot(x - px, z - pz);
    if (distance < (best?.distance ?? reach)) best = { x: px, z: pz, distance, nx: -dz / length, nz: dx / length };
  }
  return best;
}

/** Stellt einen Baum, dessen Krone über einem Graben hängt, mit dem Stamm auf die nähere Böschung. */
function besideDitch(tree: Tile['trees'][number], ditches: readonly Ditch[], heights: Float32Array, index: TileIndex): Tile['trees'][number] {
  let { x, z } = tree;
  for (const ditch of ditches) {
    const free = ditch.half + ASHORE;
    if (!touches(ditch, x - ASHORE, z - ASHORE, x + ASHORE, z + ASHORE)) continue;
    const shore = middleOf(ditch, x, z, free);
    if (!shore) continue;
    // Genau auf der Mitte hat der Baum keine nähere Seite, dann zählt die Querrichtung.
    const [ux, uz] = shore.distance > 0.01 ? [(x - shore.x) / shore.distance, (z - shore.z) / shore.distance] : [shore.nx, shore.nz];
    [x, z] = [shore.x + ux * free, shore.z + uz * free];
  }
  return x === tree.x && z === tree.z ? tree : { ...tree, x, y: sampleTerrain(heights, index, x, z), z };
}

/** Stellt Bäume, deren Krone über dem Wasser hängt, mit dem Stamm ans Ufer und streicht die mitten im See. */
export function clearWaters(tile: Tile, heights: Float32Array, index: TileIndex, all?: Waters): Tile {
  const { lakes: near, ditches } = watersNear(index, all);
  if (near.length + ditches.length === 0) return tile;
  const trees = tile.trees.map((tree) => besideDitch(tree, ditches, heights, index)).flatMap((tree) => {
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
