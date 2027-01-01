import { TILE_SIZE } from '../world/grid.ts';
import type { TileData } from '../world/layer.ts';
import type { TileEntry } from '../world/schema.ts';
import type { World } from '../world/world.ts';
import { ridgeAt } from '../fields/data.ts';
import type { GroundData } from './ground-mesh.ts';
import type { Job, TileResult } from './ground.worker.ts';
import type { MeshJob } from './ground.worker.ts';
import { surfaceOffset } from './roads.ts';
import { yardData } from './yard.ts';
import { yardOffset, type YardData } from './yard-data.ts';

/** Ohne den zweiten bis vierten Worker wartet beim Laden des Dorfs alles auf den Boden. */
const WORKERS = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 2));

/** Bereitet Straßenfelder und Bodenmaterialien je Kachel vor und teilt sie zwischen Boden, Gras und Pflanzen. */
export class GroundTiles {
  private readonly world: World;
  private readonly workers = Array.from({ length: WORKERS }, () => new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' }));
  /** Worker je Kachel: Er behält ihre Daten für die Netze. */
  private readonly owners = new Map<string, Worker>();
  private readonly waiting = new Map<number, PromiseWithResolvers<unknown>>();
  private readonly tiles = new Map<string, { users: number; ready: Promise<TileResult>; data: TileResult | null }>();
  private next = 0;
  private nextWorker = 0;
  private yard: YardData | null = null;

  constructor(world: World) {
    this.world = world;
    for (const worker of this.workers) {
      worker.onmessage = ({ data }: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
        const request = this.waiting.get(data.id);
        this.waiting.delete(data.id);
        if (data.error) request?.reject(new Error(data.error));
        else request?.resolve(data.result);
      };
      worker.onerror = (event) => {
        for (const request of this.waiting.values()) request.reject(new Error(event.message));
        this.waiting.clear();
      };
    }
    world.surfaceOffset = (tile, x, z) =>
      surfaceOffset(this.peek(tile.entry.id)?.field ?? null, tile.entry, x, z) + (this.yard ? yardOffset(this.yard, x, z) : 0) + ridgeAt(x, z);
  }

  /** Höhen und Rasen des Hofs, sobald die erste Kachel sie geladen hat */
  get yardData(): YardData | null {
    return this.yard;
  }

  /** Fertige Kachel oder null. */
  peek(id: string): TileResult | null {
    return this.tiles.get(id)?.data ?? null;
  }

  /** Braucht die acht Nachbarn, siehe `needs: 'neighbors'`. Jeder Aufruf braucht ein release. */
  acquire(tile: TileData): Promise<TileResult> {
    const { entry } = tile;
    let item = this.tiles.get(entry.id);
    if (!item) {
      const around = this.around(entry);
      const aerialOf = (id: string) => new URL(`${import.meta.env.BASE_URL}world/tiles/${id}/aerial.webp`, location.href).href;
      const ready = yardData().then((yard) => this.send<TileResult>({
        type: 'tile',
        entry: { id: entry.id, ix: entry.ix, iz: entry.iz },
        heights: tile.heights,
        classes: tile.classes,
        classNames: this.world.index.groundClasses,
        roads: around.flatMap((t) => t.tile.roads),
        plots: around.flatMap((t) => t.tile.plots),
        trees: tile.tile.trees,
        hedges: tile.tile.hedges,
        propsUrl: new URL(`${import.meta.env.BASE_URL}props/${entry.id}.json`, location.href).href,
        aerialUrl: aerialOf(entry.id),
        aerialsBeside: [-1, 0, 1].flatMap((z) => [-1, 0, 1].map((x) => around.find(({ entry: { ix, iz } }) => (x || z) && ix === entry.ix + x && iz === entry.iz + z))).map((t) => (t ? aerialOf(t.entry.id) : null)),
        lawn: (this.yard = yard).lawn,
      }));
      const created = { users: 0, ready, data: null as TileResult | null };
      ready.then((data) => void (created.data = data), () => {});
      this.tiles.set(entry.id, (item = created));
    }
    item.users++;
    return item.ready;
  }

  release(id: string): void {
    const item = this.tiles.get(id);
    if (!item || --item.users > 0) return;
    this.tiles.delete(id);
    this.send({ type: 'drop', tile: id }).catch(() => {});
  }

  mesh(job: Omit<MeshJob, 'type'>): Promise<GroundData> {
    return this.send<GroundData>({ type: 'mesh', ...job });
  }

  /** Bewuchs einer Kachel, die mit acquire gehalten wird. */
  async cover(tile: TileData): Promise<Uint8Array> {
    const { entry } = tile;
    const { kinds } = await this.acquire(tile);
    try {
      const x0 = entry.ix * TILE_SIZE;
      const z0 = entry.iz * TILE_SIZE;
      const touches = (x: number, z: number) => x > x0 - 5 && z > z0 - 5 && x < x0 + TILE_SIZE + 5 && z < z0 + TILE_SIZE + 5;
      const around = this.around(entry);
      return await this.send<Uint8Array>({
        type: 'cover',
        tile: entry.id,
        propsUrl: new URL(`${import.meta.env.BASE_URL}props/${entry.id}.json`, location.href).href,
        input: {
          tile: { ix: entry.ix, iz: entry.iz },
          kinds,
          classes: tile.classes,
          buildingClass: this.world.index.groundClasses.indexOf('building'),
          plots: around.flatMap((t) => t.tile.plots),
          trees: around.flatMap((t) => t.tile.trees.filter((tree) => touches(tree.x, tree.z))),
          hedges: around.flatMap((t) => t.tile.hedges.filter((hedge) => hedge.line.some(([x, , z]) => touches(x, z)))),
        },
      });
    } finally {
      this.release(entry.id);
    }
  }

  private around(entry: TileEntry): TileData[] {
    const tiles: TileData[] = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const near = this.world.neighbor(entry, dx, dz);
        if (near) tiles.push(near);
      }
    }
    return tiles;
  }

  dispose(): void {
    this.world.surfaceOffset = null;
    for (const worker of this.workers) worker.terminate();
    for (const request of this.waiting.values()) request.reject(new Error('Boden entladen'));
    this.waiting.clear();
  }

  private workerFor(job: Job): Worker {
    const id = job.type === 'tile' ? job.entry.id : job.tile;
    const worker = this.owners.get(id) ?? this.workers[this.nextWorker++ % this.workers.length]!;
    if (job.type === 'drop') this.owners.delete(id);
    else this.owners.set(id, worker);
    return worker;
  }

  private send<T>(job: Job): Promise<T> {
    const request = Promise.withResolvers<unknown>();
    const id = this.next++;
    this.waiting.set(id, request);
    this.workerFor(job).postMessage({ id, job });
    return request.promise as Promise<T>;
  }
}

const stores = new WeakMap<World, GroundTiles>();

/** Straßenfelder und Bodenmaterialien der geladenen Kacheln, auch für Gras und Pflanzen. */
export function groundTiles(world: World): GroundTiles {
  let tiles = stores.get(world);
  if (!tiles) stores.set(world, (tiles = new GroundTiles(world)));
  return tiles;
}
