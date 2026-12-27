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
  /** gewölbtes Dach statt Satteldach */
  round?: boolean;
  /** eigene Deckung, sonst die des Hauses */
  color?: string;
  layer?: LayerName;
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
  /** Pergola: nur Balken und Latten, keine Dachhaut, Pfosten an allen Seiten */
  open?: boolean;
}

/** Belag auf einer Dachfläche, etwa Terrasse, Dachbegrünung oder ein anders gedecktes Feld (erste Kante entlang der Traufe). Ohne height liegt er auf dem Dach; Geländer an den Seiten rails (0 = erste bis zweite Ecke). */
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
  /** Lücke zwischen den Modulen entlang Traufe und Falllinie, etwa bei aufgeständerten Reihen */
  gap?: P2;
  /** Richtung der Reihen auf einem Flachdach */
  along?: P2;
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

/** Querschnitt des Gaubendachs von links nach rechts: Abstand zur Mitte und Höhe, beides von 0 bis 1. */
function profileOf(round: boolean): P2[] {
  if (!round) return [[-1, 0], [0, 1], [1, 0]];
  const [first, count] = [Math.PI / 9, 6];
  return Array.from({ length: count + 1 }, (_, i): P2 => {
    const a = first + ((Math.PI - 2 * first) * i) / count;
    return [-Math.cos(a) / Math.cos(first), (Math.sin(a) - Math.sin(first)) / (1 - Math.sin(first))];
  });
}

/** Je ein Punkt [x, z, Höhe über dem Gelände] auf den Dachflächen einer Gaube mit eigener Deckung. */
export function dormerRoofs(building: Building, { front, width, height, ridge, round = false }: PitchedDormer): [number, number, number][] {
  const { down, along } = slopeAt(building, front)!;
  const profile = profileOf(round);
  return profile.slice(1).map(([s, y], i) => {
    const side = ((s + profile[i]![0]) * width) / 4;
    return [front[0] + along[0] * side - down[0] * 0.03, front[1] + along[1] * side - down[1] * 0.03, height + ((ridge - height) * (y + profile[i]![1])) / 2];
  });
}

/** Setzt eine Gaube mit Satteldach oder gewölbtem Dach auf die Dachfläche; ihr Dach endet, wo es auf die Fläche trifft. */
export function addPitchedDormer(building: Building, { front, width, height, ridge, round = false }: PitchedDormer): Building {
  const slope = slopeAt(building, front);
  if (!slope) throw new Error(`${building.id}: kein Dach unter der Gaube bei ${front}`);
  const { down, along } = slope;
  const [low, high, foot] = [building.baseY + height, building.baseY + ridge, slope.height(...front)];
  const fall = foot - slope.height(front[0] + down[0], front[1] + down[1]);
  if (low <= foot || fall <= 0) throw new Error(`${building.id}: die Gaube bei ${front} steckt im Dach`);
  const at = (back: number, side: number, y: number): Vec3 => [front[0] - down[0] * back + along[0] * side, y, front[1] - down[1] * back + along[1] * side];
  const back = (y: number) => (y - foot) / fall;
  const half = width / 2;
  const profile = profileOf(round).map(([s, y]): P2 => [s * half, low + (high - low) * y]);
  const roofs = profile.slice(1).map(([s, y], i) => {
    const [t, v] = profile[i]!;
    return { t: 'roof' as const, ring: facingUp([at(0, t, v), at(0, s, y), at(back(y), s, y), at(back(v), t, v)]) };
  });
  const cheeks = [-half, half].map((s) => {
    const out: P2 = [along[0] * Math.sign(s), along[1] * Math.sign(s)];
    return { t: 'wall' as const, ring: facing([at(0, s, foot), at(0, s, low), at(back(low), s, low)], out) };
  });
  const wall = facing([at(0, -half, foot), at(0, half, foot), ...profile.toReversed().map(([s, y]) => at(0, s, y))], down);
  return { ...building, surfaces: [...building.surfaces, ...roofs, ...cheeks, { t: 'wall' as const, ring: wall }] };
}

/** Walmdach statt des amtlichen Flachdachs: auf dem Rechteck um den Grundriss, rise über der Traufe. */
export function addHip(building: Building, rise: number): Building {
  const { footprint, baseY, surfaces } = building;
  const eave = Math.min(...surfaces.filter((s) => s.t === 'roof').flatMap((s) => s.ring.map((p) => p[1])));
  const edges = footprint.map((a, i) => ({ a, b: footprint[(i + 1) % footprint.length]! }));
  const long = edges.toSorted((p, q) => Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]) - Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]))[0]!;
  const l = Math.hypot(long.b[0] - long.a[0], long.b[1] - long.a[1]);
  const r: P2 = [(long.b[0] - long.a[0]) / l, (long.b[1] - long.a[1]) / l];
  const us = footprint.map(([x, z]) => x * r[0] + z * r[1]);
  const vs = footprint.map(([x, z]) => z * r[0] - x * r[1]);
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const at = (u: number, v: number, y: number): Vec3 => [u * r[0] - v * r[1], y, u * r[1] + v * r[0]];
  const inset = Math.min(u1 - u0, v1 - v0) / 2;
  const [p, q] = [at(u0 + inset, (v0 + v1) / 2, eave + rise), at(Math.max(u1 - inset, u0 + inset + 0.05), (v0 + v1) / 2, eave + rise)];
  const [a, b, c, d] = [at(u0, v0, eave), at(u1, v0, eave), at(u1, v1, eave), at(u0, v1, eave)];
  const roofs = [[a, b, q, p], [b, c, q], [c, d, p, q], [d, a, p]].map((ring) => ({ t: 'roof' as const, ring: facingUp(ring) }));
  const walls = [[a, b], [b, c], [c, d], [d, a]].map(([m, n], i) => {
    const out: P2 = [[r[1], -r[0]], [r[0], r[1]], [-r[1], r[0]], [-r[0], -r[1]]][i] as P2;
    return { t: 'wall' as const, ring: facing([[m![0], baseY, m![2]], [n![0], baseY, n![2]], n!, m!], out) };
  });
  const corners = [a, b, c, d].map(([x, , z]): P2 => [x, z]);
  return { ...building, roof: 'hip', eaveY: eave, ridgeY: eave + rise, footprint: footprint.length > 4 ? corners : footprint, surfaces: [...surfaces.filter((s) => s.t === 'ground'), ...roofs, ...walls] };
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
