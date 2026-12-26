import places from '../props/pylons.json' with { type: 'json' };
import type { Tile, Tree } from './schema.ts';
import { distanceToLine } from './survey.ts';

/**
 * Hält Hochspannungsmasten und ihre Seile frei. Das Höhenmodell kennt den Mast nur als hohen Fleck,
 * und der wurde als Baum gelesen. Unter den Seilen hält der Netzbetreiber die Bäume niedrig.
 */
const AT_TOWER = 7;
const HEDGE = 4;
const UNDER_CABLES = { reach: 8, height: 9 };

const towers = places.towers.map(([x, , z]) => [x!, z!] as const);
const lines = places.lines.map((line) => line.map((i) => [...towers[i]!]));

export function clearPylons(tile: Tile): Tile {
  const trees: Tree[] = [];
  for (const tree of tile.trees) {
    const { x, z, h, r } = tree;
    if (towers.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < AT_TOWER)) continue;
    const high = h > UNDER_CABLES.height && lines.some((line) => distanceToLine(x, z, line) < UNDER_CABLES.reach);
    const scale = high ? UNDER_CABLES.height / h : 1;
    trees.push(high ? { ...tree, h: h * scale, r: r * Math.max(scale, 0.7) } : tree);
  }
  const hedges = tile.hedges.filter(({ line }) => !towers.some(([x, z]) => distanceToLine(x, z, line.map(([a, , b]) => [a, b])) < HEDGE));
  return { ...tile, trees, hedges };
}
