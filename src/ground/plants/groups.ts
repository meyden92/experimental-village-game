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

const BINS = 64;

/**
 * Bringt Pflanzen in Fächer nach Entfernung und gibt sie von vorn nach hinten wieder heraus.
 * Die Grafikkarte verwirft dann verdecktes Laub vor dem Rechnen. In einem Fach ist die Reihenfolge frei.
 */
export class NearFirst<T> {
  private readonly heads = new Int32Array(BINS).fill(-1);
  private readonly items: T[] = [];
  private next = new Int32Array(1024);
  private at = new Int32Array(1024);
  private count = 0;

  /** `i`: Stelle der Pflanze in `item`, `distance` in m */
  add(item: T, i: number, distance: number): void {
    if (this.count === this.next.length) {
      const grown = [this.next, this.at].map((old) => {
        const wider = new Int32Array(old.length * 2);
        wider.set(old);
        return wider;
      });
      [this.next, this.at] = grown as [typeof this.next, typeof this.at];
    }
    // Nah schmale Fächer, fern breite: 1 m bei 4 m, 8 m bei 256 m.
    const bin = Math.min(BINS - 1, Math.floor(Math.sqrt(distance) * 4));
    this.items[this.count] = item;
    this.at[this.count] = i;
    this.next[this.count] = this.heads[bin]!;
    this.heads[bin] = this.count++;
  }

  /** Gibt alle heraus und leert die Fächer. */
  drain(visit: (item: T, i: number) => void): void {
    for (let bin = 0; bin < BINS; bin++) {
      for (let k = this.heads[bin]!; k >= 0; k = this.next[k]!) visit(this.items[k]!, this.at[k]!);
      this.heads[bin] = -1;
    }
    this.items.length = 0;
    this.count = 0;
  }
}
