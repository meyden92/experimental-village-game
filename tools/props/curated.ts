import { readFileSync } from 'node:fs';
import { catalog } from '../../src/props/format.ts';
import { isHome } from './fences.ts';
import { FLAG, type Vec } from './land.ts';
import type { Fence, Item, Plan } from './plan.ts';
import { paint } from './variety.ts';

/** Von Hand gesetzte Stellen: data/props/*.json, abgelesen aus Luftbild und Zielbildern */
interface Curated {
  /** Je ein Punkt in den Höfen, die der Zufall nicht ausstatten soll */
  yards: Vec[];
  /** In diesen Flächen steht kein Zaun nach Regel */
  noFence: Vec[][];
  fences: Fence[];
  items: Item[];
}

const FILES = ['data/props/neuburger-strasse.json'];

export class Hand {
  readonly yards: ReadonlySet<number>;
  /** Alles, was von Hand gesetzt ist */
  readonly items = new Set<Item>();
  private readonly data: Curated[];
  private readonly plan: Plan;

  constructor(plan: Plan) {
    this.plan = plan;
    this.data = FILES.map((file) => JSON.parse(readFileSync(file, 'utf8')) as Curated);
    this.yards = new Set(this.data.flatMap((d) => d.yards).map(([x, z]) => plan.land.yardAt(x, z)).filter((i) => i > 0));
  }

  allowsFence(x: number, z: number): boolean {
    return !this.data.some((d) => d.noFence.some((ring) => inside(ring, x, z)));
  }

  /** Stellt die Teile auf und meldet, was in Häusern oder auf der Straße gelandet ist. */
  place(): void {
    const { plan } = this;
    for (const fence of this.data.flatMap((d) => d.fences)) if (plan.land.has(...fence.a)) plan.addFence(fence);
    for (const item of this.data.flatMap((d) => d.items)) {
      if (!plan.land.has(item.x, item.z)) continue;
      let blocked = 0;
      plan.footprint(item, -0.05, (x, z) => {
        if (plan.land.flag(x, z) & (FLAG.building | FLAG.road | FLAG.fence | FLAG.hedge)) blocked++;
      });
      if (blocked > 1) console.warn(`${item.model} bei ${item.x}, ${item.z} steht in etwas anderem (${blocked} Zellen)`);
      const placed = paint(item, `${item.x} ${item.z}`);
      this.items.add(placed);
      plan.add(placed, 0.1);
    }
  }

  /** Becken, die im Luftbild zu sehen sind */
  placePools(): number {
    const { plan } = this;
    const pools = JSON.parse(readFileSync('data/props/pools.json', 'utf8')) as [number, number, number][];
    let count = 0;
    for (const [x, z, r] of pools) {
      const yard = plan.land.yards[plan.land.yardAt(x, z) - 1];
      if (!isHome(yard) || this.yards.has(yard.index) || yard.use === 'public') continue;
      plan.add(paint({ model: 'pool', x, z, yaw: 0, scale: Math.round((r / (catalog['pool']!.size[0] / 2)) * 100) / 100 }, `${x} ${z}`), 0.3);
      count++;
    }
    return count;
  }
}

function inside(ring: readonly Vec[], x: number, z: number): boolean {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j]!;
    const [bx, bz] = ring[i]!;
    if (az > z !== bz > z && x < ax + ((z - az) * (bx - ax)) / (bz - az)) result = !result;
  }
  return result;
}
