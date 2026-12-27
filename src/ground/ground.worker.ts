import type { TileProps } from '../props/format.ts';
import { applyFieldCover, applyFieldKinds } from '../fields/margin.ts';
import { applyTrackCover, applyTrackKinds } from '../fields/tracks.ts';
import { applyProps } from './cover-props.ts';
import type { Hedge, Plot, Road, TileEntry, Tree } from '../world/schema.ts';
import { TILE_SIZE } from '../world/grid.ts';
import { buildCover, dryLawn, type CoverInput } from './cover.ts';
import { buildGround, DETAIL, type GroundData } from './ground-mesh.ts';
import { buildKinds, type AerialSample } from './kinds.ts';
import { soilUnderHedges } from './hedge-soil.ts';
import { houseBeds, vegetablePatches, type Patch } from './house-beds.ts';
import { applySurveyCover, applySurveyKinds, insideSurvey, POOLS, ROAD_PARTS, surveySurfaces } from './survey-kinds.ts';
import { applyYardCover, applyYardKinds, sunkenHeights } from './yard-data.ts';
import { roughenForest, tidyGaps } from './tidy.ts';
import { yardTone } from './yard-tone.ts';
import { buildRoadField, localPaint, type Paint, type RoadField } from './roads.ts';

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
  /** Luftbilder ringsum, zeilenweise von Nordwest nach Südost, null in der Mitte und wo es keine Kachel gibt */
  aerialsBeside: (string | null)[];
  propsUrl: string;
  trees: Tree[];
  hedges: Hedge[];
  /** Rasenanteil im Hof der 19a, siehe yard-data.ts */
  lawn: Uint8Array;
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
  /** Farbton der Höfe, siehe yard-tone.ts */
  tone: Uint8Array<ArrayBuffer> | null;
  /** Umrisse der Gemüsebeete dieser Kachel */
  patches: Patch[];
}
export interface CoverJob {
  type: 'cover';
  tile: string;
  input: Omit<CoverInput, 'field'>;
  /** Ausstattung der Kachel, siehe docs/ausstattung.md */
  propsUrl: string;
}
export type Job = TileJob | MeshJob | CoverJob | DropJob;

const AERIAL_SIZE = 125;
const tiles = new Map<string, { heights: Float32Array; sunk: Float32Array; field: RoadField | null; roads: Road[]; lines: Paint[]; pools: [number, number][][]; lawn: Uint8Array; aerial: AerialSample | null }>();

/** Jedes Luftbild brauchen bis zu neun Kacheln, die zuletzt gelesenen bleiben deshalb liegen. */
const aerials = new Map<string, Promise<AerialSample | null>>();
const AERIALS_KEPT = 48;

function readAerial(url: string): Promise<AerialSample | null> {
  const image = aerials.get(url) ?? loadAerial(url);
  aerials.delete(url);
  aerials.set(url, image);
  if (aerials.size > AERIALS_KEPT) aerials.delete(aerials.keys().next().value!);
  return image;
}

async function loadAerial(url: string): Promise<AerialSample | null> {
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

async function readProps(url: string): Promise<TileProps | null> {
  try {
    const response = await fetch(url);
    // Leere Kacheln haben keine Datei, Vite antwortet dann mit der Startseite.
    return response.ok && response.headers.get('content-type')?.includes('json') ? ((await response.json()) as TileProps) : null;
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
    const field = buildRoadField(job.roads, job.entry, ROAD_PARTS);
    const isField = job.classNames.indexOf('field');
    const [aerial, props, beside] = await Promise.all([readAerial(job.aerialUrl), readProps(job.propsUrl), Promise.all(job.aerialsBeside.map((url) => url && readAerial(url)))]);
    tiles.set(job.entry.id, { heights: job.heights, sunk: sunkenHeights(job.heights, job.entry), field, roads: job.roads, lines: localPaint(ROAD_PARTS.paint ?? [], job.entry).filter(({ look }) => look !== 'road'), pools: POOLS.map((ring) => ring.map(([x, z]): [number, number] => [x - job.entry.ix * TILE_SIZE, z - job.entry.iz * TILE_SIZE])).filter((ring) => ring.some(([x, z]) => x > -5 && z > -5 && x < TILE_SIZE + 5 && z < TILE_SIZE + 5)), lawn: job.lawn, aerial });
    const kinds = buildKinds(job.classes, job.classNames, job.plots, job.entry, job.classes.includes(isField) ? aerial : null);
    houseBeds(kinds, job.classes, job.classNames.indexOf('building'), job.plots, props, job.entry, insideSurvey);
    applyFieldKinds(kinds, job.entry);
    applyTrackKinds(kinds, job.entry, job.roads, aerial);
    const patches = [...vegetablePatches(kinds, field, job.plots, props, job.trees, job.entry, insideSurvey), ...surveySurfaces.filter(({ id }) => id.includes('gemuese')).map(({ ring }) => ring)];
    const surveyed = applySurveyKinds(kinds, job.entry);
    const building = job.classNames.indexOf('building');
    tidyGaps(kinds, job.classes.map((c) => Number(c === building)), surveyed, job.entry, insideSurvey);
    roughenForest(kinds, job.entry);
    soilUnderHedges(kinds, job.entry, job.hedges);
    applyYardKinds(kinds, job.entry, job.lawn);
    const tone = aerial && yardTone(kinds, aerial, beside.map((image) => image || null));
    return { result: { field, kinds, patches, tone }, transfer: tone ? [kinds.buffer, tone.buffer] : [kinds.buffer] };
  }
  const tile = tiles.get(job.tile);
  if (!tile) throw new Error(`Boden von Kachel ${job.tile} ist nicht vorbereitet`);
  if (job.type === 'cover') {
    const cover = buildCover({ ...job.input, field: tile.field });
    if (tile.aerial) dryLawn(cover, tile.aerial);
    applyYardCover(cover, job.input.tile, tile.lawn);
    applyFieldCover(cover, job.input.tile);
    applyTrackCover(cover, job.input.tile, tile.roads);
    applySurveyCover(cover, job.input.tile);
    const props = await readProps(job.propsUrl);
    if (props) applyProps(cover, job.input.tile, props);
    return { result: cover, transfer: [cover.buffer] };
  }
  // In der Ferne fehlt das Hofmodell, dort bleibt das Gelände, wie es ist.
  const shown = job.level < DETAIL.length - 1 ? tile.sunk : tile.heights;
  const data = buildGround(shown, tile.field, job.column, job.row, job.size, DETAIL[job.level]!, tile.heights, tile.lines, tile.pools);
  const transfer: Transferable[] = [];
  for (const mesh of [data.terrain, data.paved]) {
    if (mesh) transfer.push(mesh.position.buffer, mesh.normal.buffer, mesh.index.buffer);
  }
  if (data.paved) transfer.push(data.paved.part.buffer, data.paved.tone.buffer);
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
