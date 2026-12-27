import type { Building } from '../world/schema.ts';
import { inside } from './context.ts';
import type { LayerName } from './layers.ts';
import type { Vec3 } from './mesh.ts';

/** Was Luftbild und Straßenfotos zeigen, die amtlichen Flächen aber nicht enthalten. Punkte sind [x, z]. */

type P2 = [number, number];

/** Quergiebel: First von der Dachfläche nach außen, Breite an der Traufe. */
export interface Gable {
  line: [P2, P2];
  width: number;
}

/** Gaube mit Flachdach, height über dem Gelände. Mit low fällt ihr Dach nach vorn auf diese Höhe (Schleppgaube). */
export interface Dormer {
  ring: [P2, P2, P2, P2];
  height: number;
  low?: number;
}

/** Gaube mit Satteldach: Mitte ihrer Vorderwand, Traufe und First über dem Gelände. */
export interface PitchedDormer {
  front: P2;
  width: number;
  height: number;
  ridge: number;
}

/** Leichtes Dach am Haus: innen links, innen rechts, außen rechts, außen links; Höhen über dem Gelände. */
export interface Cover {
  ring: [P2, P2, P2, P2];
  high: number;
  low: number;
  color: string;
  /** Farbe von Pfosten und Balken */
  frame: string;
  /** Pfosten und Balken aus Holz statt aus beschichtetem Metall */
  timber?: boolean;
  /** Abstand der Rippen */
  ribs?: number;
  /** Höhe, auf der die Pfosten stehen, etwa auf einem Flachdach; ohne Angabe im Boden */
  foot?: number;
}

/** Belag auf einem Flachdach, etwa Terrasse oder Dachbegrünung. Ohne height liegt er auf dem Dach; Geländer an den Seiten rails (0 = erste bis zweite Ecke). */
export interface RoofTerrace {
  ring: P2[];
  height?: number;
  color: string;
  layer?: LayerName;
  rails?: number[];
}

/** Attika: Rand um ein Flachdach, height über der Traufe. */
export interface Parapet {
  height: number;
  width: number;
  color: string;
}

/** Kasten auf dem Dach entlang einer Linie: Lüftungskanal oder Technikaufbau. */
export interface RoofBox {
  path: P2[];
  width: number;
  height: number;
  color: string;
}

/** Verglaster Teil einer Dachfläche mit Sprossen in Falllinie; ring liegt auf einer einzigen Fläche. */
export interface Glazing {
  ring: P2[];
  /** Abstand der Sprossen */
  bars: number;
  color: string;
}

/** Schnitt durch den Baukörper: Was jenseits der Linie liegt, ist in Wirklichkeit offen, etwa eine überdachte Terrasse. */
export type Cut = [P2, P2];

export interface SolarField {
  at: P2;
  cols: number;
  rows: number;
  /** Größe eines Moduls entlang Traufe und Falllinie */
  w?: number;
  h?: number;
}

export interface RoofItem {
  kind: 'skylight' | 'chimney' | 'vent' | 'dome';
  at: P2;
  /** Kantenlänge des Kamins, Durchmesser der Lichtkuppel */
  size?: number;
}

type Surface = Building['surfaces'][number];

interface Slope {
  surface: Surface;
  height(x: number, z: number): number;
  /** Falllinie nach unten und Traufrichtung, waagrecht */
  down: P2;
  along: P2;
}

function newell(ring: readonly Vec3[]): Vec3 {
  const n: Vec3 = [0, 0, 0];
  ring.forEach(([ax, ay, az], i) => {
    const [bx, by, bz] = ring[(i + 1) % ring.length]!;
    n[0] += (ay - by) * (az + bz);
    n[1] += (az - bz) * (ax + bx);
    n[2] += (ax - bx) * (ay + by);
  });
  return n;
}

function slopeAt(building: Building, [x, z]: P2): Slope | null {
  for (const surface of building.surfaces) {
    if (surface.t !== 'roof') continue;
    if (!inside(surface.ring.map(([a, , b]): P2 => [a, b]), x, z)) continue;
    let n = newell(surface.ring);
    if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
    const flat = Math.hypot(n[0], n[2]);
    if (flat / n[1] < 0.1) continue;
    const [px, py, pz] = surface.ring[0]!;
    const down: P2 = [n[0] / flat, n[2] / flat];
    return { surface, height: (a, b) => py - (n[0] * (a - px) + n[2] * (b - pz)) / n[1], down, along: [down[1], -down[0]] };
  }
  return null;
}

const facingUp = (ring: Vec3[]): Vec3[] => (newell(ring)[1] < 0 ? ring.toReversed() : ring);
const facing = (ring: Vec3[], [x, z]: P2): Vec3[] => {
  const n = newell(ring);
  return n[0] * x + n[2] * z < 0 ? ring.toReversed() : ring;
};

/** Schneidet den Giebel in die Dachfläche und setzt seine beiden Flächen und die Giebelwand ein. */
export function addGable(building: Building, { line: [apex, outer], width }: Gable): Building {
  const slope = slopeAt(building, apex);
  if (!slope) throw new Error(`${building.id}: kein Dach unter dem Quergiebel bei ${apex}`);
  const { surface, height, down, along } = slope;
  const ahead = ([x, z]: P2) => (x - apex[0]) * down[0] + (z - apex[1]) * down[1];
  const aside = ([x, z]: P2) => (x - apex[0]) * along[0] + (z - apex[1]) * along[1];
  const flat = surface.ring.map(([x, , z]): P2 => [x, z]);

  // Traufe unter dem Giebel: die Kante, die der First überquert
  let eave = 0;
  flat.forEach((p, i) => {
    const q = flat[(i + 1) % flat.length]!;
    const [a, b] = [aside(p), aside(q)];
    if ((a < 0) === (b < 0)) return;
    eave = Math.max(eave, ahead(p) + ((ahead(q) - ahead(p)) * -a) / (b - a));
  });
  // Ein Vorbau unter dem Giebel zählt nicht zur Traufe.
  let half = width / 2;
  const beside = flat.filter((p) => Math.abs(aside(p)) >= half + 0.2 && ahead(p) > 0.5).map(ahead);
  if (beside.length > 0) eave = Math.min(eave, Math.max(...beside.filter((d) => d < eave + 0.05), 0) || eave);

  const at = (d: number, s: number): P2 => [apex[0] + down[0] * d + along[0] * s, apex[1] + down[1] * d + along[1] * s];
  // Ragt der Giebel über einen Vorbau hinaus, wächst der Vorbau bis unter das Giebeldach.
  const corners = flat.filter((p) => ahead(p) > eave + 0.3 && Math.abs(aside(p)) < half + 0.2);
  const bay = corners.length === 2 && ahead(outer) > eave + 0.3;
  if (bay) half = corners.reduce((s, p) => s + Math.abs(aside(p)), 0) / 2;
  const front = bay ? Math.max(...corners.map(ahead)) : eave;
  const slack = bay ? 0.05 : -0.01;
  const lift = (p: P2, y: number): Vec3 => [p[0], y, p[1]];
  const top = height(...apex);
  const low = height(...at(eave, 0));
  

  const inZone = (p: P2) => ahead(p) > eave - 0.12;
  const covered = (p: P2) => inZone(p) && Math.abs(aside(p)) < half + slack;
  const main: Vec3[] = [];
  const porch: Vec3[] = [];
  let done = false;
  surface.ring.forEach((p, i) => {
    const k = (i + 1) % flat.length;
    if (covered(flat[i]!)) porch.push(p);
    else main.push(p);
    const [a, b] = [aside(flat[i]!), aside(flat[k]!)];
    const crosses = Math.sign(a) !== Math.sign(b) || covered(flat[k]!);
    if (done || covered(flat[i]!) || !inZone(flat[i]!) || !inZone(flat[k]!) || !crosses) return;
    const side = a < 0 ? -half : half;
    main.push(lift(at(eave, side), low), lift(apex, top), lift(at(eave, -side), low));
    done = true;
  });
  if (!done) throw new Error(`${building.id}: der Quergiebel bei ${apex} trifft keine Traufe`);

  const raise = (p: Vec3): Vec3 => (bay && porch.some((q) => Math.hypot(q[0] - p[0], q[2] - p[2]) < 0.05 && Math.abs(q[1] - p[1]) < 0.05 && p[1] < low) ? [p[0], low, p[2]] : p);
  const roofs = [-half, half].map((s) => facingUp([lift(at(eave, s), low), lift(at(front, s), low), lift(at(front, 0), top), lift(apex, top)]));
  const added: Vec3[][] = [...roofs];
  if (porch.length > 1 && !bay) {
    const ends = [-half, half].map((s) => lift(at(eave, s), low));
    // Reihenfolge des Vorbaus erhalten
    const first = aside([porch[0]![0], porch[0]![2]]) < 0 ? 0 : 1;
    added.push(facingUp([ends[first]!, ...porch, ends[1 - first]!]));
  }
  const wall = facing([lift(at(front, -half), low), lift(at(front, half), low), lift(at(front, 0), top)], down);
  return {
    ...building,
    surfaces: [
      ...building.surfaces.map((s) => (s === surface ? { ...s, ring: main } : s.t === 'wall' ? { ...s, ring: s.ring.map(raise) } : s)),
      ...added.map((ring) => ({ t: 'roof' as const, ring })),
      { t: 'wall' as const, ring: wall },
    ],
  };
}

/** Setzt eine Gaube mit Satteldach auf die Dachfläche; ihr Dach endet, wo es auf die Fläche trifft. */
export function addPitchedDormer(building: Building, { front, width, height, ridge }: PitchedDormer): Building {
  const slope = slopeAt(building, front);
  if (!slope) throw new Error(`${building.id}: kein Dach unter der Gaube bei ${front}`);
  const { down, along } = slope;
  const [low, high, foot] = [building.baseY + height, building.baseY + ridge, slope.height(...front)];
  const fall = foot - slope.height(front[0] + down[0], front[1] + down[1]);
  if (low <= foot || fall <= 0) throw new Error(`${building.id}: die Gaube bei ${front} steckt im Dach`);
  const at = (back: number, side: number, y: number): Vec3 => [front[0] - down[0] * back + along[0] * side, y, front[1] - down[1] * back + along[1] * side];
  const back = (y: number) => (y - foot) / fall;
  const half = width / 2;
  const sides = [-half, half].flatMap((s) => {
    const out: P2 = [along[0] * Math.sign(s), along[1] * Math.sign(s)];
    return [
      { t: 'roof' as const, ring: facingUp([at(0, s, low), at(0, 0, high), at(back(high), 0, high), at(back(low), s, low)]) },
      { t: 'wall' as const, ring: facing([at(0, s, foot), at(0, s, low), at(back(low), s, low)], out) },
    ];
  });
  const wall = facing([at(0, -half, foot), at(0, half, foot), at(0, half, low), at(0, 0, high), at(0, -half, low)], down);
  return { ...building, surfaces: [...building.surfaces, ...sides, { t: 'wall' as const, ring: wall }] };
}

export function addDormer(building: Building, { ring, height, low = height }: Dormer): Building {
  const center: P2 = [ring.reduce((s, p) => s + p[0], 0) / 4, ring.reduce((s, p) => s + p[1], 0) / 4];
  const slope = slopeAt(building, center);
  if (!slope) throw new Error(`${building.id}: kein Dach unter der Gaube bei ${center}`);
  const ahead = ([x, z]: P2) => x * slope.down[0] + z * slope.down[1];
  const [back, fore] = [Math.min(...ring.map(ahead)), Math.max(...ring.map(ahead))];
  const top = (p: P2) => building.baseY + height + ((low - height) * (ahead(p) - back)) / (fore - back);
  const walls = ring.flatMap((a, i) => {
    const b = ring[(i + 1) % 4]!;
    const [ya, yb] = [slope.height(...a), slope.height(...b)];
    const [ta, tb] = [top(a), top(b)];
    if (ya >= ta - 0.05 && yb >= tb - 0.05) return [];
    const mid: P2 = [(a[0] + b[0]) / 2 - center[0], (a[1] + b[1]) / 2 - center[1]];
    // Wo das Dach über die Gaube steigt, endet die Wand am Schnitt.
    const t = (ta - ya) / (ta - ya - (tb - yb));
    const cut: Vec3 = [a[0] + (b[0] - a[0]) * t, ta + (tb - ta) * t, a[1] + (b[1] - a[1]) * t];
    const wall: Vec3[] =
      ya >= ta ? [cut, [b[0], yb, b[1]], [b[0], tb, b[1]]]
      : yb >= tb ? [[a[0], ya, a[1]], cut, [a[0], ta, a[1]]]
      : [[a[0], ya, a[1]], [b[0], yb, b[1]], [b[0], tb, b[1]], [a[0], ta, a[1]]];
    return [{ t: 'wall' as const, ring: facing(wall, mid) }];
  });
  const roof = facingUp(ring.map((p): Vec3 => [p[0], top(p), p[1]]));
  return { ...building, surfaces: [...building.surfaces, { t: 'roof' as const, ring: roof }, ...walls] };
}

export function cutBack(building: Building, [p, q]: Cut): Building {
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  let out: P2 = [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
  const count = building.footprint.length;
  const center: P2 = [building.footprint.reduce((s, c) => s + c[0], 0) / count, building.footprint.reduce((s, c) => s + c[1], 0) / count];
  if ((center[0] - p[0]) * out[0] + (center[1] - p[1]) * out[1] > 0) out = [-out[0], -out[1]];
  const beyond = (x: number, z: number) => (x - p[0]) * out[0] + (z - p[1]) * out[1];
  const roof: Vec3[] = [];
  const clip = (ring: Vec3[], keep?: Vec3[]): Vec3[] =>
    ring.flatMap((a, i): Vec3[] => {
      const b = ring[(i + 1) % ring.length]!;
      const [da, db] = [beyond(a[0], a[2]), beyond(b[0], b[2])];
      const kept: Vec3[] = da <= 0 ? [a] : [];
      if (da > 0 !== db > 0) {
        const t = da / (da - db);
        const c: Vec3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        kept.push(c);
        keep?.push(c);
      }
      return kept;
    });
  const surfaces = building.surfaces.map((s) => ({ ...s, ring: clip(s.ring, s.t === 'roof' ? roof : undefined) })).filter((s) => s.ring.length > 2);
  if (roof.length !== 2) throw new Error(`${building.id}: der Schnitt trifft ${roof.length} Dachkanten statt 2`);
  const [a, b] = roof as [Vec3, Vec3];
  const wall = facing([[a[0], building.baseY, a[2]], [b[0], building.baseY, b[2]], b, a], out);
  const footprint = clip(building.footprint.map(([x, z]): Vec3 => [x, 0, z])).map(([x, , z]): P2 => [x, z]);
  return { ...building, footprint, surfaces: [...surfaces, { t: 'wall' as const, ring: wall }] };
}
