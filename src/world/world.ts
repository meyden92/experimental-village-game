import { FOOT_LAYER } from '../sky/foot-shade.ts';
import { SHADOW_ONLY } from '../sky/sun-shadow.ts';
import { floatHeight, type Waters, watersNear } from '../water/waters.ts';
import * as THREE from 'three/webgpu';
import type { App, System } from '../core/app.ts';
import { distanceToSquare, levelFor, splitTile } from './cells.ts';
import { GROUND_PIXELS, TILE_SIZE, tileAt, tileId } from './grid.ts';
import type { FarView } from './far-view.ts';
import type { Cell, CellPart, FarKind, LayerFactory, Level, TileData, TileLayer } from './layer.ts';
import type { TileEntry, WorldIndex } from './schema.ts';
import { footingOf, sampleTerrain, type Footing, type Ground } from './terrain.ts';
import { TileMapStore, TileSource } from './tile-source.ts';
import { uploadsOf, type Upload } from './upload.ts';

/** So viele Zellen sind gleichzeitig in Arbeit. */
const MAX_JOBS = 6;
/** Rechenzeit pro Bild für Bauen und Einhängen, in ms. Mindestens ein Schritt läuft immer. */
const FRAME_BUDGET = 2.5;
/** So viele Bytes neuer Netze gehen pro Bild zur Grafikkarte, mindestens ein Datensatz. */
const UPLOAD_BUDGET = 3e6;
/** Neue Objekte pro Bild */
const MAX_COMMITS = 2;
/** Erst nach so viel Weg (m) werden die Entfernungen neu bestimmt. */
const REFRESH_DISTANCE = 3;
const RETRY_AFTER = 5000;
/** Größere Netze (m), etwa der Boden, sind nie ganz verdeckt. */
const HIDEABLE = 160;
/** Verdecktes werfen weiter Schatten. */
const ONLY_SHADOW = (1 << SHADOW_ONLY) | (1 << FOOT_LAYER);

/** Eine Zelle in einer Schicht. */
interface Slot {
  layer: TileLayer;
  cell: Cell;
  /** Stufe, die gerade gilt; null, solange nichts gebaut ist */
  level: number | null;
  part: CellPart | null;
  job: { level: number; abort: AbortController } | null;
  retryAt: number;
}

interface LoadedTile {
  entry: TileEntry;
  data: TileData | null;
  promise: Promise<TileData>;
}

/** Lädt die Welt um den Blickpunkt und gibt sie dahinter wieder frei. */
export class World implements System, Ground {
  readonly index: WorldIndex;
  readonly maps = new TileMapStore();
  /**
   * Höhe des begehbaren Bodens über dem Gelände, etwa für Gehwege. Das Bodenpaket setzt sie.
   * Muss zum gezeichneten Boden passen.
   */
  surfaceOffset: ((tile: TileData, x: number, z: number) => number) | null = null;

  private readonly app: App;
  private readonly source: TileSource;
  private readonly entries: Map<string, TileEntry>;
  private readonly tiles = new Map<string, LoadedTile>();
  /** Grobe Ansicht der ganzen Gemeinde, null ohne `public/far/` */
  readonly far: FarView | null;
  /** Zellen, die je Kachel und Art noch fehlen, bis die Fernsicht dort weichen kann */
  private readonly missing = new Map<string, number>();
  private readonly layers: TileLayer[] = [];
  private readonly slots: Slot[] = [];
  private readonly group = new THREE.Group();
  private readonly animated = new Set<CellPart>();
  /** Netze, die verdeckt sein können: ihr Ort in der Welt und ihre eigentlichen Ebenen */
  private readonly hideable = new Map<THREE.Mesh, { box: THREE.Box3; layers: number }>();
  private readonly toBuild: (() => void)[] = [];
  private readonly toUpload: Upload[] = [];
  private readonly toShow: (() => void)[] = [];
  private readonly focus = new THREE.Vector2(Infinity, Infinity);
  private queue: { slot: Slot; level: number; distance: number }[] = [];
  private jobs = 0;
  private tileRange = 0;
  private dirty = true;
  private refreshAt = 0;
  private lastTile: TileData | null = null;
  /** Gewässer je Kachel */
  private readonly waters = new WeakMap<TileData, Waters>();
  private readonly corner = new THREE.Matrix4();

  private constructor(app: App, index: WorldIndex, far: FarView | null) {
    this.far = far;
    this.app = app;
    this.index = index;
    this.source = new TileSource(index);
    this.entries = new Map(index.tiles.map((t) => [t.id, t]));
    this.group.name = 'Welt';
  }

  static async create(
    app: App,
    index: WorldIndex,
    far: FarView | null,
    factories: readonly LayerFactory[],
  ): Promise<World> {
    const world = new World(app, index, far);
    for (const factory of factories) world.addLayer(await factory(app, world));
    if (far) world.group.add(far.object);
    app.scene.add(world.group);
    app.beforeDraw.add(world.hide);
    app.ground = world;
    app.world = world;
    return world;
  }

  /** Geladene Kachel an einer Stelle, sonst null. */
  tileAt(x: number, z: number): TileData | null {
    const { ix, iz } = tileAt(x, z);
    const last = this.lastTile;
    if (last && last.entry.ix === ix && last.entry.iz === iz) return last;
    const data = this.tiles.get(tileId({ ix, iz }))?.data ?? null;
    if (data) this.lastTile = data;
    return data;
  }

  /** Daten der Kachel, zu der eine Zelle gehört. In build immer da, außer bei `needs: 'none'`. */
  tile({ id }: TileEntry): TileData {
    const data = this.tiles.get(id)?.data;
    if (!data) throw new Error(`Kachel ${id} ist nicht geladen`);
    return data;
  }

  /** Geladener Nachbar, sonst null. dx nach Osten, dz nach Süden. */
  neighbor({ ix, iz }: TileEntry, dx: number, dz: number): TileData | null {
    return this.tiles.get(tileId({ ix: ix + dx, iz: iz + dz }))?.data ?? null;
  }

  heightAt(x: number, z: number): number {
    const data = this.tileAt(x, z);
    if (!data) return this.far?.heightAt(x, z) ?? 0;
    return floatHeight(this.watersOf(data), x, z, this.bedAt(data, x, z));
  }

  swimsAt(x: number, z: number): boolean {
    const data = this.tileAt(x, z);
    if (!data) return false;
    const bed = this.bedAt(data, x, z);
    return floatHeight(this.watersOf(data), x, z, bed) > bed;
  }

  /** Gelände samt Grund der Gewässer */
  private bedAt(data: TileData, x: number, z: number): number {
    return sampleTerrain(data.heights, data.entry, x, z) + (this.surfaceOffset?.(data, x, z) ?? 0);
  }

  private watersOf(data: TileData): Waters {
    let found = this.waters.get(data);
    if (!found) this.waters.set(data, (found = watersNear(data.entry)));
    return found;
  }

  footingAt(x: number, z: number): Footing | null {
    return footingOf(this.classAt(x, z) ?? '');
  }

  /** Bodenart aus `groundClasses`, null ohne geladene Kachel */
  classAt(x: number, z: number): string | null {
    const data = this.tileAt(x, z);
    if (!data) return null;
    const pixel = (at: number, corner: number) => Math.min(GROUND_PIXELS - 1, Math.floor(((at - corner) / TILE_SIZE) * GROUND_PIXELS));
    const { ix, iz } = data.entry;
    const kind = data.classes[pixel(z, iz * TILE_SIZE) * GROUND_PIXELS + pixel(x, ix * TILE_SIZE)]!;
    return this.index.groundClasses[kind] ?? null;
  }

  update(dt: number): void {
    const { x, z } = this.app.camera.position;
    this.moveFocus(x, z);
    this.advance(FRAME_BUDGET, MAX_COMMITS, UPLOAD_BUDGET);
    for (const part of this.animated) part.update!(dt);
  }

  /** Lädt alles, was von einer Stelle aus im Umkreis `radius` zu sehen sein muss. */
  async prepare(x: number, z: number, radius: number, onProgress: (share: number) => void = () => {}): Promise<void> {
    this.dirty = true;
    this.moveFocus(x, z);
    const left = () => this.queue.length + this.jobs;
    const total = Math.max(1, left());
    while (this.isBusy(radius)) {
      this.advance(Infinity, Infinity, Infinity);
      onProgress(1 - left() / total);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  /** Steht im Umkreis (m) der Kamera alles? */
  settled(radius: number): boolean {
    return !this.isBusy(radius);
  }

  dispose(): void {
    for (const slot of this.slots) {
      slot.job?.abort.abort();
      this.clear(slot);
    }
    this.slots.length = this.queue.length = 0;
    for (const layer of this.layers) layer.dispose?.();
    this.far?.dispose();
    this.source.dispose();
    this.tiles.clear();
    this.app.beforeDraw.delete(this.hide);
    this.app.scene.remove(this.group);
  }

  private addLayer(layer: TileLayer): void {
    this.layers.push(layer);
    for (const entry of this.entries.values()) {
      for (const cell of splitTile(entry, layer.cellSize)) {
        this.slots.push({ layer, cell, level: null, part: null, job: null, retryAt: 0 });
        if (layer.replaces) this.countMissing(cell, layer.replaces, 1);
      }
    }
    for (const { needs, until } of layer.levels) {
      if (needs !== 'none') this.tileRange = Math.max(this.tileRange, until);
    }
  }

  /** Schaltet die Fernsicht einer Kachel, wenn die letzte Zelle dazukommt oder die erste geht. */
  private countMissing({ entry }: Cell, kind: FarKind, change: 1 | -1): void {
    const key = `${entry.id} ${kind}`;
    const before = this.missing.get(key) ?? 0;
    const after = before + change;
    this.missing.set(key, after);
    if ((before === 0) !== (after === 0)) this.far?.setHidden(entry.ix, entry.iz, kind, after === 0);
  }

  private moveFocus(x: number, z: number): void {
    const now = performance.now();
    const moved = Math.hypot(x - this.focus.x, z - this.focus.y) >= REFRESH_DISTANCE;
    if (!moved && !this.dirty && !(this.refreshAt > 0 && now >= this.refreshAt)) return;
    this.focus.set(x, z);
    this.dirty = false;
    this.refreshAt = 0;
    this.refresh(now);
  }

  /** Vergleicht für jede Zelle die gewünschte mit der gezeigten Stufe. */
  private refresh(now: number): void {
    this.queue.length = 0;
    for (const slot of this.slots) {
      const { layer, cell, job } = slot;
      const distance = distanceToSquare(this.focus.x, this.focus.y, cell.x, cell.z, cell.size);
      const wanted = levelFor(layer.levels, distance, slot.level);
      if (job && job.level !== wanted) {
        job.abort.abort();
        slot.job = null;
      }
      if (wanted === null) {
        if (slot.level !== null) this.clear(slot);
        continue;
      }
      if (wanted === slot.level || slot.job) continue;
      if (slot.retryAt > now) {
        this.refreshAt = Math.max(this.refreshAt, slot.retryAt);
        continue;
      }
      this.queue.push({ slot, level: wanted, distance });
    }
    this.queue.sort((a, b) => a.distance - b.distance);

    const keep = this.tileRange + 1.5 * TILE_SIZE;
    for (const [id, { entry, data }] of this.tiles) {
      const distance = distanceToSquare(this.focus.x, this.focus.y, entry.ix * TILE_SIZE, entry.iz * TILE_SIZE, TILE_SIZE);
      if (data && distance > keep) this.tiles.delete(id);
    }
  }

  private isBusy(radius: number): boolean {
    if (this.queue.some((q) => q.distance <= radius)) return true;
    if (this.jobs === 0) return false;
    return this.slots.some(
      ({ job, cell }) => job && distanceToSquare(this.focus.x, this.focus.y, cell.x, cell.z, cell.size) <= radius,
    );
  }

  /** Startet neue Arbeit und erledigt fertige, bis die Zeit für dieses Bild um ist. */
  private advance(budget: number, maxCommits: number, maxBytes: number): void {
    while (this.jobs < MAX_JOBS && this.queue.length > 0) {
      const { slot, level } = this.queue.shift()!;
      void this.run(slot, level);
    }
    let bytes = 0;
    do {
      const upload = this.toUpload.shift();
      if (!upload) break;
      upload.run();
      bytes += upload.bytes;
    } while (bytes + (this.toUpload[0]?.bytes ?? 0) <= maxBytes);
    const start = performance.now();
    let commits = 0;
    do {
      const show = commits < maxCommits ? this.toShow.shift() : undefined;
      if (show) commits++;
      const step = show ?? this.toBuild.shift();
      if (!step) break;
      step();
    } while (performance.now() - start < budget);
  }

  private async run(slot: Slot, level: number): Promise<void> {
    const { layer, cell } = slot;
    const abort = new AbortController();
    const { signal } = abort;
    const job = (slot.job = { level, abort });
    this.jobs++;
    try {
      await this.loadTiles(cell.entry, layer.levels[level]!);
      const part = await inTurn(this.toBuild, () => (signal.aborted ? null : layer.build(cell, level, signal)));
      if (part?.object && !signal.aborted) await this.upload(part.object, signal);
      await inTurn(this.toShow, () => {
        if (signal.aborted) return part?.dispose();
        this.clear(slot);
        this.show(slot, level, part);
      });
    } catch (error) {
      if (signal.aborted) return;
      console.error(`Schicht ${layer.id}, Zelle ${cell.id}, Stufe ${level}:`, error);
      slot.retryAt = performance.now() + RETRY_AFTER;
      this.refreshAt = slot.retryAt;
    } finally {
      this.jobs--;
      if (slot.job === job) slot.job = null;
    }
  }

  private async upload(object: THREE.Object3D, signal: AbortSignal): Promise<void> {
    await Promise.all(uploadsOf(this.app.renderer, object).map(({ bytes, run }) => new Promise<void>((resolve, reject) => {
      this.toUpload.push({
        bytes,
        run() {
          try {
            if (!signal.aborted) run();
            resolve();
          } catch (error) {
            reject(error);
          }
        },
      });
    })));
  }

  private async loadTiles({ ix, iz }: TileEntry, { needs = 'tile' }: Level): Promise<void> {
    if (needs === 'none') return;
    const reach = needs === 'neighbors' ? 1 : 0;
    const loading: Promise<TileData>[] = [];
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const entry = this.entries.get(tileId({ ix: ix + dx, iz: iz + dz }));
        if (entry) loading.push(this.loadTile(entry));
      }
    }
    await Promise.all(loading);
  }

  private loadTile(entry: TileEntry): Promise<TileData> {
    const known = this.tiles.get(entry.id);
    if (known) return known.promise;
    const loaded: LoadedTile = { entry, data: null, promise: this.source.load(entry) };
    this.tiles.set(entry.id, loaded);
    loaded.promise.then(
      (data) => void (loaded.data = data),
      () => void this.tiles.delete(entry.id),
    );
    return loaded.promise;
  }

  private show(slot: Slot, level: number, part: CellPart | null): void {
    const { cell, layer } = slot;
    slot.level = level;
    slot.part = part;
    if (layer.replaces) this.countMissing(cell, layer.replaces, -1);
    if (!part) return;
    if (part.object) {
      part.object.position.set(cell.x, 0, cell.z);
      part.object.traverse((o) => {
        o.updateMatrix();
        o.matrixAutoUpdate = false;
      });
      part.object.updateMatrixWorld(true);
      part.object.traverse((o) => this.watch(o));
      this.group.add(part.object);
    }
    this.corner.makeTranslation(cell.x, 0, cell.z);
    for (const { id, geometry, matrix, ...options } of part.solids ?? []) {
      const toWorld = this.corner.clone();
      if (matrix) toWorld.multiply(matrix);
      this.app.colliders.add(`${layer.id}:${id}`, geometry, { ...options, matrix: toWorld });
    }
    if (part.update) this.animated.add(part);
  }

  /** Merkt sich ein Netz, wenn es als Ganzes hinter etwas verschwinden kann. */
  private watch(object: THREE.Object3D): void {
    const { geometry, layers, frustumCulled, matrixWorld } = object as THREE.Mesh;
    if (!geometry?.boundingBox || !frustumCulled || (layers.mask & 1) === 0 || geometry instanceof THREE.InstancedBufferGeometry) return;
    const box = geometry.boundingBox.clone().applyMatrix4(matrixWorld);
    if (Math.max(box.max.x - box.min.x, box.max.z - box.min.z) < HIDEABLE) this.hideable.set(object as THREE.Mesh, { box, layers: layers.mask });
  }

  /** Verdeckte Häuser und anderes stehen nur noch in den Schattenkarten. */
  private readonly hide = (): void => {
    const { hiding } = this.app;
    for (const [mesh, { box, layers }] of this.hideable) mesh.layers.mask = hiding?.box(box) ? (layers & ~1) | (mesh.castShadow ? ONLY_SHADOW : 0) : layers;
  };

  /** So viele Netze sind gerade verdeckt, für tools/stages.ts */
  get hiddenCount(): number {
    return [...this.hideable.keys()].filter(({ layers }) => (layers.mask & 1) === 0).length;
  }

  private clear(slot: Slot): void {
    const { part, layer, cell } = slot;
    if (layer.replaces && slot.level !== null) this.countMissing(cell, layer.replaces, 1);
    slot.level = null;
    slot.part = null;
    if (!part) return;
    if (part.object) {
      this.group.remove(part.object);
      part.object.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const known = this.hideable.get(mesh);
        if (!known) return;
        // Eigene Modelle zeigt eine andere Zelle vielleicht wieder.
        mesh.layers.mask = known.layers;
        this.hideable.delete(mesh);
      });
    }
    for (const { id } of part.solids ?? []) this.app.colliders.remove(`${layer.id}:${id}`);
    this.animated.delete(part);
    part.dispose();
    // three.js r188 merkt sich je Netz, wie es gezeichnet wird, samt allen Daten, und vergisst das erst hier. Erst nach den
    // Formen, denn sie geben dabei Daten frei, die nur in der Grafikkarte liegen. Die Shader behält `warm-up.ts`.
    part.object?.traverse((o) => o.dispose());
  }
}

/** Führt einen Arbeitsschritt aus, wenn seine Schlange in einem Bild an der Reihe ist. */
function inTurn<T>(queue: (() => void)[], run: () => T | Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    queue.push(() => {
      try {
        resolve(run());
      } catch (error) {
        reject(error);
      }
    });
  });
}
