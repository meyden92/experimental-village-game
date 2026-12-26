/**
 * Gibt den Rohbau von Neuburger Straße 19a und ihrer Garage aus dem Häuser-Generator aus,
 * damit tools/yard/house/build.py in Blender darauf weiterbaut.
 * Aufruf: node tools/yard/house/export.ts <Ziel.json>
 */
import { readFile, writeFile } from 'node:fs/promises';
import { frontOf, siteOf } from '../../../src/houses/context.ts';
import { buildHouse, roofFor } from '../../../src/houses/house.ts';
import { parseKit } from '../../../src/houses/kit.ts';
import { LAYER_NAMES, LAYERS } from '../../../src/houses/layers.ts';
import { MeshBuilder } from '../../../src/houses/mesh.ts';
import { holeOf, planHouse, type Override } from '../../../src/houses/plan.ts';
import type { Tile } from '../../../src/world/schema.ts';

const TILES = ['-3_-2', '-3_-3', '-2_-2', '-2_-3'];
const HOUSES = ['DEBY_LOD2_3961925', 'DEBY_LOD2_3962420'];

const target = process.argv[2];
if (!target) throw new Error('Zieldatei fehlt');
const bin = await readFile('public/houses/kit.bin');
const kit = parseKit(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);
const overrides = JSON.parse(await readFile('data/houses.json', 'utf8')) as Record<string, Override>;
const tiles = await Promise.all(TILES.map(async (id) => JSON.parse(await readFile(`public/world/tiles/${id}/tile.json`, 'utf8')) as Tile));
const all = tiles.flatMap((t) => t.buildings);
const roads = tiles.flatMap((t) => t.roads);

const houses = HOUSES.map((id) => {
  const building = all.find((b) => b.id === id)!;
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
