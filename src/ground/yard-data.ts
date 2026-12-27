import { GROUND_PIXELS, TERRAIN_SAMPLES, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import { COVER } from './cover.ts';
import { distanceToLine } from '../world/survey.ts';
import { KIND } from './kinds.ts';

/**
 * Der Hof der Neuburger Straße 19a ist ein eigenes Modell aus Blender (tools/yard/ground/).
 * Hier steht, wo es liegt und wie der Kachelboden darunter Platz macht. Läuft auch im Worker.
 */
export const YARD = { x: -615, z: -535, size: 45 } as const;
/** Der Kachelboden sinkt unter dem Hof um so viel Meter. */
export const SINK = 0.6;
/** Bildpunkte je Meter in lawn.png */
const LAWN_PER_METER = 4;
export const LAWN_SIZE = YARD.size * LAWN_PER_METER;
/** Mitte der Zufahrt wie DRIVE_LINE in tools/yard/ground/layout.py */
export const DRIVE_LINE = [[-560, -553], [-578.3, -536.9], [-589.1, -525.5], [-591.9, -522.4], [-596.7, -516.8], [-600.4, -513.2], [-604.2, -509.4]];
/** Gras zwischen den Fahrspuren: Abstand zur Mitte und Höhe in Metern, Trockenheit */
const STRIP = { width: 1, height: 0.12, dry: 0.64 };
/** Rasenkante der Terrasse wie der letzte Eintrag von KERBS in layout.py. Davor bleibt das Gras kurz, sonst verschwindet sie dahinter. */
const PATIO_EDGE = [[-606.31, -498.22], [-608.03, -496.45], [-602.94, -491.49], [-601.22, -493.25]];
const TRIMMED = { width: 0.9, height: 0.03 };
/** So trocken ist das Gras an den Kanten des Rasens höchstens. */
const RIM_DRY = 0.14;
/** Aus diesem Umkreis (m) nimmt eine Stelle des groben Geländes die Höhe der bewachsenen Flächen. */
const ROOTS = 0.8;
/** Abstand der Werte in height.bin in Metern */
const HEIGHT_STEP = 0.1;
const HEIGHT_COUNT = YARD.size / HEIGHT_STEP + 1;

export interface YardData {
  /** Höhe über dem Gelände in Zehntelmillimetern */
  heights: Int16Array;
  /** Rasenanteil, LAWN_SIZE² */
  lawn: Uint8Array;
}

export const inYard = (x: number, z: number): boolean => x > YARD.x && z > YARD.z && x < YARD.x + YARD.size && z < YARD.z + YARD.size;

const touches = ({ ix, iz }: TileIndex): boolean =>
  ix * TILE_SIZE < YARD.x + YARD.size && (ix + 1) * TILE_SIZE > YARD.x && iz * TILE_SIZE < YARD.z + YARD.size && (iz + 1) * TILE_SIZE > YARD.z;

/** Höhe des Hofs über dem Gelände in Metern */
export function yardOffset({ heights }: YardData, x: number, z: number): number {
  if (!inYard(x, z)) return 0;
  const u = (x - YARD.x) / HEIGHT_STEP;
  const v = (z - YARD.z) / HEIGHT_STEP;
  const c = Math.min(Math.floor(u), HEIGHT_COUNT - 2);
  const r = Math.min(Math.floor(v), HEIGHT_COUNT - 2);
  const at = (dc: number, dr: number) => heights[(r + dr) * HEIGHT_COUNT + c + dc]!;
  const top = at(0, 0) + (u - c) * (at(1, 0) - at(0, 0));
  const low = at(0, 1) + (u - c) * (at(1, 1) - at(0, 1));
  return (top + (v - r) * (low - top)) / 10000;
}

/** Um so viel liegt der Bewuchs rund um eine ganzzahlige Stelle über dem Gelände. Fahrspuren daneben zählen nicht mit. */
export function yardRootOffset(yard: YardData, x: number, z: number): number {
  if (!inYard(x, z)) return 0;
  let sum = 0, total = 0;
  const step = 1 / LAWN_PER_METER;
  for (let dz = -ROOTS; dz <= ROOTS; dz += step) {
    for (let dx = -ROOTS; dx <= ROOTS; dx += step) {
      const c = Math.floor((x + dx - YARD.x) * LAWN_PER_METER), r = Math.floor((z + dz - YARD.z) * LAWN_PER_METER);
      if (c < 0 || r < 0 || c >= LAWN_SIZE || r >= LAWN_SIZE) continue;
      const share = yard.lawn[r * LAWN_SIZE + c]! / 255;
      sum += share * yardOffset(yard, x + dx, z + dz);
      total += share;
    }
  }
  return total > 0 ? sum / total : 0;
}

/** Gelände der Kachel, unter dem Hof abgesenkt. Der Rand bleibt, damit beide bündig schließen. */
export function sunkenHeights(heights: Float32Array, tile: TileIndex): Float32Array {
  if (!touches(tile)) return heights;
  const sunk = heights.slice();
  for (let r = 0; r < TERRAIN_SAMPLES; r++) {
    for (let c = 0; c < TERRAIN_SAMPLES; c++) {
      if (inYard(tile.ix * TILE_SIZE + c, tile.iz * TILE_SIZE + r)) sunk[r * TERRAIN_SAMPLES + c]! -= SINK;
    }
  }
  return sunk;
}

/** Ruft `visit` für jeden Bodenpixel der Kachel im Hof auf, mit dem Rasenanteil 0 bis 1. */
function eachPixel(tile: TileIndex, lawn: Uint8Array, visit: (pixel: number, share: number, x: number, z: number) => void): void {
  if (!touches(tile)) return;
  const per = GROUND_PIXELS / TILE_SIZE;
  const c0 = (YARD.x - tile.ix * TILE_SIZE) * per;
  const r0 = (YARD.z - tile.iz * TILE_SIZE) * per;
  for (let r = Math.max(r0, 0); r < Math.min(r0 + LAWN_SIZE, GROUND_PIXELS); r++) {
    for (let c = Math.max(c0, 0); c < Math.min(c0 + LAWN_SIZE, GROUND_PIXELS); c++) {
      visit(r * GROUND_PIXELS + c, lawn[(r - r0) * LAWN_SIZE + c - c0]! / 255, YARD.x + (c - c0 + 0.5) / per, YARD.z + (r - r0 + 0.5) / per);
    }
  }
}

/** Der Grundriss des Hofs ist genauer als die Bodenarten aus dem Luftbild. */
export function applyYardKinds(kinds: Uint8Array, tile: TileIndex, lawn: Uint8Array): void {
  eachPixel(tile, lawn, (i, share) => {
    if (share < 0.5) kinds[i] = KIND.gravel;
    else if (kinds[i] !== KIND.meadow) kinds[i] = KIND.lawn;
  });
}

/** Gras wächst nur auf dem Rasen. Was in Kies und Fugen steht, gehört zum Hofmodell. */
export function applyYardCover(cover: Uint8Array, tile: TileIndex, lawn: Uint8Array): void {
  eachPixel(tile, lawn, (i, share, x, z) => {
    const at = i * 4;
    if (share >= 0.12 && distanceToLine(x, z, DRIVE_LINE) < STRIP.width) {
      // Der magere Grasstreifen zwischen den Fahrspuren wird zum Rand hin niedriger und lichter.
      // Ganz außen stünden einzelne Halme wie Schnittreste im Kies; dort wächst nur der Unterwuchs aus scatter.bin
      const grown = Math.min(Math.max((share - 0.22) / 0.5, 0), 1);
      cover.set([235 * grown, STRIP.height * 255 * (0.3 + 0.7 * grown), COVER.lawn, STRIP.dry * 255], at);
      return;
    } else cover[at] = share < 0.12 ? 0 : cover[at]! * Math.min(share * 1.4, 1);
    // An Kanten kommt der Mäher nicht hin.
    const rim = share < 0.12 ? 0 : 1 - Math.abs(share - 0.55) / 0.45;
    cover[at + 1] = Math.min(cover[at + 1]! * (1 + 1.3 * Math.max(rim, 0)), 255);
    const patio = distanceToLine(x, z, PATIO_EDGE) / TRIMMED.width;
    if (patio < 1) cover[at + 1] = Math.min(cover[at + 1]!, (TRIMMED.height + 0.05 * patio ** 2) * 255);
    // Neben Kies und Beet mischt das Luftbild deren helle Farbe ins Gras, es stünde dort gelb wie Stroh.
    if (share < 0.95) cover[at + 3] = Math.min(cover[at + 3]!, RIM_DRY * 255);
  });
}
