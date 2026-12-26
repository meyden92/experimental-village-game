import earcut from 'earcut';
import type { Building } from '../world/schema.ts';
import { inside, shellOf, type Site } from './context.ts';
import { cross, normalize, type MeshBuilder, type Vec3 } from './mesh.ts';
import type { Surface } from './layers.ts';

type P2 = [number, number];

export type EdgeKind = 'shared' | 'eave' | 'verge' | 'top' | 'abut' | 'party';

export interface RoofEdge {
  /** Weltpunkte der Oberkante nach dem Überstand */
  a: Vec3;
  b: Vec3;
  /** Punkte am Gebäude, ohne Überstand */
  a0: Vec3;
  b0: Vec3;
  kind: EdgeKind;
  /** waagrechte Normale nach außen */
  out: P2;
  overhang: number;
  /** Die Stirn der Platte ist zu sehen. Bei shared nur, wo die Nachbarfläche nicht genau anschließt. */
  open: boolean;
  /** bei shared: Nummer der Nachbarfläche */
  other: number;
}

export interface RoofPlane {
  /** Einheitsnormale nach oben */
  n: Vec3;
  /** Traufrichtung und Falllinie nach oben */
  e: Vec3;
  s: Vec3;
  slope: number;
  edges: RoofEdge[];
  /** kleinster Wert entlang der Falllinie, dort beginnt die erste Ziegelreihe */
  v0: number;
  holes: Vec3[][];
  height(x: number, z: number): number;
}

export interface Overhang {
  eave: number;
  verge: number;
}

const CLOSE = 0.05;

/** Entfernt doppelte und in der Flucht liegende Punkte. */
function clean(ring: readonly Vec3[]): Vec3[] {
  let points = ring.filter((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    return Math.hypot(p[0] - q[0], p[2] - q[2]) > CLOSE;
  });
  for (let changed = true; changed && points.length > 3; ) {
    changed = false;
    for (let i = 0; i < points.length; i++) {
      const [a, b, c] = [points[(i + points.length - 1) % points.length]!, points[i]!, points[(i + 1) % points.length]!];
      const l = Math.hypot(c[0] - a[0], c[2] - a[2]);
      if (l < CLOSE) continue;
      const t = ((b[0] - a[0]) * (c[0] - a[0]) + (b[2] - a[2]) * (c[2] - a[2])) / (l * l);
      const off = Math.hypot(b[0] - a[0] - t * (c[0] - a[0]), b[2] - a[2] - t * (c[2] - a[2]));
      if (off < 0.05 && t > 0 && t < 1) {
        points = points.toSpliced(i, 1);
        changed = true;
        break;
      }
    }
  }
  return points;
}

interface Side {
  a: P2;
  b: P2;
  out: P2;
  kind: EdgeKind;
  /** Überstand */
  d: number;
  other: number;
}

/** Abstand der Proben entlang einer Dachkante und kleinstes Stück mit eigenem Überstand */
const PROBES = 0.5;
const PIECE = 0.6;
const BESIDE = 0.12;

/**
 * Teilt eine freie Dachkante, wo ein Nachbar beginnt oder endet: Nur dort, wo er im Weg ist, fehlt der Überstand.
 */
function piecesOf(a: P2, b: P2, blocked: (p: P2) => boolean): { a: P2; b: P2; blocked: boolean }[] {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const at = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const count = Math.max(3, Math.ceil(l / PROBES));
  const runs: { t0: number; t1: number; blocked: boolean }[] = [];
  for (let i = 0; i < count; i++) {
    const state = blocked(at((i + 0.5) / count));
    const last = runs.at(-1);
    if (last?.blocked === state) last.t1 = (i + 1) / count;
    else {
      if (last) {
        let [low, high] = [(i - 0.5) / count, (i + 0.5) / count];
        for (let k = 0; k < 6; k++) {
          const mid = (low + high) / 2;
          if (blocked(at(mid)) === state) high = mid;
          else low = mid;
        }
        last.t1 = high;
      }
      runs.push({ t0: last?.t1 ?? 0, t1: (i + 1) / count, blocked: state });
    }
  }
  // Kurze Stücke gehen im längeren Nachbarn auf.
  for (let i = 0; runs.length > 1 && i < runs.length; ) {
    if ((runs[i]!.t1 - runs[i]!.t0) * l >= PIECE) {
      i++;
      continue;
    }
    const [before, after] = [runs[i - 1], runs[i + 1]];
    if (before && after) {
      before.t1 = after.t1;
      runs.splice(i, 2);
    } else if (before) {
      before.t1 = 1;
      runs.splice(i, 1);
    } else {
      after!.t0 = 0;
      runs.splice(i, 1);
    }
    i = 0;
  }
  return runs.map(({ t0, t1, blocked: state }) => ({ a: t0 === 0 ? a : at(t0), b: t1 === 1 ? b : at(t1), blocked: state }));
}

const NEAR = 0.12;
const lengthOf = ({ a, b }: Side) => Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;

/** Ecke des Überstands zwischen zwei Kanten. Wo sie nicht in einem Punkt zusammentreffen, bleibt eine Stufe statt einer schiefen Kante. */
function cornerOf(p: P2, prev: Side, next: Side, taken: (p: P2) => boolean): P2[] {
  const along = ({ out, d }: Side): P2 => [p[0] + out[0] * d, p[1] + out[1] * d];
  const step = () => unique([along(prev), along(next)]);
  const det = prev.out[0] * next.out[1] - prev.out[1] * next.out[0];
  const straight = prev.out[0] * next.out[0] + prev.out[1] * next.out[1] > 0;
  if (Math.abs(det) < 0.12) return step();
  const shift: P2 = [(prev.d * next.out[1] - next.d * prev.out[1]) / det, (next.d * prev.out[0] - prev.d * next.out[0]) / det];
  const l = Math.hypot(...shift);
  const most = Math.max(prev.d, next.d);
  if (l < 1e-6) return [p];
  if (l > (Math.min(prev.d, next.d) === 0 ? 4 : 2.2) * most) {
    if (straight) return step();
    const k = (2.2 * most) / l;
    return [[p[0] + shift[0] * k, p[1] + shift[1] * k]];
  }
  const q: P2 = [p[0] + shift[0], p[1] + shift[1]];
  // Nachbarn berühren sich genau an der Hausecke, darum liegt die Probe ein Stück vor der Ecke.
  const inward: P2 = [(next.b[0] - next.a[0]) / lengthOf(next) - (prev.b[0] - prev.a[0]) / lengthOf(prev), (next.b[1] - next.a[1]) / lengthOf(next) - (prev.b[1] - prev.a[1]) / lengthOf(prev)];
  if (!taken([q[0] + inward[0] * NEAR, q[1] + inward[1] * NEAR])) return [q];
  // Die Ecke steckte im Nachbarhaus: beide Kanten enden an der Hausecke.
  return unique([along(prev), p, along(next)]);
}

const unique = (points: P2[]): P2[] => points.filter((q, i) => i === 0 || Math.hypot(q[0] - points[i - 1]![0], q[1] - points[i - 1]![1]) > 0.03);

/** Dachflächen mit Überstand; site sagt, wo Nachbargebäude im Weg sind. */
export function roofOf(building: Building, overhang: Overhang, { free, taken }: Pick<Site, 'free' | 'taken'>): RoofPlane[] {
  const raw = shellOf(building).roofs
    .map(({ ring, holes }) => {
      const n: Vec3 = [0, 0, 0];
      ring.forEach(([ax, ay, az], i) => {
        const [bx, by, bz] = ring[(i + 1) % ring.length]!;
        n[0] += (ay - by) * (az + bz);
        n[1] += (az - bz) * (ax + bx);
        n[2] += (ax - bx) * (ay + by);
      });
      const area = Math.hypot(...n) / 2;
      normalize(n);
      const c: Vec3 = [0, 0, 0];
      for (const p of ring) for (let k = 0; k < 3; k++) c[k]! += p[k]! / ring.length;
      return { n, c, area, ring: clean(ring), holes };
    })
    .filter(({ n, area, ring }) => n[1] > 0.12 && area > 0.15 && ring.length >= 3);

  const heights = raw.map(({ n, c }) => (x: number, z: number) => c[1] - (n[0] * (x - c[0]) + n[2] * (z - c[2])) / n[1]);
  const flats = raw.map(({ ring }) => ring.map(([x, , z]): P2 => [x, z]));

  // Stoßpunkte der Nachbarn einfügen, damit jede Kante nur einen Nachbarn hat.
  const rings = raw.map(({ ring }, self) => {
    const out: P2[] = [];
    ring.forEach(([ax, , az], i) => {
      const [bx, , bz] = ring[(i + 1) % ring.length]!;
      const l = Math.hypot(bx - ax, bz - az);
      out.push([ax, az]);
      const cuts: { t: number; p: P2 }[] = [];
      flats.forEach((flat, other) => {
        if (other === self) return;
        for (const p of flat) {
          const t = ((p[0] - ax) * (bx - ax) + (p[1] - az) * (bz - az)) / (l * l);
          const off = Math.abs((p[0] - ax) * (bz - az) - (p[1] - az) * (bx - ax)) / l;
          if (off < 0.08 && t * l > 0.12 && (1 - t) * l > 0.12) cuts.push({ t, p });
        }
      });
      cuts.sort((p, q) => p.t - q.t);
      cuts.forEach((c, k) => {
        if (k === 0 || (c.t - cuts[k - 1]!.t) * l > 0.12) out.push(c.p);
      });
    });
    return out;
  });

  const planes = rings.map((ring, self) => {
    const { n } = raw[self]!;
    const height = heights[self]!;
    const flat = n[1] > 0.9995;
    const e: Vec3 = flat ? longest(ring) : normalize([n[2], 0, -n[0]]);
    const s = normalize(cross(n, e));
    if (s[1] < -1e-6) {
      for (let k = 0; k < 3; k++) {
        s[k] = -s[k]!;
        e[k] = -e[k]!;
      }
    }

    const sides = ring.flatMap((a, i): Side[] => {
      const b = ring[(i + 1) % ring.length]!;
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      // Ringe laufen von oben gesehen gegen den Uhrzeigersinn (z zeigt nach Süden).
      const out: P2 = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const y = height(mx, mz);
      let kind: EdgeKind | null = null;
      let other = -1;
      const probe = 0.1;
      flats.forEach((candidate, j) => {
        if (j === self || kind === 'shared' || kind === 'abut') return;
        if (!inside(candidate, mx + out[0] * probe, mz + out[1] * probe)) return;
        const dy = heights[j]!(mx, mz) - y;
        if (Math.abs(dy) < 0.25) kind = 'shared';
        else if (dy > 0) kind = 'abut';
        else return;
        other = j;
      });
      if (kind) return [{ a, b, out, kind, d: 0, other }];
      const rise = -(n[0] * out[0] + n[2] * out[1]) / n[1];
      const wanted = flat ? 0.06 : rise < -0.08 ? overhang.eave : rise > 0.08 ? Math.min(overhang.verge, 0.2) : overhang.verge;
      const open: EdgeKind = flat ? 'verge' : rise < -0.08 ? 'eave' : rise > 0.08 ? 'top' : 'verge';
      // Ein Dach, das unter dem Überstand bleibt, etwa eine Garage, stört ihn nicht.
      const room = ([x, z]: P2) => free(x, z, out, height(x, z) + Math.min(rise * wanted, 0) - 0.05);
      const pieces = piecesOf(a, b, (p) => room(p) < 0.25);
      // Steigt ein Ortgang aus dem Nachbardach heraus, bleibt er fast bündig, sonst klafft dort eine Kerbe.
      const most = pieces.length > 1 && open !== 'eave' ? Math.min(wanted, BESIDE) : wanted;
      return pieces.map((piece) => {
        if (piece.blocked) return { a: piece.a, b: piece.b, out, kind: 'party', d: 0, other };
        const least = Math.min(...[0.15, 0.5, 0.85].map((t) => room([piece.a[0] + (piece.b[0] - piece.a[0]) * t, piece.a[1] + (piece.b[1] - piece.a[1]) * t])));
        return { a: piece.a, b: piece.b, out, kind: open, d: Math.min(most, Math.max(least, 0.25) * 0.45), other };
      });
    });

    const count = sides.length;
    const up = (p: P2): Vec3 => [p[0], height(p[0], p[1]), p[1]];
    const corners = sides.map((side, i) => cornerOf(side.a, sides[(i + count - 1) % count]!, side, (q) => taken(q[0], q[1], height(q[0], q[1]) - 0.05)));
    const edges = sides.flatMap((side, i): RoofEdge[] => {
      const start = corners[i]!;
      const a0 = up(side.a);
      const steps = start.slice(1).map((q, k): RoofEdge => {
        const p = start[k]!;
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        return { a: up(p), b: up(q), a0, b0: a0, kind: 'party', out: [-(q[1] - p[1]) / l, (q[0] - p[0]) / l], overhang: 0, other: -1, open: true };
      });
      return [
        ...steps,
        { a: up(start.at(-1)!), b: up(corners[(i + 1) % count]![0]!), a0, b0: up(side.b), kind: side.kind, out: side.out, overhang: side.d, other: side.other, open: true },
      ];
    });
    const v0 = Math.min(...edges.map(({ a }) => a[0] * s[0] + a[1] * s[1] + a[2] * s[2]));
    return { n, e, s, slope: Math.acos(Math.min(n[1], 1)), edges, v0, holes: raw[self]!.holes, height };
  });
  const same = (p: Vec3, q: Vec3) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) < 0.004;
  for (const { edges } of planes) {
    for (const edge of edges) edge.open = edge.kind !== 'shared' || !planes[edge.other]!.edges.some((o) => same(o.a, edge.b) && same(o.b, edge.a));
  }
  return planes;
}

function longest(ring: readonly P2[]): Vec3 {
  let best: Vec3 = [1, 0, 0];
  let max = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > max) {
      max = l;
      best = [(b[0] - a[0]) / l, 0, (b[1] - a[1]) / l];
    }
  });
  return best;
}

export interface SlabStyle {
  top: Surface;
  under: Surface;
  side: Surface;
  /** Dicke, senkrecht gemessen */
  thickness: number;
}

/** Dachfläche als Platte: oben Ziegel, unten Schalung, ringsum Stirnflächen. */
export function buildSlab(mesh: MeshBuilder, plane: RoofPlane, { top, under, side, thickness }: SlabStyle): void {
  const outline = plane.edges.map((edge) => edge.a);
  const all = [...outline, ...plane.holes.flat()];
  const starts: number[] = [];
  let at = outline.length;
  for (const hole of plane.holes) {
    starts.push(at);
    at += hole.length;
  }
  const faces = earcut(all.flatMap(([x, , z]) => [x, z]), starts);
  const uv = (p: Vec3) => [
    p[0] * plane.e[0] + p[1] * plane.e[1] + p[2] * plane.e[2],
    p[0] * plane.s[0] + p[1] * plane.s[1] + p[2] * plane.s[2] - plane.v0,
  ] as const;
  const upper = all.map((p) => mesh.vertex(p[0], p[1] + thickness, p[2], ...plane.n, ...uv(p), top));
  const down: Vec3 = [-plane.n[0], -plane.n[1], -plane.n[2]];
  // Unter dem Überstand ist es dunkler, zur Wand hin am dunkelsten.
  const lower = all.map((p) => mesh.vertex(p[0], p[1], p[2], ...down, ...uv(p), under, 0.72));
  for (let i = 0; i < faces.length; i += 3) {
    const [a, b, c] = [faces[i]!, faces[i + 1]!, faces[i + 2]!];
    const [pa, pb, pc] = [all[a]!, all[b]!, all[c]!];
    const ccw = (pb[2] - pa[2]) * (pc[0] - pa[0]) - (pb[0] - pa[0]) * (pc[2] - pa[2]) > 0;
    const [q, r] = ccw ? [b, c] : [c, b];
    mesh.triangle(upper[a]!, upper[q]!, upper[r]!);
    mesh.triangle(lower[a]!, lower[r]!, lower[q]!);
  }
  const lift = (p: Vec3): Vec3 => [p[0], p[1] + thickness, p[2]];
  for (const edge of plane.edges) {
    // Zwischen Nachbarflächen nur dort, wo sie nicht genau zusammentreffen
    if (!edge.open) continue;
    mesh.quad(edge.a, edge.b, lift(edge.b), lift(edge.a), side);
  }
  for (const hole of plane.holes) {
    hole.forEach((a, i) => {
      const b = hole[(i + 1) % hole.length]!;
      mesh.quad(a, b, lift(b), lift(a), side);
    });
  }
}
