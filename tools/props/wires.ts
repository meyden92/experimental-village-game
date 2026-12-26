import type { OsmObject } from './streets.ts';
import { along, type Item, type Plan } from './plan.ts';

/** Leitungen zwischen den Holzmasten, im Verlauf aus OpenStreetMap */
const POLE = 'holzmast';
/** So weit (m) darf ein Knick der Linie neben dem Mast liegen. */
const NEAR = 2;

/** Hängt die Leitungen auf und stellt die Querträger quer dazu. Gibt die Zahl der Felder zurück. */
export function spanWires(plan: Plan, osm: readonly OsmObject[]): number {
  const poles = plan.items.filter((item) => item.model === POLE);
  const linked = new Map<Item, Item[]>(poles.map((pole) => [pole, []]));
  for (const { points } of osm.filter((o) => o.kind === 'minor_line')) {
    const line = points.map(([x, z]) => poles.find((pole) => Math.hypot(pole.x - x, pole.z - z) < NEAR));
    line.slice(1).forEach((b, i) => {
      const a = line[i];
      if (!a || !b || a === b || linked.get(a)!.includes(b)) return;
      linked.get(a)!.push(b);
      linked.get(b)!.push(a);
      plan.wires.push({ a: [a.x, a.z], b: [b.x, b.z] });
    });
  }
  for (const [pole, [first, second]] of linked) {
    if (!first) continue;
    const [from, to] = second ? [first, second] : [pole, first];
    pole.yaw = along(to.x - from.x, to.z - from.z);
  }
  return plan.wires.length;
}
