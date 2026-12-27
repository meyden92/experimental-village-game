import { catalog } from '../../src/props/format.ts';
import type { Item, Plan } from './plan.ts';
import type { Vec } from './land.ts';

/** So tief dürfen sich zwei Standflächen überschneiden, in m */
export const TOUCH = 0.1;

/** Liegt flach, hängt oben oder steht mit Absicht im anderen */
const LOOSE = /^(unkraut|brennnessel|loewenzahn|laubrand|kanaldeckel|strasseneinlauf|fussmatte|erde|schirm|pavillon|faltpavillon|sonnensegel|erdhaufen|schotterhaufen|reisighaufen)/;
/** Bleibt stehen, wo es steht: Zaunteile und alles, was an seinem echten Ort steht */
const FIXED = /^(pfeiler|tor-|laterne|mast|wartehaus|leitplanke|gelaender)/;
/** Das Laub ragt über den Topf hinaus und darf andere berühren. */
const LEAFY = /^(kuebel|topfpflanze|tontopf)/;
const SEAT = /stuhl/;
const TABLE = /tisch|bistro/;

const isPair = (a: string, b: string): boolean =>
  LOOSE.test(a) || LOOSE.test(b) || (FIXED.test(a) && FIXED.test(b)) || (SEAT.test(a) && TABLE.test(b)) || (TABLE.test(a) && SEAT.test(b));

/** Wie tief stecken zwei Gegenstände ineinander? 0, wenn sie sich nicht berühren. */
export function overlap(a: Item, b: Item): number {
  if (isPair(a.model, b.model)) return 0;
  const [p, q] = [corners(a), corners(b)];
  let depth = Infinity;
  for (const box of [p, q]) {
    for (const i of [0, 1]) {
      const [dx, dz] = [box[i + 1]![0] - box[i]![0], box[i + 1]![1] - box[i]![1]];
      const length = Math.hypot(dx, dz);
      const along = (points: readonly Vec[]): number[] => points.map(([x, z]) => (x * dz - z * dx) / length);
      const [u, v] = [along(p), along(q)];
      depth = Math.min(depth, Math.min(Math.max(...u), Math.max(...v)) - Math.max(Math.min(...u), Math.min(...v)));
      if (depth <= 0) return 0;
    }
  }
  return depth;
}

/** Alle Paare, die tiefer als `TOUCH` ineinander stecken */
export function overlapping(items: readonly Item[]): [Item, Item][] {
  const SIZE = 8;
  const cells = new Map<string, Item[]>();
  const pairs: [Item, Item][] = [];
  for (const item of items) {
    const [cx, cz] = [Math.floor(item.x / SIZE), Math.floor(item.z / SIZE)];
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let z = cz - 1; z <= cz + 1; z++) for (const other of cells.get(`${x}_${z}`) ?? []) if (overlap(other, item) > TOUCH) pairs.push([other, item]);
    }
    const key = `${cx}_${cz}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(item);
  }
  return pairs;
}

/** Nimmt von zwei Sachen, die ineinander stecken, die kleinere weg. Festes und von Hand Gesetztes bleibt. */
export function separate(plan: Plan, keep: ReadonlySet<Item>): number {
  const gone = new Set<Item>();
  for (const [a, b] of overlapping(plan.items)) {
    if (gone.has(a) || gone.has(b)) continue;
    const rank = (item: Item): number => (keep.has(item) ? 1e6 : 0) + (FIXED.test(item.model) ? 1e3 : 0) + area(item);
    const loser = rank(a) < rank(b) ? a : b;
    if (keep.has(loser)) console.warn(`${a.model} und ${b.model} bei ${a.x}, ${a.z} stecken ineinander`);
    else gone.add(loser);
  }
  plan.items.splice(0, plan.items.length, ...plan.items.filter((item) => !gone.has(item)));
  return gone.size;
}

const area = ({ model, scale = 1 }: Item): number => catalog[model]!.size[0] * catalog[model]!.size[2] * scale * scale;

function corners({ model, x, z, yaw, scale = 1 }: Item): Vec[] {
  const [w, , d] = catalog[model]!.size.map((v) => (v * scale * (LEAFY.test(model) ? 0.65 : 1)) / 2) as [number, number, number];
  const a = (yaw * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return ([[-w, -d], [w, -d], [w, d], [-w, d]] as const).map(([u, v]) => [x + u * c + v * s, z - u * s + v * c]);
}
