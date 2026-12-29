import { GROUND_PIXELS, TERRAIN_SAMPLES, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Hedge, Plot, Tree } from '../world/schema.ts';
import { fillRing, hash, KIND, KINDS, type AerialSample, type Kind } from './kinds.ts';
import type { RoadField } from './roads.ts';

/**
 * Bewuchs einer Kachel auf dem Raster von ground.png, vier Werte je Pixel:
 * Dichte, Höhe (255 = COVER_HEIGHT), Art aus COVER und Trockenheit.
 */
export const COVER_HEIGHT = 1;
/** Sportrasen steht überall gleich hoch, in Metern. */
export const PITCH_HEIGHT = 0.034;
/**
 * Weiße Linie auf Sportrasen: Das Pixel trägt statt der Höhe Richtung und Lage der Linie (je 16 Stufen), damit
 * einzelne Halme weiß werden. `mark` steht im Wert für die Trockenheit, `reach` ist die Lage in Metern um die Pixelmitte.
 */
export const LINE = { mark: 1, steps: 16, reach: 0.2 } as const;
export const packLine = (angle: number, offset: number): number => {
  const step = (share: number) => Math.min(Math.max(Math.floor(share * LINE.steps), 0), LINE.steps - 1);
  return step(angle / Math.PI) * LINE.steps + step(offset / LINE.reach / 2 + 0.5);
};
/** Mähbahnen: Breite in Metern und Richtung in Grad, wie die Straßen des Dorfs */
export const MOWN = { width: 5.6, turn: 43 } as const;
export const COVER = { lawn: 0, meadow: 1, weeds: 2, cereal: 3 } as const;

export interface CoverInput {
  tile: TileIndex;
  kinds: Uint8Array;
  classes: Uint8Array;
  buildingClass: number;
  field: RoadField | null;
  /** Eigene und die der Nachbarn, soweit sie hineinragen */
  plots: readonly Plot[];
  trees: readonly Tree[];
  hedges: readonly Hedge[];
}

const N = GROUND_PIXELS;
const PER_METER = N / TILE_SIZE;

interface Growth {
  type: number;
  density: number;
  /** Wuchshöhe in Metern */
  height: number;
  /** Anteil, der nur in Büscheln wächst: 0 überall gleich, 1 nur in Flecken */
  clumped: number;
  dry: number;
}
const none: Growth = { type: COVER.weeds, density: 0, height: 0, clumped: 0, dry: 0 };
/** 0,001 heißt: nur an Rändern, siehe unten. */
const GROWTH: Record<Kind, Growth> = {
  asphalt: { ...none, density: 0.001, height: 0.05, clumped: 1, dry: 0.3 },
  pavers: { ...none, density: 0.001, height: 0.04, clumped: 1, dry: 0.2 },
  'pavers-red': { ...none, density: 0.001, height: 0.04, clumped: 1, dry: 0.2 },
  'pavers-bone': { ...none, density: 0.001, height: 0.04, clumped: 1, dry: 0.2 },
  slabs: { ...none, density: 0.001, height: 0.05, clumped: 1, dry: 0.2 },
  'pavers-herring': { ...none, density: 0.001, height: 0.04, clumped: 1, dry: 0.2 },
  'pavers-mixed': { ...none, density: 0.001, height: 0.04, clumped: 1, dry: 0.2 },
  gravel: { ...none, density: 0.001, height: 0.055, clumped: 1, dry: 0.3 },
  'gravel-fine': { ...none, density: 0.001, height: 0.05, clumped: 1, dry: 0.3 },
  earth: { ...none, density: 0.12, height: 0.05, clumped: 1, dry: 0.6 },
  'gravel-dark': { ...none, density: 0.001, height: 0.05, clumped: 1, dry: 0.3 },
  'gravel-white': { ...none, density: 0.001, height: 0.05, clumped: 1, dry: 0.3 },
  sand: { ...none, density: 0.001, height: 0.05, clumped: 1, dry: 0.3 },
  tartan: none,
  clay: none,
  soil: { ...none, density: 0.55, height: 0.07, clumped: 0.9, dry: 0.35 },
  peat: { ...none, density: 0.03, height: 0.06, clumped: 1, dry: 0.1 },
  crop: { ...none, density: 0.05, height: 0.07, clumped: 1, dry: 0.1 },
  lawn: { type: COVER.lawn, density: 1, height: 0.055, clumped: 0, dry: 0.11 },
  pitch: { type: COVER.lawn, density: 1, height: PITCH_HEIGHT, clumped: 0, dry: 0 },
  meadow: { type: COVER.meadow, density: 1, height: 0.17, clumped: 0.12, dry: 0.06 },
  leaves: { ...none, density: 0.4, height: 0.13, clumped: 0.85, dry: 0.15 },
  bed: { ...none, density: 0.12, height: 0.06, clumped: 1, dry: 0.1 },
  water: none,
};
/** Rasen wird je Grundstück verschieden gepflegt: Höhe in Metern und Anteil. */
const MOWING: readonly [number, number][] = [[0.036, 0.28], [0.052, 0.37], [0.078, 0.22], [0.125, 0.13]];

export const isGrassy = (kind: number): boolean => kind === KIND.lawn || kind === KIND.pitch || kind === KIND.meadow || kind === KIND.leaves;

/** Weiches Rauschen von 0 bis 1 auf ganzen Weltpixeln, über Kachelgrenzen hinweg gleich. */
function noise(x: number, z: number, scale: number): number {
  const u = x / scale;
  const v = z / scale;
  const c = Math.floor(u);
  const r = Math.floor(v);
  const corner = (i: number, j: number) => {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(scale | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const fu = (u - c) ** 2 * (3 - 2 * (u - c));
  const fv = (v - r) ** 2 * (3 - 2 * (v - r));
  const top = corner(c, r) + fu * (corner(c + 1, r) - corner(c, r));
  const low = corner(c, r + 1) + fu * (corner(c + 1, r + 1) - corner(c, r + 1));
  return top + fv * (low - top);
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Wo der Rasen im Luftbild gelb statt grün ist, wird er trocken und kurz. */
export function dryLawn(cover: Uint8Array, { size, data }: AerialSample): void {
  const at = (c: number, r: number, channel: number) => data[(Math.min(Math.max(r, 0), size - 1) * size + Math.min(Math.max(c, 0), size - 1)) * 4 + channel]!;
  const dryness = new Float32Array(size * size);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const [red, green, blue] = [at(c, r, 0), at(c, r, 1), at(c, r, 2)];
      const sum = red + green + blue;
      // Im Schatten sagt die Farbe nichts aus.
      dryness[r * size + c] = sum < 150 ? 0 : smoothstep(-0.05, 0.06, (red - green) / sum);
    }
  }
  const read = (c: number, r: number) => dryness[Math.min(Math.max(r, 0), size - 1) * size + Math.min(Math.max(c, 0), size - 1)]!;
  for (let r = 0; r < N; r++) {
    const v = ((r + 0.5) / N) * size - 0.5;
    const r0 = Math.floor(v);
    for (let c = 0; c < N; c++) {
      const i = (r * N + c) * 4;
      if (cover[i] === 0 || (cover[i + 2] !== COVER.lawn && cover[i + 2] !== COVER.meadow)) continue;
      const u = ((c + 0.5) / N) * size - 0.5;
      const c0 = Math.floor(u);
      const top = read(c0, r0) + (u - c0) * (read(c0 + 1, r0) - read(c0, r0));
      const low = read(c0, r0 + 1) + (u - c0) * (read(c0 + 1, r0 + 1) - read(c0, r0 + 1));
      const dry = top + (v - r0) * (low - top);
      cover[i + 3] = Math.max(cover[i + 3]!, dry * 205);
      cover[i + 1] = cover[i + 1]! * (1 - 0.3 * dry);
    }
  }
}

/** So weit (Pixel) liest der Shader neben dem Platz eines Halms: Rauschen und Büschel. */
const READ_AROUND = 4;
/** Besetzte Büschelplätze stehen dichter als die Karte, siehe `taken` in grass.ts. */
export const TUFT_GAIN = 2.4;

/** Höchster Rang (0 bis 1) je Wuchszelle von `per` Pixeln, den der Shader dort noch wachsen lässt, auf Wunsch nur im Rasen. */
export function reachOf(cover: Uint8Array, size: number, per: number, lawnOnly = false): Float32Array {
  const cells = size / per;
  const reach = new Float32Array(cells * cells);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const at = (r * size + c) * 4;
      if (cover[at] === 0 || (lawnOnly && cover[at + 2] !== COVER.lawn)) continue;
      const rank = Math.min((cover[at]! / 255) * TUFT_GAIN, 1);
      for (let cr = Math.max(Math.floor((r - READ_AROUND) / per), 0); cr <= Math.min(Math.floor((r + READ_AROUND) / per), cells - 1); cr++) {
        for (let cc = Math.max(Math.floor((c - READ_AROUND) / per), 0); cc <= Math.min(Math.floor((c + READ_AROUND) / per), cells - 1); cc++) {
          const k = cr * cells + cc;
          if (rank > reach[k]!) reach[k] = rank;
        }
      }
    }
  }
  return reach;
}

export function buildCover({ tile, kinds, classes, buildingClass, field, plots, trees, hedges }: CoverInput): Uint8Array<ArrayBuffer> {
  const x0 = tile.ix * TILE_SIZE;
  const z0 = tile.iz * TILE_SIZE;
  const cover = new Uint8Array(N * N * 4);
  const table = KINDS.map((kind) => GROWTH[kind]);

  const mown = new Float32Array(N * N).fill(MOWING[1]![0]);
  for (const plot of plots) {
    let pick = hash(`${plot.id}rasen`);
    const height = (MOWING.find(([, share]) => (pick -= share) < 0) ?? MOWING[1]!)[0];
    fillRing(plot.ring, x0, z0, PER_METER, N, (i) => void (mown[i] = height));
  }

  const px = x0 * PER_METER;
  const pz = z0 * PER_METER;
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const i = r * N + c;
      if (classes[i] === buildingClass) continue;
      const kind = kinds[i]!;
      const growth = table[kind]!;
      if (growth.density === 0) continue;
      const patch = noise(px + c, pz + r, 7) * 0.6 + noise(px + c, pz + r, 31) * 0.4;
      const wide = noise(px + c, pz + r, 90);
      let density = growth.density * (1 - growth.clumped + growth.clumped * smoothstep(0.52, 0.72, patch));
      let height = growth.height * (0.65 + 0.75 * patch);
      if (kind === KIND.lawn) {
        // Kein Garten ist überall gleich: höhere Horste, niedrige und lichte Stellen
        height = mown[i]! * (0.5 + patch);
        density *= 1 - 0.7 * smoothstep(0.66, 0.84, noise(px + c + 977, pz + r + 331, 11) * 0.65 + noise(px + c, pz + r, 4) * 0.35);
      }
      if (kind === KIND.meadow) height = growth.height * (0.45 + 0.7 * patch + 0.5 * wide);

      // Am Rand kommt der Mäher nicht hin, und in Fugen am Rand hält sich Unkraut.
      const edge = edgeDistance(kinds, classes, buildingClass, c, r, isGrassy(kind));
      if (edge < 3) {
        if (isGrassy(kind)) height = Math.max(height, height * 0.5 + (0.17 - edge * 0.035) * (0.35 + 1.1 * patch));
        else {
          density = Math.max(density, (0.32 - edge * 0.1) * smoothstep(0.3, 0.6, patch));
          height *= 1.35;
        }
      }
      // An der Hauswand steht es noch länger, in Horsten und mit Lücken
      if (kind === KIND.lawn) {
        const wall = wallDistance(classes, buildingClass, c, r);
        if (wall < 4) height = Math.max(height, (0.29 - wall * 0.045) * smoothstep(0.3, 0.72, noise(px + c + 211, pz + r + 87, 4) * 0.55 + patch * 0.45));
      }
      const at = i * 4;
      cover[at] = density * 255;
      cover[at + 1] = Math.min(height / COVER_HEIGHT, 1) * 255;
      cover[at + 2] = growth.type;
      cover[at + 3] = Math.min(growth.dry * (0.4 + 1.2 * wide), 1) * 255;
    }
  }

  if (field) clearRoads(cover, field);
  for (const tree of trees) {
    // Am Stamm wächst es höher und lichter.
    const reach = tree.type === 'conifer' ? Math.min(tree.r * 0.8, 2.2) : 0.5;
    stamp(tree.x - x0, tree.z - z0, reach, (at, d) => {
      if (tree.type === 'conifer') cover[at] = cover[at]! * (0.15 + 0.6 * d);
      else cover[at + 1] = Math.min(cover[at + 1]! * (1.9 - 0.9 * d), 255);
    });
  }
  for (const hedge of hedges) {
    for (let i = 0; i + 1 < hedge.line.length; i++) {
      const [ax, , az] = hedge.line[i]!;
      const [bx, , bz] = hedge.line[i + 1]!;
      const steps = Math.ceil(Math.hypot(bx - ax, bz - az) * 3);
      for (let s = 0; s <= steps; s++) {
        const t = s / Math.max(steps, 1);
        const [x, z] = [ax + (bx - ax) * t - x0, az + (bz - az) * t - z0];
        // Am Fuß kommt der Mäher nicht hin: ein ungleicher Saum, der bis unter die Zweige reicht
        stamp(x, z, hedge.w * 0.5 + 0.16, (at, d) => {
          if (d < 0.45) return;
          const patch = noise(px + ((at / 4) % N), pz + Math.floor(at / 4 / N), 5);
          if (cover[at] === 0) return;
          cover[at] = Math.max(cover[at]!, 190 * smoothstep(0.3, 0.6, patch));
          cover[at + 1] = Math.max(cover[at + 1]!, 255 * (0.06 + 0.12 * patch));
        });
        stamp(x, z, hedge.w * 0.3, (at) => void (cover[at] = 0));
      }
    }
  }
  return cover;
}

/** Abstand in Pixeln (1 bis 3) zur nächsten Hauswand, sonst 4 */
function wallDistance(classes: Uint8Array, building: number, c: number, r: number): number {
  for (let d = 1; d <= 3; d++) {
    if (c < d || r < d || c + d >= N || r + d >= N) return 4;
    const i = r * N + c;
    if (classes[i - d] === building || classes[i + d] === building || classes[i - d * N] === building || classes[i + d * N] === building) return d;
  }
  return 4;
}

/** Abstand in Pixeln (1 bis 3) zum nächsten Pixel der anderen Gruppe, sonst 4. */
function edgeDistance(kinds: Uint8Array, classes: Uint8Array, building: number, c: number, r: number, soft: boolean): number {
  for (let d = 1; d <= 3; d++) {
    if (c < d || r < d || c + d >= N || r + d >= N) return 4;
    const i = r * N + c;
    for (const k of [i - d, i + d, i - d * N, i + d * N]) {
      if (classes[k] === building || isGrassy(kinds[k]!) !== soft) return d;
    }
  }
  return 4;
}

/** Nichts wächst auf der Fahrbahn; der Streifen daneben bleibt länger stehen. */
function clearRoads(cover: Uint8Array, { paved }: RoadField): void {
  const S = TERRAIN_SAMPLES;
  for (let r = 0; r < N; r++) {
    const v = (r + 0.5) / PER_METER;
    const row = Math.min(Math.floor(v), S - 2);
    for (let c = 0; c < N; c++) {
      const u = (c + 0.5) / PER_METER;
      const col = Math.min(Math.floor(u), S - 2);
      const k = row * S + col;
      if (paved[k]! > 2 && paved[k + S + 1]! > 2) continue;
      const fu = u - col;
      const fv = v - row;
      const d = fu + fv <= 1
        ? paved[k]! * (1 - fu - fv) + paved[k + 1]! * fu + paved[k + S]! * fv
        : paved[k + S + 1]! * (fu + fv - 1) + paved[k + S]! * (1 - fu) + paved[k + 1]! * (1 - fv);
      const at = (r * N + c) * 4;
      if (d < 0.03) cover[at] = 0;
      else if (d < 0.6 && cover[at + 2] !== COVER.weeds) cover[at + 1] = Math.max(cover[at + 1]!, (0.13 - d * 0.1) * 255);
    }
  }
}

function stamp(x: number, z: number, radius: number, paint: (at: number, d: number) => void): void {
  const reach = radius * PER_METER;
  const cx = x * PER_METER - 0.5;
  const cz = z * PER_METER - 0.5;
  for (let r = Math.max(Math.ceil(cz - reach), 0); r <= Math.min(cz + reach, N - 1); r++) {
    for (let c = Math.max(Math.ceil(cx - reach), 0); c <= Math.min(cx + reach, N - 1); c++) {
      const d = Math.hypot(c - cx, r - cz) / reach;
      if (d <= 1) paint((r * N + c) * 4, d);
    }
  }
}
