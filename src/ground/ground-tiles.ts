import type { TileData } from '../world/layer.ts';
import type { World } from '../world/world.ts';
import type { GroundData } from './ground-mesh.ts';
import type { Job, TileResult } from './ground.worker.ts';
import type { MeshJob } from './ground.worker.ts';
import { surfaceOffset } from './roads.ts';

/** Bereitet Straßenfelder und Bodenmaterialien je Kachel vor und teilt sie zwischen Boden, Gras und Pflanzen. */
export class GroundTiles {
  private readonly world: World;
  private readonly worker = new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, PromiseWithResolvers<unknown>>();
  private readonly tiles = new Map<string, { users: number; ready: Promise<TileResult>; data: TileResult | null }>();
  private next = 0;

  constructor(world: World) {
    this.world = world;
    this.worker.onmessage = ({ data }: MessageEvent<{ id: number; result?: unknown; error?: string }>) => {
      const request = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if (data.error) request?.reject(new Error(data.error));
      else request?.resolve(data.result);
    };
    this.worker.onerror = (event) => {
      for (const request of this.waiting.values()) request.reject(new Error(event.message));
      this.waiting.clear();
    };
    world.surfaceOffset = (tile, x, z) => surfaceOffset(this.peek(tile.entry.id)?.field ?? null, tile.entry, x, z);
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
      const around: TileData[] = [];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const near = this.world.neighbor(entry, dx, dz);
          if (near) around.push(near);
        }
      }
      const ready = this.send<TileResult>({
        type: 'tile',
        entry: { id: entry.id, ix: entry.ix, iz: entry.iz },
        heights: tile.heights,
        classes: tile.classes,
        classNames: this.world.index.groundClasses,
        roads: around.flatMap((t) => t.tile.roads),
        plots: around.flatMap((t) => t.tile.plots),
        aerialUrl: new URL(`${import.meta.env.BASE_URL}world/tiles/${entry.id}/aerial.webp`, location.href).href,
      });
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

  dispose(): void {
    this.world.surfaceOffset = null;
    this.worker.terminate();
    for (const request of this.waiting.values()) request.reject(new Error('Boden entladen'));
    this.waiting.clear();
  }

  private send<T>(job: Job): Promise<T> {
    const request = Promise.withResolvers<unknown>();
    const id = this.next++;
    this.waiting.set(id, request);
    this.worker.postMessage({ id, job });
    return request.promise as Promise<T>;
  }
}
