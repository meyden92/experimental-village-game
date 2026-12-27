import type { TileIndex } from './grid.ts';
import type { Hedge, Road, Tile, Tree } from './schema.ts';
import { distanceToLine, isSurveyed, surveyRoads } from './survey.ts';
import { sampleTerrain } from './terrain.ts';

/**
 * Räumt Straßen und Wege frei. Das Luftbild kennt nur die Mitte der Krone, und die hängt oft
 * über der Fahrbahn, während der Stamm daneben steht. Solche Stämme rücken an den Rand,
 * Sträucher auf der Fahrbahn sind meist geparkte Autos und fallen weg, Hecken enden vor der Straße.
 */

/** Abstand des Stamms zum Rand: an Straßen mit festem Belag, an schmalen Wegen */
const TRUNK = { street: 0.7, path: 0.35 };
/** Ein Strauch, der weiter als so viele Meter in der Fahrbahn steht, ist keiner. */
const SHRUB_DEPTH = 0.8;
/** So weit darf eine Hecke über den Rand ragen, bevor sie dort endet, und so lang muss der Rest sein. */
const HEDGE_OVER = 0.35;
const HEDGE_LEAST = 1.5;
const HEDGE_STEP = 0.5;
const FAR = 6;

interface Way { line: readonly number[][]; half: number; left: number; right: number; margin: number; box: [number, number, number, number] }
type Point = [number, number];

function wayOf(road: Road): Way {
  const line = road.line.map(([x, , z]) => [x, z]);
  const [left, right] = road.sidewalk ?? [0, 0];
  const xs = line.map((p) => p[0]!), zs = line.map((p) => p[1]!);
  const reach = road.width / 2 + FAR;
  return {
    line, half: road.width / 2, left, right, margin: road.width < 3.2 ? TRUNK.path : TRUNK.street,
    box: [Math.min(...xs) - reach, Math.min(...zs) - reach, Math.max(...xs) + reach, Math.max(...zs) + reach],
  };
}

const near = ({ box }: Way, x: number, z: number): boolean => x > box[0] && z > box[1] && x < box[2] && z < box[3];

/** Nächster Punkt der Mittellinie, Abstand und Richtung nach links (Einheitslänge) */
function foot({ line }: Way, x: number, z: number) {
  let best = { d: Infinity, x, z, nx: 1, nz: 0, side: 1 };
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i] as Point, [bx, bz] = line[i + 1] as Point;
    const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
    if (length === 0) continue;
    const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / length ** 2, 0), 1);
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    // Links in Laufrichtung bei x = Ost, z = Süd
    const nx = dz / length, nz = -dx / length;
    if (d < best.d) best = { d, x: px, z: pz, nx, nz, side: (x - px) * nx + (z - pz) * nz < 0 ? -1 : 1 };
  }
  return best;
}

/** Wie tief eine Stelle in einer Straße samt Gehweg und Abstand liegt, 0 daneben */
function depthIn(way: Way, x: number, z: number): number {
  if (!near(way, x, z)) return 0;
  const { d, side } = foot(way, x, z);
  const walk = side > 0 ? way.left : way.right;
  return Math.max(way.half + walk + way.margin - d, 0);
}

function inside(ring: readonly number[][], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i] as Point, [bx, bz] = ring[j] as Point;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

/** Freie Stelle neben der Straße, erst auf der Seite des Stamms; null, wenn dort überall Straße oder Haus ist */
function beside(way: Way, ways: readonly Way[], built: readonly (readonly number[][])[], x: number, z: number): Point | null {
  const at = foot(way, x, z);
  for (const side of [at.side, -at.side]) {
    const out = way.half + (side > 0 ? way.left : way.right) + way.margin + 0.01;
    const px = at.x + at.nx * out * side, pz = at.z + at.nz * out * side;
    if (ways.every((w) => depthIn(w, px, pz) <= 0.02) && !built.some((ring) => inside(ring, px, pz))) return [px, pz];
  }
  return null;
}

/** Teile einer Hecke, die nicht auf einer Straße stehen */
function cut(hedge: Hedge, ways: readonly Way[]): Hedge[] {
  const onRoad = (x: number, z: number) => ways.some((w) => near(w, x, z) && distanceToLine(x, z, w.line) < w.half - HEDGE_OVER);
  const points: { p: Hedge['line'][number]; corner: boolean; free: boolean }[] = [];
  hedge.line.forEach((a, i) => {
    points.push({ p: a, corner: true, free: !onRoad(a[0], a[2]) });
    const b = hedge.line[i + 1];
    if (!b) return;
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / HEDGE_STEP);
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const p: Hedge['line'][number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      points.push({ p, corner: false, free: !onRoad(p[0], p[2]) });
    }
  });
  if (points.every((q) => q.free)) return [hedge];
  const parts: Hedge[] = [];
  let run: typeof points = [];
  const end = () => {
    const line = run.filter((q, i) => q.corner || i === 0 || i === run.length - 1).map((q) => q.p);
    const length = line.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - line[i - 1]![0], p[2] - line[i - 1]![2]) : 0), 0);
    if (length >= HEDGE_LEAST) parts.push({ ...hedge, line });
    run = [];
  };
  for (const q of points) if (q.free) run.push(q); else end();
  end();
  return parts;
}

export function clearRoads(tile: Tile, heights: Float32Array, index: TileIndex): Tile {
  if (!tile.roads?.length) return tile;
  const roads = surveyRoads(tile.roads);
  const ways = roads.map(wayOf);
  const built = tile.buildings.map((b) => b.footprint);
  const trees: Tree[] = [];
  for (const tree of tile.trees) {
    const { x, z } = tree;
    // In den erfassten Blöcken gilt der Bestandsplan.
    const around = isSurveyed(x, z) ? [] : ways.filter((w) => near(w, x, z));
    const deepest = around.reduce<{ way: Way; depth: number } | null>((best, way) => {
      const depth = depthIn(way, x, z);
      return depth > (best?.depth ?? 0) ? { way, depth } : best;
    }, null);
    if (!deepest) { trees.push(tree); continue; }
    const { way } = deepest;
    if (tree.type === 'shrub' && way.half - foot(way, x, z).d > SHRUB_DEPTH) continue;
    const spot = beside(way, around, built, x, z);
    if (spot) trees.push({ ...tree, x: spot[0], z: spot[1], y: sampleTerrain(heights, index, ...spot) });
  }
  const hedges = tile.hedges.flatMap((hedge) => (isSurveyed(hedge.line[0]![0], hedge.line[0]![2]) ? [hedge] : cut(hedge, ways)));
  return { ...tile, roads, trees, hedges };
}
