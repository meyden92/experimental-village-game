import { STRIDE } from './stock.ts';

/** Kantenlänge (m) der Felder, die als Ganzes geprüft werden */
const FIELD = 32;

/** Benachbarte Pflanzen, die in der Liste hintereinander stehen, mit der Kugel um alle zusammen */
export interface PlantGroup {
  from: number;
  to: number;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface GroupedStock {
  /** Wie zuvor STRIDE Zahlen je Pflanze, nach Feldern geordnet */
  stock: Float32Array;
  /** Je Pflanze die Kugel darum: x, y, z, Radius */
  spheres: Float32Array;
  groups: PlantGroup[];
}

/** Umkreis je Form bei Maßstab 1: Höhe, Weite, halbe Länge */
export interface Extent {
  height: number;
  radius: number;
  half: number;
}

/**
 * Ordnet einen Bestand nach Feldern. Blickfeld und Schattenkarten verwerfen damit ganze Felder,
 * statt in jedem Bild jede Pflanze des Dorfs zu prüfen.
 */
export function groupStock(source: Float32Array, extents: readonly Extent[]): GroupedStock {
  const fields = new Map<string, number[]>();
  for (let i = 0; i < source.length; i += STRIDE) {
    const key = `${Math.floor(source[i]! / FIELD)},${Math.floor(source[i + 2]! / FIELD)}`;
    const field = fields.get(key);
    if (field) field.push(i);
    else fields.set(key, [i]);
  }
  const stock = new Float32Array(source.length);
  const spheres = new Float32Array((source.length / STRIDE) * 4);
  const groups: PlantGroup[] = [];
  let next = 0;
  for (const members of fields.values()) {
    const from = next;
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const i of members) {
      stock.set(source.subarray(i, i + STRIDE), next);
      const { height, radius, half } = extents[source[i + 8]!]!;
      const tall = (height * source[i + 5]!) / 2;
      const reach = Math.hypot(tall, radius * Math.max(source[i + 4]!, source[i + 6]!), half * source[i + 6]!) + 0.4;
      const center = [source[i]!, source[i + 1]! + tall, source[i + 2]!] as const;
      spheres.set([...center, reach], (next / STRIDE) * 4);
      center.forEach((at, axis) => {
        low[axis] = Math.min(low[axis]!, at - reach);
        high[axis] = Math.max(high[axis]!, at + reach);
      });
      next += STRIDE;
    }
    const [x, y, z] = low.map((value, axis) => (value + high[axis]!) / 2) as [number, number, number];
    groups.push({ from, to: next, x, y, z, radius: Math.hypot(high[0]! - x, high[1]! - y, high[2]! - z) });
  }
  return { stock, spheres, groups };
}
