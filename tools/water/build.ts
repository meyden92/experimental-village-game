/**
 * Sammelt Seen und Teiche aus den Kacheln: node tools/water/build.ts
 * Schreibt src/water/lakes.json (Umrisse) und public/water/lakes.bin (Netz der Wasserflächen).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { EndType, inflatePaths, JoinType, type Path64 } from 'clipper2-ts';
import earcut from 'earcut';
import { packMesh } from '../../src/water/mesh.ts';
import type { Tile } from '../../src/world/schema.ts';
import type { Lake } from '../../src/water/lakes.ts';

const TILES = 'public/world/tiles';
/** Ringe im Abstand (m) vom Ufer, negativ liegt an Land. Dazwischen verläuft das Wasser vom Rand zur Tiefe. */
const EDGE = [-1.2, 0.8, 4];
const MM = 1000;

const lakes: Lake[] = [];
for (const id of readdirSync(TILES)) {
  const { waters } = JSON.parse(readFileSync(`${TILES}/${id}/tile.json`, 'utf8')) as Tile;
  for (const water of waters) {
    if (water.kind !== 'area') continue;
    const flat = (ring: readonly number[][]) => ring.flatMap(([x, , z]) => [x!, z!]);
    const xs = water.ring.map((p) => p[0]!), zs = water.ring.map((p) => p[2]!);
    lakes.push({ level: water.ring[0]![1]!, rings: [flat(water.ring), ...(water.holes ?? []).map(flat)], box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] });
  }
}
lakes.sort((a, b) => a.box[0] - b.box[0] || a.box[1] - b.box[1]);
writeFileSync('src/water/lakes.json', `[\n${lakes.map((l) => JSON.stringify(l)).join(',\n')}\n]\n`);

const vertices: number[] = [];
const index: number[] = [];
const area = (p: Path64) => p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length]!.y - p[(i + 1) % p.length]!.x * a.y, 0) / 2;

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
  const triangles = earcut(flat, holes);
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3) as [number, number, number];
    // Oberseite nach oben, x nach Osten, z nach Süden
    const up = (flat[b * 2]! - flat[a * 2]!) * (flat[c * 2 + 1]! - flat[a * 2 + 1]!) - (flat[c * 2]! - flat[a * 2]!) * (flat[b * 2 + 1]! - flat[a * 2 + 1]!) < 0;
    index.push(from + a, from + (up ? b : c), from + (up ? c : b));
  }
}

for (const { level, rings } of lakes) {
  const paths = rings.map((ring, i): Path64 => {
    const path: Path64 = [];
    for (let k = 0; k < ring.length; k += 2) path.push({ x: Math.round(ring[k]! * MM), y: Math.round(ring[k + 1]! * MM) } as Path64[number]);
    return area(path) > 0 === (i === 0) ? path : path.reverse();
  });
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
}

function insideOf(ring: Path64, { x, y }: { x: number; y: number }): boolean {
  let inside = false;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
}

mkdirSync('public/water', { recursive: true });
writeFileSync('public/water/lakes.bin', new Uint8Array(packMesh(new Float32Array(vertices), new Uint32Array(index))));
console.log(`${lakes.length} Seen und Teiche, ${index.length / 3} Dreiecke`);
