import * as THREE from 'three/webgpu';
import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import { inRing } from '../world/survey.ts';
import { drift, generator, mixed } from './drift.ts';
import { longest, type Patch } from './house-beds.ts';
import { KIND } from './kinds.ts';
import type { Field, Layer } from './street-scatter.ts';
import { YARD } from './yard-data.ts';

/** Bepflanzt alle Beete im Ort mit den Stauden aus tools/yard/ground/garden.py. Wo Beete liegen, steht in house-beds.ts. */

const N = GROUND_PIXELS;
const PER = N / TILE_SIZE;
/** Abstand der Pflanzstellen in Metern */
const GAP = 0.46;
/** Je Beet eine Mischung, damit nicht überall dasselbe steht */
const MIXES = [
  ['lavender', 'rose', 'mantle', 'lavender', 'salvia'],
  ['peony', 'cranesbill', 'daisy', 'mantle', 'iris'],
  ['hosta', 'mantle', 'hosta', 'foxglove', 'cranesbill'],
  ['daylily', 'marigold', 'yarrow', 'daisy', 'catmint'],
  ['salvia', 'catmint', 'delphinium', 'rose', 'cranesbill'],
] as const;
const SIZE = [0.72, 1.12] as const;
const turn = new THREE.Quaternion();
const euler = new THREE.Euler();

export function planted(kinds: Uint8Array, { ix, iz }: TileIndex, column: number, row: number, size: number, heightAt: (x: number, z: number) => number): Field {
  const found: Field = new Map();
  const steps = Math.round(size / GAP);
  const step = size / steps;
  for (let r = 0; r < steps; r++) {
    for (let c = 0; c < steps; c++) {
      const random = generator(mixed(column * steps + c, row * steps + r) ^ 7919);
      const x = column * size + (c + 0.5 + (random() - 0.5) * 0.6) * step;
      const z = row * size + (r + 0.5 + (random() - 0.5) * 0.6) * step;
      const [i, j] = [Math.floor((x - ix * TILE_SIZE) * PER), Math.floor((z - iz * TILE_SIZE) * PER)];
      if (i < 0 || j < 0 || i >= N || j >= N || kinds[j * N + i] !== KIND.bed) continue;
      if (x > YARD.x && z > YARD.z && x < YARD.x + YARD.size && z < YARD.z + YARD.size) continue;
      // Lücken, sonst sieht es nach Gärtnerei aus
      if (random() < 0.14) continue;
      const mix = MIXES[Math.floor(drift(x + 400, z, 14) * 0.999 * MIXES.length)]!;
      // Zwei, drei gleiche nebeneinander
      const model = `garden-${mix[Math.floor(Math.min(drift(x, z + 900, 0.9) * 0.75 + random() * 0.25, 0.999) * mix.length)]!}`;
      turn.setFromEuler(euler.set((random() - 0.5) * 0.12, random() * Math.PI * 2, (random() - 0.5) * 0.12, 'XZY'));
      const own = found.get(model) ?? found.set(model, []).get(model)!;
      own.push(x, heightAt(x, z) - 0.012, z, SIZE[0] + (SIZE[1] - SIZE[0]) * random(), turn.x, turn.y, turn.z, turn.w);
    }
  }
  return found;
}

/** Gemüse: Abstand in der Reihe, Abstand zur nächsten Reihe, Größe von bis */
const CROPS: readonly { name: string; gap: number; row: number; size: readonly [number, number] }[] = [
  { name: 'lettuce', gap: 0.27, row: 0.3, size: [0.7, 1.15] },
  { name: 'kohlrabi', gap: 0.28, row: 0.32, size: [0.7, 1.1] },
  { name: 'potato', gap: 0.33, row: 0.5, size: [0.8, 1.2] },
  { name: 'carrot', gap: 0.07, row: 0.24, size: [0.6, 1.1] },
  { name: 'tomato', gap: 0.5, row: 0.6, size: [0.65, 1.05] },
  { name: 'strawberry', gap: 0.27, row: 0.36, size: [0.75, 1.15] },
  { name: 'zucchini', gap: 0.9, row: 0.85, size: [0.75, 1.1] },
  { name: 'rhubarb', gap: 0.85, row: 0.85, size: [0.75, 1.05] },
];
type Placed = { model: string; x: number; z: number; size: number; yaw: number };
const sown = new WeakMap<Patch, Placed[]>();

/** Reihen längs im Beet, je Reihe eine Sorte */
export function sow(patch: Patch): Placed[] {
  const known = sown.get(patch);
  if (known) return known;
  const [ux, uz] = longest(patch);
  const [ox, oz] = patch[0]!;
  const along = patch.map(([x, z]) => (x - ox) * ux + (z - oz) * uz), across = patch.map(([x, z]) => (z - oz) * ux - (x - ox) * uz);
  const [from, to, first, last] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)];
  const random = generator(mixed(Math.round(ox * 10), Math.round(oz * 10)));
  const placed: Placed[] = [];
  let before = -1, large = false;
  for (let v = first; ;) {
    let pick = Math.floor(random() * CROPS.length);
    if (pick === before) pick = (pick + 1) % CROPS.length;
    // Rhabarber und Zucchini füllen allein das halbe Beet, davon steht höchstens eine Reihe
    if (CROPS[pick]!.row > 0.8 && large) pick = Math.floor(random() * 6);
    large ||= CROPS[pick]!.row > 0.8;
    before = pick;
    const crop = CROPS[pick]!;
    // Kleine Sorten stehen in mehreren Reihen
    for (let rows = crop.row < 0.4 ? 2 : 1; rows > 0; rows--) {
      v += crop.row / 2;
      if (v + crop.row / 2 > last + 0.05) { sown.set(patch, placed); return placed; }
      for (let u = from + crop.gap * 0.7; u < to - crop.gap * 0.4; u += crop.gap) {
        const a = u + (random() - 0.5) * crop.gap * 0.25, b = v + (random() - 0.5) * 0.04;
        const x = ox + ux * a - uz * b, z = oz + uz * a + ux * b;
        const [gone, grown, yaw] = [random(), random(), random()];
        if (gone < 0.06 || !inRing(x, z, patch)) continue;
        placed.push({ model: `garden-${crop.name}`, x, z, size: crop.size[0] + (crop.size[1] - crop.size[0]) * grown, yaw: yaw * Math.PI * 2 });
      }
      v += crop.row / 2;
    }
  }
}

function vegetables(found: Field, patches: readonly Patch[], column: number, row: number, size: number, heightAt: (x: number, z: number) => number): Field {
  const [x0, z0] = [column * size, row * size];
  for (const patch of patches) {
    if (!patch.some(([x, z]) => Math.abs(x - x0) < 40 && Math.abs(z - z0) < 40)) continue;
    for (const { model, x, z, size: scale, yaw } of sow(patch)) {
      if (x < x0 || z < z0 || x >= x0 + size || z >= z0 + size) continue;
      const own = found.get(model) ?? found.set(model, []).get(model)!;
      own.push(x, heightAt(x, z) - 0.006, z, scale, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    }
  }
  return found;
}

const FIELD = 6;
export const GARDEN_BEDS: Layer = {
  name: 'Beete',
  models: [
    ...[...new Set(MIXES.flat())].map((name) => [`garden-${name}`, SIZE[1]] as const),
    ...CROPS.map(({ name, size }) => [`garden-${name}`, size[1]] as const),
  ],
  reach: 34, size: FIELD, perFrame: 12,
  fill: ({ kinds, patches }, tile, column, row, heightAt) => vegetables(planted(kinds, tile, column, row, FIELD, heightAt), patches, column, row, FIELD, heightAt),
};
