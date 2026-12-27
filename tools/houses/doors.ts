/**
 * Sucht die Lampen neben allen Haustüren: node tools/houses/doors.ts → public/night/doors.json
 * Nach Änderungen an Häusern, Türen oder den eigenen Modellen in public/yard/ neu starten.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { centerOf, frontOf, siteOf } from '../../src/houses/context.ts';
import { buildHouse } from '../../src/houses/house.ts';
import { parseKit } from '../../src/houses/kit.ts';
import { KIND } from '../../src/houses/layers.ts';
import { MeshBuilder } from '../../src/houses/mesh.ts';
import { planHouse, repaired, withNumbers, type Override } from '../../src/houses/plan.ts';
import type { DoorFile, DoorRow } from '../../src/night/lamp-format.ts';
import { withExtraBuildings } from '../../src/world/extra-buildings.ts';
import type { Building, Tile, WorldIndex } from '../../src/world/schema.ts';
import { decodeTerrain } from '../../src/world/terrain.ts';
import { YARD_MODELS } from '../../src/yard/models.ts';

const WORLD = 'public/world';
/** Ursprung der eigenen Modelle, siehe src/yard/house.ts */
const YARD_ORIGIN = [-592, -510] as const;
/** So weit (m) steht das Licht vor der Wand. */
const AHEAD = 0.17;

type Point = [number, number, number];
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const middle = (points: readonly Point[]): Point => [0, 1, 2].map((k) => points.reduce((sum, p) => sum + p[k]!, 0) / points.length) as Point;

/** Schiebt das Licht vor die nächste Wand und merkt sich, wohin sie blickt. */
function beforeWall([x, y, z]: Point, { footprint }: Building): DoorRow {
  let best = { d: Infinity, x: 0, z: 0, nx: 0, nz: 0 };
  const area = footprint.reduce((sum, [ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    return sum + ax * bz - bx * az;
  }, 0);
  footprint.forEach(([ax, az], i) => {
    const [bx, bz] = footprint[(i + 1) % footprint.length]!;
    const long = Math.hypot(bx - ax, bz - az);
    if (long < 0.05) return;
    const [rx, rz] = [(bx - ax) / long, (bz - az) / long];
    const t = Math.min(long, Math.max(0, (x - ax) * rx + (z - az) * rz));
    const [px, pz] = [ax + rx * t, az + rz * t];
    const d = Math.hypot(x - px, z - pz);
    const side = Math.sign(area);
    if (d < best.d) best = { d, x: px, z: pz, nx: rz * side, nz: -rx * side };
  });
  const out = Math.max(AHEAD, (x - best.x) * best.nx + (z - best.z) * best.nz);
  const round = (v: number): number => Math.round(v * 100) / 100;
  return [round(best.x + best.nx * out), round(y), round(best.z + best.nz * out), Math.round((Math.atan2(best.nx, best.nz) * 1800) / Math.PI) / 10];
}

/** Lampenschirme in einem Modell von Hand: Glasart 3 in den Hunderterschritten von uv0 */
async function lampsInModel(file: string, id: string): Promise<Point[]> {
  const data = readFileSync(`public/yard/${file}.glb`);
  const length = data.readUInt32LE(12);
  const gltf = JSON.parse(data.toString('utf8', 20, 20 + length));
  const body = data.subarray(20 + length + 8);
  await MeshoptDecoder.ready;
  const read = (index: number): number[][] => {
    const { bufferView, byteOffset = 0, componentType, count, type, normalized } = gltf.accessors[index];
    const packed = gltf.bufferViews[bufferView].extensions.EXT_meshopt_compression;
    const raw = new Uint8Array(packed.count * packed.byteStride);
    MeshoptDecoder.decodeGltfBuffer(raw, packed.count, packed.byteStride, body.subarray(packed.byteOffset ?? 0, (packed.byteOffset ?? 0) + packed.byteLength), packed.mode, packed.filter);
    const view = new DataView(raw.buffer);
    const size = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[type]!;
    const [get, bytes, most] = (
      { 5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32767], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4, 1], 5126: ['getFloat32', 4, 1] } as const
    )[componentType as 5120]!;
    return Array.from({ length: count }, (_, i) =>
      Array.from({ length: size }, (_, k) => (view[get] as (at: number, little: boolean) => number).call(view, byteOffset + i * packed.byteStride + k * bytes, true) / (normalized ? most : 1)));
  };
  const node = gltf.nodes.find(({ name }: { name?: string }) => name === `${id.slice(-7)}-glas`);
  if (!node) return [];
  const { attributes } = gltf.meshes[node.mesh].primitives[0];
  const scale = node.scale ?? [1, 1, 1];
  const shift = node.translation ?? [0, 0, 0];
  const uv = read(attributes.TEXCOORD_0);
  const shades = read(attributes.POSITION)
    .filter((_, i) => Math.floor(uv[i]![0]! / 100 + 0.5) === 3)
    .map((p): Point => [p[0]! * scale[0] + shift[0] + YARD_ORIGIN[0], p[1]! * scale[1] + shift[1], p[2]! * scale[2] + shift[2] + YARD_ORIGIN[1]]);
  const groups: Point[][] = [];
  for (const p of shades) {
    const own = groups.find(([q]) => Math.hypot(p[0] - q![0], p[1] - q![1], p[2] - q![2]) < 0.6);
    if (own) own.push(p);
    else groups.push([p]);
  }
  return groups.map(middle);
}

const index = json<WorldIndex>(`${WORLD}/index.json`);
const bin = readFileSync('public/houses/kit.bin');
const kit = parseKit(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);
const overrides = withNumbers(json<Record<string, Override>>('data/houses.json'), json<Record<string, string>>('data/house-numbers.json'));
const landmarks = json<object>('data/landmarks.json');
const modelOf = new Map(Object.entries(YARD_MODELS).flatMap(([file, ids]) => ids.map((id) => [id, file] as const)));
const tiles = new Map(index.tiles.map((entry) => {
  const terrain = decodeTerrain(new Uint8Array(readFileSync(`${WORLD}/tiles/${entry.id}/terrain.bin`)).buffer, index);
  return [entry.id, withExtraBuildings(json<Tile>(`${WORLD}/tiles/${entry.id}/tile.json`), terrain, entry)] as const;
}));

const doors: DoorRow[] = [];
for (const { id, ix, iz } of index.tiles) {
  const around = [-1, 0, 1].flatMap((dz) => [-1, 0, 1].flatMap((dx) => tiles.get(`${ix + dx}_${iz + dz}`) ?? []));
  const buildings = around.flatMap((t) => t.buildings);
  const roads = around.flatMap((t) => t.roads);
  for (const raw of tiles.get(id)!.buildings) {
    if (raw.id in landmarks) continue;
    const override = overrides[raw.id];
    const building = repaired(raw, override);
    const file = modelOf.get(raw.id);
    if (file) {
      for (const at of await lampsInModel(file, raw.id)) doors.push(beforeWall(at, building));
      continue;
    }
    const [cx, cz] = centerOf(building);
    const near = buildings.filter((o) => o.footprint.some(([x, z]) => Math.hypot(x - cx, z - cz) < 60));
    const site = siteOf(building, near, override?.front ?? frontOf(building, roads));
    const mesh = new MeshBuilder([0, 0], true);
    buildHouse(mesh, planHouse(building, site, override), site, kit, 'near');
    const { position, surface, index: corners } = mesh.finish();
    mesh.groups!.forEach(({ name, triangle }, i) => {
      if (!/^(lantern|lampRound|lampCube)$/.test(name)) return;
      const end = mesh.groups![i + 1]?.triangle ?? corners.length / 3;
      const glass = [...corners.slice(triangle * 3, end * 3)].filter((v) => surface[v * 4 + 3] === KIND.lamp);
      if (glass.length) doors.push(beforeWall(middle(glass.map((v): Point => [position[v * 3]!, position[v * 3 + 1]!, position[v * 3 + 2]!])), building));
    });
  }
}
writeFileSync('public/night/doors.json', JSON.stringify({ version: 1, doors } satisfies DoorFile));
console.log(`${doors.length} Lampen an Haustüren`);
