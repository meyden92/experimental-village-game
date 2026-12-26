import * as THREE from 'three/webgpu';
import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import { drift, generator, mixed } from './drift.ts';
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

const FIELD = 6;
export const GARDEN_BEDS: Layer = {
  name: 'Staudenbeete',
  models: [...new Set(MIXES.flat())].map((name) => [`garden-${name}`, SIZE[1]] as const),
  reach: 34, size: FIELD, perFrame: 12,
  fill: ({ kinds }, tile, column, row, heightAt) => planted(kinds, tile, column, row, FIELD, heightAt),
};
