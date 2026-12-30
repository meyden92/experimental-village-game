import type { Context, Item } from './plan.ts';
import type { Style } from './style.ts';
import { fits, onWall, type Hole, type Wall } from './walls.ts';

const CLEAR = 1.0;

export function pointOf(wall: Wall, u: number): [number, number] {
  const [x, , z] = onWall(wall, u, 0);
  return [x, z];
}

/** Trägt eine Öffnung ein, wenn sie in die Wand passt, frei liegt und keine andere berührt. */
export function put(
  { plan, site, random, fixed }: Context,
  item: Omit<Item, 'closed' | 'blinds' | 'seed' | 'curtain'> & Partial<Item>,
  { side = 0.2, above = 0.2, gap = 0.18 }: { side?: number; above?: number; gap?: number } = {},
): Item | null {
  const wall = plan.walls[item.wall]!;
  if (fixed.has(item.wall)) return null;
  const hole = holeOf(item);
  if (!fits(wall, hole, side, above)) return null;
  const clash = plan.items.some((other) => {
    if (other.wall !== item.wall) return false;
    const o = holeOf(other);
    return hole.u0 < o.u1 + gap && hole.u1 > o.u0 - gap && hole.y0 < o.y1 + 0.12 && hole.y1 > o.y0 - 0.12;
  });
  if (clash) return null;
  for (const u of [hole.u0, item.u, hole.u1]) if (site.free(...pointOf(wall, u), wall.n, wall.grounded ? undefined : item.y, item.kind === 'window' ? hole.y1 + 0.1 : undefined) < CLEAR) return null;
  const placed: Item = { closed: 0, blinds: false, seed: random(), curtain: 0, ...item };
  plan.items.push(placed);
  return placed;
}

export function holeOf({ u, y, w, h }: Pick<Item, 'u' | 'y' | 'w' | 'h'>): Hole {
  return { u0: u - w / 2, u1: u + w / 2, y0: y, y1: y + h };
}

export function windowPart(style: Style, w: number): string {
  if (style.panes === 'cross' && w > 0.9) return 'windowCross';
  if (style.panes === 'transom' && w > 0.85) return 'windowTransom';
  if (style.panes === 'fixed' && w > 1.45) return 'windowFixed';
  if (style.bars) return w > 0.95 ? 'windowBars2' : 'windowBars1';
  return w > 1.12 ? 'window2' : 'window1';
}
