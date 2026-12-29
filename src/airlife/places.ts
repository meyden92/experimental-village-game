import type { Crown } from '../world/spots.ts';
import { inLake, type Waters } from '../water/waters.ts';

/** Wo Mücken schwärmen: über Gräben, an Ufern und unter manchen Bäumen. Jede Stelle liegt fest. */
export interface Place {
  x: number;
  y: number;
  z: number;
  /** Halbmesser und Höhe des Schwarms in m */
  wide: number;
  high: number;
  water: boolean;
}

/** Abstand der Schwärme am Wasser in m */
const APART = 13;
const TREES = 0.3;

export const chance = (x: number, z: number, salt: number): number => {
  const v = Math.sin(x * 12.9898 + z * 78.233 + salt * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

export function waterPlaces({ lakes, ditches }: Waters): Place[] {
  const places: Place[] = [];
  const add = (x: number, level: number, z: number, side: number) => {
    const wild = chance(x, z, 1);
    places.push({ x, y: level + side + wild * 0.5, z, wide: 0.35 + wild * 0.4, high: 0.7 + chance(x, z, 2) * 0.7, water: true });
  };
  // Eine Linie in ungleichen Schritten entlang
  const walk = (points: readonly (readonly [number, number, number])[], visit: (x: number, y: number, z: number, dx: number, dz: number) => void) => {
    let next = APART * (0.3 + 0.7 * chance(points[0]![0], points[0]![2], 3));
    for (let i = 1; i < points.length; i++) {
      const [[ax, ay, az], [bx, by, bz]] = [points[i - 1]!, points[i]!];
      const long = Math.hypot(bx - ax, bz - az);
      while (next < long) {
        const t = next / long;
        const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
        visit(x, ay + (by - ay) * t, z, (bx - ax) / long, (bz - az) / long);
        next += APART * (0.6 + 0.9 * chance(x, z, 4));
      }
      next -= long;
    }
  };
  for (const { line } of ditches) {
    const points = Array.from({ length: line.length / 3 }, (_, i) => [line[i * 3]!, line[i * 3 + 2]!, line[i * 3 + 1]!] as const);
    if (points.length > 1) walk(points, (x, y, z) => add(x, y, z, 1.25));
  }
  for (const lake of lakes) {
    for (const ring of lake.rings) {
      const points = Array.from({ length: ring.length / 2 + 1 }, (_, i) => [ring[(i * 2) % ring.length]!, lake.level, ring[(i * 2 + 1) % ring.length]!] as const);
      // Ein Stück über dem Wasser, wo sie vom Ufer aus gegen den Himmel stehen
      walk(points, (x, y, z, dx, dz) => {
        for (const side of [1, -1]) {
          const [u, v] = [x - dz * side * 1.1, z + dx * side * 1.1];
          if (inLake(lake, u, v)) return add(u, y, v, 1.1);
        }
      });
    }
  }
  return places;
}

/** Schwarm neben einer Baumkrone, bei etwa jedem dritten Baum */
export function treePlace({ x, z, h, r }: Crown, groundAt: (x: number, z: number) => number): Place | null {
  if (h < 3.5 || chance(x, z, 5) > TREES) return null;
  const angle = chance(x, z, 6) * Math.PI * 2;
  const [u, v] = [x + Math.cos(angle) * (r + 0.7), z + Math.sin(angle) * (r + 0.7)];
  return { x: u, y: groundAt(u, v) + 1.7 + chance(x, z, 7) * 0.8, z: v, wide: 0.3 + chance(x, z, 8) * 0.3, high: 0.8, water: false };
}
