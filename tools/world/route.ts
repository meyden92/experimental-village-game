/** Sucht eine Strecke auf Straßen quer durch die Gemeinde: node tools/world/route.ts → data/route.json */
import { readFileSync, writeFileSync } from 'node:fs';
import start from '../../data/start.json' with { type: 'json' };
import type { Tile, WorldIndex } from '../../src/world/schema.ts';

/** Vom Startpunkt über den Ort in den Südosten: weit entfernt, aber erreichbar. */
const DRIVABLE = new Set(['secondary', 'tertiary', 'residential', 'unclassified', 'living_street']);
/** Enden innerhalb dieser Entfernung (m) gelten als verbunden. */
const SNAP = 1.5;

const index = JSON.parse(readFileSync('public/world/index.json', 'utf8')) as WorldIndex;
const nodes = new Map<string, { x: number; z: number; links: Map<string, number> }>();
const keyOf = (x: number, z: number) => `${Math.round(x / SNAP)}_${Math.round(z / SNAP)}`;
const nodeAt = (x: number, z: number): string => {
  const [i, j] = [Math.round(x / SNAP), Math.round(z / SNAP)];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (nodes.has(`${i + a}_${j + b}`)) return `${i + a}_${j + b}`;
  const key = keyOf(x, z);
  nodes.set(key, { x, z, links: new Map() });
  return key;
};
for (const { id } of index.tiles) {
  const tile = JSON.parse(readFileSync(`public/world/tiles/${id}/tile.json`, 'utf8')) as Tile;
  for (const road of tile.roads) {
    if (!DRIVABLE.has(road.cls)) continue;
    for (let i = 1; i < road.line.length; i++) {
      const [ax, , az] = road.line[i - 1]!;
      const [bx, , bz] = road.line[i]!;
      const [a, b] = [nodeAt(ax, az), nodeAt(bx, bz)];
      if (a === b) continue;
      const length = Math.hypot(bx - ax, bz - az);
      nodes.get(a)!.links.set(b, length);
      nodes.get(b)!.links.set(a, length);
    }
  }
}

function search(from: string): Map<string, { cost: number; via: string | null }> {
  const found = new Map([[from, { cost: 0, via: null as string | null }]]);
  const open = new Set([from]);
  while (open.size > 0) {
    let best = '';
    for (const k of open) if (best === '' || found.get(k)!.cost < found.get(best)!.cost) best = k;
    open.delete(best);
    const { cost } = found.get(best)!;
    for (const [to, length] of nodes.get(best)!.links) {
      if (cost + length < (found.get(to)?.cost ?? Infinity)) {
        found.set(to, { cost: cost + length, via: best });
        open.add(to);
      }
    }
  }
  return found;
}

const [sx, , sz] = start.position as [number, number, number];
const near = [...nodes].sort(([, a], [, b]) => Math.hypot(a.x - sx, a.z - sz) - Math.hypot(b.x - sx, b.z - sz))[0]![0];
const found = search(near);
let [end, best] = [near, 0];
for (const [key, { cost }] of found) if (cost > best) [end, best] = [key, cost];
const route: [number, number][] = [];
for (let k: string | null = end; k; k = found.get(k)!.via) {
  const { x, z } = nodes.get(k)!;
  route.unshift([Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
}
writeFileSync('data/route.json', `${JSON.stringify(route)}\n`);
console.log(`${route.length} Punkte, ${best.toFixed(0)} m, von ${route[0]} nach ${route.at(-1)}; ${found.size} von ${nodes.size} Punkten erreichbar`);
