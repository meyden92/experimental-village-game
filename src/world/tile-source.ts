import * as THREE from 'three/webgpu';
import { GROUND_PIXELS } from './grid.ts';
import type { TileData } from './layer.ts';
import type { Tile, TileEntry, WorldIndex } from './schema.ts';
import { levelTerrain } from '../landmarks/level.ts';
import { YARD_MODELS } from '../yard/models.ts';
import { clearPylons } from './clear-pylons.ts';
import { clearRoads } from './clear-roads.ts';
import { withExtraBuildings } from './extra-buildings.ts';
import { withoutFalseSolar } from './false-solar.ts';
import { withSurvey } from './survey.ts';
import { withSettled } from './settle.ts';
import { decodeTerrain } from './terrain.ts';
import { carveWaters, clearWaters, paintWaters } from '../water/waters.ts';

const ROOT = `${import.meta.env.BASE_URL}world/`;
const ANISOTROPY = 8;

type Answer = { id: number; classes: Uint8Array } | { id: number; error: string };

async function get(path: string): Promise<Response> {
  const response = await fetch(ROOT + path);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response;
}

/** Liest index.json. null, wenn es keine Kacheln gibt (Vite antwortet dann mit der Startseite). */
export async function loadIndex(): Promise<WorldIndex | null> {
  const response = await fetch(`${ROOT}index.json`);
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) return null;
  return (await response.json()) as WorldIndex;
}

const MODELLED = new Set(Object.values(YARD_MODELS).flat());

/** Holt und entschlüsselt die Dateien einer Kachel. */
export class TileSource {
  private readonly index: WorldIndex;
  private readonly worker = new Worker(new URL('./tile-decoder.worker.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, PromiseWithResolvers<Uint8Array>>();
  private next = 0;

  constructor(index: WorldIndex) {
    this.index = index;
    this.worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      const request = this.waiting.get(data.id);
      this.waiting.delete(data.id);
      if ('classes' in data) request?.resolve(data.classes);
      else request?.reject(new Error(data.error));
    };
    this.worker.onerror = (event) => {
      for (const request of this.waiting.values()) request.reject(new Error(event.message));
      this.waiting.clear();
    };
  }

  async load(entry: TileEntry): Promise<TileData> {
    const folder = `tiles/${entry.id}/`;
    const [tile, heights, classes] = await Promise.all([
      get(`${folder}tile.json`).then((r) => r.json() as Promise<Tile>),
      get(`${folder}terrain.bin`).then(async (r) => carveWaters(levelTerrain(decodeTerrain(await r.arrayBuffer(), this.index), entry), entry)),
      get(`${folder}ground.png`).then(async (r) => this.decodeClasses(await r.blob())),
    ]);
    paintWaters(classes, entry, this.index.groundClasses.indexOf('water'), this.index.groundClasses.indexOf('meadow'), this.index.groundClasses.indexOf('lawn'));
    const dry = clearWaters(clearRoads(clearPylons(tile), heights, entry), heights, entry);
    return { entry, tile: withSettled(withSurvey(withExtraBuildings(withoutFalseSolar(dry), heights, entry), heights, entry), heights, entry, MODELLED), heights, classes };
  }

  dispose(): void {
    this.worker.terminate();
    for (const request of this.waiting.values()) request.reject(new Error('Welt entladen'));
    this.waiting.clear();
  }

  private decodeClasses(file: Blob): Promise<Uint8Array> {
    const request = Promise.withResolvers<Uint8Array>();
    const id = this.next++;
    this.waiting.set(id, request);
    this.worker.postMessage({ id, file });
    return request.promise;
  }
}

/** Texturen einer Kachel. uv (0,0) liegt an der Nordwestecke, u nach Osten, v nach Süden. */
export interface TileMaps {
  /** Luftbild in sRGB */
  readonly aerial: THREE.Texture;
  /** Bodenarten als R8, ohne Filter; Wert = Klasse / 255 */
  readonly classes: THREE.DataTexture;
}

/** Teilt die Texturen einer Kachel zwischen allen Zellen, die sie brauchen. */
export class TileMapStore {
  private readonly entries = new Map<string, { users: number; maps: Promise<TileMaps> }>();

  acquire(data: TileData): Promise<TileMaps> {
    const { id } = data.entry;
    let entry = this.entries.get(id);
    if (!entry) this.entries.set(id, (entry = { users: 0, maps: loadMaps(data) }));
    entry.users++;
    return entry.maps;
  }

  release(tileId: string): void {
    const entry = this.entries.get(tileId);
    if (!entry || --entry.users > 0) return;
    this.entries.delete(tileId);
    entry.maps.then(
      ({ aerial, classes }) => {
        aerial.dispose();
        (aerial.image as ImageBitmap).close();
        classes.dispose();
      },
      () => {},
    );
  }
}

async function loadMaps({ entry, classes }: TileData): Promise<TileMaps> {
  const file = await get(`tiles/${entry.id}/aerial.webp`).then((r) => r.blob());
  const aerial = new THREE.Texture(await createImageBitmap(file, { premultiplyAlpha: 'none' }));
  aerial.colorSpace = THREE.SRGBColorSpace;
  aerial.flipY = false;
  aerial.anisotropy = ANISOTROPY;
  aerial.needsUpdate = true;
  const classMap = new THREE.DataTexture(classes, GROUND_PIXELS, GROUND_PIXELS, THREE.RedFormat);
  classMap.needsUpdate = true;
  return { aerial, classes: classMap };
}
