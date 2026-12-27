import type { Road } from '../../src/world/schema.ts';
import { RANKS, type DeckRow, type LaneFile, type LaneRow, type NarrowRow } from '../../src/traffic/format.ts';

/**
 * Macht aus den Straßen der Kacheln Fahrspuren und Abbiegebögen. Rechts fahren, um Verkehrsinseln und geparkte Autos
 * herum, und nur dort, wo ein Auto auch wieder hinausfindet: Sackgassen bleiben leer.
 */

export type Point = [number, number];

/** Straßenarten mit Verkehr und ihre Vorfahrt */
const CLASSES: Record<string, number> = { secondary: RANKS.main, tertiary: RANKS.through, unclassified: RANKS.side, residential: RANKS.side, living_street: RANKS.side };
const PAVED = new Set(['asphalt', 'concrete', 'paving_stones']);
/** Schmalere Straßen (m) sind zu eng für zwei Autos. */
const NARROWEST = 4.2;
/** Halbe Breite eines Autos samt Spiegeln und der Abstand, den es zu Hindernissen hält */
export const HALF_CAR = 1.05;
const CLEAR = HALF_CAR + 0.25;
/** So weit bleibt die Mitte des Autos vom Fahrbahnrand weg. */
const EDGE = 1.2;
/** Straßenende weiter als so viele Meter von allem anderen: dort geht die Straße hinter der Karte weiter. */
const STEP = 1;
/** Tempo in km/h: im Ort, außerhalb, in Seitenstraßen, im Kreisverkehr */
const SPEED = { village: 48, outside: 80, minor: 60, side: 30, ring: 24 };
/** Ab so vielen Häusern im Umkreis (m) gilt es als Ort. */
const BUILT = { reach: 70, houses: 3, least: 80 };
/** Bogen an Kreuzungen: so weit (m) vor der Mitte beginnt er mindestens, dazu die halbe Breite der Querstraße */
const TRIM = { add: 5, ring: 7, intoRing: 15 };
/** Engere Bögen (Halbmesser in m) schafft kein Auto. */
const TIGHTEST = 2.6;
/** Näher (m) dürfen sich entgegenkommende Autos nicht kommen; so weit davor warten sie. */
const PASSING = 2.05;
const ASIDE = 5;
/** Zwei Spuren, die sich näher kommen (m), können nicht zugleich befahren werden. */
const CROSSING = 2.3;

interface Edge {
  a: number;
  b: number;
  line: Point[];
  width: number;
  rank: number;
  bridge: boolean;
  oneway: boolean;
  named: boolean;
}

interface Lane {
  points: Point[];
  rank: number;
  speed: number;
  turn: boolean;
  /** Kreuzung am Anfang und am Ende; bei Bögen dieselbe */
  from: number;
  to: number;
  edge: number;
  next: number[];
  yields: number[];
  crosses: number[];
  /** Bögen: Spur davor und danach */
  incoming?: number;
  angle?: number;
}

const dist = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lengthOf = (line: readonly Point[]): number => line.reduce((sum, p, i) => sum + (i ? dist(line[i - 1]!, p) : 0), 0);

export function pointAt(line: readonly Point[], s: number): Point {
  let left = s;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const d = dist(a, b);
    if (left <= d || i === line.length - 1) {
      const t = d ? Math.min(Math.max(left / d, 0), 1) : 0;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    left -= d;
  }
  return line[0]!;
}

/** Punkte in gleichen Abständen, Anfang und Ende bleiben */
export function resample(line: readonly Point[], step = STEP): Point[] {
  const whole = lengthOf(line);
  const count = Math.max(1, Math.round(whole / step));
  return Array.from({ length: count + 1 }, (_, i) => pointAt(line, (whole * i) / count));
}

const cut = (line: readonly Point[], from: number, to: number): Point[] => {
  const n = Math.max(1, Math.round((to - from) / STEP));
  return Array.from({ length: n + 1 }, (_, i) => pointAt(line, from + ((to - from) * i) / n));
};

/** Richtung an einer Stelle, Einheitslänge */
function heading(line: readonly Point[], i: number, reach = 1): Point {
  const [a, b] = [line[Math.max(i - reach, 0)]!, line[Math.min(i + reach, line.length - 1)]!];
  const d = dist(a, b) || 1;
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
}

/** Rundet Knicke der Karte aus. */
function smooth(line: Point[], rounds: number): Point[] {
  let now = line;
  for (let r = 0; r < rounds; r++) now = now.map((p, i) => (i === 0 || i === now.length - 1 ? p : [(now[i - 1]![0] + 2 * p[0] + now[i + 1]![0]) / 4, (now[i - 1]![1] + 2 * p[1] + now[i + 1]![1]) / 4]));
  return now;
}

/** Hindernisse mit einem Raster, damit die Suche schnell bleibt */
export class Obstacles {
  private readonly cells = new Map<string, Set<readonly Point[]>>();
  private static readonly size = 12;
  readonly list: (readonly Point[])[] = [];

  add(ring: readonly Point[]): void {
    this.list.push(ring);
    const { size } = Obstacles;
    const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
    for (let i = Math.floor((Math.min(...xs) - 3) / size); i <= Math.floor((Math.max(...xs) + 3) / size); i++) {
      for (let k = Math.floor((Math.min(...zs) - 3) / size); k <= Math.floor((Math.max(...zs) + 3) / size); k++) {
        const key = `${i}_${k}`;
        const cell = this.cells.get(key);
        if (cell) cell.add(ring);
        else this.cells.set(key, new Set([ring]));
      }
    }
  }

  /** Abstand zum nächsten Hindernis (innen negativ) und Richtung davon weg */
  nearest([x, z]: Point): { d: number; away: Point } {
    let best = { d: Infinity, away: [0, 0] as Point };
    for (const ring of this.cells.get(`${Math.floor(x / Obstacles.size)}_${Math.floor(z / Obstacles.size)}`) ?? []) {
      let inside = false;
      let near = { d: Infinity, px: 0, pz: 0 };
      ring.forEach(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length]!;
        if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) inside = !inside;
        const [dx, dz] = [bx - ax, bz - az];
        const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0), 1);
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d < near.d) near = { d, px: ax + dx * t, pz: az + dz * t };
      });
      const d = inside ? -near.d : near.d;
      if (d < best.d) {
        const s = (inside ? -1 : 1) / (near.d || 1);
        best = { d, away: [(x - near.px) * s, (z - near.pz) * s] };
      }
    }
    return best;
  }
}

/** Drückt eine Spur von Hindernissen weg und glättet, was dabei entsteht. Anfang und Ende dürfen mitwandern, wenn `loose`. */
function around(line: Point[], obstacles: Obstacles, loose: boolean): Point[] {
  if (!line.some((p) => obstacles.nearest(p).d < CLEAR)) return line;
  const now = line.map((p) => [...p] as Point);
  const last = now.length - 1;
  for (let round = 0; round < 120; round++) {
    for (let i = 0; i <= last; i++) {
      if (!loose && (i === 0 || i === last)) continue;
      const { d, away } = obstacles.nearest(now[i]!);
      if (d < CLEAR) {
        // Nur quer zur Fahrtrichtung
        const h = heading(now, i, 3);
        const side = Math.sign(away[0] * -h[1] + away[1] * h[0]) || 1;
        const push = Math.min(CLEAR - d, 0.4);
        now[i] = [now[i]![0] - h[1] * side * push, now[i]![1] + h[0] * side * push];
      }
    }
    if (round < 112) {
      const before = now.map((p) => [...p] as Point);
      for (let i = 1; i < last; i++) {
        const [a, b] = [before[i - 1]!, before[i + 1]!];
        now[i] = [now[i]![0] * 0.5 + (a[0] + b[0]) * 0.25, now[i]![1] * 0.5 + (a[1] + b[1]) * 0.25];
        // Zurück in die eigene Spur, wo nichts im Weg steht
        now[i] = [now[i]![0] + (line[i]![0] - now[i]![0]) * 0.04, now[i]![1] + (line[i]![1] - now[i]![1]) * 0.04];
      }
    }
  }
  return now;
}

/** Bogen zwischen zwei Spuren, dessen Anfang und Ende genau in ihre Richtung zeigen */
function bend(a: Point, da: Point, b: Point, db: Point): Point[] {
  const reach = dist(a, b) * 0.39 * (1 + 0.35 * (1 - Math.max(-1, Math.min(1, da[0] * db[0] + da[1] * db[1]))) / 2);
  const [p1, p2]: [Point, Point] = [[a[0] + da[0] * reach, a[1] + da[1] * reach], [b[0] - db[0] * reach, b[1] - db[1] * reach]];
  const curve = Array.from({ length: 41 }, (_, i): Point => {
    const t = i / 40, u = 1 - t;
    const w = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3];
    return [a[0] * w[0]! + p1[0] * w[1]! + p2[0] * w[2]! + b[0] * w[3]!, a[1] * w[0]! + p1[1] * w[1]! + p2[1] * w[2]! + b[1] * w[3]!];
  });
  return resample(curve);
}

/** Engste Stelle einer Spur: Halbmesser in m, über 4 m Weg gemessen */
function sharpest(points: readonly Point[]): { radius: number; p: Point } {
  let best = { radius: Infinity, p: points[0]! };
  for (let i = 2; i + 2 < points.length; i++) {
    const [a, b, c] = [points[i - 2]!, points[i]!, points[i + 2]!];
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const radius = area < 1e-6 ? Infinity : (dist(a, b) * dist(b, c) * dist(c, a)) / (2 * area);
    if (radius < best.radius) best = { radius, p: b };
  }
  return best;
}

const keyOf = ([x, z]: Point): string => `${Math.round(x * 4)}_${Math.round(z * 4)}`;

/** Knoten und Kanten: An Kachelgrenzen und wo nur zwei Stücke gleicher Art zusammenkommen, wird wieder eine Straße daraus. */
function graphOf(roads: readonly Road[]): { nodes: Point[]; edges: Edge[] } {
  const nodes: Point[] = [];
  const ids = new Map<string, number>();
  const nodeAt = (p: Point): number => {
    const [i, k] = [Math.round(p[0] * 4), Math.round(p[1] * 4)];
    for (let di = -1; di <= 1; di++) for (let dk = -1; dk <= 1; dk++) {
      const known = ids.get(`${i + di}_${k + dk}`);
      if (known !== undefined) return known;
    }
    ids.set(keyOf(p), nodes.length);
    nodes.push(p);
    return nodes.length - 1;
  };
  let edges: Edge[] = [];
  for (const road of roads) {
    const rank = CLASSES[road.cls];
    if (rank === undefined || !PAVED.has(road.surface ?? '') || road.width < NARROWEST) continue;
    const line = road.line.map(([x, , z]): Point => [x, z]);
    if (lengthOf(line) < 0.3) continue;
    edges.push({ a: nodeAt(line[0]!), b: nodeAt(line.at(-1)!), line, width: road.width, rank, bridge: road.bridge ?? false, oneway: false, named: Boolean(road.name) });
  }
  // Kreisverkehr: namenlose Stücke einer Hauptstraße, die sich zum Ring schließen. Ihre Linien zeigen in Fahrtrichtung.
  const ring = edges.filter((e) => e.rank === RANKS.main && !e.named);
  for (const start of ring) {
    const loop = [start];
    for (let e = start; loop.length < 12;) {
      const next = ring.find((o) => o.a === e.b);
      if (!next) break;
      if (next === start) { for (const o of loop) [o.oneway, o.rank] = [true, RANKS.ring]; break; }
      loop.push((e = next));
    }
  }
  for (let found = true; found;) {
    found = false;
    const at = new Map<number, Edge[]>();
    for (const e of edges) for (const n of [e.a, e.b]) at.set(n, [...(at.get(n) ?? []), e]);
    for (const [n, [e, f, ...more]] of at) {
      if (!e || !f || more.length || e === f || e.rank !== f.rank || e.oneway || f.oneway) continue;
      const first = e.b === n ? e.line : e.line.toReversed();
      const second = f.a === n ? f.line : f.line.toReversed();
      const joined: Edge = { ...e, a: e.b === n ? e.a : e.b, b: f.a === n ? f.b : f.a, line: [...first, ...second.slice(1)], width: Math.min(e.width, f.width), bridge: e.bridge || f.bridge };
      edges = edges.filter((o) => o !== e && o !== f);
      edges.push(joined);
      found = true;
      break;
    }
  }
  return { nodes, edges };
}

export interface NetworkInput {
  roads: readonly Road[];
  houses: readonly Point[];
  obstacles: Obstacles;
}

export interface Network {
  lanes: Lane[];
  narrow: NarrowRow[];
  /** Was beim Bauen auffiel, für die Ausgabe des Werkzeugs */
  report: string[];
}

export function buildNetwork({ roads, houses, obstacles }: NetworkInput): Network {
  const { nodes, edges } = graphOf(roads);
  const report: string[] = [];
  const degree = new Map<number, number>();
  for (const { a, b } of edges) for (const n of [a, b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const reachOf = (n: number, own: Edge): number => {
    if (degree.get(n) === 1) return 0;
    const others = edges.filter((e) => e !== own && (e.a === n || e.b === n));
    if (others.some((e) => e.oneway) && !own.oneway) return TRIM.intoRing;
    if (own.oneway) return TRIM.ring;
    return Math.max(4, ...others.map((e) => e.width)) / 2 + TRIM.add;
  };
  const built = ([x, z]: Point) => houses.filter((h) => (h[0] - x) ** 2 + (h[1] - z) ** 2 < BUILT.reach ** 2).length >= BUILT.houses;

  const lanes: Lane[] = [];
  const add = (lane: Omit<Lane, 'next' | 'yields' | 'crosses'>): number => lanes.push({ ...lane, next: [], yields: [], crosses: [] }) - 1;
  /** Letzte Spur in einen Knoten und erste hinaus */
  const [into, outOf]: [number[][], number[][]] = [nodes.map(() => []), nodes.map(() => [])];
  edges.forEach((edge, index) => {
    const whole = lengthOf(edge.line);
    let [from, to] = [reachOf(edge.a, edge), reachOf(edge.b, edge)];
    const most = whole * 0.42;
    [from, to] = [Math.min(from, most), Math.min(to, most)];
    const middle = smooth(resample(edge.line), 6);
    const offset = edge.oneway ? 0 : Math.max(0.9, Math.min(edge.width / 4, edge.width / 2 - EDGE));
    const directions: [Point[], number, number, number, number][] = [[middle, edge.a, edge.b, from, to]];
    if (!edge.oneway) directions.push([middle.toReversed(), edge.b, edge.a, to, from]);
    for (const [line, a, b, start, end] of directions) {
      const side = line.map((p, i): Point => {
        const [hx, hz] = heading(line, i, 2);
        // Rechts in Fahrtrichtung bei x = Ost, z = Süd
        return [p[0] - hz * offset, p[1] + hx * offset];
      });
      const length = lengthOf(side);
      const free = around(smooth(cut(side, start, Math.max(length - end, start + 1)), 10), obstacles, true);
      const known = free.filter((_, i) => i % 8 === 0).map(built);
      const kinds = free.map((_, i) => known[Math.floor(i / 8)]!);
      const pieces: { from: number; to: number; village: boolean }[] = [];
      kinds.forEach((village, i) => {
        const last = pieces.at(-1);
        if (last && (last.village === village || i - last.from < BUILT.least || free.length - i < BUILT.least)) last.to = i;
        else pieces.push({ from: last ? last.to : 0, to: i, village });
      });
      let before = -1;
      for (const { from: i, to: k, village } of pieces) {
        const speed = edge.oneway ? SPEED.ring : edge.rank === RANKS.side ? (village ? SPEED.side : SPEED.minor) : village ? SPEED.village : SPEED.outside;
        const lane = add({ points: free.slice(i, k + 1), rank: edge.rank, speed, turn: false, from: a, to: b, edge: index });
        if (before >= 0) lanes[before]!.next.push(lane);
        else outOf[a]!.push(lane);
        before = lane;
      }
      into[b]!.push(before);
    }
  });

  nodes.forEach((_, n) => {
    const turns: number[] = [];
    for (const i of into[n]!) for (const o of outOf[n]!) {
      const [a, b] = [lanes[i]!, lanes[o]!];
      if (a.edge === b.edge) continue;
      const [da, db] = [heading(a.points, a.points.length - 1, 2), heading(b.points, 0, 2)];
      const angle = Math.atan2(da[0] * db[1] - da[1] * db[0], da[0] * db[0] + da[1] * db[1]);
      // In den Kreisverkehr nur rechts herum, sonst keine Spitzkehren
      const start = a.points.at(-1)!, end = b.points[0]!;
      if (Math.abs(angle) > 2.6) continue;
      const curve = around(bend(start, da, end, db), obstacles, false);
      const turn = add({ points: curve, rank: a.rank, speed: Math.min(a.speed, b.speed), turn: true, from: n, to: n, edge: -1, incoming: i, angle });
      a.next.push(turn);
      lanes[turn]!.next.push(o);
      turns.push(turn);
    }
    for (const t of turns) for (const u of turns) {
      const [mine, other] = [lanes[t]!, lanes[u]!];
      if (t === u || mine.incoming === other.incoming) continue;
      if (!mine.points.some((p) => other.points.some((q) => dist(p, q) < CROSSING))) continue;
      mine.crosses.push(u);
      const [a, b] = [lanes[mine.incoming!]!, lanes[other.incoming!]!];
      const ha = heading(a.points, a.points.length - 1, 2), hb = heading(b.points, b.points.length - 1, 2);
      const across = ha[0] * hb[1] - ha[1] * hb[0], along = ha[0] * hb[0] + ha[1] * hb[1];
      // Gegenverkehr: Wer links abbiegt, wartet. Sonst gilt rechts vor links; wer von rechts kommt, fährt nach links durchs Bild.
      const facing = along < -0.7;
      if (b.rank > a.rank || (b.rank === a.rank && (facing ? mine.angle! < -0.35 && other.angle! > mine.angle! + 0.35 : across < 0))) mine.yields.push(u);
    }
  });

  // Nur Spuren behalten, die von irgendwo kommen und irgendwohin führen.
  const ends = new Set([...degree].filter(([n, count]) => count === 1 && edges.some((e) => (e.a === n || e.b === n) && e.rank >= RANKS.through)).map(([n]) => n));
  const blocked = new Set<number>();
  lanes.forEach(({ points }, i) => {
    const worst = points.reduce((most, p) => { const { d } = obstacles.nearest(p); return d < most.d ? { d, p } : most; }, { d: Infinity, p: points[0]! });
    const kink = sharpest(points);
    // Sehr kurze Bögen haben zu wenige Punkte dafür.
    const whole = lengthOf(points) / Math.max(Math.abs(lanes[i]!.angle ?? 0), 0.01);
    if (whole < kink.radius) Object.assign(kink, { radius: whole });
    if (worst.d >= HALF_CAR - 0.1 && kink.radius > TIGHTEST) return;
    blocked.add(i);
    const [what, value, p] = worst.d < HALF_CAR - 0.1 ? ['zu eng', worst.d, worst.p] : ['zu scharf', kink.radius, kink.p];
    report.push(`${what}: Spur ${i}, ${lanes[i]!.turn ? 'Bogen' : 'Straße'}, ${value.toFixed(2)} m bei ${p.map((v) => v.toFixed(1)).join(', ')}`);
  });
  const kept = new Set(lanes.keys());
  for (const i of blocked) kept.delete(i);
  for (let changed = true; changed;) {
    changed = false;
    const fed = new Set([...kept].flatMap((i) => lanes[i]!.next));
    for (const i of kept) {
      const lane = lanes[i]!;
      const leaves = lane.next.some((n) => kept.has(n)) || (!lane.turn && ends.has(lane.to));
      const comes = fed.has(i) || (!lane.turn && ends.has(lane.from));
      if (leaves && comes) continue;
      kept.delete(i);
      changed = true;
    }
  }
  const order = [...kept];
  const renamed = new Map(order.map((old, i) => [old, i]));
  const rename = (list: number[]) => list.flatMap((i) => renamed.get(i) ?? []);
  const result = order.map((i) => ({ ...lanes[i]!, next: rename(lanes[i]!.next), yields: rename(lanes[i]!.yields), crosses: rename(lanes[i]!.crosses) }));
  const narrow = narrowParts(result);
  report.push(`${narrow.length} Engstellen, an denen nur ein Auto Platz hat`);
  report.push(`${edges.length} Straßen, ${result.filter((l) => !l.turn).length} Spuren (${(result.filter((l) => !l.turn).reduce((s, l) => s + lengthOf(l.points), 0) / 1000).toFixed(1)} km), ${result.filter((l) => l.turn).length} Bögen, ${lanes.length - result.length} weggelassen`);
  return { lanes: result, narrow, report };
}

/** Wo eine Spur einem geparkten Auto ausweicht, reicht sie in die Gegenspur. */
function narrowParts(lanes: readonly Lane[]): NarrowRow[] {
  const found: NarrowRow[] = [];
  lanes.forEach((a, i) => {
    if (a.turn) return;
    lanes.forEach((b, k) => {
      if (k <= i || b.turn || a.edge !== b.edge || heading(a.points, a.points.length >> 1)[0] * heading(b.points, b.points.length >> 1)[0] + heading(a.points, a.points.length >> 1)[1] * heading(b.points, b.points.length >> 1)[1] > 0) return;
      const near = new Map<string, number[]>();
      const cell = ([x, z]: Point) => [Math.floor(x / 4), Math.floor(z / 4)] as const;
      b.points.forEach((p, n) => { const key = cell(p).join(); near.set(key, [...(near.get(key) ?? []), n]); });
      let open: { from: number; to: number; other: number[] } | null = null;
      const close = () => {
        if (!open) return;
        const { from, to, other } = open;
        // Punkte liegen im Abstand von einem Meter.
        found.push([i, Math.max(from - ASIDE, 0), to + ASIDE, k, Math.max(Math.min(...other) - ASIDE, 0), Math.max(...other) + ASIDE]);
        open = null;
      };
      a.points.forEach((p, n) => {
        const [u, v] = cell(p);
        const hits: number[] = [];
        for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) for (const m of near.get(`${u + du},${v + dv}`) ?? []) if (dist(p, b.points[m]!) < PASSING) hits.push(m);
        if (!hits.length) return;
        if (open && n - open.to > 4 * ASIDE) close();
        if (open) { open.to = n; open.other.push(...hits); } else open = { from: n, to: n, other: hits };
      });
      close();
    });
  });
  return found;
}

/** Breiter (m) ist kein Graben, flacher (m) braucht er keine Brücke. */
const DITCH = { reach: 16, deep: 0.15 };

/** Findet Gräben unter den Spuren: Was der Boden zwischen zwei Ufern absackt, überspannt eine Brücke. */
export function decksOf(lanes: readonly { points: readonly Point[]; next: readonly number[] }[], heightAt: (x: number, z: number) => number): DeckRow[] {
  const { reach, deep } = DITCH;
  const before = new Map(lanes.flatMap(({ next }, i) => next.map((n) => [n, i] as const)));
  const meters = lanes.map(({ points }) => resample(points));
  return meters.flatMap((points, lane) => {
    // Etwas von den Spuren davor und danach, damit ein Graben am Ende der Spur zwei Ufer hat
    const head: Point[] = [], tail: Point[] = [];
    for (let i = before.get(lane); i !== undefined && head.length < reach; i = before.get(i)) head.unshift(...meters[i]!.slice(0, -1).slice(-(reach - head.length)));
    for (let i = lanes[lane]!.next[0]; i !== undefined && tail.length < reach; i = lanes[i]!.next[0]) tail.push(...meters[i]!.slice(1, reach - tail.length + 1));
    const ground = [...head, ...points, ...tail].map(([x, z]) => heightAt(x, z));
    const filter = (of: number[], pick: (...v: number[]) => number) => of.map((_, i) => pick(...of.slice(Math.max(i - reach / 2, 0), i + reach / 2 + 1)));
    const closed = filter(filter(ground, Math.max), Math.min);
    const found: DeckRow[] = [];
    for (let i = 1; i < ground.length - 1; i++) {
      // Hinter dem Kartenrand gibt es keinen Boden, dort ist auch keine Brücke.
      if (!(closed[i]! - ground[i]! >= deep)) continue;
      let k = i;
      while (k < ground.length - 2 && closed[k + 1]! - ground[k + 1]! >= deep / 3) k++;
      const [from, to] = [i - 1 - head.length, k + 1 - head.length];
      if (to > 0 && from < points.length - 1) found.push([lane, from, to, Math.round(ground[i - 1]! * 100), Math.round(ground[k + 1]! * 100)]);
      i = k + 1;
    }
    return found;
  });
}

/** Lässt Punkte weg, die weniger als `tolerance` Meter ausmachen. */
export function simplify(line: readonly Point[], tolerance: number): Point[] {
  if (line.length < 3) return [...line];
  const [a, b] = [line[0]!, line.at(-1)!];
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const long = Math.hypot(dx, dz) || 1;
  let far = { d: 0, i: 0 };
  line.forEach((p, i) => {
    const d = Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / long;
    if (d > far.d) far = { d, i };
  });
  if (far.d <= tolerance || far.i === 0) return [a, b];
  return [...simplify(line.slice(0, far.i + 1), tolerance), ...simplify(line.slice(far.i), tolerance).slice(1)];
}

export function packNetwork({ lanes, narrow }: Network, decks: DeckRow[]): LaneFile {
  return {
    version: 1,
    decks,
    narrow,
    lanes: lanes.map(({ points, rank, speed, turn, next, yields, crosses }): LaneRow => {
      const flat: number[] = [];
      let [px, pz] = [0, 0];
      for (const [x, z] of simplify(points, 0.03)) {
        const [u, v] = [Math.round(x * 100), Math.round(z * 100)];
        flat.push(u - px, v - pz);
        [px, pz] = [u, v];
      }
      return [flat, speed, rank, turn ? 1 : 0, next, yields, crosses];
    }),
  };
}
