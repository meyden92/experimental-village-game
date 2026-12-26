import fieldData from '../../data/fields.json' with { type: 'json' };

/** Bestellte Felder der Gemeinde aus data/fields.json, dazu Reihen und Dämme. Läuft auch im Worker. */

export const CROPS = ['potato', 'maize', 'wheat', 'barley'] as const;
export type Crop = (typeof CROPS)[number];
export type Point = readonly [number, number];

export interface Field {
  index: number;
  crop: Crop;
  /** Richtung der Reihen: x = cos, z = sin */
  dx: number;
  dz: number;
  /** Außenring und Löcher, x und z in Weltmetern */
  rings: readonly (readonly Point[])[];
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Abstand der Reihen in Metern. Beim Getreide sind es die Horste, nicht die Drillreihen. */
export const ROW: Record<Crop, number> = { potato: 0.75, maize: 0.75, wheat: 0.25, barley: 0.25 };
/** Fahrgassen im Getreide: alle so viele Meter zwei Spuren */
export const TRAMLINE = { every: 21, gauge: 1.9, width: 0.42 };
/** Kartoffeldämme: Höhe, halbe Breite der Krone und des Fußes in Metern, Auslauf am Feldrand */
export const RIDGE = { height: 0.17, crown: 0.07, foot: 0.31, taper: 1.1 };

export const FIELDS: readonly Field[] = (fieldData.fields as unknown as { crop: Crop; angle: number; ring: Point[]; holes: Point[][] }[]).map(
  ({ crop, angle, ring, holes }, index) => {
    const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
    return {
      index, crop, dx: Math.cos(angle), dz: Math.sin(angle), rings: [ring, ...holes],
      x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs),
    };
  },
);

const CELL = 50;
let cells: Map<string, Field[]> | null = null;

function cellOf(x: number, z: number): readonly Field[] {
  if (!cells) {
    cells = new Map();
    for (const field of FIELDS) {
      for (let r = Math.floor(field.z0 / CELL); r <= Math.floor(field.z1 / CELL); r++) {
        for (let c = Math.floor(field.x0 / CELL); c <= Math.floor(field.x1 / CELL); c++) {
          const key = `${c}_${r}`;
          const list = cells.get(key);
          if (list) list.push(field);
          else cells.set(key, [field]);
        }
      }
    }
  }
  return cells.get(`${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`) ?? [];
}

export const fieldsIn = (x0: number, z0: number, x1: number, z1: number): Field[] =>
  FIELDS.filter((f) => f.x1 > x0 && f.x0 < x1 && f.z1 > z0 && f.z0 < z1);

export function contains({ rings }: Field, x: number, z: number): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[i]!, [bx, bz] = ring[j]!;
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    }
  }
  return inside;
}

export function fieldAt(x: number, z: number): Field | null {
  return cellOf(x, z).find((f) => x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1 && contains(f, x, z)) ?? null;
}

/** Abstand zum nächsten Feldrand in Metern */
export function edgeDistance({ rings }: Field, x: number, z: number): number {
  let best = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[j]!, [bx, bz] = ring[i]!;
      const [ex, ez] = [bx - ax, bz - az];
      const t = Math.min(Math.max(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0), 1);
      best = Math.min(best, Math.hypot(ax + ex * t - x, az + ez * t - z));
    }
  }
  return best;
}

export const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Quer zur Reihe: Abstand zur Mitte der nächsten Reihe in Metern */
export function offRow({ crop, dx, dz }: Field, x: number, z: number): number {
  const row = ROW[crop];
  const across = (z * dx - x * dz) / row;
  return Math.abs(across - Math.floor(across) - 0.5) * row;
}

/** So hoch laufen die Dämme hier: am Feldrand flach */
export const taperAt = (field: Field, x: number, z: number): number => smoothstep(0, RIDGE.taper, edgeDistance(field, x, z));

/** Höhe des Damms über dem Gelände. Der Shader in materials.ts rechnet mit demselben Querschnitt. */
export function ridgeAt(x: number, z: number): number {
  const field = fieldAt(x, z);
  if (field?.crop !== 'potato') return 0;
  return RIDGE.height * smoothstep(RIDGE.foot, RIDGE.crown, offRow(field, x, z)) * taperAt(field, x, z);
}

/** Zufall von 0 bis 1 aus zwei ganzen Zahlen */
export function chance(a: number, b: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Strecken einer Reihe im Feld: Längslagen, abwechselnd Anfang und Ende. `across` ist der Querabstand in Metern. */
export function spans({ rings, dx, dz }: Field, across: number): number[] {
  const cuts: number[] = [];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[j]!, [bx, bz] = ring[i]!;
      const va = az * dx - ax * dz, vb = bz * dx - bx * dz;
      if (va <= across === vb <= across) continue;
      const t = (across - va) / (vb - va);
      cuts.push((ax + (bx - ax) * t) * dx + (az + (bz - az) * t) * dz);
    }
  }
  return cuts.sort((a, b) => a - b);
}

/** Liegt diese Querlage in einer Fahrgasse? */
export function inTramline(across: number): boolean {
  const at = across - Math.floor(across / TRAMLINE.every) * TRAMLINE.every - TRAMLINE.every / 2;
  return Math.abs(Math.abs(at) - TRAMLINE.gauge / 2) < TRAMLINE.width / 2;
}
