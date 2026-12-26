import { FLAG } from './land.ts';
import type { Plan } from './plan.ts';
import { Random } from './random.ts';

/** Unkraut am Zaunfuß, wo der Mäher nicht hinkommt. Es steht niemandem im Weg. */
const SPACING = 2.5;
const CHANCE = 0.26;

export function growWeeds(plan: Plan): number {
  const before = plan.items.length;
  for (const { a, b } of plan.fences) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const rng = new Random(`unkraut ${a[0].toFixed(1)} ${a[1].toFixed(1)}`);
    const [ux, uz] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    for (let t = rng.range(0, SPACING); t < length; t += SPACING * rng.range(0.6, 1.4)) {
      if (!rng.chance(CHANCE)) continue;
      const side = rng.chance(0.5) ? 1 : -1;
      const out = side * rng.range(0.12, 0.3);
      const [x, z] = [a[0] + ux * t - uz * out, a[1] + uz * t + ux * out];
      if (!plan.land.isGreen(x, z) || plan.land.flag(x, z) & (FLAG.building | FLAG.item | FLAG.lane | FLAG.keep)) continue;
      const model = rng.pick(['brennnessel', 'brennnessel', 'loewenzahn', 'unkraut', 'unkraut']);
      plan.items.push({ model, x, z, yaw: rng.int(0, 359), scale: Math.round(rng.range(0.7, 1.25) * 100) / 100 });
    }
  }
  return plan.items.length - before;
}
