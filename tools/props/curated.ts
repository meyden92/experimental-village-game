import { readFileSync } from 'node:fs';
import { catalog } from '../../src/props/format.ts';
import { isHome } from './fences.ts';
import { FLAG, type Vec } from './land.ts';
import type { Fence, Item, Plan } from './plan.ts';
import { paint } from './variety.ts';

/** Von Hand gesetzte Stellen: data/props/*.json, abgelesen aus Luftbild und Zielbildern */
interface Curated {
  /** Nummer des Blocks, dessen Bestandsplan hier vollständig umgesetzt ist: Was groß genug für das Luftbild ist, stellt dort niemand nach Zufall auf. */
  surveyed?: number;
  /** In diesen Flächen bringen eigene Modelle alles mit, was dort steht: keine Sachen nach Zufall */
  bare?: Vec[][];
  /** Je ein Punkt in den Höfen, die der Zufall nicht ausstatten soll */
  yards: Vec[];
  /** In diesen Flächen steht kein Zaun nach Regel */
  noFence: Vec[][];
  fences: Fence[];
  items: Item[];
}

const FILES = ['data/props/neuburger-strasse.json', 'data/props/fronten.json', 'data/props/ergaenzungen.json', 'data/props/block-2.json', 'data/props/block-3.json', 'data/props/block-4.json', 'data/props/block-5.json', 'data/props/block-6.json', 'data/props/block-7.json', 'data/props/block-8.json', 'data/props/block-9.json', 'data/props/block-10.json', 'data/props/block-11.json', 'data/props/block-12.json', 'data/props/block-28.json', 'data/props/block-29.json', 'data/props/haus-im-moos.json', 'data/props/tennisplaetze.json', 'data/props/gewerbe.json'];

export class Hand {
  readonly yards: ReadonlySet<number>;
  /** Alles, was von Hand gesetzt ist */
  readonly items = new Set<Item>();
  private readonly data: Curated[];
  private readonly plan: Plan;
  private readonly rings: Vec[][];

  constructor(plan: Plan) {
    this.plan = plan;
    this.data = FILES.map((file) => JSON.parse(readFileSync(file, 'utf8')) as Curated);
    const blocks = JSON.parse(readFileSync('data/bloecke.json', 'utf8')) as { nr: number; ring: Vec[] }[];
    this.rings = this.data.flatMap(({ surveyed }) => blocks.filter(({ nr }) => nr === surveyed).map(({ ring }) => ring));
    const bare = this.data.flatMap((d) => d.bare ?? []);
    const chosen = this.data.flatMap((d) => d.yards).map(([x, z]) => plan.land.yardAt(x, z)).filter((i) => i > 0);
    this.yards = new Set([...chosen, ...plan.land.yards.filter((yard) => yard.buildings.some(({ footprint: [corner] }) => bare.some((ring) => inside(ring, ...corner!)))).map(({ index }) => index)]);
  }

  /** Liegt die Stelle in einem Block, dessen Zäune, Autos und Gartensachen das Luftbild vorgibt? */
  isSurveyed(x: number, z: number): boolean {
    return this.rings.some((ring) => inside(ring, x, z));
  }

  allowsFence(x: number, z: number): boolean {
    return !this.isSurveyed(x, z) && !this.data.some((d) => d.noFence.some((ring) => inside(ring, x, z)));
  }

  /** Erfasste Blöcke außer dem Hof der 19a: Dort ist zur Straße hin alles einzeln geprüft. */
  allowsFront(x: number, z: number): boolean {
    return this.isSurveyed(x, z) && !this.data.some((d) => d.noFence.some((ring) => inside(ring, x, z)));
  }

  /** Stellt die Teile auf und meldet, was in Häusern oder auf der Straße gelandet ist. */
  place(): void {
    const { plan } = this;
    for (const fence of this.data.flatMap((d) => d.fences)) if (plan.land.has(...fence.a)) plan.addFence(fence);
    for (const item of this.data.flatMap((d) => d.items)) {
      if (!plan.land.has(item.x, item.z)) continue;
      // Parkende Autos stehen am Straßenrand auf der Fahrbahn.
      const solid = { Haus: FLAG.building, Straße: item.model.startsWith('auto-') ? 0 : FLAG.road, Zaun: FLAG.fence, Hecke: FLAG.hedge, Stamm: FLAG.trunk };
      const blocked = new Map<string, number>();
      plan.footprint(item, -0.05, (x, z) => {
        for (const [name, flag] of Object.entries(solid)) if (plan.land.flag(x, z) & flag) blocked.set(name, (blocked.get(name) ?? 0) + 1);
      });
      const hits = [...blocked].filter(([, cells]) => cells > 1).map(([name, cells]) => `${name} (${cells} Zellen)`);
      if (hits.length > 0) console.warn(`${item.model} bei ${item.x}, ${item.z} steht in: ${hits.join(', ')}`);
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
      if (!isHome(yard) || this.yards.has(yard.index) || yard.use === 'public' || this.isSurveyed(x, z)) continue;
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
