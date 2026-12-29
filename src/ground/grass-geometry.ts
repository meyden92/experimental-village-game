/**
 * Halme und kleine Pflanzen einer quadratischen Wuchszelle als Rohdaten.
 * Die groben Stufen sind Teilmengen der feinen, deshalb springt beim Wechsel nichts.
 */

import { quality } from '../core/quality.ts';

/** Kantenlänge der Zelle, die sich im Rasen wiederholt */
export const PATCH = 2;

export interface GrassLevel {
  /** Zellen beginnen diese Stufe, wenn ihr nächster Punkt weiter weg ist */
  from: number;
  /** Kantenlänge eines gezeichneten Stücks, Vielfaches von PATCH */
  size: number;
  /** Halme je Quadratmeter */
  density: number;
  /** Dasselbe für alles außer Rasen: Hohes deckt den Boden schon mit weniger Halmen. Fehlt es, gilt `density`. */
  sparse?: number;
  segments: number;
}
const { reach, density: more } = quality.grass;
export const GRASS_LEVELS: readonly GrassLevel[] = [
  { from: 0, size: 2, density: 3200, segments: 3 },
  { from: 4.5 * reach, size: 2, density: Math.min(Math.round(1300 * more), 3000), sparse: Math.min(Math.round(700 * more), 3000), segments: 2 },
  { from: 17 * reach, size: 8, density: Math.round(110 * more), segments: 1 },
  { from: 42 * reach, size: 16, density: Math.round(24 * more), segments: 1 },
];
export const GRASS_END = 95 * reach;

/** Halme je Quadratmeter am Anfang und am Ende einer Stufe */
export function densities(level: number, lawn: boolean): [number, number] {
  const of = ({ density, sparse = density }: GrassLevel) => (lawn ? density : sparse);
  const own = of(GRASS_LEVELS[level]!);
  const next = GRASS_LEVELS[level + 1];
  return [own, next ? of(next) : own * 0.4];
}

/** Höchster Rang, der in dieser Entfernung noch zu sehen ist, aus den höchsten Rängen im Rasen und insgesamt. */
export const reachAt = (level: number, distance: number, inLawn: number, reach: number): number =>
  Math.max(inLawn, Math.min(reach, densityAt(level, distance, false) / GRASS_LEVELS[0]!.density));

/** Halme je Quadratmeter, die in dieser Entfernung noch zu sehen sind. Der Shader rechnet genauso. */
export function densityAt(level: number, distance: number, lawn = true): number {
  const own = GRASS_LEVELS[level]!;
  const next = GRASS_LEVELS[level + 1];
  const [first, last] = densities(level, lawn);
  const t = Math.min(1, Math.max(0, (distance - own.from) / ((next?.from ?? GRASS_END) - own.from)));
  return first + (last - first) * t * t * (3 - 2 * t);
}

const CUTS = 8;
/**
 * Ab diesen Entfernungen genügt ein kürzerer Anfang der Halmliste, der Rest ist dort ohnehin ausgeblendet.
 * Zwischen zwei Grenzen fällt gleich viel weg. Mehr Grenzen sparen Eckpunkte und kosten je einen Zeichenaufruf.
 */
export const GRASS_CUTS: readonly (readonly number[])[] = GRASS_LEVELS.map(({ from, density }, level) => {
  const end = GRASS_LEVELS[level + 1]?.from ?? GRASS_END;
  const last = densityAt(level, end);
  return Array.from({ length: CUTS }, (_, i) => {
    const wanted = density + ((last - density) * i) / CUTS;
    let near = from, far = end;
    for (let step = 0; step < 20; step++) {
      const middle = (near + far) / 2;
      if (densityAt(level, middle) > wanted) near = middle;
      else far = middle;
    }
    return i === 0 ? from : far;
  });
});

/** Wie viele Einträge der Dreiecksliste ein Stück ab dieser Entfernung braucht. Die Halme liegen nach Rang geordnet. */
export function indexCountAt(level: number, distance: number): number {
  const { size, segments, density } = GRASS_LEVELS[level]!;
  const blades = Math.min(density * PATCH * PATCH, Math.ceil(densityAt(level, distance) * PATCH * PATCH) + 1);
  return blades * (size / PATCH) ** 2 * (segments * 2 - 1) * 3;
}

export interface BladeData {
  /** Höhe am Halm 0…1, Seite −1…1 */
  position: Float32Array<ArrayBuffer>;
  /** Lage in der Wuchszelle x, z, Rang 0…1, Zufall */
  blade: Float32Array<ArrayBuffer>;
  /** Welche Wuchszelle im Stück */
  patch: Float32Array<ArrayBuffer>;
  index: Uint32Array<ArrayBuffer>;
}

function generator(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Halme der feinsten Stufe, der Rang nach geordnet und in jeder Teilmenge gleichmäßig verteilt. */
function bladePlaces(): Float32Array {
  const count = GRASS_LEVELS[0]!.density * PATCH * PATCH;
  const random = generator(7);
  const places = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    // R2-Folge: jeder Anfang der Liste füllt die Fläche ohne Lücken. Etwas Zufall bricht das Muster.
    const x = (0.5 + i * 0.7548776662466927 + random() * 0.035) % 1;
    const z = (0.5 + i * 0.5698402909980532 + random() * 0.035) % 1;
    places.set([x * PATCH, z * PATCH, i / count, random()], i * 4);
  }
  return places;
}

export function buildBlades({ size, density, segments }: GrassLevel): BladeData {
  const places = bladePlaces();
  const repeat = size / PATCH;
  const count = density * PATCH * PATCH;
  const points = segments * 2 + 1;
  const total = count * repeat * repeat;
  const position = new Float32Array(total * points * 3);
  const blade = new Float32Array(total * points * 4);
  const patch = new Float32Array(total * points * 2);
  const index = new Uint32Array(total * (segments * 2 - 1) * 3);
  let v = 0;
  let n = 0;
  for (let b = 0; b < count; b++) {
    const own = places.subarray(b * 4, b * 4 + 4);
    for (let r = 0; r < repeat; r++) {
      for (let c = 0; c < repeat; c++) {
        const first = v;
        for (let p = 0; p < points; p++) {
          const row = p >> 1;
          position.set([row / segments, p === points - 1 ? 0 : (p & 1) * 2 - 1, 0], v * 3);
          blade.set(own, v * 4);
          patch.set([c, r], v * 2);
          v++;
        }
        for (let s = 0; s < segments - 1; s++) {
          const a = first + s * 2;
          index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], n);
          n += 6;
        }
        const last = first + (segments - 1) * 2;
        index.set([last, last + 1, last + 2], n);
        n += 3;
      }
    }
  }
  return { position, blade, patch, index };
}

/** Kürzeste Halmliste, die hier alles Sichtbare enthält. `reach`: höchster Rang, der am Ort noch wächst. */
export function cutFor(level: number, distance: number, reach: number): number {
  const cuts = GRASS_CUTS[level]!;
  const needed = Math.min(densityAt(level, distance), reach * GRASS_LEVELS[0]!.density);
  let cut = cuts.length - 1;
  while (cut > 0 && densityAt(level, cuts[cut]!) < needed) cut--;
  return cut;
}

/** Kleine Pflanzen zwischen den Halmen. Wert = Kennzahl im Shader. */
export const HERB = { clover: 0, cloverFlower: 1, daisy: 2, dandelion: 3, buttercup: 4, broadleaf: 5 } as const;
/** Plätze je Wuchszelle; ob dort etwas wächst, entscheidet der Ort. */
const HERBS: readonly [keyof typeof HERB, number][] = [
  ['clover', 280], ['cloverFlower', 34], ['daisy', 84], ['dandelion', 7], ['buttercup', 9], ['broadleaf', 16],
];

export interface HerbData {
  /** Form um den Fußpunkt; y zählt über der Pflanzenhöhe */
  position: Float32Array<ArrayBuffer>;
  normal: Float32Array<ArrayBuffer>;
  color: Float32Array<ArrayBuffer>;
  /** Lage x, z, Art, Zufall */
  blade: Float32Array<ArrayBuffer>;
  /** 1 = sitzt an der Spitze des Stiels, 0 = am Boden */
  lift: Float32Array<ArrayBuffer>;
  index: Uint32Array<ArrayBuffer>;
}

export function buildHerbs(): HerbData {
  const random = generator(23);
  const out = { position: [] as number[], normal: [] as number[], color: [] as number[], blade: [] as number[], lift: [] as number[], index: [] as number[] };
  let place: [number, number, number, number] = [0, 0, 0, 0];
  /** Neigung der Blüte zur Sonne hin, als Anstieg je Meter in x und z */
  let lean = [0, 0];
  const vertex = (p: number[], n: number[], color: number[], lift: number) => {
    const [x, y, z] = p as [number, number, number];
    out.position.push(x, y + (x * lean[0]! + z * lean[1]!) * lift, z);
    out.normal.push(n[0]! - lean[0]! * lift, n[1]!, n[2]! - lean[1]! * lift);
    out.color.push(...color);
    out.blade.push(...place);
    out.lift.push(lift);
    return out.lift.length - 1;
  };
  const stalk = (color: number[], width: number) => {
    const turn = random() * Math.PI;
    const x = Math.cos(turn) * width, z = Math.sin(turn) * width;
    const n = [0, 0.8, 0.6];
    const a = vertex([-x, 0, -z], n, color, 0), b = vertex([x, 0, z], n, color, 0);
    const c = vertex([-x * 0.7, 0, -z * 0.7], n, color, 1), d = vertex([x * 0.7, 0, z * 0.7], n, color, 1);
    out.index.push(a, b, c, b, d, c);
  };
  /** Blatt oder Blütenblatt vom Mittelpunkt nach außen */
  const leaf = (angle: number, from: number, length: number, width: number, rise: number, droop: number, base: number[], tip: number[], lift: number, up = 0) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    const at = (along: number, across: number, y: number) => [c * along - s * across, y + up, s * along + c * across];
    const n = [c * -rise * 0.6, 1, s * -rise * 0.6];
    const middle = from + length * 0.62;
    const a = vertex(at(from, 0, 0), n, base, lift);
    const l = vertex(at(middle, -width / 2, rise * length * 0.62), n, tip, lift);
    const r = vertex(at(middle, width / 2, rise * length * 0.62), n, tip, lift);
    const e = vertex(at(from + length, 0, rise * length - droop * length), n, tip, lift);
    out.index.push(a, l, r, l, e, r);
  };
  const dome = (radius: number, height: number, y: number, low: number[], top: number[], sides: number) => {
    const ring = Array.from({ length: sides }, (_, i) => {
      const angle = (i / sides) * Math.PI * 2;
      const c = Math.cos(angle), s = Math.sin(angle);
      return [
        vertex([c * radius, y, s * radius], [c, 0.15, s], low, 1),
        vertex([c * radius * 0.62, y + height * 0.72, s * radius * 0.62], [c * 0.6, 0.8, s * 0.6], top, 1),
      ] as const;
    });
    const tip = vertex([0, y + height, 0], [0, 1, 0], top, 1);
    ring.forEach(([a, b], i) => {
      const [c, d] = ring[(i + 1) % sides]!;
      out.index.push(a, b, c, b, d, c, b, tip, d);
    });
  };
  const green = [0.09, 0.15, 0.035];
  const dark = [0.05, 0.095, 0.022];
  for (const [name, count] of HERBS) {
    for (let i = 0; i < count; i++) {
      place = [random() * PATCH, random() * PATCH, HERB[name], random()];
      const spin = random() * Math.PI * 2;
      const size = 0.75 + random() * 0.55;
      lean = [0, 0];
      const nod = (most: number) => {
        const angle = random() * Math.PI * 2, tilt = most * (0.35 + random() * 0.65);
        lean = [Math.cos(angle) * tilt, Math.sin(angle) * tilt];
      };
      if (name === 'clover') {
        stalk(green, 0.0008);
        for (let k = 0; k < 3; k++) leaf(spin + (k * Math.PI * 2) / 3, 0.0008, 0.0125 * size, 0.0125 * size, 0.2, 0.25, [0.1, 0.17, 0.07], random() < 0.5 ? dark : green, 1);
      } else if (name === 'cloverFlower') {
        stalk(green, 0.0014);
        // Rundes Köpfchen: von nahem helle Kuppel, ein Kranz kurzer Einzelblüten bricht den Umriss
        dome(0.0044 * size, 0.0062 * size, 0.0012, [0.42, 0.38, 0.27], [0.62, 0.62, 0.52], 6);
        for (let k = 0; k < 9; k++) leaf(spin + (k * Math.PI * 2) / 9, 0.0034 * size, 0.0026 * size, 0.0024 * size, k % 2 ? 0.7 : 0.1, 0, [0.45, 0.42, 0.3], [0.66, 0.62, 0.54], 1, k % 2 ? 0.0045 : 0.0022);
      } else if (name === 'daisy') {
        stalk(green, 0.0011);
        nod(0.6);
        // Schmale Zungenblüten in zwei Lagen: außen flach, innen steiler, darunter ein grüner Kelch
        const petals = 16;
        const cup = random() < 0.25 ? 0.9 : 0.25;
        for (let k = 0; k < petals; k++) leaf(spin + (k * Math.PI * 2) / petals, 0.002, (k % 2 ? 0.0068 : 0.006) * size, 0.0021 * size, k % 2 ? cup : cup + 0.25, 0.08, [0.7, 0.69, 0.62], [0.82, 0.81, 0.79], 1, 0.0008);
        dome(0.0029 * size, 0.0032, 0.001, [0.55, 0.32, 0.015], [0.74, 0.52, 0.03], 6);
        dome(0.0024 * size, -0.0022, 0.0009, green, dark, 4);
      } else if (name === 'dandelion') {
        stalk([0.16, 0.17, 0.06], 0.0016);
        nod(0.5);
        // Gefüllte Blüte: drei Kränze schmaler Zungen, nach innen kürzer und steiler, darunter der grüne Hüllkelch
        for (const [n, length, rise, up, shade] of [[15, 0.0155, 0.18, 0.001, 0.8], [12, 0.0115, 0.62, 0.0025, 0.92], [9, 0.0075, 1.25, 0.004, 1.05]] as const) {
          for (let k = 0; k < n; k++) {
            const reach = length * size * (0.88 + random() * 0.24);
            leaf(spin + ((k + up * 100) * Math.PI * 2) / n, 0.001, reach, 0.0036 * size, rise, 0.1, [0.52 * shade, 0.27 * shade, 0.006], [0.78 * shade, 0.53 * shade, 0.014], 1, up);
          }
        }
        dome(0.0045 * size, 0.0065, 0.0025, [0.5, 0.25, 0.005], [0.66, 0.38, 0.008], 6);
        dome(0.0052 * size, -0.009, 0.0015, green, dark, 5);
        lean = [0, 0];
        for (let k = 0; k < 7; k++) leaf(spin + k * 0.93, 0.004, 0.09 * size, 0.024 * size, 0.32, 0.22, green, dark, 0);
      } else if (name === 'buttercup') {
        stalk(green, 0.0014);
        for (let k = 0; k < 5; k++) leaf(spin + (k * Math.PI * 2) / 5, 0, 0.0095 * size, 0.0095 * size, 0.5, 0, [0.72, 0.5, 0.01], [0.82, 0.62, 0.02], 1);
      } else {
        for (let k = 0; k < 6; k++) leaf(spin + k * 1.08, 0.004, 0.065 * size, 0.034 * size, 0.34, 0.24, green, dark, 0);
      }
    }
  }
  return {
    position: new Float32Array(out.position), normal: new Float32Array(out.normal), color: new Float32Array(out.color),
    blade: new Float32Array(out.blade), lift: new Float32Array(out.lift), index: new Uint32Array(out.index),
  };
}
