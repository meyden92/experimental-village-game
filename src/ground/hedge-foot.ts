import * as THREE from 'three/webgpu';
import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Hedge } from '../world/schema.ts';
import { isGrassy } from './cover.ts';
import { drift, generator, mixed, smooth } from './drift.ts';
import { besideHedge, near, stretches } from './hedge-soil.ts';
import { KIND } from './kinds.ts';
import type { Field, Layer } from './street-scatter.ts';
import { quality } from '../core/quality.ts';

/**
 * Der Fuß der Hecken: auf dem Streifen Erde (hedge-soil.ts) altes Laub, Ästchen und Moos,
 * am Rand Gras und Unkraut, an das der Mäher nicht kommt.
 */

const N = GROUND_PIXELS;
const PER = N / TILE_SIZE;

type Foot = 'leaf' | 'twig' | 'moss' | 'grass' | 'weed';
/** Modelle, Versuche je Quadratmeter, Größe von bis, Neigung und Höhe */
const FOOT: Record<Foot, { models: readonly string[]; tries: number; size: readonly [number, number]; tilt: number; lift: number }> = {
  leaf: { models: ['leaf-0', 'leaf-2', 'leaf-3'], tries: 110, size: [0.022, 0.062], tilt: 0.3, lift: 0.003 },
  twig: { models: ['twig-1'], tries: 9, size: [0.05, 0.17], tilt: 0.05, lift: 0.003 },
  moss: { models: ['moss-0'], tries: 30, size: [0.8, 2], tilt: 0.1, lift: -0.012 },
  grass: { models: ['bermuda-a', 'bermuda-c', 'tuft-tiny'], tries: 95, size: [0.8, 2.1], tilt: 0.16, lift: -0.006 },
  weed: { models: ['tuft-small', 'dandelion-c'], tries: 24, size: [0.45, 1], tilt: 0.1, lift: -0.006 },
};
const KINDS = Object.keys(FOOT) as Foot[];
/** So weit (m) vor dem Laub liegt noch etwas. */
const OUT = 0.6;

/**
 * Wie wahrscheinlich an dieser Stelle etwas liegt oder wächst. `out`: Meter vor der Außenkante des Laubs,
 * darunter negativ. Zwischen Rasenhalmen wächst schon genug, dort bleibt es beim Laub.
 */
export function footChance(kind: Foot, out: number, nest: number, soft: boolean): number {
  if (out > OUT) return 0;
  const under = smooth(0.12, -0.08, out);
  const beside = smooth(OUT, 0.02, out) * smooth(-0.35, -0.05, out);
  const gathered = smooth(0.35, 0.75, nest);
  switch (kind) {
    case 'leaf': return under * (0.35 + 0.65 * gathered) + beside * (0.1 + 0.5 * gathered) * (soft ? 0.4 : 1);
    case 'twig': return (under * 0.8 + beside * 0.3) * (0.3 + 0.7 * gathered);
    case 'moss': return soft ? 0 : smooth(0.25, 0, Math.abs(out)) * gathered;
    case 'grass': return soft ? 0 : smooth(0.24, 0.02, Math.abs(out - 0.02)) * smooth(0.32, 0.6, nest);
    case 'weed': return (soft ? 0.25 : 0.8) * smooth(0.3, 0.04, Math.abs(out - 0.04)) * smooth(0.45, 0.7, nest);
  }
}

const euler = new THREE.Euler();
const quaternion = new THREE.Quaternion();

export function hedgeFoot(kinds: Uint8Array, hedges: readonly Hedge[], { ix, iz }: TileIndex, column: number, row: number, size: number, heightAt: (x: number, z: number) => number): Field {
  const found: Field = new Map();
  const [x0, z0] = [column * size, row * size];
  const close = near(stretches(hedges), x0 + size / 2, z0 + size / 2, size / 2 + OUT);
  if (close.length === 0) return found;
  const random = generator(mixed(column, row) ^ 40503);
  for (const kind of KINDS) {
    const { models, tries, size: [small, large], tilt, lift } = FOOT[kind];
    for (let i = 0; i < tries * size * size; i++) {
      const x = x0 + random() * size, z = z0 + random() * size;
      const luck = random(), which = random(), grown = random(), yaw = random() * Math.PI * 2;
      const lean = [random() - 0.5, random() - 0.5] as const;
      const out = besideHedge(close, x, z);
      if (out > OUT) continue;
      const pixel = kinds[Math.min(Math.floor((z - iz * TILE_SIZE) * PER), N - 1) * N + Math.min(Math.floor((x - ix * TILE_SIZE) * PER), N - 1)]!;
      if (pixel === KIND.water) continue;
      if (luck >= footChance(kind, out, drift(x, z, 1.9) * 0.6 + drift(x, z, 0.5) * 0.4, isGrassy(pixel))) continue;
      const model = models[Math.floor(which * models.length)]!;
      quaternion.setFromEuler(euler.set(lean[0] * 2 * tilt, yaw, lean[1] * 2 * tilt, 'XZY'));
      const own = found.get(model) ?? found.set(model, []).get(model)!;
      own.push(x, heightAt(x, z) + lift, z, small + (large - small) * grown, quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
  }
  return found;
}

const FIELD = 4;
export const HEDGE_FEET: Layer = {
  name: 'Heckenfuß',
  models: KINDS.flatMap((kind) => FOOT[kind].models.map((model) => [model, FOOT[kind].size[1]] as const)),
  reach: 18 * quality.detail, size: FIELD, perFrame: 4,
  fill: ({ kinds }, tile, column, row, heightAt, hedges) => hedgeFoot(kinds, hedges, tile, column, row, FIELD, heightAt),
};
