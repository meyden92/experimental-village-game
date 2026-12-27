import type { Tree } from '../world/schema.ts';
import { chance, contains, edgeDistance, fieldAt, FIELDS, inTramline, RIDGE, ridgeAt, ROW, smoothstep, spans, taperAt, type Crop, type Field } from './data.ts';

/** Verteilt Pflanzen, Dämme und Feldrain. Gerechnet wird je quadratischem Stück der Welt, unabhängig von Kacheln. */

/** Zahlen je Exemplar: x, y, z, Größe, dann cos, sin, Zufall, Streckung in der Höhe */
export const STRIDE = 8;
export type HeightAt = (x: number, z: number) => number;

export interface PlantSet {
  id: string;
  crop: Crop;
  /** Abstand der Reihen und in der Reihe in Metern */
  row: number;
  along: number;
  /** Streuung um den Platz, Anteil des Abstands */
  loose: number;
  /** Kantenlänge der Stücke in Metern */
  patch: number;
  from: number;
  /** Modell und bis zu welcher Entfernung es gilt */
  levels: readonly (readonly [part: string, until: number])[];
  scale: readonly [number, number];
}

/** So weit stehen einzelne Pflanzen; dahinter wächst die Fläche aus canopy.ts hoch. */
export const NEAR_END: Record<Crop, number> = { potato: 44, maize: 44, wheat: 30, barley: 30 };
/** Büschel, die aus der fernen Fläche ragen und ihre Oberkante aufrauen */
const FRINGE = { patch: 32, row: 2.25, along: 1.7, until: 170 };

const rowCrop = (crop: 'potato' | 'maize', along: number, near: number, middle: number): PlantSet => ({
  id: crop, crop, row: ROW[crop], along, loose: 0.16, patch: 8, from: 0, scale: [0.8, 1.06],
  levels: [[`${crop}-0`, near], [`${crop}-1`, middle], [`${crop}-2`, NEAR_END[crop]]],
});
const cereal = (crop: 'wheat' | 'barley'): PlantSet[] => [
  { id: `${crop}-nah`, crop, row: 0.25, along: 0.25, loose: 0.35, patch: 8, from: 0, scale: [0.9, 1.08], levels: [[`${crop}-0`, 2.8], [`${crop}-0b`, 6.5]] },
  { id: `${crop}-mitte`, crop, row: 0.42, along: 0.42, loose: 0.6, patch: 8, from: 6.5, scale: [0.9, 1.1], levels: [[`${crop}-1`, NEAR_END[crop]]] },
];
const fringe = (crop: Crop, part: string, size: number): PlantSet => ({
  id: `${crop}-fern`, crop, row: FRINGE.row, along: FRINGE.along, loose: 0.9, patch: FRINGE.patch, from: NEAR_END[crop] - 6,
  scale: [size * 0.85, size * 1.15], levels: [[part, FRINGE.until]],
});

export const PLANT_SETS: readonly PlantSet[] = [
  rowCrop('potato', 0.33, 6.5, 17),
  rowCrop('maize', 0.19, 6, 15),
  ...cereal('wheat'),
  ...cereal('barley'),
  fringe('potato', 'potato-2', 1.25),
  fringe('maize', 'maize-2', 1.15),
  fringe('wheat', 'wheat-1', 1.16),
  fringe('barley', 'barley-1', 1.18),
];

/** Dorthin nickt die Gerste, vom Westwind weg */
const BARLEY_NOD = 0.35;

/** Sanftes Rauschen von 0 bis 1 */
export function drift(x: number, z: number, size: number): number {
  const u = x / size, v = z / size;
  const c = Math.floor(u), r = Math.floor(v);
  const s = smoothstep(0, 1, u - c), t = smoothstep(0, 1, v - r);
  const top = chance(c, r) + s * (chance(c + 1, r) - chance(c, r));
  const low = chance(c, r + 1) + s * (chance(c + 1, r + 1) - chance(c, r + 1));
  return top + t * (low - top);
}

/**
 * Wie verwildert ein Feldrand ist, 0 bis 1. Zwischen zwei Feldern bleibt der Rain stehen. An einer Wiese wird bis an
 * den Acker gemäht, dort wuchern nur einzelne Strecken; so zeigt es das Luftbild. `nx`, `nz` zeigt aus dem Feld.
 */
export const wildness = (x: number, z: number, nx: number, nz: number): number =>
  fieldAt(x + nx * 7, z + nz * 7) ? 1 : 0.34 + 0.6 * smoothstep(0.42, 0.75, 0.65 * drift(x + 210, z - 90, 34) + 0.35 * drift(x, z, 6));

/** Reihen eines Felds, die ein Stück der Welt berühren, mit ihrem Bereich darin */
function* rowsIn(field: Field, x0: number, z0: number, size: number, row: number): Generator<{ line: number; across: number; from: number; to: number }> {
  const { dx, dz } = field;
  const corners = [[x0, z0], [x0 + size, z0], [x0, z0 + size], [x0 + size, z0 + size]] as const;
  const v = corners.map(([x, z]) => z * dx - x * dz), u = corners.map(([x, z]) => x * dx + z * dz);
  for (let line = Math.floor(Math.min(...v) / row - 0.5); line <= Math.ceil(Math.max(...v) / row); line++) {
    yield { line, across: (line + 0.5) * row, from: Math.min(...u), to: Math.max(...u) };
  }
}

const cache = new Map<string, number[]>();
/** Die Schnitte einer Reihe mit dem Feldrand braucht jedes Stück entlang der Reihe. */
function spansOf(field: Field, line: number, row: number, across: number): number[] {
  const key = `${field.index}_${row}_${line}`;
  let found = cache.get(key);
  if (!found) {
    if (cache.size > 20000) cache.clear();
    cache.set(key, (found = spans(field, across)));
  }
  return found;
}

/** Exemplare einer Sorte im Stück mit der Nordwestecke x0, z0 */
export function scatterPlants(set: PlantSet, fields: readonly Field[], x0: number, z0: number, heightAt: HeightAt): Float32Array<ArrayBuffer> {
  const out: number[] = [];
  const { row, along, loose, patch, scale } = set;
  const isCereal = set.crop === 'wheat' || set.crop === 'barley';
  const inset = isCereal ? 0.05 : 0.25;
  for (const field of fields) {
    if (field.crop !== set.crop) continue;
    const growth = 0.9 + 0.2 * chance(field.index, 5);
    for (const { line, across, from, to } of rowsIn(field, x0, z0, patch, row)) {
      const cuts = spansOf(field, line, row, across);
      for (let k = Math.floor(from / along); k * along <= to; k++) {
        const seed = chance(k + field.index * 7, line);
        if (seed > 0.97 && !isCereal) continue;
        const other = chance(line - 31, k + 17), third = chance(k * 3 + 1, line * 5 + 2);
        const u = (k + 0.5 + (other - 0.5) * loose) * along;
        const v = across + (third - 0.5) * loose * row * (isCereal || patch > 8 ? 1 : 0.35);
        const x = u * field.dx - v * field.dz, z = u * field.dz + v * field.dx;
        if (x < x0 || z < z0 || x >= x0 + patch || z >= z0 + patch) continue;
        if (isCereal && inTramline(v)) continue;
        if (!cuts.some((cut, i) => i % 2 === 0 && u > cut + inset && u < cuts[i + 1]! - inset)) continue;
        // Quer verstreute Plätze können neben die Reihe und damit aus dem Feld fallen.
        if ((isCereal || patch > 8) && !contains(field, x, z)) continue;
        const lush = growth * (0.84 + 0.26 * drift(x, z, 13));
        const lift = set.crop === 'potato' ? RIDGE.height * taperAt(field, x, z) - 0.015 : 0;
        // Getreide steht am Rand niedriger
        const angle = isCereal && patch > 8 ? Math.atan2(field.dz, field.dx) : set.crop === 'barley' ? BARLEY_NOD + (seed - 0.5) * 1.1 : seed * 2 * Math.PI;
        out.push(x, heightAt(x, z) + lift, z, (scale[0] + (scale[1] - scale[0]) * other) * (isCereal ? 1 : lush), Math.cos(angle), Math.sin(angle), seed, isCereal ? 0.86 + 0.2 * lush : 0.88 + 0.24 * third);
      }
    }
  }
  return new Float32Array(out);
}

/** Erdkrümel: Kantenlänge der Stücke, Entfernung zur Kamera, Stück je Quadratmeter, kleinster und größter Radius in Metern */
export const CLODS = { patch: 4, until: 7, density: 420, size: [0.005, 0.03] } as const;
/** Kleine Krümel verschwinden früher als große. */
export const clodEnd = (radius: number): number => CLODS.until * (0.35 + (0.65 * radius) / CLODS.size[1]);
/** Einzelne Krümel auf den offenen Äckern, wo man den Boden zwischen den Reihen sieht. Felder wie bei `STRIDE`. */
export function scatterClods(fields: readonly Field[], x0: number, z0: number, heightAt: HeightAt): Float32Array<ArrayBuffer> {
  const out: number[] = [];
  const { patch, density, size } = CLODS;
  const bare = fields.filter(({ crop }) => crop === 'potato' || crop === 'maize');
  if (!bare.length) return new Float32Array(0);
  const count = patch * patch * density;
  for (let k = 0; k < count; k++) {
    const x = x0 + patch * chance(k + x0 * 31, z0 * 17 + 3), z = z0 + patch * chance(k * 3 + z0 * 13, x0 * 7 + 5);
    const field = bare.find((f) => contains(f, x, z));
    if (!field) continue;
    const seed = chance(k + 11, x0 + z0 * 5), other = chance(k * 7 + 1, x0 * 3 - z0);
    // Viele kleine, wenige große; in Nestern dichter
    if (other > 0.35 + 0.65 * drift(x, z, 0.7)) continue;
    const radius = size[0] + (size[1] - size[0]) * seed ** 4;
    const lift = field.crop === 'potato' ? ridgeAt(x, z) + 0.022 : 0;
    out.push(x, heightAt(x, z) + lift + radius * 0.3, z, radius, Math.cos(other * 40), Math.sin(other * 40), chance(k, 9), 0.6 + 0.35 * other);
  }
  return new Float32Array(out);
}

/** Länge eines Dammstücks in Metern */
export const RIDGE_PIECE = 2;
/** Je Dammstück: x, z der Mitte, Höhe an Anfang und Ende, dann Richtung und Auslauf an Anfang und Ende */
export function scatterRidges(fields: readonly Field[], x0: number, z0: number, size: number, heightAt: HeightAt): Float32Array<ArrayBuffer> {
  const out: number[] = [];
  for (const field of fields) {
    if (field.crop !== 'potato') continue;
    const { dx, dz } = field;
    for (const { line, across, from, to } of rowsIn(field, x0, z0, size, ROW.potato)) {
      const cuts = spansOf(field, line, ROW.potato, across);
      const at = (u: number): [number, number] => [u * dx - across * dz, u * dz + across * dx];
      for (let k = Math.floor(from / RIDGE_PIECE) - 1; k * RIDGE_PIECE <= to; k++) {
        const start = k * RIDGE_PIECE, end = start + RIDGE_PIECE;
        const [x, z] = at((start + end) / 2);
        if (x < x0 || z < z0 || x >= x0 + size || z >= z0 + size) continue;
        if (!cuts.some((cut, i) => i % 2 === 0 && end > cut && start < cuts[i + 1]!)) continue;
        const [ax, az] = at(start), [bx, bz] = at(end);
        const taper = (px: number, pz: number) => (contains(field, px, pz) ? taperAt(field, px, pz) : 0);
        out.push(x, z, heightAt(ax, az), heightAt(bx, bz), dx, dz, taper(ax, az), taper(bx, bz));
      }
    }
  }
  return new Float32Array(out);
}

export const WILD = ['tuft', 'cocksfoot', 'parsley', 'nettle', 'dock', 'daisy', 'poppy', 'cornflower'] as const;
export type Wild = (typeof WILD)[number];
export const WILD_PATCH = 32;
export const WILD_END = 340;
/** Ab hier stehen am Rain nur noch die Pflanzen, deren Zufallszahl unter dem Anteil liegt, dafür größer. */
export const wildShare = (distance: number): number => 1 - 0.6 * smoothstep(35, 170, distance);

/** Was am Rain wächst, wechselt alle paar Meter. */
function wildAt(x: number, z: number, seed: number, cerealEdge: boolean): Wild {
  const flowers = drift(x + 900, z - 300, 9), tall = drift(x - 500, z + 700, 15);
  // Brennnesseln stehen in dichten Trupps, einzeln sähen sie aus wie aufgestellt.
  if (tall > 0.66) return seed < 0.2 ? 'cocksfoot' : seed < 0.93 ? 'nettle' : 'dock';
  if (seed < 0.5) return seed < 0.26 ? 'tuft' : 'cocksfoot';
  if (flowers > 0.6) return cerealEdge ? (seed < 0.8 ? 'poppy' : 'cornflower') : seed < 0.72 ? 'daisy' : 'parsley';
  return seed < 0.7 ? 'parsley' : seed < 0.76 ? 'dock' : 'tuft';
}

export type WildLists = Record<Wild, Float32Array<ArrayBuffer>>;

/** Hohe Gräser und Stauden entlang der Feldränder und am Fuß einzelner Bäume. `open` sagt, wo Wiese oder Acker ist. */
export function scatterWild(x0: number, z0: number, trees: readonly Tree[], open: (x: number, z: number) => boolean, heightAt: HeightAt, fields: readonly Field[] = FIELDS): WildLists {
  const lists = Object.fromEntries(WILD.map((name) => [name, [] as number[]])) as Record<Wild, number[]>;
  const size = WILD_PATCH;
  const inside = (x: number, z: number) => x >= x0 && z >= z0 && x < x0 + size && z < z0 + size;
  // Nach `grain` dünnt der Rain in der Ferne aus, die großen Pflanzen mit kleiner Zahl bleiben.
  const put = (name: Wild, x: number, z: number, seed: number, grain: number, scale: number, shaded = false) => {
    const angle = seed * 14 * Math.PI, stretch = 0.85 + 0.3 * seed;
    lists[name].push(x, heightAt(x, z) - 0.02, z, scale, Math.cos(angle), Math.sin(angle), grain, shaded ? -stretch : stretch);
  };
  const REACH = 2.5;
  for (const field of fields) {
    if (field.x1 < x0 - REACH || field.x0 > x0 + size + REACH || field.z1 < z0 - REACH || field.z0 > z0 + size + REACH) continue;
    const cerealEdge = field.crop === 'wheat' || field.crop === 'barley';
    field.rings.forEach((ring, ringIndex) => ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      if (Math.max(ax, bx) < x0 - REACH || Math.min(ax, bx) > x0 + size + REACH || Math.max(az, bz) < z0 - REACH || Math.min(az, bz) > z0 + size + REACH) return;
      const long = Math.hypot(bx - ax, bz - az) || 1;
      const [ex, ez] = [(bx - ax) / long, (bz - az) / long];
      const key = field.index * 4099 + ringIndex * 131 + i;
      for (let k = 0; k * 0.3 < long; k++) {
        const seed = chance(key, k), grain = chance(k + 77, key), side = chance(key + 13, k * 3);
        const u = (k + seed) * 0.3, off = -0.25 + 2.2 * side;
        // Beide Seiten der Kante versuchen: Die im Feld wird verworfen.
        for (const sign of [1, -1]) {
          const x = ax + ex * u - ez * off * sign, z = az + ez * u + ex * off * sign;
          if (!inside(x, z) || !open(x, z)) continue;
          if (off > 0 && contains(field, x, z)) continue;
          if (off <= 0 && sign < 0) continue;
          if (drift(x, z, 5) + 0.35 * seed < 0.36) continue;
          const name = wildAt(x, z, seed, cerealEdge), size = chance(k + 5, key + 91);
          // Blumen stehen in jeder Größe durcheinander, nicht als gleich hohe Sträuße.
          const own = name === 'daisy' ? 0.5 + 0.4 * size : name === 'parsley' ? 0.6 + 0.55 * size : 1;
          // An gemähten Rändern verschwinden die Stauden in der Ferne früher, sonst zögen sie dort eine Kette.
          const calm = 1 - wildness(ax + ex * u, az + ez * u, -ez * sign, ex * sign);
          put(name, x, z, seed, grain + (1 - grain) * 0.8 * calm, own * (1.02 - 0.47 * grain + 0.35 * drift(x, z, 21)));
        }
      }
    }));
  }
  for (const tree of trees) {
    if (!open(tree.x, tree.z) || fieldAt(tree.x, tree.z)) continue;
    // Zwischen den Feldern wuchert es unter den Bäumen, auf Wiesen im Ort bleibt nur etwas hohes Gras stehen.
    const rank = [...fields].some((f) => tree.x > f.x0 - 6 && tree.x < f.x1 + 6 && tree.z > f.z0 - 6 && tree.z < f.z1 + 6 && edgeDistance(f, tree.x, tree.z) < 6);
    const reach = Math.min(0.5 + tree.r * (rank ? 1 : 0.75), rank ? 5 : 3.2);
    const count = Math.round(9 + reach * (rank ? 16 : 9));
    for (let k = 0; k < count; k++) {
      const seed = chance(Math.round(tree.x * 10) + k, Math.round(tree.z * 10)), grain = chance(k, Math.round(tree.x * 10 + tree.z * 7));
      const distance = 0.18 + reach * Math.sqrt((k + 0.5) / count), angle = k * 2.39996 + grain;
      const x = tree.x + Math.cos(angle) * distance, z = tree.z + Math.sin(angle) * distance;
      if (!inside(x, z) || !open(x, z) || fieldAt(x, z)) continue;
      const out = distance / (reach + 0.2);
      if (rank) put(seed < 0.45 ? 'nettle' : seed < 0.62 ? 'dock' : seed < 0.8 ? 'parsley' : 'cocksfoot', x, z, seed, grain, (1.6 - 0.6 * grain) * (1.15 - 0.55 * out), out < 0.8);
      else put(wildAt(x, z, seed, false), x, z, seed, grain, (1.15 - 0.5 * grain) * (1.1 - 0.4 * out), out < 0.6);
    }
  }
  return Object.fromEntries(WILD.map((name) => [name, new Float32Array(lists[name])])) as WildLists;
}
