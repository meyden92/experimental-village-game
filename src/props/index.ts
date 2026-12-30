import type { ShadowView } from '../core/app.ts';
import { groundTiles } from '../ground/ground-tiles.ts';
import type { Cell, CellPart, LayerFactory } from '../world/layer.ts';
import type { World } from '../world/world.ts';
import { PropField } from './field.ts';
import { expandFence, expandItem, expandWire, fenceCenter, type Placed, type PropIndex, type TileProps, wireCenter } from './format.ts';
import { Lettering } from './lettering.ts';
import { dress, isLoose, LooseProps, placedExtras } from './loose.ts';
import { sharedProps } from './shared.ts';
import { propSolids } from './solids.ts';

/** Zäune, Autos, Gartenmöbel, Schilder und Laternen. Anleitung: docs/ausstattung.md */

const FOLDER = `${import.meta.env.BASE_URL}props/`;
/** Weiter reicht kein Modell, siehe REACH in field.ts */
const VISIBLE = 330;
const SOLID = 60;

/** Lädt die Dateien der Kacheln, für Bild und Kollision nur einmal. */
class PropSource {
  readonly index: PropIndex;
  private readonly known: Set<string>;
  private readonly files = new Map<string, Promise<TileProps | null>>();

  constructor(index: PropIndex) {
    this.index = index;
    this.known = new Set(index.tiles);
  }

  static readonly shared = (async () => new PropSource(await readJson<PropIndex>(`${FOLDER}index.json`)))();

  load(id: string): Promise<TileProps | null> {
    if (!this.known.has(id)) return Promise.resolve(null);
    let file = this.files.get(id);
    if (!file) {
      file = readJson<TileProps>(`${FOLDER}${id}.json`);
      // Ein gescheiterter Abruf wird beim nächsten Bau wiederholt.
      file.catch(() => this.files.delete(id));
      this.files.set(id, file);
    }
    return file;
  }
}

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return (await response.json()) as T;
}

function placedIn(cell: Cell, props: TileProps): Placed[] {
  const items = props.items.filter(([, x, z]) => cell.contains(x, z)).map((row) => expandItem(props, row));
  return [
    ...items,
    ...items.flatMap(dress),
    ...placedExtras((x, z) => cell.contains(x, z)),
    ...props.fences.filter((row) => cell.contains(...fenceCenter(row))).flatMap((row) => expandFence(props, row)),
    ...(props.wires ?? []).filter((row) => cell.contains(...wireCenter(row))).map(expandWire),
  ];
}

/**
 * Wartet, bis der Boden der Kachel berechnet ist. Vorher kennt `heightAt` Fahrbahn und Gehweg nicht,
 * und alles darauf schwebte oder steckte um einige Zentimeter im Boden. Gibt die Freigabe zurück.
 */
async function holdGround(world: World, cell: Cell): Promise<() => void> {
  const tiles = groundTiles(world);
  await tiles.acquire(world.tile(cell.entry)).catch(() => {});
  return () => tiles.release(cell.entry.id);
}

/** Runde Teile, die flach im Boden liegen. Sie folgen der Neigung, sonst stünde ein Rand über. */
const LIES_FLAT = new Set(['kanaldeckel']);
/** Eckige behalten ihre Richtung und folgen der Neigung nur der Länge nach. */
const LIES_ALONG = new Set(['strasseneinlauf', 'laubrand', 'laubrand-kurz']);
const HALF = 0.35;

/** Dreht den Deckel mit seiner Längsachse in die Richtung des stärksten Gefälles und neigt ihn dorthin. */
function layFlat(placed: Placed, heightAt: (x: number, z: number) => number): Placed {
  const { x, z } = placed;
  const gx = heightAt(x + HALF, z) - heightAt(x - HALF, z);
  const gz = heightAt(x, z + HALF) - heightAt(x, z - HALF);
  return { ...placed, yaw: Math.atan2(-gz, gx), span: HALF };
}

export const propLayer: LayerFactory = async (app, world) => {
  const [[kit, materials], source] = await Promise.all([sharedProps(), PropSource.shared]);
  const field = new PropField(kit, materials);
  const lettering = new Lettering(source.index.texts);
  const loose = LooseProps.of(world);
  loose.field = field;
  app.scene.add(field.object);
  const select = (shadows: readonly ShadowView[]) => field.select(app.camera, app.renderer, shadows, app.mirrored);
  app.beforeDraw.add(select);
  await app.add(() => ({ warmUp: () => field.warmUp() }));
  const heightAt = (x: number, z: number) => world.heightAt(x, z);
  return {
    id: 'ausstattung',
    cellSize: 125,
    levels: [{ until: VISIBLE, needs: 'neighbors' }],
    async build(cell, _level, signal): Promise<CellPart | null> {
      const props = await source.load(cell.entry.id);
      if (!props || signal.aborted) return null;
      const placed = placedIn(cell, props);
      if (placed.length === 0) return null;
      const release = await holdGround(world, cell);
      if (signal.aborted) {
        release();
        return null;
      }
      const batch = field.createBatch(placed.map((p) => (LIES_FLAT.has(p.model) ? layFlat(p, heightAt) : LIES_ALONG.has(p.model) ? { ...p, span: HALF } : p)), heightAt);
      const signs = props.signs.filter(([, x, z]) => cell.contains(x, z));
      const object = lettering.build(signs, cell.x, cell.z, heightAt);
      field.add(batch);
      for (const p of placed) if (isLoose(p) && loose.isGone(p)) field.hide(p, true);
      return {
        ...(object && { object }),
        dispose() {
          field.remove(batch);
          object?.geometry.dispose();
          release();
        },
      };
    },
    dispose() {
      app.beforeDraw.delete(select);
      field.dispose();
      materials.dispose();
      lettering.dispose();
    },
  };
};

export const propSolidLayer: LayerFactory = async (app, world) => {
  const source = await PropSource.shared;
  const loose = LooseProps.of(world);
  loose.colliders = app.colliders;
  return {
    id: 'ausstattung-fest',
    cellSize: 62.5,
    levels: [{ until: SOLID, needs: 'neighbors' }],
    async build(cell, _level, signal): Promise<CellPart | null> {
      const props = await source.load(cell.entry.id);
      if (!props || signal.aborted) return null;
      const release = await holdGround(world, cell);
      if (signal.aborted) {
        release();
        return null;
      }
      const placed = placedIn(cell, props);
      const solids = propSolids(cell.id, placed.filter((p) => !isLoose(p)), cell.x, cell.z, (x, z) => world.heightAt(x, z));
      const own = loose.enter(cell, 'ausstattung-fest', placed.filter(isLoose));
      if (placed.length === 0) {
        release();
        return null;
      }
      return {
        solids: [...solids, ...own.solids],
        dispose() {
          own.leave();
          release();
        },
      };
    },
  };
};
