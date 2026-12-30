/**
 * Gibt den Rohbau der Häuser eines Modells aus src/yard/models.ts aus dem Häuser-Generator aus,
 * damit tools/yard/house/build.py in Blender darauf weiterbaut.
 * Aufruf: node tools/yard/house/export.ts <Modell> <Ziel.json>
 */
import { readFile, writeFile } from 'node:fs/promises';
import { frontOf, siteOf } from '../../../src/houses/context.ts';
import { buildHouse, roofFor } from '../../../src/houses/house.ts';
import { parseKit } from '../../../src/houses/kit.ts';
import { LAYER_NAMES, LAYERS } from '../../../src/houses/layers.ts';
import { MeshBuilder } from '../../../src/houses/mesh.ts';
import { holeOf } from '../../../src/houses/placing.ts';
import { planHouse, repaired, withNumbers, type Override } from '../../../src/houses/plan.ts';
import { YARD_MODELS } from '../../../src/yard/models.ts';
import type { Tile } from '../../../src/world/schema.ts';

const TILES = ['-3_-2', '-3_-3', '-2_-2', '-2_-3'];

const [name = '', target] = process.argv.slice(2);
const ids = YARD_MODELS[name];
if (!ids || !target) throw new Error('Aufruf: export.ts <Modell aus src/yard/models.ts> <Ziel.json>');
const bin = await readFile('public/houses/kit.bin');
const kit = parseKit(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);
const overrides = withNumbers(JSON.parse(await readFile('data/houses.json', 'utf8')) as Record<string, Override>, JSON.parse(await readFile('data/house-numbers.json', 'utf8')) as Record<string, string>);
const tiles = await Promise.all(TILES.map(async (id) => JSON.parse(await readFile(`public/world/tiles/${id}/tile.json`, 'utf8')) as Tile));
const all = tiles.flatMap((t) => t.buildings);
const roads = tiles.flatMap((t) => t.roads);

const houses = ids.map((id) => {
  const building = repaired(all.find((b) => b.id === id)!, overrides[id]);
  const site = siteOf(building, all, overrides[id]?.front ?? frontOf(building, roads));
  const plan = planHouse(building, site, overrides[id]);
  // Ziegel baut Blender selbst.
  plan.style.realTiles = false;
  const mesh = new MeshBuilder([0, 0], true);
  buildHouse(mesh, plan, site, kit, 'near');
  const { position, uv, color, surface, index } = mesh.finish();
  const meters = Array.from(uv);
  for (let i = 0; i < meters.length / 2; i++) {
    const [su, sv] = LAYERS[LAYER_NAMES[surface[i * 4]!]!];
    meters[i * 2]! *= su;
    meters[i * 2 + 1]! *= sv;
  }
  const { planes, thickness } = roofFor(plan, site);
  return {
    id,
    base: plan.base,
    floor: plan.floor,
    style: plan.style,
    footprint: building.footprint,
    items: plan.items,
    walls: plan.walls.map((w, i) => ({ ...w, holes: plan.items.filter((o) => o.wall === i).map((o) => ({ kind: o.kind, ...holeOf(o) })) })),
    thickness,
    groups: mesh.groups,
    roof: planes.map(({ n, e, s, v0, slope, edges }) => ({ n, e, s, v0, slope, edges })),
    mesh: { position: Array.from(position), uv: meters, color: Array.from(color), surface: Array.from(surface), index: Array.from(index) },
  };
});
await writeFile(target, JSON.stringify({ layers: LAYER_NAMES, houses }));
console.log(houses.map((h) => `${h.id}: ${h.mesh.index.length / 3} Dreiecke, ${h.walls.length} Wände, ${h.roof.length} Dachflächen`).join('\n'));
