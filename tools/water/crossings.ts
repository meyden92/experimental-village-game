import type { Crossing } from '../../src/water/bridges.ts';
import type { Ditch } from '../../src/water/waters.ts';

/**
 * Einfahrten und Wege über einen Graben. Das Geländemodell lässt kleine Brücken weg, dort ginge der Weg
 * durchs Wasser. Gefunden werden sie an der Bodenart: Pflaster, Kies oder Asphalt auf der Mitte des Grabens.
 */

const STEP = 0.5;
/** Kürzer (m) ist es ein Fleck am Ufer, länger ein Weg neben dem Graben. */
const LONG = { least: 1.5, most: 14 };
/** Der Weg ist an jeder Seite so viel (m) breiter als sein Belag auf der Mitte des Grabens. */
const SHOULDER = 0.5;
/** Liegen die Ufer verschieden hoch (m), endet der Weg am Graben. */
const STEEP = 1;
/** So weit (m) neben dem Wasser wird die Oberkante der Böschung gesucht. */
const RIM = { from: 0.75, to: 4, rise: 0.08 };

type Ground = (x: number, z: number) => string | null;
type HeightAt = (x: number, z: number) => number;

export function findCrossings(ditches: readonly Ditch[], groundAt: Ground, heightAt: HeightAt): Crossing[] {
  return ditches.flatMap(({ half, line }) => {
    const spots: { x: number; z: number; ux: number; uz: number; ground: string | null; paved: boolean }[] = [];
    for (let i = 3; i < line.length; i += 3) {
      const [ax, az, , bx, bz] = line.slice(i - 3, i + 3) as [number, number, number, number, number];
      const length = Math.hypot(bx - ax, bz - az);
      const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
      for (let s = 0; s < length; s += STEP) {
        const [x, z] = [ax + ux * s, az + uz * s];
        const ground = groundAt(x, z);
        spots.push({ x, z, ux, uz, ground, paved: ['asphalt', 'paving', 'gravel'].includes(ground ?? '') });
      }
    }
    const found: Crossing[] = [];
    for (let i = 0; i < spots.length; i++) {
      if (!spots[i]!.paved) continue;
      let end = i;
      // Ein einzelner Fleck Gras teilt den Weg nicht.
      while (spots[end + 1]?.paved || spots[end + 2]?.paved) end++;
      const length = (end - i) * STEP;
      const { x, z, ux, uz, ground } = spots[(i + end) >> 1]!;
      i = end;
      if (length < LONG.least || length > LONG.most) continue;
      const wide = length / 2 + SHOULDER;
      const ground3 = (along: number, across: number) => heightAt(x + ux * along - uz * across, z + uz * along + ux * across);
      const [left, right] = [-1, 1].map((side) => {
        const away = rim(half, (d) => ground3(0, d * side));
        return { away, heights: [-1, 1].map((end) => ground3(end * wide * 0.7, side * away)) as [number, number] };
      }) as [Side, Side];
      const middle = ({ heights: [a, b] }: Side) => (a + b) / 2;
      if (Math.abs(middle(left) - middle(right)) > STEEP) continue;
      found.push({ at: [x, z], along: [ux, uz], half: wide, left: left.away, right: right.away, heights: [...left.heights, ...right.heights], ...(ground === 'asphalt' && { asphalt: true as const }) });
    }
    return found.map((c) => JSON.parse(JSON.stringify(c, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))) as Crossing);
  });
}

/** Nutzung einer Brücke in den amtlichen Gebäudedaten */
export const BRIDGE_USE = '53001_1800';
/** So weit (m) hinter dem Ende der Brücke wird die Höhe des Wegs gesucht. */
const LANDING = 1.5;

/** Die amtlichen Daten führen Brücken als flache Gebäude. Die Platte liegt längs über dem Umriss, von Weg zu Weg. */
export function officialBridge(footprint: readonly (readonly [number, number])[], groundAt: Ground, heightAt: HeightAt): Crossing {
  const [xs, zs] = [footprint.map((p) => p[0]), footprint.map((p) => p[1])];
  let best = { area: Infinity, x: 0, z: 0, ux: 1, uz: 0, long: 0, wide: 0 };
  footprint.forEach(([ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1) return;
    const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
    const s = xs.map((x, k) => x * ux + zs[k]! * uz);
    const t = xs.map((x, k) => zs[k]! * ux - x * uz);
    const [s0, s1, t0, t1] = [Math.min(...s), Math.max(...s), Math.min(...t), Math.max(...t)];
    const area = (s1 - s0) * (t1 - t0);
    if (area >= best.area) return;
    const [sm, tm] = [(s0 + s1) / 2, (t0 + t1) / 2];
    const middle = { area, x: sm * ux - tm * uz, z: sm * uz + tm * ux };
    // u läuft quer zum Weg, also entlang der kurzen Seite.
    best = s1 - s0 < t1 - t0 ? { ...middle, ux, uz, long: t1 - t0, wide: s1 - s0 } : { ...middle, ux: uz, uz: -ux, long: s1 - s0, wide: t1 - t0 };
  });
  const { x, z, ux, uz, long, wide } = best;
  const [half, away] = [wide / 2 - 0.3, long / 2];
  const point = (along: number, across: number) => [x + ux * along - uz * across, z + uz * along + ux * across] as const;
  const heights = [-1, 1].flatMap((side) => [-1, 1].map((end) =>
    Math.max(...[0, 0.5, 1, LANDING].map((d) => heightAt(...point(end * half * 0.7, side * (away + d))))))) as [number, number, number, number];
  const asphalt = [-1, 1].every((side) => groundAt(...point(0, side * (away + LANDING))) === 'asphalt');
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return { at: [round(x), round(z)], along: [round(ux), round(uz)], half: round(half), left: round(away), right: round(away), heights: heights.map(round) as typeof heights, ...(asphalt && { asphalt: true as const }) };
}

interface Side { away: number; heights: [number, number] }

/** Erste Stelle neben dem Wasser, ab der die Böschung nicht mehr nennenswert steigt */
function rim(half: number, heightAt: (away: number) => number): number {
  let best = { away: half + RIM.from, height: heightAt(half + RIM.from) };
  for (let away = best.away + 0.25; away <= half + RIM.to; away += 0.25) {
    const height = heightAt(away);
    if (height > best.height + RIM.rise * (away - best.away)) best = { away, height };
  }
  return best.away;
}
