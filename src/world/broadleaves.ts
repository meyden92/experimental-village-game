import broadleaves from '../../data/laubbaeume.json' with { type: 'json' };
import type { Tile, Tree } from './schema.ts';

const key = (x: number, z: number): string => `${Math.round(x * 10)},${Math.round(z * 10)}`;
const known = new Set(broadleaves.map(([x, z]) => key(x!, z!)));

/** Die Kacheln halten hier einen Laubbaum für einen Nadelbaum (data/laubbaeume.json, nach Luftbild und Kronenform). */
export const isBroadleaf = (x: number, z: number): boolean => known.has(key(x, z));

const wrong = ({ x, z, type }: Tree): boolean => type === 'conifer' && isBroadleaf(x, z);

export const withBroadleaves = (tile: Tile): Tile =>
  tile.trees.some(wrong) ? { ...tile, trees: tile.trees.map((tree) => (wrong(tree) ? { ...tree, type: 'deciduous' } : tree)) } : tile;
