import * as THREE from 'three/webgpu';
import type { Cell, CellPart, LayerFactory } from '../world/layer.ts';
import type { World } from '../world/world.ts';
import type { Building, Road } from '../world/schema.ts';
import { TILE_SIZE } from '../world/grid.ts';
import landmarks from '../../data/landmarks.json' with { type: 'json' };
import numbers from '../../data/house-numbers.json' with { type: 'json' };
import overrides from '../../data/houses.json' with { type: 'json' };
import { SKY_BLOCKER } from '../sky/skylight-field.ts';
import { SHADOW_ONLY } from '../sky/sun-shadow.ts';
import { centerOf } from './context.ts';
import type { Detail } from './house.ts';
import { createHouseMaterial } from './material.ts';
import type { MeshData } from './mesh.ts';
import { withNumbers, type Override } from './plan.ts';
import type { Request, Response } from './worker.ts';
import { loadYardHouse, type YardHouse } from '../yard/house.ts';
import { YARD_MODELS } from '../yard/models.ts';
import { quality } from '../core/quality.ts';

const CELL = 62.5;
/** nah: alle Bauteile, mittel: einfache Bauteile, fern: Flächen */
const LEVELS: { until: number; detail: Detail }[] = ([
  { until: 45 * quality.detail, detail: 'near' },
  { until: { mac: 130, hoch: 350, max: 700 }[quality.name], detail: 'mid' },
  { until: 700, detail: 'far' },
] as { until: number; detail: Detail }[]).filter(({ until }, i, all) => i === 0 || until > all[i - 1]!.until);
/** So weit stehen die Blender-Modelle, dahinter der Generator. */
const isClose = (detail: Detail): boolean => detail === 'near' || detail === 'mid';
const SOLID = 60;
const WORKERS = { mac: 2, hoch: 3, max: 4 }[quality.name];
/** So weit reicht der Blick auf Nachbarhäuser und Straßen. */
const AROUND = 30;
const ROADS = 90;

const skipped = new Set(Object.keys(landmarks));
const modelOf = new Map(Object.entries(YARD_MODELS).flatMap(([file, ids]) => ids.map((id) => [id, file] as const)));
const byHand = withNumbers(overrides as unknown as Record<string, Override>, numbers);

/** Rechnet Häuser in Workern, damit das Bild nicht stockt. */
class Builder {
  private readonly workers: Worker[];
  private readonly waiting = new Map<number, { resolve: (m: { id: string; data: MeshData }[]) => void; reject: (e: Error) => void }>();
  private next = 0;
  users = 0;

  constructor(kit: ArrayBuffer) {
    this.workers = Array.from({ length: WORKERS }, () => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<Response>) => {
        const job = this.waiting.get(data.job);
        this.waiting.delete(data.job);
        if ('error' in data) job?.reject(new Error(data.error));
        else job?.resolve(data.meshes);
      };
      worker.onerror = (event) => {
        for (const job of this.waiting.values()) job.reject(new Error(`Häuser-Worker: ${event.message}`));
        this.waiting.clear();
      };
      worker.postMessage({ type: 'kit', data: kit } satisfies Request);
      return worker;
    });
  }

  build(world: World, cell: Cell, detail: Detail): Promise<{ id: string; data: MeshData }[]> {
    const buildings = buildingsIn(cell, world.tile(cell.entry).tile.buildings)
      .filter((b) => !skipped.has(b.id) && !(isClose(detail) && modelOf.has(b.id)))
      .map((building) => ({ building, override: byHand[building.id] }));
    if (buildings.length === 0) return Promise.resolve([]);
    const { around, roads } = surroundings(world, cell);
    const job = this.next++;
    const request: Request = { type: 'build', job, detail, origin: [cell.x, cell.z], buildings, around, roads };
    return new Promise((resolve, reject) => {
      this.waiting.set(job, { resolve, reject });
      this.workers[job % this.workers.length]!.postMessage(request);
    });
  }

  dispose(): void {
    for (const worker of this.workers) worker.terminate();
  }
}

const base = `${import.meta.env.BASE_URL}houses/`;
let builder: Promise<Builder> | null = null;

function acquireBuilder(): Promise<Builder> {
  builder ??= fetch(`${base}kit.bin`)
    .then((r) => {
      if (!r.ok) throw new Error(`kit.bin: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((kit) => new Builder(kit));
  return builder.then((b) => {
    b.users++;
    return b;
  });
}

function releaseBuilder(b: Builder): void {
  if (--b.users > 0) return;
  b.dispose();
  builder = null;
}

export const houses: LayerFactory = async (app, world) => {
  const [workers, look] = await Promise.all([acquireBuilder(), createHouseMaterial(app.scene.environment!)]);
  // Eigene Modelle laden erst, wenn die Katze in die Nähe kommt.
  const models = new Map<string, Promise<YardHouse>>();
  const modelFor = (id: string): Promise<YardHouse> => {
    const file = modelOf.get(id)!;
    const found = models.get(file) ?? loadYardHouse(file, app.scene.environment!);
    models.set(file, found);
    return found;
  };
  const shadeMaterial = new THREE.MeshBasicNodeMaterial();
  /** Das Netz einer Zelle, in der nahen Stufe zusammen mit dem gröberen, das den Schatten wirft. */
  const houseMeshes = ([data, shade]: readonly MeshData[], detail: Detail): THREE.Mesh[] => {
    if (!data) return [];
    const mesh = new THREE.Mesh(toGeometry(data), detail === 'far' && quality.name === 'mac' ? look.far : look.material);
    mesh.castShadow = !shade;
    mesh.receiveShadow = true;
    mesh.layers.enable(SKY_BLOCKER);
    if (!shade) return [mesh];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(shade.position, 3));
    geometry.setIndex(new THREE.BufferAttribute(shade.index, 1));
    const caster = new THREE.Mesh(geometry, shadeMaterial);
    caster.castShadow = true;
    caster.layers.set(SHADOW_ONLY);
    return [mesh, caster];
  };
  return {
    id: 'haeuser',
    replaces: 'houses',
    cellSize: CELL,
    levels: LEVELS.map(({ until }) => ({ until, needs: 'neighbors' as const })),
    async build(cell, level): Promise<CellPart | null> {
      const { detail } = LEVELS[level]!;
      const byModel = isClose(detail)
        ? buildingsIn(cell, world.tile(cell.entry).tile.buildings).filter((b) => modelOf.has(b.id))
        : [];
      const [built, own] = await Promise.all([
        workers.build(world, cell, detail),
        Promise.all(byModel.map(async (b) => (await modelFor(b.id)).model(b.id, cell))),
      ]);
      const meshes = houseMeshes(built.map(({ data }) => data), detail);
      const parts = [...own, ...meshes];
      if (parts.length === 0) return null;
      return {
        object: parts.length === 1 ? parts[0] : new THREE.Group().add(...parts),
        dispose: () => meshes.forEach(({ geometry }) => geometry.dispose()),
      };
    },
    dispose() {
      look.dispose();
      shadeMaterial.dispose();
      for (const model of models.values()) void model.then((m) => m.dispose());
      releaseBuilder(workers);
    },
  };
};

export const houseSolids: LayerFactory = async (_app, world) => {
  const workers = await acquireBuilder();
  return {
    id: 'haeuser-fest',
    cellSize: CELL,
    levels: [{ until: SOLID, needs: 'neighbors' }],
    async build(cell): Promise<CellPart | null> {
      const meshes = await workers.build(world, cell, 'solid');
      if (meshes.length === 0) return null;
      const solids = meshes.map(({ id, data }) => {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
        geometry.setIndex(new THREE.BufferAttribute(data.index, 1));
        return { id: `haus-${id}`, geometry };
      });
      return { solids, dispose: () => solids.forEach(({ geometry }) => geometry.dispose()) };
    },
    dispose: () => releaseBuilder(workers),
  };
};

function toGeometry({ position, normal, uv, color, surface, index }: MeshData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('tint', new THREE.BufferAttribute(color, 4, true));
  geometry.setAttribute('surface', new THREE.BufferAttribute(surface, 4, true));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

/** Ein Gebäude gehört zu der Zelle, in der sein Schwerpunkt liegt. */
function buildingsIn(cell: Cell, buildings: readonly Building[]): Building[] {
  const { x: left, z: top, size, entry } = cell;
  const clamp = (v: number, min: number) => Math.min(Math.max(v, min), min + TILE_SIZE - 1e-6);
  return buildings.filter((b) => {
    const [cx, cz] = centerOf(b);
    const x = clamp(cx, entry.ix * TILE_SIZE);
    const z = clamp(cz, entry.iz * TILE_SIZE);
    return x >= left && x < left + size && z >= top && z < top + size;
  });
}

function surroundings(world: World, cell: Cell): { around: Building[]; roads: Road[] } {
  const around: Building[] = [];
  const roads: Road[] = [];
  const near = (x: number, z: number, reach: number) =>
    x > cell.x - reach && x < cell.x + cell.size + reach && z > cell.z - reach && z < cell.z + cell.size + reach;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const data = dx === 0 && dz === 0 ? world.tile(cell.entry) : world.neighbor(cell.entry, dx, dz);
      if (!data) continue;
      for (const b of data.tile.buildings) if (b.footprint.some(([x, z]) => near(x, z, AROUND))) around.push(b);
      for (const r of data.tile.roads) {
        if (r.line.some(([x, , z], i) => {
          const q = r.line[i + 1] ?? r.line[i]!;
          return near(x, z, ROADS) || near((x + q[0]) / 2, (z + q[2]) / 2, ROADS);
        })) roads.push(r);
      }
    }
  }
  return { around, roads };
}
