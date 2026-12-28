import { inLake, type Ditch, type Lake } from '../../src/water/waters.ts';

/**
 * Findet, wo ein Graben Wasser führt und wie hoch es steht. Das Geländemodell zeigt die Gräben als Kerben;
 * wo keine Kerbe ist, läuft das Wasser im Rohr unter einer Straße durch oder der Graben ist zugewachsen.
 */

export interface DitchLine {
  width: number;
  /** x, Höhe, z */
  line: readonly (readonly [number, number, number])[];
  /** Fester Wasserstand aus der Bestandsaufnahme. Dann führt die ganze Linie Wasser, auch ohne Kerbe im Gelände. */
  level?: number;
}

/** Abstand der Messstellen, alles in Metern */
const STEP = 2;
/** Die Kerbe wird so weit neben der Linie gesucht, ihr Rand so weit neben ihrem Grund. */
const SEARCH = { bottom: 1.5, rim: 4 };
/** Mindesttiefe der Kerbe; Wasserstand über ihrem Grund; so viel Rand bleibt mindestens frei */
const NOTCH = { deep: 0.25, water: 0.07, free: 0.1 };
/** Der Laser misst den Wasserspiegel. Er ist der ebene Boden der Kerbe: so viel Unebenheit, so weit zu jeder Seite. */
const FLAT = { rough: 0.12, most: 5 };
/** Kürzere Lücken überbrückt das Wasser, kürzere Stücke fallen weg. */
const RUN = { gap: 6, least: 10 };
/** Halbe Breite des Wassers. Schmaler träfe ein schräger Graben auf dem 1-m-Raster nicht jeden Schritt einen Punkt. */
const HALF = { least: 0.72, most: 4 };
const SIMPLE = { side: 0.12, height: 0.02 };

interface Spot {
  x: number;
  z: number;
  /** Querrichtung */
  nx: number;
  nz: number;
  offset: number;
  bottom: number;
  /** Breite des ebenen Bodens */
  width: number;
  wet: boolean;
}

type HeightAt = (x: number, z: number) => number;

export function findDitches(lines: readonly DitchLine[], lakes: readonly Lake[], heightAt: HeightAt): Ditch[] {
  return joined(lines).flatMap(({ width, line, level }) => {
    const spots = sample(line, lakes, heightAt);
    if (level === undefined) smoothOffsets(spots);
    else for (const spot of spots) Object.assign(spot, { offset: 0, bottom: level - NOTCH.water, width, wet: true });
    return runs(spots).flatMap((run) => {
      const levels = levelsOf(run);
      const widths = run.map((s) => s.width).sort((a, b) => a - b);
      const half = Math.min(Math.max(widths[widths.length >> 1]! / 2, HALF.least), HALF.most);
      const points = run.map((s, i): [number, number, number] => [s.x + s.nx * s.offset, s.z + s.nz * s.offset, levels[i]!]);
      const kept = simplify(points);
      const xs = kept.map((p) => p[0]), zs = kept.map((p) => p[1]);
      const reach = half + 1;
      return [{
        half: Math.round(half * 100) / 100,
        line: kept.flatMap((p) => p.map((v) => Math.round(v * 100) / 100)),
        box: [Math.min(...xs) - reach, Math.min(...zs) - reach, Math.max(...xs) + reach, Math.max(...zs) + reach].map(Math.round) as Ditch['box'],
      }];
    });
  });
}

/** Setzt an den Kachelgrenzen zerschnittene Linien wieder zusammen. */
function joined(lines: readonly DitchLine[]): DitchLine[] {
  const open = lines.map((ditch) => ({ ...ditch, line: [...ditch.line] }));
  const near = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!) < 0.05;
  for (let i = 0; i < open.length; i++) {
    for (let j = 0; j < open.length; j++) {
      const [a, b] = [open[i]!, open[j]!];
      if (i === j || a.width !== b.width || a.level !== b.level) continue;
      if (near(a.line.at(-1)!, b.line.at(-1)!)) b.line.reverse();
      else if (near(a.line[0]!, b.line[0]!)) a.line.reverse();
      else if (near(a.line[0]!, b.line.at(-1)!)) [a.line, b.line] = [b.line, a.line];
      if (!near(a.line.at(-1)!, b.line[0]!)) continue;
      a.line.push(...b.line.slice(1));
      open.splice(j, 1);
      if (j < i) i--;
      j = -1;
    }
  }
  return open;
}

function sample(line: DitchLine['line'], lakes: readonly Lake[], heightAt: HeightAt): Spot[] {
  const spots: Spot[] = [];
  let left = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, , az] = line[i]!, [bx, , bz] = line[i + 1]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.01) continue;
    const [nx, nz] = [-(bz - az) / length, (bx - ax) / length];
    let s = left;
    for (; s < length; s += STEP) spots.push(spotAt(ax + ((bx - ax) * s) / length, az + ((bz - az) * s) / length, nx, nz, lakes, heightAt));
    left = s - length;
  }
  return spots;
}

function spotAt(x: number, z: number, nx: number, nz: number, lakes: readonly Lake[], heightAt: HeightAt): Spot {
  let [bottom, offset] = [Infinity, 0];
  for (let d = 0; d <= SEARCH.bottom; d += 0.25) {
    for (const side of [d, -d]) {
      const height = heightAt(x + nx * side, z + nz * side);
      if (height < bottom - 0.01) [bottom, offset] = [height, side];
    }
  }
  const [right, left] = [1, -1].map((side) => {
    let d = 0;
    while (d < FLAT.most && heightAt(x + nx * (offset + side * (d + 0.25)), z + nz * (offset + side * (d + 0.25))) < bottom + FLAT.rough) d += 0.25;
    return d;
  }) as [number, number];
  const width = right + left;
  offset += (right - left) / 2;
  const rim = Math.min(...[1, -1].map((side) => {
    let high = -Infinity;
    for (let d = width / 2 + 0.5; d <= width / 2 + SEARCH.rim; d += 0.5) high = Math.max(high, heightAt(x + nx * (offset + side * d), z + nz * (offset + side * d)));
    return high;
  }));
  const wet = rim - bottom >= NOTCH.deep && !lakes.some((lake) => x > lake.box[0] && x < lake.box[2] && z > lake.box[1] && z < lake.box[3] && inLake(lake, x, z));
  return { x, z, nx, nz, offset, bottom, width, wet };
}

/** Die Mitte des Wassers folgt der Kerbe, aber ohne von Messpunkt zu Messpunkt zu springen. */
function smoothOffsets(spots: Spot[]): void {
  const raw = spots.map((s) => s.offset);
  spots.forEach((spot, i) => {
    const around = raw.slice(Math.max(0, i - 3), i + 4).sort((a, b) => a - b);
    spot.offset = around.slice(1, -1).reduce((sum, v) => sum + v, 0) / Math.max(1, around.length - 2);
  });
}

function runs(spots: readonly Spot[]): Spot[][] {
  const found: Spot[][] = [];
  let [start, last] = [-1, -1];
  const close = () => {
    if (start >= 0 && (last - start) * STEP >= RUN.least) found.push(spots.slice(start, last + 1));
    start = -1;
  };
  spots.forEach((spot, i) => {
    if (!spot.wet) return;
    // Eine Lücke, deren Boden höher liegt, ist eine Überfahrt mit Rohr.
    const level = last < 0 ? 0 : Math.max(spots[last]!.bottom, spot.bottom) + NOTCH.deep;
    if (start >= 0 && ((i - last) * STEP > RUN.gap || spots.slice(last + 1, i).some((s) => s.bottom > level))) close();
    if (start < 0) start = i;
    last = i;
  });
  close();
  return found;
}

/** Wasserstand: Unebenheiten der Sohle verschwinden darunter, das Gefälle bleibt. */
function levelsOf(run: readonly Spot[]): number[] {
  const window = <T>(values: readonly T[], i: number, n: number) => values.slice(Math.max(0, i - n), i + n + 1);
  const middle = run.map((_, i) => window(run, i, 5).map((s) => s.bottom).sort((a, b) => a - b)).map((sorted) => sorted[Math.floor(sorted.length / 2)]!);
  return middle.map((_, i) => window(middle, i, 5)).map((near) => near.reduce((sum, v) => sum + v, 0) / near.length + NOTCH.water);
}

/** Lässt Punkte weg, die auf der Verbindung ihrer Nachbarn liegen. */
function simplify(points: [number, number, number][]): [number, number, number][] {
  if (points.length < 3) return points;
  const [a, b] = [points[0]!, points.at(-1)!];
  let [worst, at] = [0, 0];
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  points.forEach((p, i) => {
    const t = Math.min(Math.max(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1), 0), 1);
    const off = Math.max(Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t) / SIMPLE.side, Math.abs(p[2] - a[2] - (b[2] - a[2]) * t) / SIMPLE.height);
    if (off > worst) [worst, at] = [off, i];
  });
  if (worst <= 1) return [a, b];
  return [...simplify(points.slice(0, at + 1)), ...simplify(points.slice(at)).slice(1)];
}
