/** Wo kein Zaun stehen kann. Der Generator schneidet danach, props:zaeune prüft damit das Ergebnis. */
import { FLAG, flat, type Land, type Vec } from './land.ts';

export type Wrong = 'Fahrbahn' | 'Gehweg' | 'Belag' | 'Haus' | 'Weg' | 'Acker' | 'Wasser';

/** So weit darf ein Zaun am Rand einer Fläche in sie hineinragen. */
const EDGE = 0.15;
/** Belag auf beiden Seiten in diesem Abstand heißt: quer durch einen Hof oder eine Zufahrt */
const BESIDE = 0.7;
/** So viele Meter darf ein Stück falsch stehen, das Raster der Bodenkarte ist nicht genauer. */
export const TOLERANCE = 0.6;
const GRID = 20;
/** Halbe Breite der Lücke, die ein Zaun an einem Weg lässt */
const WAY_GAP = 1.2;

interface Way { ax: number; az: number; bx: number; bz: number }

export class FenceRules {
  private readonly land: Land;
  private readonly ways = new Map<string, Way[]>();

  constructor(land: Land) {
    this.land = land;
    for (const { line, bridge } of land.roads) {
      if (bridge) continue;
      const points = line.map(flat);
      for (let i = 1; i < points.length; i++) {
        const [[ax, az], [bx, bz]] = [points[i - 1]!, points[i]!];
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (GRID / 2)) + 1;
        const cells = new Set(Array.from({ length: n + 1 }, (_, k) => cellKey(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)));
        for (const c of cells) (this.ways.get(c) ?? this.ways.set(c, []).get(c)!).push({ ax, az, bx, bz });
      }
    }
  }

  /** Was an der Stelle x, z gegen einen Zaun spricht, der entlang (ux, uz) läuft. */
  at(x: number, z: number, ux: number, uz: number): Wrong | null {
    const { land } = this;
    if (!land.has(x, z)) return null;
    if (land.toRoad(x, z, false) < -EDGE) return 'Fahrbahn';
    if (land.toRoad(x, z) < -EDGE) return 'Gehweg';
    if (land.flag(x, z) & FLAG.building) return 'Haus';
    if (this.acrossWay(x, z, ux, uz)) return 'Weg';
    if (land.className(x, z) === 'water') return 'Wasser';
    const [nx, nz] = [-uz * BESIDE, ux * BESIDE];
    if ([-2, 0, 2].every((k) => land.className(x + nx * k, z + nz * k) === 'field')) return 'Acker';
    return land.isPaved(x, z) && land.isPaved(x + nx, z + nz) && land.isPaved(x - nx, z - nz) ? 'Belag' : null;
  }

  /** Läuft ein Weg quer durch den Zaun? Wege, die neben ihm herlaufen, zählen nicht. */
  private acrossWay(x: number, z: number, ux: number, uz: number): boolean {
    return (this.ways.get(cellKey(x, z)) ?? []).some(({ ax, az, bx, bz }) => {
      const [dx, dz] = [bx - ax, bz - az];
      const length = Math.hypot(dx, dz);
      if (length < 0.01 || Math.abs(dx * uz - dz * ux) / length < 0.5) return false;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length ** 2));
      return Math.hypot(ax + dx * t - x, az + dz * t - z) < WAY_GAP;
    });
  }

  /** Teile der Strecke ohne Einwand, als Abstände von a, und die Meter je Einwand */
  split(a: Vec, b: Vec): { good: [number, number][]; bad: Map<Wrong, number>; length: number } {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const count = Math.max(1, Math.round(length / 0.25));
    const [ux, uz] = [(b[0] - a[0]) / (length || 1), (b[1] - a[1]) / (length || 1)];
    const good: [number, number][] = [];
    const bad = new Map<Wrong, number>();
    let open = false;
    for (let i = 0; i < count; i++) {
      const at = ((i + 0.5) * length) / count;
      const wrong = this.at(a[0] + ux * at, a[1] + uz * at, ux, uz);
      if (wrong) bad.set(wrong, (bad.get(wrong) ?? 0) + length / count);
      else if (open) good.at(-1)![1] = ((i + 1) * length) / count;
      else good.push([(i * length) / count, ((i + 1) * length) / count]);
      open = !wrong;
    }
    return { good, bad, length };
  }
}

const cellKey = (x: number, z: number): string => `${Math.floor(x / GRID)} ${Math.floor(z / GRID)}`;
