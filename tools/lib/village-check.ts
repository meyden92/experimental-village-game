import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshBVH } from 'three-mesh-bvh';
import { plantHedges, STRIDE } from '../../src/ground/plants/stock.ts';
import { frontOf, siteOf } from '../../src/houses/context.ts';
import { buildHouse, type Detail } from '../../src/houses/house.ts';
import { parseKit, type Kit } from '../../src/houses/kit.ts';
import { MeshBuilder } from '../../src/houses/mesh.ts';
import { planHouse, repaired, withNumbers, type Override } from '../../src/houses/plan.ts';
import { levelTerrain } from '../../src/landmarks/level.ts';
import { catalog, expandFence, groundLine, type TileProps } from '../../src/props/format.ts';
import { propSolids } from '../../src/props/solids.ts';
import { clearPylons } from '../../src/world/clear-pylons.ts';
import { clearRoads } from '../../src/world/clear-roads.ts';
import { TILE_SIZE, tileId } from '../../src/world/grid.ts';
import type { Building, Road, Tile, TileEntry, WorldIndex } from '../../src/world/schema.ts';
import { withSurvey } from '../../src/world/survey.ts';
import { carveWaters, clearWaters } from '../../src/water/waters.ts';
import { decodeTerrain, sampleTerrain } from '../../src/world/terrain.ts';
import { YARD_MODELS } from '../../src/yard/models.ts';

/**
 * Sucht im ganzen Dorf nach unsichtbaren Wänden und schwebenden Hecken und Zäunen.
 * Rechnet mit denselben Funktionen wie das Spiel, nur ohne Browser.
 */

export interface Finding {
  kind: 'unsichtbar' | 'hecke' | 'zaun';
  id: string;
  /** Tile oder Datei */
  where: string;
  x: number;
  z: number;
  /** Höhe der Stelle, bei Häusern über dem Meer */
  y?: number;
  /** Abstand zum nächsten sichtbaren Teil oder Höhe über dem Boden in m */
  amount: number;
}

/** So weit (m) darf eine feste Fläche neben dem liegen, was man sieht. */
const APART = 0.5;
/** So hoch (m) darf eine Hecke oder ein Zaunfeld über dem Gelände hängen. */
const GAP = 0.1;
/** Abstand der Prüfpunkte auf den Flächen in m */
const RASTER = 0.5;
/** Ursprung der eigenen Hausmodelle, wie in src/yard/house.ts */
const YARD_ORIGIN = [-592, -510] as const;

interface Loaded {
  entry: TileEntry;
  tile: Tile;
  heights: Float32Array;
}

const json = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;
const bytes = (file: string): ArrayBuffer => new Uint8Array(readFileSync(file)).buffer;

/** Größter Abstand der festen Fläche vom Sichtbaren mit der Stelle, null, wenn alles nah genug liegt. `floor`: darunter liegt es im Boden. */
export function unseen(solid: THREE.BufferGeometry, visible: MeshBVH, floor: (x: number, z: number) => number, apart = APART): { point: THREE.Vector3; distance: number } | null {
  const position = solid.getAttribute('position');
  const index = solid.index!;
  const [a, b, c, p] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let worst: { point: THREE.Vector3; distance: number } | null = null;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1));
    c.fromBufferAttribute(position, index.getX(i + 2));
    const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / RASTER));
    for (let u = 0; u <= n; u++) {
      for (let v = 0; u + v <= n; v++) {
        p.copy(a).multiplyScalar(1 - (u + v) / n).addScaledVector(b, u / n).addScaledVector(c, v / n);
        if (p.y < floor(p.x, p.z) + 0.05) continue;
        const distance: number = visible.closestPointToPoint(p, undefined, worst?.distance ?? apart)?.distance ?? Infinity;
        if (distance > (worst?.distance ?? apart) && !enclosed(p, visible)) worst = { point: p.clone(), distance };
      }
    }
  }
  return worst;
}

/** Je Richtung zwei leicht schräge Strahlen, damit eine Fuge zwischen zwei Brettern nicht als Öffnung zählt. */
const AROUND = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]].map((axis) =>
  [0.007, -0.031].map((skew) => new THREE.Vector3(...axis.map((v) => v || skew))));
const ray = new THREE.Ray();

/** Im Inneren von etwas Sichtbarem, etwa in einem Wohnwagen: Dahin kommt die Katze nicht. */
function enclosed(point: THREE.Vector3, visible: MeshBVH): boolean {
  ray.origin.copy(point);
  return AROUND.every((pair) => pair.some((direction) => {
    ray.direction.copy(direction);
    return visible.raycastFirst(ray, THREE.DoubleSide) !== null;
  }));
}

function geometryOf(position: Float32Array, index: Uint32Array): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

/** Alle Netze unter einem Objekt als eines, in Metern */
function flatten(meshes: readonly THREE.Mesh[], matrix = new THREE.Matrix4()): THREE.BufferGeometry {
  const position: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  for (const mesh of meshes) {
    mesh.updateWorldMatrix(true, false);
    const world = matrix.clone().multiply(mesh.matrixWorld);
    const from = position.length / 3;
    const packed = mesh.geometry.getAttribute('position');
    for (let i = 0; i < packed.count; i++) position.push(...p.fromBufferAttribute(packed, i).applyMatrix4(world).toArray());
    const order = mesh.geometry.index;
    for (let i = 0, n = order?.count ?? packed.count; i < n; i++) index.push(from + (order ? order.getX(i) : i));
  }
  return geometryOf(new Float32Array(position), new Uint32Array(index));
}

function meshesIn(object: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  object.traverse((o) => void (o instanceof THREE.Mesh && found.push(o)));
  return found;
}

const loadModel = async (file: string): Promise<THREE.Object3D> => (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes(file), '')).scene;

/** `share` von `shares`: Die Häuser teilen sich mehrere Threads, alles andere prüft der erste. */
export async function checkVillage(root = 'public', share = 0, shares = 1): Promise<Finding[]> {
  const world = join(root, 'world');
  const index = json<WorldIndex>(join(world, 'index.json'));
  const tiles = new Map<string, Loaded>();
  for (const entry of index.tiles) {
    const folder = join(world, 'tiles', entry.id);
    const heights = carveWaters(levelTerrain(decodeTerrain(bytes(join(folder, 'terrain.bin')), index), entry), entry);
    tiles.set(entry.id, { entry, heights, tile: withSurvey(clearWaters(clearRoads(clearPylons(json<Tile>(join(folder, 'tile.json'))), heights, entry), heights, entry), heights, entry) });
  }
  const heightAt = (x: number, z: number): number => {
    const found = tiles.get(tileId({ ix: Math.floor(x / TILE_SIZE), iz: Math.floor(z / TILE_SIZE) }));
    return found ? sampleTerrain(found.heights, found.entry, x, z) : Infinity;
  };
  const houses = await houseWalls(root, tiles, heightAt, share, shares);
  if (share > 0) return houses;
  return [
    ...houses,
    ...hedgeGaps(tiles),
    ...fenceGaps(join(root, 'props'), tiles, heightAt),
    ...(await landmarkWalls(root, heightAt)),
    ...(await propWalls(root)),
  ];
}

function hedgeGaps(tiles: Map<string, Loaded>): Finding[] {
  const found: Finding[] = [];
  for (const { entry, tile, heights } of tiles.values()) {
    const ground = (x: number, z: number) => sampleTerrain(heights, entry, x, z);
    for (const hedge of tile.hedges) {
      const out: number[] = [];
      plantHedges([hedge], out, ground);
      let worst: Finding | null = null;
      for (let i = 0; i < out.length; i += STRIDE) {
        const [x, y, z] = out.slice(i, i + 3) as [number, number, number];
        const amount = y - ground(x, z);
        if (amount > (worst?.amount ?? GAP)) worst = { kind: 'hecke', id: (hedge as { leaf?: string }).leaf ?? 'hecke', where: entry.id, x, z, amount };
      }
      if (worst) found.push(worst);
    }
  }
  return found;
}

/** Ein Zaunfeld ist gerade: Zwischen seinen Enden kann das Gelände darunter absinken. */
function fenceGaps(folder: string, tiles: Map<string, Loaded>, heightAt: (x: number, z: number) => number): Finding[] {
  const found: Finding[] = [];
  for (const id of tiles.keys()) {
    const file = join(folder, `${id}.json`);
    if (!existsSync(file)) continue;
    const props = json<TileProps>(file);
    for (const row of props.fences) {
      let worst: Finding | null = null;
      for (const placed of expandFence(props, row)) {
        const { model, x, z, yaw, span } = placed;
        if (span === 0) continue;
        const { y, slope } = groundLine(placed, heightAt);
        for (const t of [0.25, 0.5, 0.75]) {
          const at = span * t;
          const amount = y + slope * at - heightAt(x + Math.cos(yaw) * at, z - Math.sin(yaw) * at);
          if (amount > (worst?.amount ?? GAP)) worst = { kind: 'zaun', id: model, where: id, x, z, amount };
        }
      }
      if (worst) found.push(worst);
    }
  }
  return found;
}

async function houseWalls(root: string, tiles: Map<string, Loaded>, heightAt: (x: number, z: number) => number, share: number, shares: number): Promise<Finding[]> {
  const kit: Kit = parseKit(bytes(join(root, 'houses/kit.bin')));
  const overrides = withNumbers(json<Record<string, Override>>('data/houses.json'), json<Record<string, string>>('data/house-numbers.json'));
  const landmarks = json<Record<string, unknown>>('data/landmarks.json');
  const own = new Map<string, THREE.Mesh[]>();
  for (const [file, ids] of Object.entries(YARD_MODELS)) {
    const meshes = meshesIn(await loadModel(join(root, 'yard', `${file}.glb`))).filter((m) => (m.material as THREE.Material).name !== 'schatten');
    for (const id of ids) own.set(id, meshes.filter((m) => m.name.startsWith(id.slice(-7))));
  }
  const found: Finding[] = [];
  let count = 0;
  for (const { entry, tile } of tiles.values()) {
    const around: Building[] = [];
    const roads: Road[] = [];
    for (const dx of [-1, 0, 1]) {
      for (const dz of [-1, 0, 1]) {
        const next = tiles.get(tileId({ ix: entry.ix + dx, iz: entry.iz + dz }))?.tile;
        around.push(...(next?.buildings ?? []));
        roads.push(...(next?.roads ?? []));
      }
    }
    for (const raw of tile.buildings) {
      if (raw.id in landmarks || count++ % shares !== share) continue;
      const override = overrides[raw.id];
      const building = repaired(raw, override);
      const [cx, cz] = building.footprint[0]!;
      const site = siteOf(building, around, override?.front ?? frontOf(building, roads));
      const build = (detail: Detail): THREE.BufferGeometry | null => {
        const mesh = new MeshBuilder([cx, cz]);
        buildHouse(mesh, planHouse(building, site, override), site, kit, detail);
        if (mesh.triangles === 0) return null;
        const { position, index } = mesh.finish();
        return geometryOf(position, index);
      };
      const solid = build('solid');
      if (!solid) continue;
      const model = own.get(raw.id);
      const seen = model ? flatten(model, new THREE.Matrix4().makeTranslation(YARD_ORIGIN[0] - cx, 0, YARD_ORIGIN[1] - cz)) : build('mid');
      const worst = seen && unseen(solid, new MeshBVH(seen), (x, z) => heightAt(x + cx, z + cz));
      if (!seen) found.push({ kind: 'unsichtbar', id: raw.id, where: entry.id, x: cx, z: cz, amount: Infinity });
      if (worst) found.push({ kind: 'unsichtbar', id: raw.id, where: entry.id, x: cx + worst.point.x, z: cz + worst.point.z, amount: worst.distance });
    }
  }
  return found;
}

async function landmarkWalls(root: string, heightAt: (x: number, z: number) => number): Promise<Finding[]> {
  const found: Finding[] = [];
  for (const place of json<{ id: string; position: [number, number, number]; rotationY: number }[]>('src/landmarks/orte.json')) {
    const scene = await loadModel(join(root, 'landmarks', `${place.id}.glb`));
    const matrix = new THREE.Matrix4().makeRotationY(place.rotationY).setPosition(...place.position);
    const part = (name: string) => flatten(meshesIn(scene.getObjectByName(name)!), matrix);
    const worst = unseen(part('col'), new MeshBVH(part('lod0')), heightAt);
    if (worst) found.push({ kind: 'unsichtbar', id: place.id, where: 'landmarks', x: worst.point.x, z: worst.point.z, y: worst.point.y, amount: worst.distance });
  }
  return found;
}

/** Jedes Modell der Ausstattung einmal; an seinem Platz verschiebt sich nur beides gemeinsam. */
async function propWalls(root: string): Promise<Finding[]> {
  const found: Finding[] = [];
  const scene = await loadModel(join(root, 'models/props/kit.glb'));
  const nearest = new Map<string, THREE.Mesh[]>();
  for (const node of scene.children) {
    const [name, level] = String(node.userData['name'] ?? node.name).split('@');
    if (level === '0') nearest.set(name!, meshesIn(node));
  }
  for (const model of Object.keys(catalog)) {
    const solids = propSolids('', [{ model, x: 0, z: 0, yaw: 0, length: 1, scale: 1, color: null, span: 0 }], 0, 0, () => 0);
    if (solids.length === 0) continue;
    const meshes = nearest.get(model);
    const seen = meshes?.length ? new MeshBVH(flatten(meshes)) : null;
    for (const { geometry } of solids) {
      const worst = seen ? unseen(geometry, seen, () => 0) : { point: new THREE.Vector3(), distance: Infinity };
      if (worst) found.push({ kind: 'unsichtbar', id: model, where: 'props', x: worst.point.x, z: worst.point.z, y: worst.point.y, amount: worst.distance });
    }
  }
  return found;
}
