import { readFileSync } from 'node:fs';
import { FLAG, type Land, type Vec } from './land.ts';
import { facing, type Fence, type Item, type Plan } from './plan.ts';
import { Random } from './random.ts';

/** Fahrzeug im Luftbild: Mitte x und z, Winkel der Längsachse gegen Osten in Grad, Länge und Breite in m, Farbe */
type Seen = [x: number, z: number, angle: number, long: number, wide: number, color: string];

/** So nah (m) an der Mittellinie einer Straße fährt ein Auto, statt zu parken. */
const DRIVING = 1.2;
/** Auf Durchgangsstraßen parkt niemand auf der Fahrbahn. */
const THROUGH = new Set(['primary', 'secondary', 'tertiary']);

/** Parkende Fahrzeuge nach dem Luftbild: data/props/parkende-autos.json, erkannt mit einem Bildmodell (docs/ausstattung.md) */
export class Parked {
  private readonly cell: number;
  private readonly cells: ReadonlySet<string>;
  private readonly cars: Seen[];

  constructor() {
    const file = JSON.parse(readFileSync('data/props/parkende-autos.json', 'utf8')) as { cell: number; cells: Vec[]; cars: Seen[] };
    this.cell = file.cell;
    this.cells = new Set(file.cells.map(([x, z]) => `${x},${z}`));
    this.cars = file.cars;
  }

  /** Ist die Stelle durchsucht? Dann stellt dort niemand Autos nach Zufall auf. */
  covers(x: number, z: number): boolean {
    return this.cells.has(`${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`);
  }

  /**
   * Stellt die Autos auf. In erfassten Blöcken stehen sie schon von Hand gesetzt.
   * Klemmt eines am Rand, rückt es bis zu 0,6 m; steht es mitten auf einem Zaun nach Regel (`guessed`), fällt der Zaun weg.
   */
  place(plan: Plan, guessed: ReadonlySet<Fence>, isSurveyed: (x: number, z: number) => boolean): number {
    const { land } = plan;
    let count = 0;
    for (const [x, z, angle, long, wide, color] of this.cars) {
      if (!land.has(x, z) || isSurveyed(x, z) || (land.flag(x, z) & FLAG.road && isDriving(land, x, z))) continue;
      const rng = new Random(`luftbildauto ${x} ${z}`);
      const a = ((angle + (rng.chance(0.5) ? 180 : 0)) * Math.PI) / 180;
      const [ux, uz] = [Math.cos(a), Math.sin(a)];
      const seen: Item = { model: modelOf(long, wide, rng), x, z, yaw: Math.round(facing(ux, uz) * 10) / 10, color };
      const at = ([along, across]: Vec): Item => ({ ...seen, x: round(x + ux * along - uz * across), z: round(z + uz * along + ux * across) });
      let item = NUDGES.map(at).find((spot) => hits(plan, spot, SOLID | FLAG.fence) < 2);
      if (!item && hits(plan, seen, SOLID) < 2) {
        const hit = plan.fences.filter((fence) => crosses(fence, seen, ux, uz));
        if (hit.length && hit.every((fence) => guessed.has(fence))) {
          for (const fence of hit) plan.removeFence(fence);
          item = seen;
        }
      }
      if (!item) continue;
      plan.add(item, 0.1);
      count++;
    }
    return count;
  }
}

const SOLID = FLAG.building | FLAG.hedge | FLAG.trunk | FLAG.item;
/** Verschiebung längs und quer in m, kleine zuerst */
const NUDGES: Vec[] = [[0, 0], [0, 0.25], [0, -0.25], [0.3, 0], [-0.3, 0], [0, 0.5], [0, -0.5], [0.6, 0], [-0.6, 0], [0.4, 0.4], [-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4]];
const round = (v: number): number => Math.round(v * 100) / 100;

function hits(plan: Plan, item: Item, bits: number): number {
  let count = 0;
  plan.footprint(item, -0.15, (x, z) => { count += Number((plan.land.flag(x, z) & bits) > 0); });
  return count;
}

/** Läuft das Zaunstück durch das Auto? */
function crosses({ a, b }: Fence, { x, z }: Item, ux: number, uz: number): boolean {
  if (Math.hypot(a[0] - x, a[1] - z) > 30 && Math.hypot(b[0] - x, b[1] - z) > 30) return false;
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2));
  for (let k = 0; k <= n; k++) {
    const [dx, dz] = [a[0] + ((b[0] - a[0]) * k) / n - x, a[1] + ((b[1] - a[1]) * k) / n - z];
    if (Math.abs(dx * ux + dz * uz) < 2.4 && Math.abs(dz * ux - dx * uz) < 1.1) return true;
  }
  return false;
}

function modelOf(long: number, wide: number, rng: Random): string {
  if (long > 5.1 || (long > 4.7 && wide > 2.15)) return rng.weighted({ 'auto-transporter': 80, 'auto-kasten': 20 });
  if (long < 3.95) return rng.weighted({ 'auto-klein': 80, 'auto-alt': 20 });
  if (long < 4.4) return rng.weighted({ 'auto-kompakt': 60, 'auto-suv': 15, 'auto-van': 15, 'auto-alt': 10 });
  return rng.weighted({ 'auto-kombi': 40, 'auto-suv': 28, 'auto-limousine': 18, 'auto-van': 14 });
}

function isDriving(land: Land, x: number, z: number): boolean {
  return land.roads.some(({ cls, line, width }) => {
    const near = distance(line, x, z);
    return near < (THROUGH.has(cls) ? width / 2 : DRIVING) && cls !== 'service' && cls !== 'track';
  });
}

function distance(line: readonly (readonly number[])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const [dx, dz] = [b[0]! - a[0]!, b.at(-1)! - a.at(-1)!];
    const t = Math.min(1, Math.max(0, ((x - a[0]!) * dx + (z - a.at(-1)!) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - a[0]! - dx * t, z - a.at(-1)! - dz * t));
  }
  return best;
}
