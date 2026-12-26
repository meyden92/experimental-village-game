/**
 * Sucht im ganzen Ort Fehler an den Anschlüssen: node tools/houses/joints.ts [--id …]
 *
 * zipfel: dünne, haushohe Wand an einer Hausecke. schief: Dachkante läuft nicht parallel zur Wand.
 * nachbar: Überstand steckt in einem anderen Haus. ohneDach: Wand, über der kein Dach liegt.
 * ungleich: Dächer in einer Flucht mit anderer Deckung oder Höhe.
 */
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { centerOf, frontOf, inside, planesOf, siteOf, type P2 } from '../../src/houses/context.ts';
import { roofFor } from '../../src/houses/house.ts';
import { planHouse, repaired, type Override, type Plan } from '../../src/houses/plan.ts';
import { withoutFins } from '../../src/houses/repair.ts';
import { onWall, topAt } from '../../src/houses/walls.ts';
import type { Building, Tile, WorldIndex } from '../../src/world/schema.ts';

const json = async <T>(path: string): Promise<T> => JSON.parse(await readFile(path, 'utf8')) as T;
const AROUND = 60;

const { values } = parseArgs({ options: { id: { type: 'string' } } });
const overrides = await json<Record<string, Override>>('data/houses.json');
const landmarks = new Set(Object.keys(await json<object>('data/landmarks.json')));
const index = await json<WorldIndex>('public/world/index.json');
const tiles = new Map<string, Tile>();
for (const { id } of index.tiles) {
  const tile = await json<Tile>(`public/world/tiles/${id}/tile.json`).catch(() => null);
  if (tile) tiles.set(id, tile);
}

const found = new Map<string, { id: string; size: number; at: P2 }[]>();
const report = (kind: string, { id }: Building, size: number, x: number, z: number) => {
  const list = found.get(kind) ?? [];
  list.push({ id, size, at: [x, z] });
  found.set(kind, list);
};
const plans = new Map<string, Plan>();
const twins: [Building, string][] = [];
let count = 0;

for (const [key, tile] of tiles) {
  const [ix, iz] = key.split('_').map(Number) as [number, number];
  const near = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dz) => tiles.get(`${ix + dx}_${iz + dz}`) ?? []));
  const roads = near.flatMap((t) => t.roads);
  for (const raw of tile.buildings) {
    if (landmarks.has(raw.id) || (values.id && !raw.id.includes(values.id))) continue;
    count++;
    const override = overrides[raw.id];
    const building = repaired(raw, override);
    const [cx, cz] = centerOf(building);
    const around = near.flatMap((t) => t.buildings).filter((b) => b.footprint.some(([x, z]) => Math.hypot(x - cx, z - cz) < AROUND));
    const site = siteOf(building, around, override?.front ?? frontOf(building, roads));
    const plan = planHouse(building, site, override);
    // Quergiebel enden mit Absicht im Dach ihres Hauses, Balkone haben keins.
    if (plan.attached) continue;
    plans.set(raw.id, plan);
    if (site.twin) twins.push([building, site.twin.building.id]);
    if (withoutFins(building) !== building) report('zipfel', building, 0, cx, cz);

    const { planes } = roofFor(plan, site);
    if (plan.style.type !== 'carport') {
      for (const wall of plan.walls) {
        let bare = 0;
        let spot: P2 = [0, 0];
        for (let u = 0.1; u < wall.length; u += 0.1) {
          const top = topAt(wall, u);
          const covered = [0.12, -0.12].some((out) => {
            const [x, , z] = onWall(wall, u, top, out);
            return planes.some((p) => inside(p.edges.map(({ a0 }): P2 => [a0[0], a0[2]]), x, z));
          });
          if (covered) continue;
          bare += 0.1;
          const [x, , z] = onWall(wall, u, top);
          spot = [x, z];
        }
        if (bare > 0.5) report('ohneDach', building, bare, ...spot);
      }
    }
    for (const { edges } of planes) {
      for (const { a, b, a0, b0, out, overhang } of edges) {
        if (overhang < 0.15 || Math.hypot(b0[0] - a0[0], b0[2] - a0[2]) < 0.5) continue;
        const far = (p: readonly number[], q: readonly number[]) => (p[0]! - q[0]!) * out[0] + (p[2]! - q[2]!) * out[1];
        const skew = Math.abs(far(a, a0) - far(b, b0));
        if (skew > 0.06) report('schief', building, skew, a[0], a[2]);
        let hidden = 0;
        for (let t = 0.05; t < 1; t += 0.1) {
          const x = a[0] + (b[0] - a[0]) * t - out[0] * 0.12;
          const z = a[2] + (b[2] - a[2]) * t - out[1] * 0.12;
          const y = a[1] + (b[1] - a[1]) * t;
          if (around.some((o) => o.id !== raw.id && o.kind !== 'structure' && o.baseY < y && inside(o.footprint, x, z) && planesOf(o).some((p) => inside(p.flat, x, z) && p.height(x, z) > y + 0.1))) hidden++;
        }
        if (hidden > 1) report('nachbar', building, (hidden / 10) * Math.hypot(b[0] - a[0], b[2] - a[2]), a[0], a[2]);
      }
    }
  }
}
for (const [building, lead] of twins) {
  const [own, other] = [plans.get(building.id)!, plans.get(lead)];
  if (other && (own.style.roof !== other.style.roof || own.style.roofLayer !== other.style.roofLayer || own.style.eave !== other.style.eave)) report('ungleich', building, 0, ...centerOf(building));
}

console.log(`${count} Gebäude, davon ${twins.length} unter einem gemeinsamen Dach`);
for (const [kind, list] of found) {
  console.log(`\n${kind}: ${list.length} Stellen`);
  for (const { id, size, at } of list.sort((a, b) => b.size - a.size).slice(0, 12)) console.log(`  ${id} ${size.toFixed(2)} m bei ${at.map((v) => v.toFixed(1)).join('/')}`);
}
