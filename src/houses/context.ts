import type { Building, Road } from '../world/schema.ts';

/** Umgebung eines Gebäudes: Straße, Nachbarn. Rein rechnerisch, ohne three.js. */

type P2 = [number, number];

export interface Site {
  /** Richtung zur Straße oder Zufahrt, waagrecht, Länge 1 */
  front: P2;
  /** Freier Platz vor einem Wandpunkt bis zum nächsten Gebäude, höchstens REACH */
  free(x: number, z: number, out: P2): number;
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
    free(x, z, [ox, oz]) {
      let room = REACH;
      const [px, pz] = [x - ox * 0.4, z - oz * 0.4];
      for (const { footprint } of near) {
        for (let i = 0; i < footprint.length; i++) {
          const [ax, az] = footprint[i]!;
          const [bx, bz] = footprint[(i + 1) % footprint.length]!;
          const [ex, ez] = [bx - ax, bz - az];
          const det = ox * ez - oz * ex;
          if (Math.abs(det) < 1e-9) continue;
          const t = ((ax - px) * ez - (az - pz) * ex) / det;
          const s = ((ax - px) * oz - (az - pz) * ox) / det;
          if (t >= 0 && s >= 0 && s <= 1) room = Math.min(room, Math.max(t - 0.4, 0));
        }
      }
      return room;
    },
  };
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
