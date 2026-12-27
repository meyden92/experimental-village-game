import type { Building } from '../world/schema.ts';
import { shellOf } from './context.ts';
import type { MeshBuilder, Vec3 } from './mesh.ts';
import { KIND, type Surface } from './layers.ts';

/** [u, y]: u läuft von außen gesehen nach rechts */
export type Point = [number, number];

/** Eine zusammenhängende Wandflucht aus einer oder mehreren amtlichen Flächen. */
export interface Wall {
  /** Außennormale und Richtung nach rechts, waagrecht */
  n: [number, number];
  r: [number, number];
  /** Stützpunkte entlang der Flucht: u, x, z */
  chain: [number, number, number][];
  polygons: Point[][];
  length: number;
  /** Unterkante, Traufhöhe an den Enden, höchster Punkt */
  bottom: number;
  top: number;
  /** Die Wand steht auf dem Boden (und nicht auf einem Dach). */
  grounded: boolean;
}

/** Rechteck in der Wand. */
export interface Hole {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

/** Horizontales Band mit eigener Oberfläche. */
export interface Band {
  /** gilt unterhalb dieser Höhe */
  until: number;
  surface: Surface;
  /** Verschiebung nach außen */
  out?: number;
}

const PARALLEL = Math.cos((4 * Math.PI) / 180);
const COPLANAR = 0.05;
const TOUCH = 0.06;
const SNAP = 0.02;

export function wallsOf(building: Building): Wall[] {
  interface Raw {
    n: [number, number];
    pts: [number, number, number][];
  }
  const raws: Raw[] = [];
  for (const ring of shellOf(building).walls) {
    let nx = 0;
    let nz = 0;
    ring.forEach(([ax, ay, az], i) => {
      const [bx, by, bz] = ring[(i + 1) % ring.length]!;
      nx += (ay - by) * (az + bz);
      nz += (ax - bx) * (ay + by);
    });
    const l = Math.hypot(nx, nz);
    if (l < 0.02) continue;
    raws.push({ n: [nx / l, nz / l], pts: ring });
  }

  // Flächen in derselben Ebene, die sich berühren, bilden eine Flucht.
  const groups: { n: [number, number]; r: [number, number]; origin: [number, number]; members: { raw: Raw; u0: number; u1: number }[] }[] = [];
  const spans = raws
    .map((raw) => {
      const r: [number, number] = [raw.n[1], -raw.n[0]];
      const us = raw.pts.map(([x, , z]) => x * r[0] + z * r[1]);
      return { raw, r, width: Math.max(...us) - Math.min(...us) };
    })
    .sort((a, b) => b.width - a.width);
  for (const { raw, r } of spans) {
    const span = (dir: [number, number], origin: [number, number]) => {
      const us = raw.pts.map(([x, , z]) => (x - origin[0]) * dir[0] + (z - origin[1]) * dir[1]);
      return [Math.min(...us), Math.max(...us)] as const;
    };
    const match = groups.find((g) => {
      if (g.n[0] * raw.n[0] + g.n[1] * raw.n[1] < PARALLEL) return false;
      const off = raw.pts.map(([x, , z]) => Math.abs((x - g.origin[0]) * g.n[0] + (z - g.origin[1]) * g.n[1]));
      if (Math.max(...off) > COPLANAR) return false;
      const [a, b] = span(g.r, g.origin);
      return g.members.some((m) => a < m.u1 + TOUCH && b > m.u0 - TOUCH);
    });
    if (match) {
      const [u0, u1] = span(match.r, match.origin);
      match.members.push({ raw, u0, u1 });
    } else {
      const [x, , z] = raw.pts[0]!;
      const [u0, u1] = span(r, [x, z]);
      groups.push({ n: raw.n, r, origin: [x, z], members: [{ raw, u0, u1 }] });
    }
  }

  return groups.map(({ n, r, origin, members }) => {
    const start = Math.min(...members.map((m) => m.u0));
    const chain: [number, number, number][] = [];
    const polygons = members.map(({ raw }) =>
      raw.pts.map(([x, y, z]): Point => {
        const u = (x - origin[0]) * r[0] + (z - origin[1]) * r[1] - start;
        const known = chain.find((c) => Math.abs(c[0] - u) < SNAP);
        if (known) return [known[0], y];
        chain.push([u, x, z]);
        return [u, y];
      }),
    );
    chain.sort((a, b) => a[0] - b[0]);
    const ys = polygons.flat().map((p) => p[1]);
    const bottom = Math.min(...ys);
    return {
      n,
      r,
      chain,
      polygons,
      length: chain.at(-1)![0],
      bottom,
      top: Math.max(...ys),
      grounded: bottom < building.baseY + 0.3,
    };
  });
}

/** Weltpunkt auf der Wand, `out` Meter vor der Außenkante. */
export function onWall({ chain, n }: Wall, u: number, y: number, out = 0): Vec3 {
  let i = 1;
  while (i < chain.length - 1 && u > chain[i]![0]) i++;
  const a = chain[i - 1]!;
  const b = chain[i] ?? a;
  const t = b[0] > a[0] ? (u - a[0]) / (b[0] - a[0]) : 0;
  return [a[1] + (b[1] - a[1]) * t + n[0] * out, y, a[2] + (b[2] - a[2]) * t + n[1] * out];
}

interface Interval {
  /** links und rechts, je unten und oben */
  l0: number;
  l1: number;
  r0: number;
  r1: number;
}

/** Schnitt der Wandfläche mit einem dünnen waagrechten Streifen. */
function intervals(polygons: readonly Point[][], y0: number, y1: number): Interval[] {
  const mid = (y0 + y1) / 2;
  const found: Interval[] = [];
  for (const polygon of polygons) {
    const hits: { mid: number; lo: number; hi: number }[] = [];
    polygon.forEach(([au, ay], i) => {
      const [bu, by] = polygon[(i + 1) % polygon.length]!;
      if (ay > mid === by > mid) return;
      const at = (y: number) => au + ((bu - au) * (Math.min(Math.max(y, Math.min(ay, by)), Math.max(ay, by)) - ay)) / (by - ay);
      hits.push({ mid: at(mid), lo: at(y0), hi: at(y1) });
    });
    hits.sort((a, b) => a.mid - b.mid);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      const [l, r] = [hits[i]!, hits[i + 1]!];
      found.push({ l0: l.lo, l1: l.hi, r0: r.lo, r1: r.hi });
    }
  }
  found.sort((a, b) => a.l0 + a.l1 - b.l0 - b.l1);
  const merged: Interval[] = [];
  for (const next of found) {
    const last = merged.at(-1);
    if (last && (next.l0 + next.l1) / 2 <= (last.r0 + last.r1) / 2 + TOUCH) {
      if (next.r0 + next.r1 > last.r0 + last.r1) {
        last.r0 = next.r0;
        last.r1 = next.r1;
      }
    } else merged.push({ ...next });
  }
  return merged;
}

function mergeLevels(values: number[], min: number): number[] {
  const sorted = values.toSorted((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) if (out.length === 0 || v - out.at(-1)! > min) out.push(v);
  return out;
}

/** Liegt das Rechteck mit Rand ganz in der Wand? */
export function fits(wall: Wall, { u0, u1, y0, y1 }: Hole, side: number, above: number): boolean {
  const ys = mergeLevels([y0, y1 + above, ...wall.polygons.flat().map((p) => p[1]).filter((y) => y > y0 && y < y1 + above)], 0.01);
  for (let i = 0; i + 1 < ys.length; i++) {
    const ok = intervals(wall.polygons, ys[i]!, ys[i + 1]!).some(
      (s) => Math.max(s.l0, s.l1) <= u0 - side && Math.min(s.r0, s.r1) >= u1 + side,
    );
    if (!ok) return false;
  }
  return ys.length > 1;
}

/** Oberkante der Wand an der Stelle u. */
export function topAt(wall: Wall, u: number): number {
  return Math.max(...wall.polygons.map((polygon) => topOf(polygon, u)));
}

function topOf(polygon: readonly Point[], u: number): number {
  let top = Number.NEGATIVE_INFINITY;
  polygon.forEach(([au, ay], i) => {
    const [bu, by] = polygon[(i + 1) % polygon.length]!;
    if (Math.min(au, bu) - 1e-6 > u || Math.max(au, bu) + 1e-6 < u) return;
    top = Math.max(top, Math.abs(bu - au) < 1e-6 ? Math.max(ay, by) : ay + ((by - ay) * (u - au)) / (bu - au));
  });
  return top;
}

export interface WallStyle {
  bands: readonly Band[];
  holes: readonly Hole[];
  /** Verlängerung unter das Gelände */
  below: number;
  /** Tiefe der Leibung */
  reveal: number;
  /** Höhe des dunkler werdenden Streifens unter dem Dach */
  shade: number;
  /** Schmutz über dem Sockel, siehe footDirt() */
  soil: number;
}

const FLOOR_AO = 0.5;
const EAVE_AO = 0.42;
/** Höhe, bis zu der der Boden die Wand abdunkelt */
const FLOOR_REACH = 0.9;
/** Zwischenstufe: Dicht an Boden und Traufe fällt das Licht am schnellsten ab. */
const KNEE = 0.3;
const KNEE_LIGHT = 0.55;
const DIRT_REACH = 1.4;
const INTO_ROOF = 0.1;

/** Dunkler am Boden und unter dem Dach. */
export function occlusion(wall: Wall, base: number, shade: number, u: number, y: number): number {
  const open = (dark: number, t: number) => dark + (1 - dark) * (t < KNEE ? (Math.max(t, 0) / KNEE) * KNEE_LIGHT : KNEE_LIGHT + ((Math.min(t, 1) - KNEE) / (1 - KNEE)) * (1 - KNEE_LIGHT));
  const low = wall.grounded ? open(FLOOR_AO, (y - base) / FLOOR_REACH) : 0.8;
  const high = shade > 0 ? open(EAVE_AO, (topAt(wall, u) - y) / shade) : 1;
  return low * high;
}

/** Spritzwasser und Staub über dem Sockel, 0 bis 1; soil: wie alt und ungestrichen die Wand ist */
export function footDirt(base: number, soil: number, y: number): number {
  return soil * Math.min(Math.max(1 - (y - base) / DIRT_REACH, 0), 1);
}

/** Baut die Wand als waagrechte Streifen, Löcher ausgespart, ohne Lücken zwischen den Streifen. */
export function buildWall(mesh: MeshBuilder, wall: Wall, base: number, style: WallStyle): void {
  const polygons = wall.polygons.map((polygon) =>
    polygon.map(([u, y]): Point => {
      if (wall.grounded && y < base + 0.02) return [u, base - style.below];
      // Der obere Rand reicht ein Stück ins Dach: Amtliche Dachflächen sind nicht ganz eben.
      return [u, y > topOf(polygon, u) - 1e-3 ? y + INTO_ROOF : y];
    }),
  );
  const top = Math.max(...polygons.flat().map((p) => p[1]));
  const bottom = wall.grounded ? base - style.below : wall.bottom;
  const levels = mergeLevels(
    [
      ...polygons.flat().map((p) => p[1]),
      ...style.bands.map((b) => b.until).filter((y) => y > bottom && y < top),
      ...style.holes.flatMap((h) => [h.y0, h.y1]),
      ...(wall.grounded ? [base, base + FLOOR_REACH * KNEE, base + FLOOR_REACH, ...(style.soil > 0 ? [base + DIRT_REACH] : [])] : []),
      ...(style.shade > 0 ? polygons.flat().flatMap((p) => [p[1] - style.shade, p[1] - style.shade * KNEE]) : []),
    ].filter((y) => y >= bottom - 1e-6 && y <= top + 1e-6),
    0.006,
  );

  interface Piece {
    l0: number;
    l1: number;
    r0: number;
    r1: number;
  }
  const rows: Piece[][] = [];
  for (let i = 0; i + 1 < levels.length; i++) {
    const [y0, y1] = [levels[i]!, levels[i + 1]!];
    const mid = (y0 + y1) / 2;
    const cuts = style.holes.filter((h) => h.y0 < mid && h.y1 > mid).toSorted((a, b) => a.u0 - b.u0);
    const row: Piece[] = [];
    for (const span of intervals(polygons, y0, y1)) {
      let piece: Piece = { ...span };
      for (const cut of cuts) {
        if (cut.u1 <= Math.max(piece.l0, piece.l1) || cut.u0 >= Math.min(piece.r0, piece.r1)) continue;
        if (cut.u0 - (piece.l0 + piece.l1) / 2 > 1e-3) row.push({ ...piece, r0: cut.u0, r1: cut.u0 });
        piece = { ...piece, l0: cut.u1, l1: cut.u1 };
      }
      if ((piece.r0 + piece.r1 - piece.l0 - piece.l1) / 2 > 1e-3) row.push(piece);
    }
    rows.push(row);
  }

  const at = (u: number, y: number, s: Surface, out: number) => {
    const p = onWall(wall, Math.min(Math.max(u, 0), wall.length), y, out);
    return mesh.vertex(...p, wall.n[0], 0, wall.n[1], u, y - base, wall.grounded && style.soil > 0 && s.kind === KIND.render ? { ...s, metal: footDirt(base, style.soil, y) } : s, occlusion(wall, base, style.shade, u, y));
  };
  const breaks = (row: Piece[] | undefined, edge: 'low' | 'high') =>
    row?.flatMap((p) => (edge === 'low' ? [p.l0, p.r0] : [p.l1, p.r1])) ?? [];

  rows.forEach((row, i) => {
    const [y0, y1] = [levels[i]!, levels[i + 1]!];
    const mid = (y0 + y1) / 2;
    const band = style.bands.find((b) => mid < b.until) ?? style.bands.at(-1)!;
    const chainBreaks = wall.chain.map((c) => c[0]);
    for (const piece of row) {
      // Punkte der Nachbarstreifen übernehmen, sonst blitzt es an den Stößen durch.
      const edge = (a: number, b: number, other: number[]) => [
        a,
        ...mergeLevels([...other, ...chainBreaks].filter((u) => u > a + 0.004 && u < b - 0.004), 0.002),
        b,
      ];
      const low = edge(piece.l0, piece.r0, breaks(rows[i - 1], 'high'));
      const high = edge(piece.l1, piece.r1, breaks(rows[i + 1], 'low'));
      const out = band.out ?? 0;
      const a = low.map((u) => at(u, y0, band.surface, out));
      const b = high.map((u) => at(u, y1, band.surface, out));
      let [p, q] = [0, 0];
      while (p < a.length - 1 || q < b.length - 1) {
        const lowNext = low[p + 1] ?? Number.POSITIVE_INFINITY;
        const highNext = high[q + 1] ?? Number.POSITIVE_INFINITY;
        if (q >= b.length - 1 || (p < a.length - 1 && lowNext <= highNext)) {
          if (low[p + 1]! - low[p]! > 1e-5) mesh.triangle(a[p]!, a[p + 1]!, b[q]!);
          p++;
        } else {
          if (high[q + 1]! - high[q]! > 1e-5) mesh.triangle(a[p]!, b[q + 1]!, b[q]!);
          q++;
        }
      }
    }
  });

  // Leibungen
  for (const h of style.holes) {
    const mid = (h.y0 + h.y1) / 2;
    const s = (style.bands.find((b) => mid < b.until) ?? style.bands.at(-1)!).surface;
    const p = (u: number, y: number, out: number) => onWall(wall, u, y, out);
    const d = -style.reveal;
    mesh.quad(p(h.u0, h.y0, 0), p(h.u0, h.y0, d), p(h.u0, h.y1, d), p(h.u0, h.y1, 0), s, { ao: [0.8, 0.6, 0.5, 0.75] });
    mesh.quad(p(h.u1, h.y0, d), p(h.u1, h.y0, 0), p(h.u1, h.y1, 0), p(h.u1, h.y1, d), s, { ao: [0.6, 0.8, 0.75, 0.5] });
    mesh.quad(p(h.u0, h.y1, d), p(h.u1, h.y1, d), p(h.u1, h.y1, 0), p(h.u0, h.y1, 0), s, { ao: [0.45, 0.45, 0.6, 0.6] });
    mesh.quad(p(h.u0, h.y0, 0), p(h.u1, h.y0, 0), p(h.u1, h.y0, d), p(h.u0, h.y0, d), s, { ao: [0.9, 0.9, 0.7, 0.7] });
  }
}
