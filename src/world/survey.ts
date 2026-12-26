import type { TileIndex } from './grid.ts';
import { TILE_SIZE } from './grid.ts';
import type { Hedge, Tile, Tree } from './schema.ts';
import { sampleTerrain } from './terrain.ts';
import block1 from '../../data/survey/block-1.json' with { type: 'json' };

/**
 * Setzt den von Hand erfassten Bestand (docs/bestand.md) über die Pflanzen der Kacheln.
 * Läuft einmal je Kachel, damit Boden, Pflanzen und Katze dasselbe sehen.
 */
type Point = [number, number];
interface Item {
  id: string;
  kind: string;
  owner: string;
  at?: number[];
  d?: number;
  /** Umkreis in Metern, in dem die Bäume der Kachel wegfallen, wenn das Luftbild dort sonst nichts zeigt */
  clear?: number;
  h?: number;
  w?: number;
  line?: number[][];
  ring?: number[][];
}
const items = (block1.items as Item[]).filter((item) => item.owner === 'boden');
const fences = (block1.items as Item[]).filter((item) => item.kind === 'fence' && item.line);

/** Näher als so viele Meter, dann ist die Pflanze der Kachel dieselbe wie die im Bestand. */
const SAME = 2.2;
/** Eine Hecke der Kachel, deren Mitte so nah an einer erfassten Linie liegt, ist dieselbe oder in Wahrheit ein Zaun. */
const SAME_LINE = 2.6;
/** Bäume mit diesen Endungen sind im Bestand als Nadelbaum beschrieben. */
const CONIFER = /fichte|kiefer/;

const inTile = ({ ix, iz }: TileIndex, x: number, z: number): boolean =>
  x >= ix * TILE_SIZE && x < (ix + 1) * TILE_SIZE && z >= iz * TILE_SIZE && z < (iz + 1) * TILE_SIZE;

/** Ob eine Stelle in einem von Hand erfassten Block liegt */
export function isSurveyed(x: number, z: number): boolean {
  const [minX, minZ, maxX, maxZ] = block1.bounds as [number, number, number, number];
  return x >= minX && z >= minZ && x <= maxX && z <= maxZ;
}

export function distanceToLine(x: number, z: number, line: readonly number[][]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i] as Point, [bx, bz] = line[i + 1] as Point;
    const dx = bx - ax, dz = bz - az;
    const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0), 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** Anteil der Heckenpunkte, die auf der Linie liegen */
const follows = (hedge: Hedge, line: readonly number[][]): boolean =>
  hedge.line.filter(([x, , z]) => distanceToLine(x, z, line) < SAME_LINE).length > hedge.line.length / 2;

/** Dichtes Gebüsch: versetzte Reihen von Sträuchern, zur Straße im Nordosten hin höher */
const THICKET = { step: 1.35, radius: 1.15 };
function thicket(ring: readonly number[][], height: number): { x: number; z: number; r: number; h: number }[] {
  const xs = ring.map(([x]) => x!), zs = ring.map(([, z]) => z!);
  const wave = (a: number, b: number) => (((Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1) + 1) % 1;
  const found = [];
  for (let z = Math.min(...zs), row = 0; z <= Math.max(...zs); z += THICKET.step, row++) {
    for (let x = Math.min(...xs) + (row % 2) * THICKET.step * 0.5; x <= Math.max(...xs); x += THICKET.step) {
      const at = [x + (wave(x, z) - 0.5) * 0.7, z + (wave(z, x) - 0.5) * 0.7] as const;
      if (!inRing(at[0], at[1], ring)) continue;
      const street = (x - z - Math.min(...xs) + Math.max(...zs)) / (Math.max(...xs) - Math.min(...xs) + Math.max(...zs) - Math.min(...zs));
      const h = height * (0.62 + 0.55 * street + 0.25 * wave(x + 3, z));
      found.push({ x: at[0], z: at[1], r: THICKET.radius * (0.85 + 0.4 * wave(x, z + 5)), h });
    }
  }
  return found;
}
function inRing(x: number, z: number, ring: readonly number[][]): boolean {
  let inside = false;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    if (az! > z !== bz! > z && x < ax! + ((z - az!) / (bz! - az!)) * (bx! - ax!)) inside = !inside;
  });
  return inside;
}

const surveyPlants = items.filter((item) => item.at && item.d && ['tree', 'shrub'].includes(item.kind));
const thickets = items.filter((item) => item.kind === 'shrubs' && item.ring);
/** Steht hier eine erfasste Einzelpflanze oder erfasstes Gebüsch? */
export const isSurveyPlant = (x: number, z: number): boolean => thickets.some(({ ring }) => inRing(x, z, ring!)) || surveyPlants.some(({ at }) => Math.hypot(x - at![0]!, z - at![1]!) < 0.05);

export function withSurvey(tile: Tile, heights: Float32Array, index: TileIndex): Tile {
  const plants = surveyPlants;
  const hedges = items.filter((item) => item.kind === 'hedge' && item.line);
  const [minX, minZ, maxX, maxZ] = block1.bounds as [number, number, number, number];
  if (maxX < index.ix * TILE_SIZE || minX > (index.ix + 1) * TILE_SIZE || maxZ < index.iz * TILE_SIZE || minZ > (index.iz + 1) * TILE_SIZE) return tile;

  const trees = tile.trees.filter((tree) => !plants.some(({ at, d, clear = 0 }) => Math.hypot(tree.x - at![0]!, tree.z - at![1]!) < Math.max(SAME, d! / 2, clear)));
  const ground = (x: number, z: number) => sampleTerrain(heights, index, x, z);
  for (const { id, kind, at, d, h } of plants) {
    const [x, z] = at as Point;
    if (!inTile(index, x, z)) continue;
    trees.push({ x, y: ground(x, z), z, h: h ?? 1, r: d! / 2, type: kind === 'shrub' ? 'shrub' : CONIFER.test(id) ? 'conifer' : 'deciduous', ...(id === 'kugelbusch' ? { leaf: 'evergreen' } : id.startsWith('sandbeet') && { leaf: 'cushion' }) } as Tree);
  }

  for (const { ring, h } of thickets) {
    for (const bush of thicket(ring!, h ?? 2)) if (inTile(index, bush.x, bush.z)) trees.push({ ...bush, y: ground(bush.x, bush.z), type: 'shrub' } as Tree);
  }

  const lines = [...hedges, ...fences].map((item) => item.line!);
  const kept = tile.hedges.filter((hedge) => !lines.some((line) => follows(hedge, line)));
  for (const { line, w, h } of hedges) {
    const [x, z] = line![0] as Point;
    if (!inTile(index, x, z)) continue;
    kept.push({ line: line!.map(([a, b]) => [a!, ground(a!, b!), b!]), w: w ?? 1, h: h ?? 1, leaf: 'privet' } as Hedge);
  }
  return { ...tile, trees, hedges: kept };
}
