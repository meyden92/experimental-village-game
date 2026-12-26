/**
 * Hochspannungsmasten aus OpenStreetMap mit Bodenhöhe und Richtung: node tools/props/pylons.ts → src/props/pylons.json
 * Jeder Punkt einer Leitung ist ein Mast. Außerhalb der Kacheln gilt die Höhe des letzten bekannten Mastes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { TILE_SIZE, tileId } from '../../src/world/grid.ts';
import type { WorldIndex } from '../../src/world/schema.ts';
import { decodeTerrain, sampleTerrain } from '../../src/world/terrain.ts';
import type { Vec } from './land.ts';
import type { OsmObject } from './streets.ts';

/** So weit (m) um den Ortskern stehen Masten. Dahinter verschluckt sie der Dunst. */
const REACH = 5000;
/** Kurze Stücke gehören zum Umspannwerk, nicht zur Freileitung. */
const SHORTEST = 10;

const index = JSON.parse(readFileSync('public/world/index.json', 'utf8')) as WorldIndex;
const entries = new Map(index.tiles.map((entry) => [entry.id, entry]));
const osm = JSON.parse(readFileSync('data/props/osm.json', 'utf8')) as OsmObject[];

function groundAt([x, z]: Vec): number | null {
  const entry = entries.get(tileId({ ix: Math.floor(x / TILE_SIZE), iz: Math.floor(z / TILE_SIZE) }));
  if (!entry) return null;
  const file = readFileSync(`public/world/tiles/${entry.id}/terrain.bin`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  return sampleTerrain(decodeTerrain(bytes, index), entry, x, z);
}

const at: Vec[] = [];
const lines = osm.filter((o) => o.kind === 'power_line' && o.points.length >= SHORTEST).map(({ points }) =>
  points.filter((p) => Math.hypot(...p) < REACH).map((p) => {
    const known = at.findIndex((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1);
    return known >= 0 ? known : at.push(p) - 1;
  }),
);
const heights = at.map(groundAt);
const towers = at.map(([x, z], i) => {
  const line = lines.find((l) => l.includes(i))!;
  const k = line.indexOf(i);
  // Ohne eigene Kachel zählt der nächste Mast der Leitung, der eine hat.
  const nearest = line.map((j, m) => [Math.abs(m - k), heights[j]] as const).filter(([, y]) => y !== null).sort((a, b) => a[0] - b[0])[0]!;
  const [from, to] = [at[line[k - 1] ?? i]!, at[line[k + 1] ?? i]!];
  // Die Ausleger stehen quer zur Leitung, am Knick in der Winkelhalbierenden.
  const unit = ([u, v]: Vec): Vec => { const l = Math.hypot(u, v) || 1; return [u / l, v / l]; };
  const [before, after] = [unit([x - from[0], z - from[1]]), unit([to[0] - x, to[1] - z])];
  return [x, heights[i] ?? nearest[1]!, z, Math.atan2(before[0] + after[0], before[1] + after[1])].map((v) => Math.round(v * 1000) / 1000);
});
writeFileSync('src/props/pylons.json', `{\n  "towers": [\n    ${towers.map((t) => JSON.stringify(t)).join(',\n    ')}\n  ],\n  "lines": ${JSON.stringify(lines)}\n}\n`);
console.log(`${towers.length} Masten, ${lines.length} Leitungen`);
