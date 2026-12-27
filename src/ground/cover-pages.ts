import * as THREE from 'three/webgpu';
import { GROUND_PIXELS, TERRAIN_SAMPLES, TILE_SIZE } from '../world/grid.ts';
import type { TileData } from '../world/layer.ts';
import type { World } from '../world/world.ts';
import type { GroundTiles } from './ground-tiles.ts';
import { reachOf } from './cover.ts';
import { inYard, yardRootOffset } from './yard-data.ts';
import { PATCH } from './grass-geometry.ts';
import { quality } from '../core/quality.ts';

/** Bewuchs und Geländehöhe rund um die Kamera, in Seiten aus einem festen Vorrat. */
export const PAGE = 32;
const PER_METER = GROUND_PIXELS / TILE_SIZE;
export const PAGE_PIXELS = PAGE * PER_METER;
export const PAGE_HEIGHTS = PAGE + 1;
const PAGE_PATCHES = PAGE / PATCH;
const LAYERS = Math.min(Math.ceil(64 * quality.grass.reach ** 2), 256);
/** Neue Seiten je Bild, damit nichts ruckelt */
const PER_FRAME = 2;

export interface CoverPage {
  layer: number;
  /** Nordwestecke in Weltmetern */
  x: number;
  z: number;
  /** Größte Dichte je Wuchszelle, 0 = hier wächst nichts */
  dense: Uint8Array;
  /** Höchster Rang je Wuchszelle, den ein Halm haben kann, der dort noch wächst */
  reach: Float32Array;
  /** Dasselbe nur für Rasen, siehe `sparse` in grass-geometry.ts */
  lawnReach: Float32Array;
  low: number;
  high: number;
  used: number;
}

export class CoverPages {
  readonly cover: THREE.DataArrayTexture;
  readonly heights: THREE.DataArrayTexture;
  private readonly coverData = new Uint8Array(PAGE_PIXELS * PAGE_PIXELS * 4 * LAYERS);
  private readonly heightData = new Float32Array(PAGE_HEIGHTS * PAGE_HEIGHTS * LAYERS);
  private readonly pages = new Map<string, CoverPage>();
  private readonly free = Array.from({ length: LAYERS }, (_, i) => i);
  private readonly tiles = new Map<string, { data: Uint8Array | null; used: number; ready: Promise<void> }>();
  private frame = 0;
  private readonly world: World;
  private readonly ground: GroundTiles;

  constructor(world: World, ground: GroundTiles) {
    this.world = world;
    this.ground = ground;
    this.cover = new THREE.DataArrayTexture(this.coverData, PAGE_PIXELS, PAGE_PIXELS, LAYERS);
    this.heights = new THREE.DataArrayTexture(this.heightData, PAGE_HEIGHTS, PAGE_HEIGHTS, LAYERS);
    this.heights.format = THREE.RedFormat;
    this.heights.type = THREE.FloatType;
    this.cover.needsUpdate = this.heights.needsUpdate = true;
  }

  at(px: number, pz: number): CoverPage | null {
    const page = this.pages.get(`${px}_${pz}`);
    if (page) page.used = this.frame;
    return page ?? null;
  }

  /** Lädt fehlende Seiten im Umkreis nach, die nächsten zuerst. */
  update(x: number, z: number, radius: number, limit = PER_FRAME): void {
    this.frame++;
    const missing: { px: number; pz: number; d: number }[] = [];
    for (let pz = Math.floor((z - radius) / PAGE); pz <= Math.floor((z + radius) / PAGE); pz++) {
      for (let px = Math.floor((x - radius) / PAGE); px <= Math.floor((x + radius) / PAGE); px++) {
        const d = Math.hypot(Math.max(px * PAGE - x, x - (px + 1) * PAGE, 0), Math.max(pz * PAGE - z, z - (pz + 1) * PAGE, 0));
        if (d < radius && !this.at(px, pz)) missing.push({ px, pz, d });
      }
    }
    missing.sort((a, b) => a.d - b.d);
    let built = 0;
    for (const { px, pz } of missing) if (built < limit && this.build(px, pz)) built++;
    for (const [id, tile] of this.tiles) if (this.frame - tile.used > 600) this.tiles.delete(id);
  }

  /** Wartet auf den Bewuchs aller Kacheln im Umkreis und legt die Seiten an. */
  async prepare(x: number, z: number, radius: number): Promise<void> {
    this.update(x, z, radius, Infinity);
    await Promise.all([...this.tiles.values()].map((t) => t.ready));
    this.update(x, z, radius, Infinity);
  }

  dispose(): void {
    this.cover.dispose();
    this.heights.dispose();
    this.pages.clear();
    this.tiles.clear();
  }

  private tileCover(tile: TileData): Uint8Array | null {
    const { id } = tile.entry;
    let item = this.tiles.get(id);
    if (!item) {
      if (!this.ground.peek(id)) return null;
      const created = { data: null as Uint8Array | null, used: this.frame, ready: Promise.resolve() };
      created.ready = this.ground.cover(tile).then((data) => void (created.data = data), () => void this.tiles.delete(id));
      this.tiles.set(id, (item = created));
    }
    item.used = this.frame;
    return item.data;
  }

  private build(px: number, pz: number): boolean {
    const x = px * PAGE;
    const z = pz * PAGE;
    const parts: { tile: TileData; cover: Uint8Array }[] = [];
    const seen = new Set<string>();
    for (const [cx, cz] of [[0, 0], [PAGE - 0.1, 0], [0, PAGE - 0.1], [PAGE - 0.1, PAGE - 0.1]] as const) {
      const tile = this.world.tileAt(x + cx, z + cz);
      if (!tile || seen.has(tile.entry.id)) continue;
      seen.add(tile.entry.id);
      const cover = this.tileCover(tile);
      if (!cover) return false;
      parts.push({ tile, cover });
    }
    if (parts.length === 0) return false;
    const layer = this.free.pop() ?? this.evict();
    if (layer === undefined) return false;

    const size = PAGE_PIXELS * PAGE_PIXELS * 4;
    const into = this.coverData.subarray(layer * size, (layer + 1) * size).fill(0);
    const heights = this.heightData.subarray(layer * PAGE_HEIGHTS * PAGE_HEIGHTS, (layer + 1) * PAGE_HEIGHTS * PAGE_HEIGHTS).fill(0);
    for (const { tile, cover } of parts) {
      const x0 = tile.entry.ix * TILE_SIZE;
      const z0 = tile.entry.iz * TILE_SIZE;
      const from = Math.max(x, x0), to = Math.min(x + PAGE, x0 + TILE_SIZE);
      for (let r = Math.max(z, z0) * PER_METER; r < Math.min(z + PAGE, z0 + TILE_SIZE) * PER_METER; r++) {
        const source = ((r - z0 * PER_METER) * GROUND_PIXELS + (from - x0) * PER_METER) * 4;
        into.set(cover.subarray(source, source + (to - from) * PER_METER * 4), ((r - z * PER_METER) * PAGE_PIXELS + (from - x) * PER_METER) * 4);
      }
      for (let r = Math.max(z, z0); r <= Math.min(z + PAGE, z0 + TILE_SIZE); r++) {
        const source = (r - z0) * TERRAIN_SAMPLES + from - x0;
        heights.set(tile.heights.subarray(source, source + to - from + 1), (r - z) * PAGE_HEIGHTS + from - x);
      }
    }
    const yard = this.ground.yardData;
    if (yard) for (let r = 0; r < PAGE_HEIGHTS; r++) for (let c = 0; c < PAGE_HEIGHTS; c++) if (inYard(x + c, z + r)) heights[r * PAGE_HEIGHTS + c]! += yardRootOffset(yard, x + c, z + r);
    const dense = new Uint8Array(PAGE_PATCHES * PAGE_PATCHES);
    const per = PATCH * PER_METER;
    for (let i = 0; i < PAGE_PIXELS * PAGE_PIXELS; i++) {
      const value = into[i * 4]!;
      const k = Math.floor(i / PAGE_PIXELS / per) * PAGE_PATCHES + Math.floor((i % PAGE_PIXELS) / per);
      if (value > dense[k]!) dense[k] = value;
    }
    const reach = reachOf(into, PAGE_PIXELS, per), lawnReach = reachOf(into, PAGE_PIXELS, per, true);
    let low = Infinity, high = -Infinity;
    for (const y of heights) {
      if (y < low) low = y;
      if (y > high) high = y;
    }
    for (const map of [this.cover, this.heights]) {
      map.addLayerUpdate(layer);
      map.needsUpdate = true;
    }
    this.pages.set(`${px}_${pz}`, { layer, x, z, dense, reach, lawnReach, low, high, used: this.frame });
    return true;
  }

  private evict(): number | undefined {
    let oldest: string | null = null;
    let used = this.frame;
    for (const [key, page] of this.pages) if (page.used < used) [oldest, used] = [key, page.used];
    if (oldest === null) return undefined;
    const { layer } = this.pages.get(oldest)!;
    this.pages.delete(oldest);
    return layer;
  }
}
