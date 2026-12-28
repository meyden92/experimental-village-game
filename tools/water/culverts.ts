import type { Culvert } from '../../src/water/bridges.ts';
import type { Ditch } from '../../src/water/waters.ts';

/** Liegen zwei Grabenenden höchstens so weit (m) auseinander, verbindet sie ein Rohr unter Straße oder Weg. */
const PIPE = 18;
/** So weit (m) hinter dem Ende des Wassers steht die Stirnwand. */
const BEHIND = 0.4;
/** So weit (m) hinter der Wand wird die Höhe von Straße oder Weg gemessen. */
const ROAD = 3;

const round = (v: number) => Math.round(v * 1000) / 1000;

/** Stirnwände an den Rohrenden */
export function findCulverts(ditches: readonly Ditch[], heightAt: (x: number, z: number) => number): Culvert[] {
  const ends = ditches.flatMap(({ half, line }, ditch) => [[0, 3], [line.length - 3, line.length - 6]].map(([end, before]) => {
    const [x, z, level] = line.slice(end) as [number, number, number];
    const [dx, dz] = [x - line[before!]!, z - line[before! + 1]!];
    const length = Math.hypot(dx, dz);
    return { ditch, half, x, z, level, ux: dx / length, uz: dz / length };
  }));
  return ends
    // Das andere Ende liegt in der Richtung, in die der Graben weiterliefe.
    .filter((a) => ends.some((b) => b.ditch !== a.ditch && Math.hypot(b.x - a.x, b.z - a.z) < PIPE && (b.x - a.x) * a.ux + (b.z - a.z) * a.uz > 0 && a.ux * b.ux + a.uz * b.uz < -0.7))
    .map(({ half, x, z, level, ux, uz }) => {
      const at: [number, number] = [round(x + ux * BEHIND), round(z + uz * BEHIND)];
      const top = Math.max(...[-1, 0, 1].map((side) => heightAt(at[0] + ux * ROAD - uz * side, at[1] + uz * ROAD + ux * side)));
      return { at, out: [round(-ux), round(-uz)], half, level, top: round(top) };
    });
}
