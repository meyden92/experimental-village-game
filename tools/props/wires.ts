import { along, type Item, type Plan } from './plan.ts';
import { FLAG, type Vec } from './land.ts';

/** Leitungen zwischen den Holzmasten. OpenStreetMap kennt hier nur die Masten, nicht ihre Reihenfolge. */
const POLE = 'holzmast';
/** Weiter spannt hier keine Leitung, m */
const LONGEST = 135;
/** Kleinster Winkel zwischen den zwei Leitungen eines Mastes, Grad */
const STRAIGHTEST_TURN = 115;

/** Verbindet Nachbarn, kurze Strecken zuerst, und stellt die Querträger quer zur Leitung. Gibt die Zahl der Felder zurück. */
export function spanWires(plan: Plan): number {
  const poles = plan.items.filter((item) => item.model === POLE);
  const pairs = poles.flatMap((a, i) => poles.slice(i + 1).map((b) => ({ a, b, length: Math.hypot(b.x - a.x, b.z - a.z) })));
  const linked = new Map<Item, Item[]>(poles.map((pole) => [pole, []]));
  for (const { a, b, length } of pairs.filter((p) => p.length > 5 && p.length < LONGEST).sort((p, q) => p.length - q.length)) {
    if (!canJoin(linked.get(a)!, a, b) || !canJoin(linked.get(b)!, b, a) || crossesHouse(plan, a, b, length)) continue;
    linked.get(a)!.push(b);
    linked.get(b)!.push(a);
    plan.wires.push({ a: [a.x, a.z], b: [b.x, b.z] });
  }
  for (const [pole, [first, second]] of linked) {
    if (!first) continue;
    const [from, to] = second ? [first, second] : [pole, first];
    pole.yaw = along(to.x - from.x, to.z - from.z);
  }
  return plan.wires.length;
}

function canJoin(others: readonly Item[], pole: Item, next: Item): boolean {
  if (others.length === 0) return true;
  return others.length === 1 && turn(pole, others[0]!, next) >= STRAIGHTEST_TURN;
}

function turn(at: Item, a: Item, b: Item): number {
  const [u, v]: [Vec, Vec] = [[a.x - at.x, a.z - at.z], [b.x - at.x, b.z - at.z]];
  return (Math.acos((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))) * 180) / Math.PI;
}

function crossesHouse(plan: Plan, a: Item, b: Item, length: number): boolean {
  for (let t = 0; t <= 1; t += 0.5 / length) if (plan.land.flag(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) & FLAG.building) return true;
  return false;
}
