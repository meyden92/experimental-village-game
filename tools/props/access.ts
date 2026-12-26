import { isHome } from './fences.ts';
import { TILE_SIZE, tileAt, tileId } from '../../src/world/grid.ts';
import { CELL, FLAG, PER_TILE, type Land, type Vec } from './land.ts';
import { fenceCells, type Fence, type Plan } from './plan.ts';

/** Was die Katze zu Fuß aufhält */
const BLOCKED = FLAG.building | FLAG.hedge | FLAG.trunk | FLAG.item | FLAG.fence;
/** Kleinere Winkel (m²) sind kein Garten. */
const MIN_AREA = 3;
/** Loch im Zaun, breiter als die Katze */
const HOLE = 0.75;
const ROUNDS = 4;

export interface AccessReport {
  yards: number;
  opened: number;
  /** Höfe, die auch danach zu sind, weil Haus und Hecke sie ganz umschließen */
  closed: { yard: string; area: number; at: Vec }[];
}

/**
 * Prüft, ob die Katze jeden Hof zu Fuß erreicht, und macht sonst ein Loch in den Zaun.
 * Zusammenhängende Flächen je Hof, dann der Weg von Fläche zu Fläche bis zur Straße.
 */
export function openYards(plan: Plan): AccessReport {
  let opened = 0;
  for (let round = 1; ; round++) {
    const map = new RegionMap(plan.land);
    const shut = map.unreachable();
    const holes = round <= ROUNDS ? findHoles(plan, map, shut) : [];
    if (holes.length === 0) {
      const closed = shut.map(({ at, area }) => ({ yard: plan.land.yards[plan.land.yardAt(...at) - 1]!.id, area, at }));
      return { yards: plan.land.yards.filter(isHome).length, opened, closed };
    }
    for (const [fence, t] of holes) punch(plan, fence, t);
    opened += holes.length;
  }
}

interface Region {
  id: number;
  area: number;
  at: Vec;
}

/** Nummeriert zusammenhängende freie Zellen der Höfe. Alles außerhalb der Höfe ist eine einzige Fläche. */
class RegionMap {
  private static readonly OUTSIDE = 1;
  /** Verweise auf die Nummer, in der eine Fläche aufgegangen ist */
  private readonly parent = [0, RegionMap.OUTSIDE];
  private readonly parts = new Map<string, { labels: Int32Array; x: number; z: number }>();

  constructor(land: Land) {
    const home = Uint8Array.from([0, ...land.yards.map((y) => (isHome(y) ? 1 : 0))]);
    for (const [id, { flags, owners, x, z }] of land.grids()) {
      if (!owners.some((o) => home[o])) continue;
      const labels = new Int32Array(flags.length);
      const { ix, iz } = { ix: x / TILE_SIZE, iz: z / TILE_SIZE };
      // Die Kacheln kommen zeilenweise, Nachbarn links und oben sind also schon nummeriert.
      const left = this.parts.get(tileId({ ix: ix - 1, iz }))?.labels;
      const above = this.parts.get(tileId({ ix, iz: iz - 1 }))?.labels;
      for (let k = 0; k < labels.length; k++) {
        if (flags[k]! & BLOCKED) continue;
        const column = k % PER_TILE;
        const a = column > 0 ? labels[k - 1]! : left ? left[k + PER_TILE - 1]! : 0;
        const b = k >= PER_TILE ? labels[k - PER_TILE]! : above ? above[k + labels.length - PER_TILE]! : 0;
        let label = home[owners[k]!] ? a || b : RegionMap.OUTSIDE;
        if (label === 0) this.parent.push((label = this.parent.length));
        labels[k] = label;
        if (a && a !== label) this.join(a, label);
        if (b && b !== label) this.join(b, label);
      }
      this.parts.set(id, { labels, x, z });
    }
  }

  /** Nummer der Fläche an einer Stelle, 0 für verbaute Zellen */
  at(x: number, z: number): number {
    const part = this.parts.get(tileId(tileAt(x, z)));
    if (!part) return RegionMap.OUTSIDE;
    return this.root(part.labels[Math.floor((z - part.z) / CELL) * PER_TILE + Math.floor((x - part.x) / CELL)]!);
  }

  /** Flächen, von denen kein Weg nach draußen führt */
  unreachable(): Region[] {
    const outside = this.root(RegionMap.OUTSIDE);
    const shut = new Map<number, Region>();
    for (const { labels, x, z } of this.parts.values()) {
      for (let k = 0; k < labels.length; k++) {
        if (labels[k]! <= RegionMap.OUTSIDE) continue;
        const id = this.root(labels[k]!);
        if (id === outside) continue;
        const region = shut.get(id);
        if (region) region.area += CELL * CELL;
        else shut.set(id, { id, area: CELL * CELL, at: [x + ((k % PER_TILE) + 0.5) * CELL, z + (Math.floor(k / PER_TILE) + 0.5) * CELL] });
      }
    }
    return [...shut.values()].filter((r) => r.area >= MIN_AREA);
  }

  private root(i: number): number {
    const { parent } = this;
    while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
    return i;
  }

  private join(a: number, b: number): void {
    const [ra, rb] = [this.root(a), this.root(b)];
    if (ra !== rb) this.parent[Math.max(ra, rb)] = Math.min(ra, rb);
  }
}

/** Je verschlossener Fläche die Zaunstelle, hinter der es weitergeht */
function findHoles(plan: Plan, map: RegionMap, shut: readonly Region[]): [Fence, number][] {
  const waiting = new Set(shut.map((r) => r.id));
  const holes: [Fence, number][] = [];
  for (const fence of plan.fences) {
    const [dx, dz] = [fence.b[0] - fence.a[0], fence.b[1] - fence.a[1]];
    const length = Math.hypot(dx, dz);
    if (length < HOLE) continue;
    const [nx, nz] = [-dz / length, dx / length];
    // Nah an einem Pfosten fällt das Loch am wenigsten auf.
    for (let t = HOLE / 2; t <= length - HOLE / 2 + 1e-6; t += CELL) {
      const [x, z] = [fence.a[0] + (dx * t) / length, fence.a[1] + (dz * t) / length];
      const sides = [-1, 1].map((s) => {
        const [px, pz] = [x + nx * s * 0.45, z + nz * s * 0.45];
        return plan.land.flag(px, pz) & BLOCKED ? -1 : map.at(px, pz);
      });
      const inner = sides.find((r) => waiting.has(r));
      if (inner === undefined || sides[0] === sides[1] || sides.includes(-1)) continue;
      waiting.delete(inner);
      holes.push([fence, t]);
      break;
    }
  }
  return holes;
}

/** Teilt den Zaun und lässt ein Stück weg. */
function punch(plan: Plan, fence: Fence, t: number): void {
  if (!plan.fences.includes(fence)) return;
  const length = Math.hypot(fence.b[0] - fence.a[0], fence.b[1] - fence.a[1]);
  const at = (d: number): Vec => [fence.a[0] + ((fence.b[0] - fence.a[0]) * d) / length, fence.a[1] + ((fence.b[1] - fence.a[1]) * d) / length];
  const hole = { a: at(t - HOLE / 2), b: at(t + HOLE / 2) };
  plan.removeFence(fence);
  if (t - HOLE / 2 > 0.2) plan.addFence({ ...fence, b: hole.a, endPost: true });
  if (length - t - HOLE / 2 > 0.2) plan.addFence({ ...fence, a: hole.b });
  // Nachbarzäune können dieselben Zellen belegen; das Loch selbst muss frei sein.
  fenceCells({ a: at(t - 0.13), b: at(t + 0.13) }, (x, z) => plan.land.unmark(x, z, FLAG.fence));
}
