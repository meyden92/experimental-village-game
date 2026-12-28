/**
 * Ergänzt Plattenwege zur Haustür und schmale Beete an der Straße: node tools/survey/vorgaerten.ts → data/survey/vorgaerten.json
 *
 * Geprüft werden die Wohnhäuser aller Blöcke, je Block in einem eigenen Prozess, weil das ganze Dorf nicht in den Speicher passt. Wo von der Haustür kein Belag zur Straße führt, sucht das Werkzeug
 * den kürzesten Weg zur Einfahrt oder zum Gehweg und folgt dabei hellen, nicht grünen Stellen im Luftbild.
 * Etwa die Hälfte der Häuser bekommt an der Straßenseite ein Staudenbeet mit niedrigen Büschen. Was im Luftbild klar
 * Rasen ist, bleibt Rasen. Nach neuen Blöcken oder geänderten Häusern neu starten; der Hof der 19a (Block 1) bleibt außen vor.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { EndType, inflatePathsD, JoinType } from 'clipper2-ts';
import sharp from 'sharp';
import { applyFieldKinds } from '../../src/fields/margin.ts';
import { houseBeds } from '../../src/ground/house-beds.ts';
import { buildKinds, fillRing, hash, KIND, type Kind } from '../../src/ground/kinds.ts';
import { buildRoadField, edgesAt } from '../../src/ground/roads.ts';
import { applySurveyKinds, insideSurvey, ROAD_PARTS } from '../../src/ground/survey-kinds.ts';
import { centerOf, frontOf, siteOf } from '../../src/houses/context.ts';
import { frontDoorOf } from '../../src/houses/house.ts';
import { isResidential, planHouse, repaired, withNumbers, type Override } from '../../src/houses/plan.ts';
import { expandFence, expandItem, type TileProps } from '../../src/props/format.ts';
import { clearRoads } from '../../src/world/clear-roads.ts';
import { withExtraBuildings } from '../../src/world/extra-buildings.ts';
import { GROUND_PIXELS as N, TILE_SIZE } from '../../src/world/grid.ts';
import type { Building, Plot, Tile, WorldIndex } from '../../src/world/schema.ts';
import { distanceToLine, inRing, surveyRoads, withSurvey } from '../../src/world/survey.ts';
import { decodeTerrain } from '../../src/world/terrain.ts';
import { YARD_MODELS } from '../../src/yard/models.ts';

const OUT = 'data/survey/vorgaerten.json';
/** Von Hand erfasste Blöcke, zusammen gerechnet; alle anderen folgen einzeln nach ihrem Umriss in data/bloecke.json. */
const BLOCKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 28, 29];
/** Nummer des Blocks, den dieser Prozess rechnet; 0 für die erfassten, leer im Hauptprozess */
const PART = process.env.VORGAERTEN_BLOCK;
const WORLD = 'public/world';
/** Rasterweite in m, wie Bodenkarte und Luftbild */
const CELL = TILE_SIZE / N;
/** Breite eines Plattenwegs in m */
const WIDTH = 1.2;
/** Liegt Belag so nah (m) vor der Tür, gibt es schon einen Weg. */
const AT_DOOR = 1.3;
/** Längere Wege (m) gibt es vor diesen Häusern nicht. */
const LONGEST = 28;
/** Anteil der Häuser mit Beet an der Straße */
const SHARE = 0.5;

type Point = [number, number];
interface Item { id: string; kind: string; owner: 'boden'; ring?: Point[]; at?: Point; d?: number; h?: number; ground?: string; source: string; note: string }
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const save = (bounds: number[], items: Item[]) =>
  writeFileSync(OUT, `{"block":"Vorgärten","name":"Wege zur Haustür und Beete an der Straße, erzeugt von tools/survey/vorgaerten.ts","bounds":${JSON.stringify(bounds)},"items":[\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]}\n`);
const round = (v: number): number => Math.round(v * 100) / 100;

const village = json<{ nr: number; ring: Point[] }[]>('data/bloecke.json');
const partFile = (nr: number): string => `${tmpdir()}/vorgaerten-${nr}.json`;
if (PART === undefined) {
  // Die eigene alte Fassung darf nicht mitrechnen.
  save([0, 0, 0, 0], []);
  const found = new Map<string, Item>();
  for (const nr of [0, ...village.map((b) => b.nr).filter((nr) => nr !== 1 && !BLOCKS.includes(nr))]) {
    console.log(nr ? `Block ${nr}` : 'Erfasste Blöcke');
    const { status } = spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, VORGAERTEN_BLOCK: String(nr) } });
    if (status) process.exit(status);
    for (const item of json<Item[]>(partFile(nr))) if (!found.has(item.id)) found.set(item.id, item);
  }
  const all = [...found.values()], spots = all.flatMap(({ at, ring }) => (at ? [at] : ring!));
  const [xs, zs] = [spots.map((p) => p[0]).sort((a, b) => a - b), spots.map((p) => p[1]).sort((a, b) => a - b)];
  save([Math.floor(xs[0]!), Math.floor(zs[0]!), Math.ceil(xs.at(-1)!), Math.ceil(zs.at(-1)!)], all);
  process.exit(0);
}
const own = village.find((b) => b.nr === Number(PART))?.ring;

const index = json<WorldIndex>(`${WORLD}/index.json`);
const surveyed = BLOCKS.map((b) => json<{ bounds: number[] }>(`data/survey/block-${b}.json`).bounds as [number, number, number, number]);
const first = json<{ bounds: number[] }>('data/survey/block-1.json').bounds as [number, number, number, number];
const within = ([x0, z0, x1, z1]: readonly number[], x: number, z: number): boolean => x >= x0! && z >= z0! && x <= x1! && z <= z1!;
const overrides = withNumbers(json<Record<string, Override>>('data/houses.json'), json<Record<string, string>>('data/house-numbers.json'));
const landmarks = json<object>('data/landmarks.json');
const byHand = new Set<string>(Object.values(YARD_MODELS).flat());
const names = index.groundClasses;

/** Alles, was eine Kachel zur Suche beiträgt */
interface Sheet {
  tile: Tile;
  kinds: Uint8Array;
  /** 1 Haus oder Hecke, 2 Zaun, 3 Strauch, Stamm oder Gegenstand: Um die wächst ein Beet herum. */
  block: Uint8Array;
  /** 1 Fahrbahn und Gehweg, 2 Linie einer Zufahrt, die im Boden nicht als Belag liegt: dort kein Beet */
  road: Uint8Array;
  aerial: Uint8Array;
}
const raw = new Map(index.tiles.map((entry) => {
  const heights = decodeTerrain(new Uint8Array(readFileSync(`${WORLD}/tiles/${entry.id}/terrain.bin`)).buffer, index);
  return [entry.id, { heights, entry, tile: withExtraBuildings(json<Tile>(`${WORLD}/tiles/${entry.id}/tile.json`), heights, entry) }] as const;
}));
/** Rechtecke, in denen gesucht wird: die erfassten Blöcke oder um die Häuser des einen Blocks */
const areas: (readonly [number, number, number, number])[] = own
  ? [...raw.values()].flatMap(({ tile }) => {
    const spots = tile.buildings.filter((b) => b.number).map(centerOf).filter(([x, z]) => inRing(x, z, own));
    const [xs, zs] = [spots.map((p) => p[0]), spots.map((p) => p[1])];
    return spots.length ? [[Math.min(...xs) - 1, Math.min(...zs) - 1, Math.max(...xs) + 1, Math.max(...zs) + 1] as const] : [];
  })
  : surveyed;
const wanted = (x: number, z: number): boolean => (own ? inRing(x, z, own) && !surveyed.some((a) => within(a, x, z)) : surveyed.some((a) => within(a, x, z)));
if (!areas.length) {
  writeFileSync(partFile(Number(PART)), '[]');
  process.exit(0);
}
const HARD = new Set((['asphalt', 'pavers', 'pavers-red', 'pavers-bone', 'slabs', 'gravel', 'gravel-fine', 'gravel-dark', 'gravel-white', 'clay', 'tartan'] satisfies Kind[]).map((kind) => KIND[kind]));
const GREEN = new Set((['lawn', 'meadow'] satisfies Kind[]).map((kind) => KIND[kind]));

async function sheetOf(id: string): Promise<Sheet | null> {
  const found = raw.get(id);
  if (!found) return null;
  const { entry, heights } = found;
  const [x0, z0] = [entry.ix * TILE_SIZE, entry.iz * TILE_SIZE];
  const tile = withSurvey(clearRoads(found.tile, heights, entry), heights, entry);
  const around = [-1, 0, 1].flatMap((dz) => [-1, 0, 1].flatMap((dx) => raw.get(`${entry.ix + dx}_${entry.iz + dz}`)?.tile ?? []));
  const field = buildRoadField(surveyRoads(around.flatMap((t) => t.roads)), entry, ROAD_PARTS);
  const classes = new Uint8Array(await sharp(`${WORLD}/tiles/${id}/ground.png`).greyscale().raw().toBuffer());
  const aerial = new Uint8Array(await sharp(`${WORLD}/tiles/${id}/aerial.webp`).removeAlpha().resize(N, N).raw().toBuffer());
  const file = `public/props/${id}.json`;
  const props = existsSync(file) ? json<TileProps>(file) : null;
  const building = names.indexOf('building');
  const kinds = buildKinds(classes, names, tile.plots, entry, null);
  houseBeds(kinds, classes, building, tile.plots, props, entry, insideSurvey);
  applyFieldKinds(kinds, entry);
  applySurveyKinds(kinds, entry);

  const block = new Uint8Array(N * N), road = new Uint8Array(N * N);
  const disc = (x: number, z: number, r: number, value: number) => {
    const [cx, cz, reach] = [(x - x0) / CELL, (z - z0) / CELL, r / CELL];
    for (let j = Math.max(0, Math.floor(cz - reach)); j <= Math.min(N - 1, cz + reach); j++) {
      for (let i = Math.max(0, Math.floor(cx - reach)); i <= Math.min(N - 1, cx + reach); i++) {
        if (Math.hypot(i + 0.5 - cx, j + 0.5 - cz) <= reach && !(block[j * N + i]! & 1)) block[j * N + i] = value;
      }
    }
  };
  const line = (ax: number, az: number, bx: number, bz: number, r: number, value: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2));
    for (let k = 0; k <= n; k++) disc(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, r, value);
  };
  for (const { footprint } of around.flatMap((t) => t.buildings)) fillRing(footprint, x0, z0, 1 / CELL, N, (i) => { block[i] = 1; });
  for (const { line: points, w } of tile.hedges) points.forEach((p, i) => i && line(points[i - 1]![0], points[i - 1]![2], p[0], p[2], w / 2 + 0.25, 1));
  for (const tree of tile.trees) disc(tree.x, tree.z, tree.type === 'shrub' ? tree.r * 0.8 : 0.7, 3);
  for (const row of props?.items ?? []) {
    const { x, z } = expandItem(props!, row);
    disc(x, z, 0.6, 3);
  }
  for (const row of props?.fences ?? []) for (const { x, z, yaw, length, span } of expandFence(props!, row)) if (span) line(x, z, x + Math.cos(yaw) * length * 2.5, z - Math.sin(yaw) * length * 2.5, 0.2, 2);
  if (field) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (edgesAt(field, entry, x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL).paved < 0) road[j * N + i] = 1;
  for (const { line: points, width, cls } of tile.roads) {
    if (cls !== 'service') continue;
    points.slice(1).forEach((b, k) => {
      const a = points[k]!;
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / CELL)), reach = Math.ceil((width / 2 + 0.3) / CELL);
      for (let t = 0; t <= n; t++) {
        const [cx, cz] = [Math.floor((a[0] + ((b[0] - a[0]) * t) / n - x0) / CELL), Math.floor((a[2] + ((b[2] - a[2]) * t) / n - z0) / CELL)];
        for (let j = Math.max(0, cz - reach); j <= Math.min(N - 1, cz + reach); j++) for (let i = Math.max(0, cx - reach); i <= Math.min(N - 1, cx + reach); i++) if (Math.hypot(i - cx, j - cz) <= reach) road[j * N + i] ||= 2;
      }
    });
  }
  return { tile, kinds, block, road, aerial };
}

// Ein großes Blatt über alle Blöcke
const M = 60;
const [X0, Z0] = [Math.floor((Math.min(...areas.map((a) => a[0])) - M) / TILE_SIZE), Math.floor((Math.min(...areas.map((a) => a[1])) - M) / TILE_SIZE)];
const [X1, Z1] = [Math.floor((Math.max(...areas.map((a) => a[2])) + M) / TILE_SIZE), Math.floor((Math.max(...areas.map((a) => a[3])) + M) / TILE_SIZE)];
const [W, H] = [(X1 - X0 + 1) * N, (Z1 - Z0 + 1) * N];
const [kinds, block, road] = [new Uint8Array(W * H), new Uint8Array(W * H), new Uint8Array(W * H)];
const aerial = new Uint8Array(W * H * 3);
const plots = new Map<string, Plot>();
const trees: { x: number; z: number }[] = [];
for (let iz = Z0; iz <= Z1; iz++) {
  for (let ix = X0; ix <= X1; ix++) {
    const box = [ix * TILE_SIZE - M, iz * TILE_SIZE - M, (ix + 1) * TILE_SIZE + M, (iz + 1) * TILE_SIZE + M] as const;
    if (!areas.some((a) => a[0] < box[2] && a[2] > box[0] && a[1] < box[3] && a[3] > box[1])) continue;
    const sheet = await sheetOf(`${ix}_${iz}`);
    if (!sheet) continue;
    for (const plot of sheet.tile.plots) plots.set(plot.id, plot);
    trees.push(...sheet.tile.trees);
    for (let j = 0; j < N; j++) {
      const at = ((iz - Z0) * N + j) * W + (ix - X0) * N;
      kinds.set(sheet.kinds.subarray(j * N, (j + 1) * N), at);
      block.set(sheet.block.subarray(j * N, (j + 1) * N), at);
      road.set(sheet.road.subarray(j * N, (j + 1) * N), at);
      aerial.set(sheet.aerial.subarray(j * N * 3, (j + 1) * N * 3), at * 3);
    }
  }
}
const cellOf = (x: number, z: number): number => Math.floor((z - Z0 * TILE_SIZE) / CELL) * W + Math.floor((x - X0 * TILE_SIZE) / CELL);
const spotOf = (cell: number): Point => [X0 * TILE_SIZE + ((cell % W) + 0.5) * CELL, Z0 * TILE_SIZE + (Math.floor(cell / W) + 0.5) * CELL];

/** 1: von der Straße aus über Belag zu erreichen */
const reached = new Uint8Array(W * H);
{
  const stack: number[] = [];
  for (let i = 0; i < road.length; i++) if (road[i] === 1) { reached[i] = 1; stack.push(i); }
  while (stack.length) {
    const at = stack.pop()!;
    // Zwei Zellen weit, damit eine Fuge in der Bodenkarte nicht trennt
    for (const step of [1, -1, W, -W, 2, -2, 2 * W, -2 * W]) {
      const next = at + step;
      if (reached[next] === 0 && HARD.has(kinds[next]!) && block[next] !== 1) { reached[next] = 1; stack.push(next); }
    }
  }
}
/** Wie grün das Luftbild ist: um 0 Belag, ab etwa 10 Pflanzen */
const greenAt = (cell: number): number => aerial[cell * 3 + 1]! - (aerial[cell * 3]! + aerial[cell * 3 + 2]!) / 2;
const lightAt = (cell: number): number => (aerial[cell * 3]! + aerial[cell * 3 + 1]! + aerial[cell * 3 + 2]!) / 3;

const list = [...plots.values()].map((plot) => {
  const xs = plot.ring.map(([x]) => x), zs = plot.ring.map(([, z]) => z);
  return { plot, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as const };
});
const plotAt = (x: number, z: number): Plot | undefined => list.find(({ plot, box }) => within(box, x, z) && plot.use !== 'road' && plot.use !== 'path' && inRing(x, z, plot.ring))?.plot;

interface House { name: string; id: string; door: Point; out: Point; plot: Plot | undefined; center: Point }
const houses: House[] = [];
let skipped = 0;
for (const { entry: { id, ix, iz } } of raw.values()) {
  if (ix < X0 || ix > X1 || iz < Z0 || iz > Z1) continue;
  const around = [-1, 0, 1].flatMap((dz) => [-1, 0, 1].flatMap((dx) => raw.get(`${ix + dx}_${iz + dz}`)?.tile ?? []));
  const buildings = around.flatMap((t) => t.buildings), roads = around.flatMap((t) => t.roads);
  for (const given of raw.get(id)!.tile.buildings) {
    const [cx, cz] = centerOf(given);
    if (given.id in landmarks || byHand.has(given.id) || within(first, cx, cz) || !wanted(cx, cz)) continue;
    const override = overrides[given.id];
    const building: Building = repaired(given, override);
    const site = siteOf(building, buildings.filter((o) => o.footprint.some(([x, z]) => Math.hypot(x - cx, z - cz) < 60)), override?.front ?? frontOf(building, roads));
    const plan = planHouse(building, site, override);
    if (!isResidential(plan.style) || !(plan.number ?? given.number)) continue;
    const item = frontDoorOf(plan, site);
    if (!item) { skipped++; continue; }
    const wall = plan.walls[item.wall]!;
    const k = Math.max(1, wall.chain.findIndex(([u]) => u >= item.u));
    const [a, b] = [wall.chain[k - 1]!, wall.chain[k] ?? wall.chain[k - 1]!];
    const t = b[0] > a[0] ? (item.u - a[0]) / (b[0] - a[0]) : 0;
    const door: Point = [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    houses.push({ name: `${given.street ?? ''} ${plan.number ?? given.number}`.trim(), id: given.id.slice(-7), door, out: wall.n, plot: plotAt(door[0] + wall.n[0], door[1] + wall.n[1]) ?? plotAt(cx, cz), center: [cx, cz] });
  }
}

const items: Item[] = [];
/** Neue Wege, damit kein Beet darüber liegt */
const paths = new Uint8Array(W * H);
const crossings: string[] = [];
const count = { ok: 0, path: 0, seen: 0, none: 0 };
const without: string[] = [];

/** Kürzester Weg von der Haustür bis zum Belag */
function pathFrom({ door, out, plot }: House): { line: Point[]; bare: number; fences: Point[] } | null {
  const start: Point = [door[0] + out[0] * 0.9, door[1] + out[1] * 0.9];
  const R = Math.ceil(LONGEST / CELL), S = 2 * R + 1;
  const origin = cellOf(...start) - R - R * W;
  const cost = new Float32Array(S * S).fill(Infinity), from = new Int32Array(S * S).fill(-1);
  const done = new Uint8Array(S * S);
  const heap: [number, number][] = [];
  const push = (c: number, at: number) => {
    let i = heap.push([c, at]) - 1;
    while (i && heap[(i - 1) >> 1]![0] > c) { heap[i] = heap[(i - 1) >> 1]!; i = (i - 1) >> 1; }
    heap[i] = [c, at];
  };
  const pop = (): [number, number] => {
    const top = heap[0]!, last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++;
        if (c >= heap.length || heap[c]![0] >= last[0]) break;
        heap[i] = heap[c]!; i = c;
      }
      heap[i] = last;
    }
    return top;
  };
  const world = (at: number) => origin + Math.floor(at / S) * W + (at % S);
  const price = (cell: number): number => {
    if (block[cell]! & 1) return Infinity;
    const [x, z] = spotOf(cell);
    let p = 1;
    if (Math.hypot(x - start[0], z - start[1]) > 0.8) for (const d of [2, -2, 2 * W, -2 * W]) if (block[cell + d]! & 1) p += 2.5;
    if (road[cell] !== 1 && plot && !inRing(x, z, plot.ring) && plotAt(x, z)) p += 6;
    if (kinds[cell] === KIND.water) return Infinity;
    if (!HARD.has(kinds[cell]!)) p *= lightAt(cell) > 105 && greenAt(cell) < 6 ? 0.6 : 1;
    return p + (block[cell] === 2 ? 14 : 0);
  };
  const s = R * S + R;
  cost[s] = 0;
  push(0, s);
  while (heap.length) {
    const [c, at] = pop();
    if (done[at]) continue;
    done[at] = 1;
    const cell = world(at);
    if (reached[cell]) {
      const cells: number[] = [];
      for (let k = at; k >= 0; k = from[k]!) cells.push(world(k));
      cells.reverse();
      const fences = cells.filter((k) => block[k] === 2).map(spotOf);
      const soft = cells.filter((k) => !HARD.has(kinds[k]!));
      const bare = soft.filter((k) => lightAt(k) > 105 && greenAt(k) < 6).length / Math.max(1, soft.length);
      // So weit wie möglich gerade: ein Stück darf höchstens wenig teurer sein als der gefundene Umweg
      const total = (a: number, b: number): number => {
        const [p, q] = [spotOf(cells[a]!), spotOf(cells[b]!)];
        const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / CELL));
        let sum = 0;
        for (let k = 1; k <= n; k++) sum += price(cellOf(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n)) * (Math.hypot(q[0] - p[0], q[1] - p[1]) / n);
        return sum;
      };
      const line: Point[] = [door, start];
      for (let a = 0; a < cells.length - 1;) {
        let b = cells.length - 1;
        while (b > a + 1 && total(a, b) > (cost[relative(cells[b]!)]! - cost[relative(cells[a]!)]!) * 1.12 + 0.3) b--;
        line.push(spotOf(cells[b]!));
        a = b;
      }
      return { line, bare, fences };
    }
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const [i, j] = [(at % S) + dx, Math.floor(at / S) + dz];
        if ((!dx && !dz) || i < 0 || j < 0 || i >= S || j >= S) continue;
        const next = j * S + i;
        const c2 = c + Math.hypot(dx, dz) * CELL * price(world(next));
        if (c2 < cost[next]! && c2 < LONGEST * 3) { cost[next] = c2; from[next] = at; push(c2, next); }
      }
    }
  }
  return null;
  function relative(cell: number): number {
    const d = cell - origin;
    return Math.floor(d / W) * S + (d % W);
  }
}

for (const house of houses) {
  const { door, out, id, name } = house;
  let near = false;
  for (let r = 0.4; r <= AT_DOOR && !near; r += CELL) for (const s of [-0.5, 0, 0.5]) near ||= reached[cellOf(door[0] + out[0] * r - out[1] * s, door[1] + out[1] * r + out[0] * s)] === 1;
  if (near) { count.ok++; continue; }
  const found = pathFrom(house);
  if (!found) { count.none++; without.push(name); continue; }
  const end = found.line.at(-1)!, before = found.line.at(-2)!;
  const long = Math.hypot(end[0] - before[0], end[1] - before[1]) || 1;
  // Ein Stück in den Belag hinein, damit keine Fuge bleibt
  const line = [...found.line.slice(0, -1), [end[0] + ((end[0] - before[0]) / long) * 0.4, end[1] + ((end[1] - before[1]) / long) * 0.4] as Point];
  const ring = inflatePathsD([line.map(([x, y]) => ({ x, y }))], WIDTH / 2, JoinType.Miter, EndType.Butt, 2, 3)[0]!.map(({ x, y }): Point => [round(x), round(y)]);
  const seen = found.bare > 0.6;
  count.path++;
  if (seen) count.seen++;
  items.push({ id: `vg-weg-${id}`, kind: 'surface', owner: 'boden', ring, ground: 'slabs', source: seen ? 'luftbild' : 'vermutung', note: `Plattenweg zur Haustür, ${name}; ${seen ? 'heller Streifen im Luftbild' : 'erfunden'}` });
  if (found.fences.length) crossings.push(`${name}: Zaun bei ${found.fences[0]!.map(round).join(', ')}`);
  const [cx, cz] = [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1]))];
  for (let x = cx - 0.5; x < Math.max(...ring.map((p) => p[0])) + 0.5; x += CELL) for (let z = cz - 0.5; z < Math.max(...ring.map((p) => p[1])) + 0.5; z += CELL) if (inRing(x, z, ring)) paths[cellOf(x, z)] = 1;
}

// Beete an der Straßenseite
interface Strip { name: string; id: string; runs: Point[][]; inward: Point[]; lawn: number }
const strips: Strip[] = [];
const taken = new Set<string>();
for (const { plot, name, id, center } of houses) {
  if (!plot || taken.has(plot.id)) continue;
  taken.add(plot.id);
  const ring = plot.ring as Point[];
  const runs: Point[][] = [], greens: number[] = [];
  let run: Point[] = [];
  const close = () => { if (run.length > 6) runs.push(run); run = []; };
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (long < 0.5) return;
    const [rx, rz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const side = inRing((a[0] + b[0]) / 2 - rz * 0.3, (a[1] + b[1]) / 2 + rx * 0.3, ring) ? 1 : -1;
    const [nx, nz] = [-rz * side, rx * side];
    close();
    // An den Ecken bleibt das Beet zurück, damit sich zwei Streifen nicht schneiden
    for (let u = 1.5; u <= long - 1.5; u += 0.4) {
      const [x, z] = [a[0] + rx * u, a[1] + rz * u];
      let street = false;
      for (let out = -0.3; out <= 3 && !street; out += CELL) street = road[cellOf(x - nx * out, z - nz * out)] === 1;
      let free = street && Math.hypot(x - center[0], z - center[1]) < 32;
      for (let depth = 0.3; depth <= 1.5 && free; depth += CELL) {
        for (const s of [-0.4, 0, 0.4]) {
          const cell = cellOf(x + nx * depth + rx * s, z + nz * depth + rz * s);
          free &&= GREEN.has(kinds[cell]!) && !paths[cell] && !road[cell] && block[cell] !== 1;
        }
      }
      if (!free) { close(); continue; }
      const mid = cellOf(x + nx * 0.8, z + nz * 0.8);
      greens.push(greenAt(mid) - Math.abs(lightAt(mid) - lightAt(mid + 4 * W + 4)) * 0.4);
      run.push([x + nx * 0.3, z + nz * 0.3]);
    }
    close();
  });
  if (runs.length) strips.push({ name, id, runs, inward: ring, lawn: greens.reduce((s, g) => s + g, 0) / greens.length });
}
const order = [...strips].sort((a, b) => a.lawn - b.lawn);
const chosen = order.slice(0, Math.round(taken.size * SHARE)).filter(({ lawn }) => lawn < 14);
let [beds, shrubs] = [0, 0];
const ways = [...raw.values()].flatMap(({ tile }) => surveyRoads(tile.roads)).map((road) => ({ line: road.line.map(([x, , z]): Point => [x, z]), half: road.width / 2 }));
for (const { name, id, runs, inward } of chosen) {
  const depth = 0.9 + hash(`${id}/tief`) * 0.5;
  runs.forEach((points, k) => {
    const [a, b] = [points[0]!, points.at(-1)!];
    const whole = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [rx, rz] = [(b[0] - a[0]) / whole, (b[1] - a[1]) / whole];
    const side = inRing((a[0] + b[0]) / 2 - rz * 0.8, (a[1] + b[1]) / 2 + rx * 0.8, inward) ? 1 : -1;
    const [nx, nz] = [-rz * side, rx * side];
    // Lange Seiten bekommen nicht überall ein Beet
    const long = Math.min(whole, 9 + hash(`${id}/lang${k}`) * 9), skip = (whole - long) * hash(`${id}/ab${k}`);
    const spot = (u: number, v: number): Point => [round(a[0] + rx * (skip + u) + nx * v), round(a[1] + rz * (skip + u) + nz * v)];
    const wave = (u: number) => depth + Math.sin(u * 0.9 + hash(id) * 6) * 0.1;
    const steps = Math.max(2, Math.round(long / 1.5));
    const inner = Array.from({ length: steps + 1 }, (_, i) => (long * i) / steps).map((u) => spot(u, wave(u)));
    items.push({ id: `vg-beet-${id}-${k}`, kind: 'surface', owner: 'boden', ring: [spot(0, 0), spot(long, 0), ...inner.reverse()], ground: 'bed', source: 'vermutung', note: `Staudenbeet an der Straße, ${name}; erfunden` });
    beds++;
    for (let u = 0.8 + hash(`${id}/${k}`) * 1.2, i = 0; u < long - 0.5; u += 1.9 + hash(`${id}/${k}/${i++}`) * 2.2) {
      const at = spot(u, depth * (0.42 + hash(`${id}/${k}/q${i}`) * 0.16));
      if (trees.some((t) => Math.hypot(t.x - at[0], t.z - at[1]) < 2.6)) continue;
      if (ways.some(({ line, half }) => distanceToLine(at[0], at[1], line) < half)) continue;
      const h = round(0.5 + hash(`${id}/${k}/h${i}`) * 0.5);
      items.push({ id: `vg-busch-${id}-${k}-${i}`, kind: 'shrub', owner: 'boden', at, d: round(0.7 + hash(`${id}/${k}/d${i}`) * 0.45), h, source: 'vermutung', note: `niedriger Busch im Beet, ${name}; erfunden` });
      shrubs++;
    }
  });
}

writeFileSync(partFile(Number(PART)), JSON.stringify(items));
console.log(`${houses.length} Wohnhäuser, ${skipped} ohne Haustür an der Straße. Weg vorhanden: ${count.ok}, ergänzt: ${count.path} (${count.seen} im Luftbild zu sehen), nicht möglich: ${count.none}`);
console.log(`Straßenseite mit Rasen: ${strips.length} Grundstücke, Grün ${[0.1, 0.25, 0.5, 0.75, 0.9].map((q) => Math.round(order[Math.floor(q * order.length)]?.lawn ?? 0)).join(" ")}`);
console.log(`${beds} Beete an ${chosen.length} von ${taken.size} Grundstücken, ${shrubs} Büsche`);
if (without.length) console.log(`Ohne Weg: ${without.join('; ')}`);
console.log(`Zäune im Weg: ${crossings.length}\n${crossings.join('\n')}`);
