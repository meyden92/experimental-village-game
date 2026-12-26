import type { Plot, Road, TileEntry } from '../world/schema.ts';
import { buildCover, type CoverInput } from './cover.ts';
import { buildGround, DETAIL, type GroundData } from './ground-mesh.ts';
import { buildKinds, type AerialSample } from './kinds.ts';
import { buildRoadField, type RoadField } from './roads.ts';

/** Rechnet Straßenfelder, Bodenmaterialien und Bodennetze abseits des Hauptthreads. */

export interface TileJob {
  type: 'tile';
  entry: Pick<TileEntry, 'id' | 'ix' | 'iz'>;
  heights: Float32Array;
  classes: Uint8Array;
  classNames: string[];
  /** Eigene Straßen und die der acht Nachbarn */
  roads: Road[];
  plots: Plot[];
  aerialUrl: string;
}
export interface MeshJob {
  type: 'mesh';
  tile: string;
  column: number;
  row: number;
  size: number;
  level: number;
}
export interface DropJob {
  type: 'drop';
  tile: string;
}
export interface TileResult {
  field: RoadField | null;
  kinds: Uint8Array<ArrayBuffer>;
}
export interface CoverJob {
  type: 'cover';
  tile: string;
  input: Omit<CoverInput, 'field'>;
}
export type Job = TileJob | MeshJob | CoverJob | DropJob;

const AERIAL_SIZE = 125;
const tiles = new Map<string, { heights: Float32Array; field: RoadField | null }>();

async function readAerial(url: string): Promise<AerialSample | null> {
  try {
    const response = await fetch(url);
    const bitmap = await createImageBitmap(await response.blob(), {
      resizeWidth: AERIAL_SIZE,
      resizeHeight: AERIAL_SIZE,
      resizeQuality: 'medium',
    });
    const context = new OffscreenCanvas(AERIAL_SIZE, AERIAL_SIZE).getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return { size: AERIAL_SIZE, data: context.getImageData(0, 0, AERIAL_SIZE, AERIAL_SIZE).data };
  } catch {
    return null;
  }
}

async function run(job: Job): Promise<{ result: TileResult | GroundData | Uint8Array | null; transfer: Transferable[] }> {
  if (job.type === 'drop') {
    tiles.delete(job.tile);
    return { result: null, transfer: [] };
  }
  if (job.type === 'tile') {
    const field = buildRoadField(job.roads, job.entry);
    tiles.set(job.entry.id, { heights: job.heights, field });
    const isField = job.classNames.indexOf('field');
    const aerial = job.classes.includes(isField) ? await readAerial(job.aerialUrl) : null;
    const kinds = buildKinds(job.classes, job.classNames, job.plots, job.entry, aerial);
    return { result: { field, kinds }, transfer: [kinds.buffer] };
  }
  const tile = tiles.get(job.tile);
  if (!tile) throw new Error(`Boden von Kachel ${job.tile} ist nicht vorbereitet`);
  if (job.type === 'cover') {
    const cover = buildCover({ ...job.input, field: tile.field });
    return { result: cover, transfer: [cover.buffer] };
  }
  const data = buildGround(tile.heights, tile.field, job.column, job.row, job.size, DETAIL[job.level]!);
  const transfer: Transferable[] = [];
  for (const mesh of [data.terrain, data.paved]) {
    if (mesh) transfer.push(mesh.position.buffer, mesh.normal.buffer, mesh.index.buffer);
  }
  if (data.paved) transfer.push(data.paved.part.buffer);
  return { result: data, transfer };
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; job: Job }>) => {
  try {
    const { result, transfer } = await run(data.job);
    self.postMessage({ id: data.id, result }, { transfer });
  } catch (error) {
    self.postMessage({ id: data.id, error: String(error) });
  }
};
