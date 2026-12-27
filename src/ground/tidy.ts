import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import { KIND, KINDS } from './kinds.ts';

/**
 * Räumt auf, was die Bodenarten aus dem Luftbild zwischen den erfassten Flächen übrig lassen:
 * Rasenzipfel zwischen Pflaster und Hauswand, graue Schattenflecken im Rasen, gerade Waldränder.
 */
const N = GROUND_PIXELS;
const PER_METER = N / TILE_SIZE;
const AREA = PER_METER ** 2;
/** Größter Rasenzipfel und größter Fleck in Quadratmetern */
const WEDGE = 60;
const STAIN = 14;
/** So viel Rand eines Zipfels, in Metern, liegt mindestens an einer Hauswand. Ohne Haus ist es eine Baumscheibe. */
const ON_WALL = 1.5;
/** Anteil des Randes, der zur umgebenden Fläche gehören muss */
const ENCLOSED = 0.92;
/** Wie weit der Waldrand in die Wiese und zurück springt, in Metern */
const EDGE_WANDERS = 2.2;

const isGrass = (kind: number): boolean => kind === KIND.lawn || kind === KIND.meadow;
const isHard = (kind: number): boolean => kind <= KIND['gravel-dark'];
const isPlanted = (kind: number): boolean => isGrass(kind) || kind === KIND.bed || kind === KIND.leaves || kind === KIND.soil;

/** `surveyed` 1, wo eine erfasste Fläche liegt; die bleibt, wie sie ist. `building` 1 unter Häusern. */
export function tidyGaps(kinds: Uint8Array, building: Uint8Array, surveyed: Uint8Array, { ix, iz }: TileIndex, inside: (x: number, z: number) => boolean): void {
  const seen = new Uint8Array(N * N);
  const pixels: number[] = [];
  const count = new Uint32Array(KINDS.length);
  for (let start = 0; start < kinds.length; start++) {
    if (seen[start] || surveyed[start] || building[start]) continue;
    const grass = isGrass(kinds[start]!);
    if (!grass && !isHard(kinds[start]!)) continue;
    const belongs = (i: number) => !building[i] && (grass ? isGrass(kinds[i]!) : isHard(kinds[i]!));
    const most = (grass ? WEDGE : STAIN) * AREA;
    pixels.length = 0;
    pixels.push(start);
    seen[start] = 1;
    count.fill(0);
    let walls = 0, rim = 0, fits = 0, whole = true;
    for (let k = 0; k < pixels.length; k++) {
      const i = pixels[k]!;
      const c = i % N, r = (i - c) / N;
      // Am Kachelrand kennt man den Rest nicht, erfasste Flächen bleiben ganz.
      if (c === 0 || r === 0 || c === N - 1 || r === N - 1 || surveyed[i]) whole = false;
      for (const next of [i - 1, i + 1, i - N, i + N]) {
        if (next < 0 || next >= N * N || Math.abs((next % N) - c) > 1) continue;
        if (belongs(next)) {
          if (!seen[next]) {
            seen[next] = 1;
            pixels.push(next);
          }
          continue;
        }
        rim++;
        if (building[next]) walls++;
        else count[kinds[next]!]!++;
        if (building[next] || (grass ? isHard(kinds[next]!) : isPlanted(kinds[next]!))) fits++;
      }
    }
    if (!whole || pixels.length > most || fits < rim * ENCLOSED) continue;
    if (grass ? walls < ON_WALL * PER_METER : walls > 0) continue;
    if (!inside(ix * TILE_SIZE + (start % N) / PER_METER, iz * TILE_SIZE + Math.floor(start / N) / PER_METER)) continue;
    let best = -1;
    count.forEach((n, kind) => {
      if (n > 0 && (grass ? isHard(kind) : isPlanted(kind)) && (best < 0 || n > count[best]!)) best = kind;
    });
    if (best >= 0) for (const i of pixels) kinds[i] = best;
  }
}

/** Waldboden geht in Buchten und Zungen in die Wiese über, die Flächen aus den Karten enden an geraden Linien. */
export function roughenForest(kinds: Uint8Array, { ix, iz }: TileIndex): void {
  if (!kinds.includes(KIND.leaves)) return;
  const from = kinds.slice();
  const wave = (start: number, length: number, phase: number) => Float32Array.from({ length: N }, (_, i) => Math.sin(((start + i / PER_METER) / length) * Math.PI * 2 + phase));
  const [x0, z0] = [ix * TILE_SIZE, iz * TILE_SIZE];
  const [x1, x2, x3] = [wave(x0, 7.3, 0.4), wave(x0, 3.1, 2.2), wave(x0, 1.3, 5.1)] as const;
  const [z1, z2, z3] = [wave(z0, 6.1, 1.7), wave(z0, 2.7, 0.9), wave(z0, 1.1, 3.3)] as const;
  const mixes = (kind: number) => kind === KIND.leaves || isGrass(kind);
  const reach = EDGE_WANDERS * PER_METER;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const own = from[r * N + c]!;
      if (!mixes(own)) continue;
      const across = x1[c]! * z2[r]! * 0.5 + z1[r]! * 0.3 + x3[c]! * z3[r]! * 0.2;
      const down = z1[r]! * x2[c]! * 0.5 + x1[c]! * 0.3 - x3[c]! * z2[r]! * 0.2;
      const cc = Math.min(Math.max(Math.round(c + across * reach), 0), N - 1);
      const rr = Math.min(Math.max(Math.round(r + down * reach), 0), N - 1);
      const other = from[rr * N + cc]!;
      if (other !== own && mixes(other) && (own === KIND.leaves || other === KIND.leaves)) kinds[r * N + c] = other;
    }
  }
}
