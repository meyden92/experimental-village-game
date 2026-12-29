import type { Building, Road } from '../world/schema.ts';

/** Umgebung eines Gebäudes: Straße, Nachbarn. Rein rechnerisch, ohne three.js. */

export type P2 = [number, number];
type P3 = [number, number, number];

export interface Site {
  /** Richtung zur Straße oder Zufahrt, waagrecht, Länge 1 */
  front: P2;
  /** Freier Platz vor einem Wandpunkt bis zum nächsten Gebäude, höchstens REACH. Was unter der Höhe y bleibt, zählt nicht, auch kein Dach auf Pfosten, das erst über `under` beginnt. */
  free(x: number, z: number, out: P2, y?: number, under?: number): number;
  /** Steht an diesem Punkt in Höhe y ein anderes Gebäude? */
  taken(x: number, z: number, y: number): boolean;
  /** Gebäude ringsum */
  near: readonly Building[];
  /** Gebäude, mit dem sich dieses ein Dach teilt, und wie viel höher es dort liegt */
  twin: { building: Building; lift: number } | null;
}

const REACH = 12;
const PATHS = new Set(['footway', 'path', 'cycleway', 'steps', 'track', 'bridleway']);

export function centerOf({ footprint }: Pick<Building, 'footprint'>): P2 {
  let area = 0;
  let cx = 0;
  let cz = 0;
  footprint.forEach(([ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    const w = ax * bz - bx * az;
    area += w;
    cx += (ax + bx) * w;
    cz += (az + bz) * w;
  });
  return [cx / (3 * area), cz / (3 * area)];
}

export function areaOf({ footprint }: Pick<Building, 'footprint'>): number {
  return Math.abs(
    footprint.reduce((sum, [ax, az], i) => {
      const [bx, bz] = footprint[(i + 1) % footprint.length]!;
      return sum + ax * bz - bx * az;
    }, 0) / 2,
  );
}

/** Nächster Punkt einer Straße; Wege für Fußgänger zählen kaum, die eigene Adresse stark. */
export function frontOf(building: Building, roads: readonly Road[]): P2 {
  const [x, z] = centerOf(building);
  let best = Number.POSITIVE_INFINITY;
  let front: P2 = [0, 1];
  for (const road of roads) {
    const penalty = PATHS.has(road.cls) ? 40 : road.name && road.name === building.street ? -12 : 0;
    for (let i = 0; i + 1 < road.line.length; i++) {
      const [ax, , az] = road.line[i]!;
      const [bx, , bz] = road.line[i + 1]!;
      const l2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.min(Math.max(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2, 0), 1);
      const [dx, dz] = [ax + (bx - ax) * t - x, az + (bz - az) * t - z];
      const d = Math.hypot(dx, dz);
      if (d + penalty < best && d > 0.5) {
        best = d + penalty;
        front = [dx / d, dz / d];
      }
    }
  }
  return front;
}

export function siteOf(building: Building, around: readonly Building[], front: P2): Site {
  const xs = building.footprint.map((p) => p[0]);
  const zs = building.footprint.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs) - REACH, Math.max(...xs) + REACH, Math.min(...zs) - REACH, Math.max(...zs) + REACH];
  const near = around.filter(
    (b) =>
      b.id !== building.id &&
      // Ein Bauwerk unter dem Dachüberstand hält ihn nicht auf.
      b.ridgeY > building.baseY + 1 &&
      b.footprint.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1),
  );
  return {
    front,
    near: around,
    twin: twinOf(building, near),
    taken: (x, z, y) => near.some((b) => b.kind !== 'structure' && b.baseY < y && inside(b.footprint, x, z) && topOf(b, x, z) > y),
    free(x, z, [ox, oz], y = Number.NEGATIVE_INFINITY, under = Number.POSITIVE_INFINITY) {
      let room = REACH;
      const [px, pz] = [x - ox * 0.4, z - oz * 0.4];
      for (const b of near) {
        const { footprint } = b;
        if (b.eaveY > under && isPorch(b)) continue;
        for (let i = 0; i < footprint.length; i++) {
          const [ax, az] = footprint[i]!;
          const [bx, bz] = footprint[(i + 1) % footprint.length]!;
          const [ex, ez] = [bx - ax, bz - az];
          const det = ox * ez - oz * ex;
          if (Math.abs(det) < 1e-9) continue;
          const t = ((ax - px) * ez - (az - pz) * ex) / det;
          const s = ((ax - px) * oz - (az - pz) * ox) / det;
          if (t < 0 || s < 0 || s > 1 || t - 0.4 >= room) continue;
          if (topOf(b, px + ox * (t + 0.1), pz + oz * (t + 0.1)) > y) room = Math.max(t - 0.4, 0);
        }
      }
      return room;
    },
  };
}

/** Überdachung, die offen bleibt. Kleine hohe werden Erker oder Balkone, siehe attached.ts. */
const isPorch = (b: Building): boolean => b.kind === 'structure' && (areaOf(b) > 14.5 || b.eaveY - b.baseY < 4);

/** Dachhöhe eines Gebäudes an einem Punkt, ohne Dachfläche dort der First */
export function topOf(b: Building, x: number, z: number): number {
  let top = Number.NEGATIVE_INFINITY;
  for (const { flat, height } of planesOf(b)) if (inside(flat, x, z)) top = Math.max(top, height(x, z));
  return Number.isFinite(top) ? top : b.ridgeY;
}

/** Feste Zufallszahlen je Gebäude: gleiche id, gleiches Haus. */
export function randomOf(id: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ring = Building['surfaces'][number]['ring'];

export interface Shell {
  walls: Ring[];
  roofs: { ring: Ring; holes: Ring[] }[];
}

const shells = new WeakMap<Building, Shell>();
/** Ab dieser Neigung (Kosinus zur Senkrechten) ist eine Fläche ein Dach. */
const ROOF = 0.12;

/** Zeigt die Wand nach innen? Kommt bei vertauschten Flächen vor. */
function facesIn({ footprint, baseY }: Building, ring: Ring, n: readonly number[]): boolean {
  const low = Math.min(...ring.map((p) => p[1]));
  if (low > baseY + 0.3) return false;
  const foot = ring.filter((p) => p[1] < low + 0.05);
  const l = Math.hypot(n[0]!, n[2]!) || 1;
  const x = foot.reduce((s, p) => s + p[0], 0) / foot.length;
  const z = foot.reduce((s, p) => s + p[2], 0) / foot.length;
  const at = (d: number) => inside(footprint, x + (n[0]! / l) * d, z + (n[2]! / l) * d);
  return at(0.06) && !at(-0.06);
}

/**
 * Wände und Dächer eines Gebäudes. Bei einigen amtlichen Gebäuden sind die Arten der Flächen
 * vertauscht, darum zählt hier die Neigung und nicht der Eintrag.
 */
export function shellOf(b: Building): Shell {
  const known = shells.get(b);
  if (known) return known;
  const shell: Shell = { walls: [], roofs: [] };
  for (const { ring, holes } of b.surfaces) {
    const n = [0, 0, 0];
    ring.forEach(([ax, ay, az], i) => {
      const [bx, by, bz] = ring[(i + 1) % ring.length]!;
      n[0]! += (ay - by) * (az + bz);
      n[1]! += (az - bz) * (ax + bx);
      n[2]! += (ax - bx) * (ay + by);
    });
    const up = n[1]! / (Math.hypot(...n) || 1);
    if (Math.abs(up) <= ROOF) shell.walls.push(facesIn(b, ring, n) ? ring.toReversed() : ring);
    // Steile Splitter unter einem Viertel Quadratmeter wachsen beim Anlegen des Überstands zu haushohen Zacken.
    else if (up !== 0 && Math.abs(n[1]!) / 2 < 0.25 && Math.abs(up) < 0.5) continue;
    else if (ring.some((p) => p[1] > b.baseY + 0.03)) {
      const turn = (r: Ring): Ring => (up > 0 ? r : r.toReversed());
      shell.roofs.push({ ring: turn(ring), holes: (holes ?? []).map(turn) });
    }
  }
  shells.set(b, shell);
  return shell;
}

export function inside(ring: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

export function newell(ring: Ring): P3 {
  const n: P3 = [0, 0, 0];
  ring.forEach(([ax, ay, az], i) => {
    const [bx, by, bz] = ring[(i + 1) % ring.length]!;
    n[0] += (ay - by) * (az + bz);
    n[1] += (az - bz) * (ax + bx);
    n[2] += (ax - bx) * (ay + by);
  });
  return n;
}

export interface Plane {
  ring: Ring;
  flat: P2[];
  /** Neigung als Höhe je Meter und Falllinie nach unten */
  slope: number;
  down: P2;
  height(x: number, z: number): number;
}

const planes = new WeakMap<Building, Plane[]>();

/** Dachflächen als Ebenen, ohne Überstand. */
export function planesOf(b: Building): Plane[] {
  let known = planes.get(b);
  if (!known) {
    known = shellOf(b).roofs.map(({ ring }) => {
      const n = newell(ring);
      const c = [0, 1, 2].map((k) => ring.reduce((s, p) => s + p[k]!, 0) / ring.length) as P3;
      const l = Math.hypot(n[0], n[2]);
      return {
        ring,
        flat: ring.map(([x, , z]): P2 => [x, z]),
        slope: l / n[1],
        down: [n[0] / (l || 1), n[2] / (l || 1)] as P2,
        height: (x: number, z: number) => c[1] - (n[0] * (x - c[0]) + n[2] * (z - c[2])) / n[1],
      };
    });
    planes.set(b, known);
  }
  return known;
}

/** Enden der Traufkanten: Punkt, Falllinie, Neigung */
interface EaveEnd {
  p: P3;
  down: P2;
  slope: number;
}

const ends = new WeakMap<Building, EaveEnd[]>();
/** Höchstens so weit dürfen Traufen auseinanderliegen und Neigungen abweichen; die amtlichen Höhen streuen in dieser Größe. */
const TWIN_LIFT = 0.3;
const TWIN_SLOPE = 0.06;

function eaveEnds(b: Building): EaveEnd[] {
  let known = ends.get(b);
  if (!known) {
    known = [];
    if (b.kind !== 'structure') {
      for (const { ring, slope, down } of planesOf(b)) {
        if (slope < 0.15) continue;
        const low = Math.min(...ring.map((p) => p[1]));
        ring.forEach((p, i) => {
          const q = ring[(i + 1) % ring.length]!;
          if (Math.max(p[1], q[1]) > low + 0.08 || Math.hypot(p[0] - q[0], p[2] - q[2]) < 1) return;
          known!.push({ p, down, slope }, { p: q, down, slope });
        });
      }
    }
    ends.set(b, known);
  }
  return known;
}

/** Höhenunterschied der Traufen, wenn beide Dächer in einer Flucht aneinanderstoßen, sonst null */
function joint(a: Building, b: Building): number | null {
  for (const e of eaveEnds(a)) {
    for (const f of eaveEnds(b)) {
      if (Math.abs(e.p[0] - f.p[0]) > 0.4 || Math.hypot(e.p[0] - f.p[0], e.p[2] - f.p[2]) > 0.4) continue;
      const lift = f.p[1] - e.p[1];
      if (Math.abs(lift) <= TWIN_LIFT && Math.abs(e.slope - f.slope) <= TWIN_SLOPE && e.down[0] * f.down[0] + e.down[1] * f.down[1] > 0.995) return lift;
    }
  }
  return null;
}

/** Doppel- und Reihenhäuser richten Deckung, Überstand und Traufhöhe nach dem größten Haus der Reihe. */
function twinOf(building: Building, near: readonly Building[]): Site['twin'] {
  const lifts = new Map<Building, number>([[building, 0]]);
  for (const [from, lift] of lifts) {
    for (const b of near) {
      if (lifts.has(b)) continue;
      const step = joint(from, b);
      if (step !== null) lifts.set(b, lift + step);
    }
  }
  const [lead] = [...lifts.keys()].sort((a, b) => areaOf(b) - areaOf(a) || (a.id < b.id ? -1 : 1));
  return lead && lead !== building ? { building: lead, lift: lifts.get(lead)! } : null;
}
