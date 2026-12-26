/**
 * Sucht Zäune an Stellen, an denen keiner stehen kann: npm run props:zaeune
 * Liest public/props und die Welt, ändert nichts. Endet mit Fehler, wenn etwas gefunden wird.
 * Von Hand nach dem Luftbild gesetzte Zäune (data/props) sind ausgenommen.
 */
import { readdirSync, readFileSync } from 'node:fs';
import type { TileProps } from '../../src/props/format.ts';
import { FenceRules, TOLERANCE, type Wrong } from './fence-rules.ts';
import { Land, type Vec } from './land.ts';

const rules = new FenceRules(new Land());
const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const key = (...v: number[]): string => v.map((n) => n.toFixed(2)).join(' ');
const byHand = new Set<string>();
for (const file of readdirSync('data/props').filter((f) => f.endsWith('.json'))) {
  const { fences } = json(`data/props/${file}`) as { fences?: { a: Vec; b: Vec }[] };
  for (const { a, b } of fences ?? []) byHand.add(key(...a, ...b));
}

const found = new Map<Wrong, { count: number; metres: number; examples: string[] }>();
let total = 0;
for (const file of readdirSync('public/props').filter((f) => f !== 'index.json')) {
  const props = json(`public/props/${file}`) as TileProps;
  for (const [panel, , x1, z1, x2, z2] of props.fences) {
    total++;
    if (byHand.has(key(x1, z1, x2, z2))) continue;
    for (const [wrong, metres] of rules.split([x1, z1], [x2, z2]).bad) {
      if (metres <= TOLERANCE) continue;
      const row = found.get(wrong) ?? found.set(wrong, { count: 0, metres: 0, examples: [] }).get(wrong)!;
      row.count++;
      row.metres += metres;
      row.examples.push(`${props.models[panel]} ${((x1 + x2) / 2).toFixed(1)}/${((z1 + z2) / 2).toFixed(1)}, ${metres.toFixed(1)} m`);
    }
  }
}
console.log(`${total} Zaunstücke, davon ${byHand.size} von Hand gesetzt`);
for (const [wrong, { count, metres, examples }] of found) console.log(`${wrong}: ${count} Stücke, ${metres.toFixed(0)} m\n    ${examples.slice(0, 10).join('\n    ')}`);
if (found.size > 0) process.exitCode = 1;
