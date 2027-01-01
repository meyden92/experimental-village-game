/**
 * Sammelt Seen, Teiche und Gräben aus den Kacheln und data/shores.json: node tools/water/build.ts
 * Schreibt src/water/lakes.json, ditches.json, crossings.json und culverts.json und public/water/lakes.bin (Netz der Wasserflächen).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { EndType, FillRule, inflatePaths, JoinType, type Path64, union } from 'clipper2-ts';
import earcut from 'earcut';
import { raiseCauseways } from '../../src/water/causeways.ts';
import { packMesh } from '../../src/water/mesh.ts';
import { GROUND_PIXELS, TILE_SIZE, tileId } from '../../src/world/grid.ts';
import { decodeGrayPng } from '../lib/png.ts';
import { BRIDGE_USE, findCrossings, officialBridge } from './crossings.ts';
import { findCulverts } from './culverts.ts';
import { type DitchLine, findDitches } from './ditches.ts';
import type { Tile, WorldIndex } from '../../src/world/schema.ts';
import { decodeTerrain, sampleTerrain } from '../../src/world/terrain.ts';
import type { Lake } from '../../src/water/waters.ts';

const TILES = 'public/world/tiles';
/** Ringe im Abstand (m) vom Ufer, negativ liegt an Land. Dazwischen verläuft das Wasser vom Rand zur Tiefe. */
const EDGE = [-1.2, 0.8, 4];
const MM = 1000;
/** Teiche bis zu dieser Fläche (m²) zeichnet die Karte mit wenigen Ecken. Ihr Ufer schwingt um `sway` Meter, gemessen alle `step` Meter. */
const POND = { most: 3000, least: 15, step: 2.5, sway: 0.4 };
/** So weit (m) liegt der Spiegel eines Teichs, den die Karte nicht kennt, unter seinem Ufer. */
const BELOW = 0.2;
/** Mittlere Breite (m), unter der eine Fläche ein Feldgraben ist und kein Teich */
const STREAM = 3;
/** Das Wasser der Gräben reicht so weit (m) unter die Böschung. */
const BESIDE = 0.8;
/** Moorwasser, wenn das Luftbild keine Farbe hergibt */
const MOOR = [22, 30, 24] as const;

/** Umrisse aus der Bestandsaufnahme ersetzen den Teich der Karte oder ergänzen einen, den sie nicht kennt. `bank` siehe Lake. */
const items = readdirSync('data/survey').filter((name) => name.endsWith('.json')).flatMap((name) =>
  (JSON.parse(readFileSync(`data/survey/${name}`, 'utf8')) as { items?: { kind: string; ring?: [number, number][]; line?: [number, number][]; w?: number; bank?: number; level?: number; color?: string }[] }).items ?? []);
const surveyed = items
  .flatMap(({ kind, ring, bank, level, color }) => (kind === 'water' && ring ? [{ ring, bank, level, color }] : []));

interface Source {
  level: number;
  paths: Path64[];
}

const area = (p: Path64) => p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length]!.y - p[(i + 1) % p.length]!.x * a.y, 0) / 2;

/** Ringe als x und z abwechselnd, der erste außen herum, alle weiteren sind Löcher */
const toPaths = (rings: readonly number[][]): Path64[] =>
  rings.map((ring, i) => {
    const path: Path64 = [];
    for (let k = 0; k < ring.length; k += 2) path.push({ x: Math.round(ring[k]! * MM), y: Math.round(ring[k + 1]! * MM) } as Path64[number]);
    return area(path) > 0 === (i === 0) ? path : path.reverse();
  });

const index = JSON.parse(readFileSync('public/world/index.json', 'utf8')) as WorldIndex;
const mapped: Source[] = [];
const grown = (JSON.parse(readFileSync('data/shores.json', 'utf8')) as { color: Lake['color']; rings: number[][] }[]).map(({ color, rings }) => ({ color, paths: toPaths(rings) }));
const terrain = new Map<string, Float32Array>();
const lines: DitchLine[] = [];
const bridges: [number, number][][] = [];
for (const { id } of index.tiles) {
  terrain.set(id, decodeTerrain(new Uint8Array(readFileSync(`${TILES}/${id}/terrain.bin`)).buffer, index));
  const { waters, buildings } = JSON.parse(readFileSync(`${TILES}/${id}/tile.json`, 'utf8')) as Tile;
  for (const { use, footprint } of buildings) if (use === BRIDGE_USE) bridges.push(footprint as [number, number][]);
  for (const water of waters) {
    if (water.kind === 'line') lines.push(water);
    else mapped.push({ level: water.ring[0]![1]!, paths: toPaths([water.ring, ...(water.holes ?? [])].map((ring) => ring.flatMap(([x, , z]) => [x!, z!]))) });
  }
}

/** Mittlere Geländehöhe in einer Fläche, für Seen, die in keiner Kachel stehen */
function groundLevel(paths: Path64[]): number {
  const found: number[] = [];
  const [ring] = paths as [Path64];
  const xs = ring.map((p) => p.x / MM), zs = ring.map((p) => p.y / MM);
  for (let x = Math.min(...xs); x < Math.max(...xs); x += 3) {
    for (let z = Math.min(...zs); z < Math.max(...zs); z += 3) {
      const at = { ix: Math.floor(x / TILE_SIZE), iz: Math.floor(z / TILE_SIZE) };
      const heights = terrain.get(tileId(at));
      if (heights && paths.every((p, i) => insideOf(p, { x: x * MM, y: z * MM }) === (i === 0))) found.push(sampleTerrain(heights, at, x, z));
    }
  }
  return found.sort((a, b) => a - b)[found.length >> 1]!;
}

// Aneinanderstoßende Flächen sind ein See: Die amtliche Karte teilt sie an Gemeinde- und Nutzungsgrenzen.
// Schmale lange Flächen sind Feldgräben. Im Luftbild ist in ihnen nirgends offenes Wasser zu sehen, sie sind zugewachsen.
const isStream = ({ paths }: Source) =>
  (2 * total(paths)) / paths.reduce((s, p) => s + p.reduce((l, a, i) => l + Math.hypot(a.x - p[(i + 1) % p.length]!.x, a.y - p[(i + 1) % p.length]!.y), 0), 0) < STREAM * MM;
const total = (paths: Path64[]) => paths.reduce((s, p) => s + area(p), 0);
const lakes: Lake[] = [];
/** Flächen der amtlichen Karte, in denen laut Luftbild kein Wasser steht */
const dry = (JSON.parse(readFileSync('data/dry-ponds.json', 'utf8')) as { at: [number, number] }[]).map(({ at: [x, z] }) => ({ x: x * MM, y: z * MM }));
const known = new Set<(typeof surveyed)[number]>();
const still = mapped.filter((s) => !isStream(s));
for (const paths of groups(union(inflatePaths([...still, ...grown].flatMap((s) => s.paths), 0.3 * MM, JoinType.Miter, EndType.Polygon), FillRule.NonZero))) {
  if (dry.some((at) => insideOf(paths[0]!, at))) continue;
  let [sum, weight] = [0, 0];
  for (const source of still) {
    if (!insideOf(paths[0]!, source.paths[0]![0]!)) continue;
    const share = total(source.paths);
    sum += source.level * share;
    weight += share;
  }
  const level = weight ? sum / weight : groundLevel(paths);
  const color = grown.find((g) => insideOf(paths[0]!, g.paths[0]![0]!))?.color;
  const better = surveyed.find(({ ring }) => insideOf(paths[0]!, middleOf(ring)));
  if (better) known.add(better);
  const shape = better ? toPaths([better.ring.flat()]) : paths;
  add(color ? shape : shape.map(natural), level, color, better?.bank);
}

for (const pond of surveyed.filter((p) => !known.has(p))) {
  const shore = pond.ring.map(([x, z]) => heightAt(x, z)).sort((a, b) => a - b);
  const color = pond.color && ([1, 3, 5].map((i) => parseInt(pond.color!.slice(i, i + 2), 16)) as unknown as Lake['color']);
  add(toPaths([pond.ring.flat()]).map(natural), pond.level ?? shore[shore.length >> 1]! - BELOW, color || undefined, pond.bank);
}

function middleOf(ring: readonly [number, number][]): { x: number; y: number } {
  const mean = (i: 0 | 1) => (ring.reduce((sum, p) => sum + p[i], 0) / ring.length) * MM;
  return { x: mean(0), y: mean(1) };
}

/** Rundet den eckigen Umriss eines Teichs und lässt sein Ufer leicht schwingen. */
function natural(path: Path64): Path64 {
  const size = Math.abs(area(path)) / MM ** 2;
  if (size > POND.most || size < POND.least) return path;
  const dense = path.flatMap((a, i) => {
    const b = path[(i + 1) % path.length]!;
    const long = Math.hypot(b.x - a.x, b.y - a.y);
    const count = Math.max(Math.round(long / MM / POND.step), 1);
    return Array.from({ length: count }, (_, k) => {
      const [x, y] = [(a.x + ((b.x - a.x) * k) / count) / MM, (a.y + ((b.y - a.y) * k) / count) / MM];
      const sway = (Math.sin(x * 0.9 + y * 0.35) + Math.sin(y * 1.15 - x * 0.5 + 2) + 0.7 * Math.sin((x + y) * 0.45 + 4)) * (POND.sway / 1.6);
      return [x + ((b.y - a.y) / long) * sway, y - ((b.x - a.x) / long) * sway] as const;
    });
  });
  // Einmal die Ecken abschneiden
  return dense.flatMap(([ax, ay], i) => {
    const [bx, by] = dense[(i + 1) % dense.length]!;
    return [0.25, 0.75].map((t) => ({ x: Math.round((ax + (bx - ax) * t) * MM), y: Math.round((ay + (by - ay) * t) * MM) }) as Path64[number]);
  });
}

function add(paths: Path64[], level: number, color?: Lake['color'], bank?: number): void {
  const rings = paths.map((path) => path.flatMap(({ x, y }) => [Math.round(x / 10) / 100, Math.round(y / 10) / 100]));
  const xs = rings[0]!.filter((_, i) => i % 2 === 0), zs = rings[0]!.filter((_, i) => i % 2 === 1);
  lakes.push({ level: Math.round(level * 100) / 100, rings, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], ...(color && { color }), ...(bank && { bank }) });
}
lakes.sort((a, b) => a.box[0] - b.box[0] || a.box[1] - b.box[1]);
writeFileSync('src/water/lakes.json', `[\n${lakes.map((l) => JSON.stringify(l)).join(',\n')}\n]\n`);

function heightAt(x: number, z: number): number {
  const at = { ix: Math.floor(x / TILE_SIZE), iz: Math.floor(z / TILE_SIZE) };
  const heights = terrain.get(tileId(at));
  return heights ? sampleTerrain(heights, at, x, z) : Infinity;
}
/** Gräben, die in der Karte fehlen */
const extra = findDitches(items.flatMap(({ kind, line, w = 1.5, level }) => (kind === 'ditch' && line ? [{ width: w, level, line: line.map(([x, z]) => [x, 0, z] as const) }] : [])), lakes, heightAt);
const ditches = [...findDitches(lines, lakes, heightAt), ...extra];
writeFileSync('src/water/ditches.json', `[\n${ditches.map((d) => JSON.stringify(d)).join(',\n')}\n]\n`);

const grounds = new Map<string, Uint8Array>();
const groundAt = (x: number, z: number): string | null => {
  const at = { ix: Math.floor(x / TILE_SIZE), iz: Math.floor(z / TILE_SIZE) };
  const id = tileId(at);
  if (!terrain.has(id)) return null;
  if (!grounds.has(id)) grounds.set(id, decodeGrayPng(readFileSync(`${TILES}/${id}/ground.png`)).pixels);
  const perMeter = GROUND_PIXELS / TILE_SIZE;
  const [col, row] = [Math.floor((x - at.ix * TILE_SIZE) * perMeter), Math.floor((z - at.iz * TILE_SIZE) * perMeter)];
  return index.groundClasses[grounds.get(id)![row * GROUND_PIXELS + col]!] ?? null;
};
// Wo data/causeways.json die Straße über den Graben trägt, braucht es keine Platte.
const causeways = JSON.parse(readFileSync('data/causeways.json', 'utf8')) as { line: [number, number, number][] }[];
const carried = ({ at }: { at: [number, number] }) => causeways.some(({ line }) => line.some(([x, z]) => Math.hypot(x - at[0], z - at[1]) < 20));
const crossings = [...findCrossings(ditches, groundAt, heightAt), ...bridges.map((ring) => officialBridge(ring, groundAt, heightAt)).filter((bridge) => !carried(bridge))];
writeFileSync('src/water/crossings.json', `[\n${crossings.map((c) => JSON.stringify(c)).join(',\n')}\n]\n`);

// Die Wand reicht bis zur Straße hinauf, wo data/causeways.json sie über den Graben trägt.
const raised = new Map(index.tiles.map((tile) => [tile.id, raiseCauseways(terrain.get(tile.id)!.slice(), tile)]));
const culverts = findCulverts(extra, (x, z) => {
  const at = { ix: Math.floor(x / TILE_SIZE), iz: Math.floor(z / TILE_SIZE) };
  return sampleTerrain(raised.get(tileId(at))!, at, x, z);
});
writeFileSync('src/water/culverts.json', `[\n${culverts.map((c) => JSON.stringify(c)).join(',\n')}\n]\n`);

const vertices: number[] = [];
const triangles: number[] = [];
const colors: number[] = [];

/** Äußere Ringe mit ihren Löchern, aus der Drehrichtung von clipper */
function groups(paths: Path64[]): Path64[][] {
  const holds = (outer: Path64, { x, y }: { x: number; y: number }) =>
    outer.reduce((inside, a, i) => {
      const b = outer[(i + 1) % outer.length]!;
      return a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x ? !inside : inside;
    }, false);
  const outers = paths.filter((p) => area(p) > 0).map((p) => [p]);
  for (const hole of paths.filter((p) => area(p) < 0)) outers.filter(([o]) => holds(o!, hole[0]!)).sort((a, b) => area(a[0]!) - area(b[0]!))[0]?.push(hole);
  return outers;
}

function fill(paths: readonly (readonly [Path64, number])[], level: number): void {
  const flat: number[] = [], holes: number[] = [];
  const from = vertices.length / 4;
  for (const [path, shore] of paths) {
    if (flat.length > 0) holes.push(flat.length / 2);
    for (const { x, y } of path) {
      flat.push(x, y);
      vertices.push(x / MM, level, y / MM, shore);
    }
  }
  const faces = earcut(flat, holes);
  for (let i = 0; i < faces.length; i += 3) {
    const [a, b, c] = faces.slice(i, i + 3) as [number, number, number];
    // Oberseite nach oben, x nach Osten, z nach Süden
    const up = (flat[b * 2]! - flat[a * 2]!) * (flat[c * 2 + 1]! - flat[a * 2 + 1]!) - (flat[c * 2]! - flat[a * 2]!) * (flat[b * 2 + 1]! - flat[a * 2 + 1]!) < 0;
    triangles.push(from + a, from + (up ? b : c), from + (up ? c : b));
  }
}

for (const { level, rings, color = MOOR } of lakes) {
  const from = vertices.length;
  const paths = toPaths(rings);
  const bands = EDGE.map((shore) => groups(inflatePaths(paths, -shore * MM, JoinType.Round, EndType.Polygon, 2, 60)));
  bands.forEach((band, i) => {
    for (const group of band) {
      // Der nächste Ring ist hier ein Loch.
      const next = (bands[i + 1] ?? []).filter(([p]) => insideOf(group[0]!, p![0]!));
      const inner = next.map(([p]) => [p!, EDGE[i + 1]!] as const);
      const islands = next.flatMap(([, ...holes]) => holes);
      const around = (hole: Path64) => islands.find((island) => insideOf(island, hole[0]!));
      const own = group.map((p) => [p, EDGE[i]!] as const);
      fill([own[0]!, ...own.slice(1).filter(([p]) => !around(p)), ...inner], level);
      // Um eine Insel im nächsten Ring läuft das Band noch einmal.
      for (const island of islands) fill([[island, EDGE[i + 1]!], ...own.slice(1).filter(([p]) => around(p) === island)], level);
    }
  });
  for (let i = from; i < vertices.length; i += 4) colors.push(...color, 255);
}

function insideOf(ring: Path64, { x, y }: { x: number; y: number }): boolean {
  let inside = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
}

/** Ein Band je Graben: Rand, Mitte, Rand. Die Enden liegen im Boden. */
for (const { half, line } of ditches) {
  const count = line.length / 3;
  const at = (i: number) => line.slice(i * 3, i * 3 + 3) as [number, number, number];
  for (let i = 0; i < count; i++) {
    const [x, z, y] = at(i);
    const [ax, az] = at(Math.max(0, i - 1)), [bx, bz] = at(Math.min(count - 1, i + 1));
    const length = Math.hypot(bx - ax, bz - az);
    // An Knicken gleich breit bleiben
    const [px, pz] = i > 0 ? [x - ax, z - az] : [bx - ax, bz - az];
    const cosine = Math.abs(px * (bx - ax) + pz * (bz - az)) / (Math.hypot(px, pz) * length);
    const reach = (half + BESIDE) / Math.max(cosine, 0.6) / length;
    for (const side of [-1, 0, 1]) vertices.push(x - (bz - az) * reach * side, y, z + (bx - ax) * reach * side, side ? -BESIDE : half);
    colors.push(...[0, 1, 2].flatMap(() => [...MOOR, 255]));
    if (i === 0) continue;
    const b = vertices.length / 4 - 3, a = b - 3;
    for (const k of [0, 1]) triangles.push(a + k, a + k + 1, b + k, b + k, a + k + 1, b + k + 1);
  }
}

mkdirSync('public/water', { recursive: true });
writeFileSync('public/water/lakes.bin', new Uint8Array(packMesh(new Float32Array(vertices), new Uint32Array(triangles), new Uint8Array(colors))));
const wet = ditches.reduce((sum, { line }) => sum + line.reduce((s, _, i) => (i % 3 || i === 0 ? s : s + Math.hypot(line[i]! - line[i - 3]!, line[i + 1]! - line[i - 2]!)), 0), 0);
console.log(`${lakes.length} Seen und Teiche, ${ditches.length} Grabenstücke mit ${Math.round(wet / 100) / 10} km Wasser, ${crossings.length} Überfahrten, ${culverts.length} Rohrenden, ${triangles.length / 3} Dreiecke`);
