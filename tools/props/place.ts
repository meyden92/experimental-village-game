/**
 * Stattet alle Grundstücke und Straßen aus: npm run props → public/props/<Kachel>.json
 * Mit --area x0,z0,x1,z1 nur einen Ausschnitt, zum Ausprobieren.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Hand } from './curated.ts';
import { fenceYards } from './fences.ts';
import { Land } from './land.ts';
import { Plan } from './plan.ts';
import { furnishStreets } from './streets.ts';
import { furnishYards, keepFacadesClear } from './yards.ts';

const { values } = parseArgs({ options: { area: { type: 'string' }, out: { type: 'string', default: 'public/props' } } });
const area = values.area?.split(',').map(Number) as [number, number, number, number] | undefined;

const start = performance.now();
const step = (name: string): void => console.log(`${((performance.now() - start) / 1000).toFixed(1)} s  ${name}`);

const land = new Land(area);
step(`${land.tiles.size} Kacheln, ${land.yards.length} Höfe`);
const plan = new Plan(land);
const hand = new Hand(plan);
fenceYards(plan, (x, z) => hand.allowsFence(x, z));
step(`${plan.fences.length} Zaunstücke`);
keepFacadesClear(plan);
hand.place();
step(`${hand.placePools()} Becken aus dem Luftbild`);
furnishStreets(plan);
step(`${plan.items.length} Gegenstände an Straßen und Toren`);
furnishYards(plan, hand.yards);
step(`${plan.items.length} Gegenstände mit den Höfen`);

const tiles = plan.tiles();
if (!area) rmSync(values.out, { recursive: true, force: true });
mkdirSync(values.out, { recursive: true });
for (const [id, tile] of tiles) writeFileSync(`${values.out}/${id}.json`, JSON.stringify(tile));
// Das Spiel fragt nur nach Dateien, die es gibt, und malt alle Beschriftungen auf eine Textur.
const texts = [...new Set(plan.signs.map((s) => `${s.kind}:${s.text}`))].sort();
writeFileSync(`${values.out}/index.json`, JSON.stringify({ tiles: [...tiles.keys()].sort(), texts }));
step(`${tiles.size} Dateien, ${plan.items.length} Gegenstände, ${plan.signs.length} Schilder`);
