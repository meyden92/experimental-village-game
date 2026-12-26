import earcut from 'earcut';
import type { Building } from '../world/schema.ts';
import { inside, shellOf } from './context.ts';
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

/**
 * Dachflächen mit Überstand. `free(x, z)` sagt, wie viel Platz vor einer Kante bis zum
 * nächsten Gebäude bleibt.
 */
export function roofOf(building: Building, overhang: Overhang, free: (x: number, z: number, out: P2) => number): RoofPlane[] {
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

    const infos = ring.map((a, i) => {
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
      let d = 0;
      if (!kind) {
        const rise = -(n[0] * out[0] + n[2] * out[1]) / n[1];
        const wanted = flat ? 0.06 : rise < -0.08 ? overhang.eave : rise > 0.08 ? Math.min(overhang.verge, 0.2) : overhang.verge;
        kind = flat ? 'verge' : rise < -0.08 ? 'eave' : rise > 0.08 ? 'top' : 'verge';
        const room = Math.min(...[0.15, 0.5, 0.85].map((t) => free(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, out)));
        if (room < 0.25) {
          kind = 'party';
          d = 0;
        } else d = Math.min(wanted, room * 0.45);
      }
      return { a, b, l, out, kind: kind as EdgeKind, d, other };
    });

    const count = infos.length;
    const moved = ring.map((p, i): P2 => {
      const prev = infos[(i + count - 1) % count]!;
      const next = infos[i]!;
      const det = prev.out[0] * next.out[1] - prev.out[1] * next.out[0];
      let shift: P2;
      if (Math.abs(det) < 0.12) {
        const d = Math.min(prev.d, next.d);
        shift = [next.out[0] * d, next.out[1] * d];
      } else {
        shift = [(prev.d * next.out[1] - next.d * prev.out[1]) / det, (next.d * prev.out[0] - prev.d * next.out[0]) / det];
      }
      const l = Math.hypot(...shift);
      const limit = 2.2 * Math.max(prev.d, next.d);
      if (l > limit && l > 0) shift = [(shift[0] * limit) / l, (shift[1] * limit) / l];
      return [p[0] + shift[0], p[1] + shift[1]];
    });

    const up = (p: P2): Vec3 => [p[0], height(p[0], p[1]), p[1]];
    const edges = infos.map((info, i): RoofEdge => ({
      a: up(moved[i]!),
      b: up(moved[(i + 1) % count]!),
      a0: up(info.a),
      b0: up(info.b),
      kind: info.kind,
      out: info.out,
      overhang: info.d,
      other: info.other,
      open: true,
    }));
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
