import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Plot } from '../world/schema.ts';

/**
 * Verfeinert die Bodenarten aus ground.png zu Materialien: Pflasterarten je Grundstück,
 * Kiesstreifen am Haus, bewachsene und offene Äcker, ohne einzelne Störpixel.
 */
export const KINDS = [
  'asphalt',
  'pavers',
  'pavers-red',
  'pavers-bone',
  'slabs',
  'pavers-herring',
  'pavers-mixed',
  'gravel',
  'gravel-fine',
  'gravel-dark',
  'earth',
  'gravel-white',
  'sand',
  'tartan',
  'clay',
  'soil',
  'peat',
  'crop',
  'lawn',
  'pitch',
  'meadow',
  'leaves',
  'bed',
  'water',
] as const;
export type Kind = (typeof KINDS)[number];
export const KIND = Object.fromEntries(KINDS.map((name, i) => [name, i])) as Record<Kind, number>;

const N = GROUND_PIXELS;
const PER_METER = N / TILE_SIZE;
/** Pflasterarten und wie oft sie vorkommen */
const PAVING: readonly [Kind, number][] = [['pavers', 0.4], ['pavers-bone', 0.24], ['slabs', 0.2], ['pavers-red', 0.16]];
/** Einzelne Höfe sind neuer und anders verlegt: Fischgrät und gemischte Größen in Bahnen. Der Rest behält seine Art. */
const NEWER: readonly [Kind, number][] = [['pavers-herring', 0.14], ['pavers-mixed', 0.13]];
/** Neuere Verlegeart eines Grundstücks oder null, immer dieselbe für denselben Namen */
export function newerPaving(name: string): Kind | null {
  let pick = hash(`${name} neu`);
  return (NEWER.find(([, share]) => (pick -= share) < 0) ?? [null])[0];
}
/** Ab diesem Grünüberschuss im Luftbild gilt ein Acker als bewachsen. */
const CROP_GREEN = 0.012;

const PLAIN: Record<string, Kind> = {
  building: 'gravel-fine',
  asphalt: 'asphalt',
  paving: 'pavers',
  gravel: 'gravel',
  soil: 'soil',
  lawn: 'lawn',
  meadow: 'meadow',
  field: 'peat',
  forest: 'leaves',
  water: 'water',
  bed: 'bed',
};

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Füllt ein Vieleck (Weltmeter) zeilenweise in ein Raster mit `per` Pixeln je Meter. */
export function fillRing(ring: readonly (readonly [number, number])[], x0: number, z0: number, per: number, size: number, fill: (index: number) => void): void {
  let top = Infinity;
  let bottom = -Infinity;
  for (const [, z] of ring) {
    top = Math.min(top, z);
    bottom = Math.max(bottom, z);
  }
  const first = Math.max(Math.ceil((top - z0) * per - 0.5), 0);
  const last = Math.min(Math.floor((bottom - z0) * per - 0.5), size - 1);
  for (let r = first; r <= last; r++) {
    const z = z0 + (r + 0.5) / per;
    const xs: number[] = [];
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      if (az <= z !== bz <= z) xs.push(ax + ((z - az) / (bz - az)) * (bx - ax));
    });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(Math.ceil((xs[i]! - x0) * per - 0.5), 0);
      const to = Math.min(Math.floor((xs[i + 1]! - x0) * per - 0.5), size - 1);
      for (let c = from; c <= to; c++) fill(r * size + c);
    }
  }
}

/** Luftbild in beliebiger, auch kleiner Auflösung; RGBA in sRGB */
export interface AerialSample {
  size: number;
  data: Uint8ClampedArray;
}

export function buildKinds(
  classes: Uint8Array,
  classNames: readonly string[],
  plots: Iterable<Plot>,
  { ix, iz }: TileIndex,
  aerial: AerialSample | null,
): Uint8Array<ArrayBuffer> {
  const table = classNames.map((name) => KIND[PLAIN[name] ?? 'soil']);
  const kinds = new Uint8Array(N * N);
  for (let i = 0; i < kinds.length; i++) kinds[i] = table[classes[i]!]!;

  const x0 = ix * TILE_SIZE;
  const z0 = iz * TILE_SIZE;
  for (const plot of plots) {
    if (plot.use === 'road' || plot.use === 'field' || plot.use === 'meadow') continue;
    let pick = hash(plot.id);
    const kind = newerPaving(plot.id) ?? (PAVING.find(([, share]) => (pick -= share) < 0) ?? PAVING[0]!)[0];
    const target = KIND[kind];
    fillRing(plot.ring, x0, z0, PER_METER, N, (i) => {
      if (kinds[i] === KIND.pavers) kinds[i] = target;
    });
  }

  if (aerial) {
    const { size, data } = aerial;
    for (let r = 0; r < N; r++) {
      const ar = Math.floor((r * size) / N) * size;
      for (let c = 0; c < N; c++) {
        const i = r * N + c;
        if (kinds[i] !== KIND.peat) continue;
        const a = (ar + Math.floor((c * size) / N)) * 4;
        const green = (data[a + 1]! - (data[a]! + data[a + 2]!) / 2) / 255;
        if (green > CROP_GREEN) kinds[i] = KIND.crop;
      }
    }
  }
  return despeckle(despeckle(kinds));
}

/** Einzelne Pixel und dünne Fransen bekommen die häufigste Art ihrer Umgebung. */
function despeckle(from: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const to = from.slice();
  const count = new Uint8Array(KINDS.length);
  const around = [-N - 1, -N, -N + 1, -1, 1, N - 1, N, N + 1];
  for (let r = 1; r < N - 1; r++) {
    for (let c = 1; c < N - 1; c++) {
      const i = r * N + c;
      const own = from[i]!;
      if (from[i - 1] === own && from[i + 1] === own && from[i - N] === own && from[i + N] === own) continue;
      count.fill(0);
      let best = own;
      count[own] = 1;
      for (const step of around) {
        const kind = from[i + step]!;
        if (++count[kind]! > count[best]!) best = kind;
      }
      to[i] = best;
    }
  }
  return to;
}
