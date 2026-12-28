/**
 * Stattet alle Grundstücke und Straßen aus: npm run props → public/props/<Kachel>.json
 * Mit --area x0,z0,x1,z1 nur einen Ausschnitt, zum Ausprobieren.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { openYards } from './access.ts';
import { Hand } from './curated.ts';
import { fenceStreetFronts, fenceYards } from './fences.ts';
import { writeLamps } from './lamps.ts';
import { Land } from './land.ts';
import { dropLoose } from './loose.ts';
import { separate } from './overlaps.ts';
import { Parked } from './parked.ts';
import { Plan } from './plan.ts';
import { StreetFronts } from './street-fronts.ts';
import { furnishStreets } from './streets.ts';
import { growWeeds } from './weeds.ts';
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
const guessed = new Set(plan.fences);
keepFacadesClear(plan);
hand.place();
const byHand = new Set(plan.fences.filter((fence) => !guessed.has(fence)));
const parked = new Parked();
const isSurveyed = (x: number, z: number): boolean => hand.isSurveyed(x, z);
step(`${parked.place(plan, guessed, isSurveyed)} parkende Autos aus dem Luftbild`);
step(`${fenceStreetFronts(plan, new StreetFronts(land), (x, z) => hand.allowsFront(x, z))} Zaunstücke an Straßen in erfassten Blöcken`);
step(`${hand.placePools()} Becken aus dem Luftbild`);
furnishStreets(plan, isSurveyed, (x, z) => parked.covers(x, z));
step(`${plan.items.length} Gegenstände an Straßen und Toren`);
step(`${plan.wires.length} Leitungen zwischen Masten`);
furnishYards(plan, hand.yards, isSurveyed, (x, z) => parked.covers(x, z));
step(`${plan.items.length} Gegenstände mit den Höfen`);
step(`${separate(plan, hand.items)} Gegenstände weggenommen, die in anderen steckten`);
const access = openYards(plan);
step(`${access.yards} Höfe geprüft, ${access.opened} Löcher in Zäune gemacht, ${access.closed.length} Flächen ohne Zugang`);
for (const { yard, area: size, at } of access.closed) console.log(`  zu: Hof ${yard}, ${size.toFixed(0)} m² bei ${at.join(', ')}`);
const loose = dropLoose(plan, hand.items, byHand);
step(`${loose.gates} Torflügel und ${loose.fences} Zaunreste ohne Anschluss weggenommen`);
step(`${growWeeds(plan)} Büschel Unkraut an Zäunen`);

const tiles = plan.tiles();
if (!area) rmSync(values.out, { recursive: true, force: true });
mkdirSync(values.out, { recursive: true });
for (const [id, tile] of tiles) writeFileSync(`${values.out}/${id}.json`, JSON.stringify(tile));
// Das Spiel fragt nur nach Dateien, die es gibt, und malt alle Beschriftungen auf eine Textur.
const texts = [...new Set(plan.signs.map((s) => `${s.kind}:${s.text}`))].sort();
writeFileSync(`${values.out}/index.json`, JSON.stringify({ tiles: [...tiles.keys()].sort(), texts }));
step(`${tiles.size} Dateien, ${plan.items.length} Gegenstände, ${plan.signs.length} Schilder`);
if (values.out === 'public/props' && !area) step(`${writeLamps(values.out)} Laternen in public/night`);
