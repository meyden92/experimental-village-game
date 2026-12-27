import type { LaneFile } from './format.ts';

/** Abstand der Stützpunkte auf einer Spur in m */
const STEP = 2;
/** Querbeschleunigung (m/s²), mit der ein ruhiger Fahrer Kurven nimmt, und sein Bremsen davor */
const SIDEWAYS = 2.1;
const EASE = 1.4;
/** Langsamer (m/s) wird keine Kurve gefahren. */
const CRAWL = 2.4;

export interface Lane {
  id: number;
  length: number;
  /** Abstand der Stützpunkte, x und z abwechselnd */
  step: number;
  points: Float64Array;
  /** Höchstes Tempo (m/s) je Stützpunkt: Verkehrszeichen und Kurven, schon mit dem Bremsen davor */
  limits: Float32Array;
  rank: number;
  turn: boolean;
  next: readonly number[];
  yields: readonly number[];
  crosses: readonly number[];
}

export interface Zone { from: number; to: number; other: number; otherFrom: number; otherTo: number }

/** Brücke auf einer Spur, Höhen in m */
export interface Deck { from: number; to: number; start: number; end: number }

export interface Spot { x: number; z: number; hx: number; hz: number }

/** Stelle auf einer Spur, `s` Meter hinter ihrem Anfang; Richtung in Einheitslänge */
export function placeOn({ points, step }: Lane, s: number, spot: Spot): Spot {
  const last = points.length / 2 - 2;
  const i = Math.min(Math.max(Math.floor(s / step), 0), last);
  const t = s / step - i;
  const [ax, az, bx, bz] = [points[2 * i]!, points[2 * i + 1]!, points[2 * i + 2]!, points[2 * i + 3]!];
  spot.x = ax + (bx - ax) * t;
  spot.z = az + (bz - az) * t;
  spot.hx = (bx - ax) / step;
  spot.hz = (bz - az) / step;
  return spot;
}

export function limitAt({ limits, step }: Lane, s: number): number {
  const at = Math.min(Math.max(s / step, 0), limits.length - 1);
  const i = Math.floor(at);
  const next = limits[Math.min(i + 1, limits.length - 1)]!;
  return limits[i]! + (next - limits[i]!) * (at - i);
}

/** Höhe der Fahrbahn: auf Brücken gerade von Ufer zu Ufer, sonst der Boden */
export function heightOn(network: Network, lane: Lane, s: number, { x, z }: Spot, heightAt: (x: number, z: number) => number): number {
  for (const { from, to, start, end } of network.decks[lane.id]!) if (s > from && s < to) return start + ((end - start) * (s - from)) / (to - from);
  return heightAt(x, z);
}

export class Network {
  readonly lanes: Lane[];
  /** Engstellen je Spur */
  readonly narrow: Zone[][];
  readonly decks: Deck[][];

  constructor(file: LaneFile) {
    this.lanes = file.lanes.map(([packed, speed, rank, turn, next, yields, crosses], id) => {
      const line: [number, number][] = [];
      let [x, z] = [0, 0];
      for (let i = 0; i < packed.length; i += 2) line.push([(x += packed[i]!) / 100, (z += packed[i + 1]!) / 100]);
      const { points, step, length } = evenly(line);
      return { id, length, step, points, limits: limitsOf(points, step, speed / 3.6), rank, turn: turn === 1, next, yields, crosses };
    });
    this.narrow = this.lanes.map(() => []);
    for (const [a, from, to, b, otherFrom, otherTo] of file.narrow) {
      this.narrow[a]!.push({ from, to, other: b, otherFrom, otherTo });
      this.narrow[b]!.push({ from: otherFrom, to: otherTo, other: a, otherFrom: from, otherTo: to });
    }
    this.decks = this.lanes.map(() => []);
    for (const [lane, from, to, start, end] of file.decks) this.decks[lane]!.push({ from, to, start: start / 100, end: end / 100 });
    for (const zones of this.narrow) zones.sort((a, b) => a.from - b.from);
  }
}

function evenly(line: readonly [number, number][]): { points: Float64Array; step: number; length: number } {
  let length = 0;
  for (let i = 1; i < line.length; i++) length += Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
  const count = Math.max(1, Math.round(length / STEP));
  const step = length / count;
  const points = new Float64Array(2 * count + 2);
  let [i, before] = [1, 0];
  for (let n = 0; n <= count; n++) {
    const s = n * step;
    let long = Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
    while (i < line.length - 1 && s > before + long) {
      before += long;
      i++;
      long = Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]);
    }
    const t = long ? Math.min((s - before) / long, 1) : 0;
    points[2 * n] = line[i - 1]![0] + (line[i]![0] - line[i - 1]![0]) * t;
    points[2 * n + 1] = line[i - 1]![1] + (line[i]![1] - line[i - 1]![1]) * t;
  }
  return { points, step, length };
}

function limitsOf(points: Float64Array, step: number, top: number): Float32Array {
  const count = points.length / 2;
  const limits = new Float32Array(count).fill(top);
  // Über 6 m gemessen, sonst bremst schon ein Wackler der Kartendaten.
  const reach = Math.max(1, Math.round(3 / step));
  for (let i = 0; i < count; i++) {
    const [a, b] = [Math.max(i - reach, 0), Math.min(i + reach, count - 1)];
    if (b - a < 2) continue;
    const m = (a + b) >> 1;
    const [ux, uz] = [points[2 * m]! - points[2 * a]!, points[2 * m + 1]! - points[2 * a + 1]!];
    const [vx, vz] = [points[2 * b]! - points[2 * m]!, points[2 * b + 1]! - points[2 * m + 1]!];
    const angle = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
    const radius = ((b - a) * step) / 2 / Math.max(angle, 1e-4);
    limits[i] = Math.max(CRAWL, Math.min(top, Math.sqrt(SIDEWAYS * radius)));
  }
  for (let i = count - 2; i >= 0; i--) limits[i] = Math.min(limits[i]!, Math.sqrt(limits[i + 1]! ** 2 + 2 * EASE * step));
  return limits;
}
