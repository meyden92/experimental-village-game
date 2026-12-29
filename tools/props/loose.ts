import { FLAG } from './land.ts';
import type { Fence, Item, Plan } from './plan.ts';

/** So nah (m) muss Zaun, Pfeiler, Haus oder Hecke am Band eines Tors stehen. */
const REACH = 0.7;
/** Kürzere Zäune (m), an die nichts anschließt, sind Reste vom Zuschneiden. */
const STUB = 2.2;

/**
 * Nimmt Torflügel weg, die an nichts hängen, und Zaunreste ohne Anschluss.
 * Sie bleiben übrig, wenn das Zuschneiden den Zaun neben der Öffnung entfernt hat.
 */
export function dropLoose(plan: Plan, hand: ReadonlySet<Item>, handFences: ReadonlySet<Fence>): { gates: number; fences: number } {
  const held = (x: number, z: number): boolean => plan.land.near(x, z, REACH, FLAG.hedge | FLAG.building);
  const alone = (fence: Fence): boolean =>
    !handFences.has(fence) &&
    Math.hypot(fence.b[0] - fence.a[0], fence.b[1] - fence.a[1]) < STUB &&
    ![fence.a, fence.b].some(([x, z]) => held(x, z) || plan.fences.some((other) => other !== fence && toFence(other, x, z) < REACH));
  const stubs = new Set(plan.fences.filter(alone));
  const pillars = plan.items.filter(({ model }) => model.startsWith('pfeiler'));
  const loose = new Set(
    plan.items.filter(
      (item) =>
        item.model.startsWith('tor-') &&
        !hand.has(item) &&
        !held(item.x, item.z) &&
        !pillars.some(({ x, z }) => Math.hypot(x - item.x, z - item.z) < REACH) &&
        !plan.fences.some((fence) => !stubs.has(fence) && toFence(fence, item.x, item.z) < REACH),
    ),
  );
  remove(plan.fences, stubs);
  remove(plan.items, loose);
  return { gates: loose.size, fences: stubs.size };
}

function remove<T>(list: T[], gone: ReadonlySet<T>): void {
  const rest = list.filter((entry) => !gone.has(entry));
  list.length = 0;
  for (const entry of rest) list.push(entry);
}

/** Abstand eines Punkts zum Zaunstück */
function toFence({ a, b }: Fence, x: number, z: number): number {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.min(Math.max(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0), 1);
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
