import { catalog, wireCenter } from '../../src/props/format.ts';
import type { FenceRow, ItemRow, SignRow, TileProps, WireRow } from '../../src/props/format.ts';
import { tileAt, tileId } from '../../src/world/grid.ts';
import { CELL, FLAG, type Land, type Vec } from './land.ts';

export interface Item {
  model: string;
  x: number;
  z: number;
  /** Grad; 0 heißt: Vorderseite nach Süden (+z) */
  yaw: number;
  color?: string;
  scale?: number;
}

export interface Fence {
  /** Bauart, siehe tools/props/models/fences.py */
  style: string;
  a: Vec;
  b: Vec;
  /** Pfosten auch am Ende */
  endPost: boolean;
}

export interface Sign {
  kind: SignRow[0];
  x: number;
  z: number;
  yaw: number;
  text: string;
}

/** Mauern haben keine Pfosten. */
export const postOf = (style: string): string | null => (`${style}-pfosten` in catalog ? `${style}-pfosten` : null);

/** Blickrichtung in Grad für die Vorderseite eines Modells */
export const facing = (dx: number, dz: number): number => (Math.atan2(dx, dz) * 180) / Math.PI;

/** Drehung in Grad für Teile, die entlang +x laufen, etwa Torflügel */
export const along = (dx: number, dz: number): number => (Math.atan2(-dz, dx) * 180) / Math.PI;

/** Sammelt alles Aufgestellte und trägt es ins Raster ein. */
export class Plan {
  readonly items: Item[] = [];
  readonly fences: Fence[] = [];
  readonly signs: Sign[] = [];
  /** Leitungen von Mast zu Mast */
  readonly wires: Pick<Fence, 'a' | 'b'>[] = [];
  readonly land: Land;

  constructor(land: Land) {
    this.land = land;
  }

  add(item: Item, margin = 0): void {
    this.items.push(item);
    this.footprint(item, margin, (x, z) => this.land.mark(x, z, FLAG.item));
  }

  addFence(fence: Fence): void {
    this.fences.push(fence);
    fenceCells(fence, (x, z) => this.land.mark(x, z, FLAG.fence));
  }

  removeFence(fence: Fence): void {
    this.fences.splice(this.fences.indexOf(fence), 1);
    fenceCells(fence, (x, z) => this.land.unmark(x, z, FLAG.fence));
  }

  /** Alle Rasterzellen unter einem Gegenstand, `margin` m größer als er selbst */
  footprint({ model, x, z, yaw, scale = 1 }: Item, margin: number, visit: (x: number, z: number) => void): void {
    const size = catalog[model]?.size;
    if (!size) throw new Error(`Modell "${model}" fehlt im Katalog`);
    const w = (size[0] * scale) / 2 + margin;
    const d = (size[2] * scale) / 2 + margin;
    const a = (yaw * Math.PI) / 180;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const at = (u: number, v: number): Vec => [x + u * c + v * s, z - u * s + v * c];
    if (Math.min(w, d) < CELL) {
      // Schmaler als eine Zelle: entlang der längeren Seite abtasten
      for (let u = -w; u <= w + 1e-6; u += Math.max(CELL / 2, w / 8)) for (let v = -d; v <= d + 1e-6; v += Math.max(CELL / 2, d / 8)) visit(...at(u, v));
      return;
    }
    this.land.fill([at(-w, -d), at(w, -d), at(w, d), at(-w, d)], visit);
  }

  /** Teilt alles auf Kacheln auf. */
  tiles(): Map<string, TileProps> {
    const tiles = new Map<string, TileProps>();
    const of = (x: number, z: number): TileProps | null => {
      if (!this.land.has(x, z)) return null;
      const id = tileId(tileAt(x, z));
      let tile = tiles.get(id);
      if (!tile) tiles.set(id, (tile = { version: 1, models: [], colors: [], items: [], fences: [], signs: [] }));
      return tile;
    };
    const number = (list: string[], name: string): number => {
      const at = list.indexOf(name);
      return at >= 0 ? at : list.push(name) - 1;
    };
    for (const { model, x, z, yaw, color, scale } of this.items) {
      const [px, pz] = [cm(x), cm(z)];
      const tile = of(px, pz);
      if (!tile) continue;
      const row: ItemRow = [number(tile.models, model), px, pz, Math.round((yaw + 720) % 360)];
      if (color || scale) row.push(color ? number(tile.colors, color) : -1);
      if (scale) row.push(scale);
      tile.items.push(row);
    }
    for (const { style, a, b, endPost } of this.fences) {
      const row: number[] = [cm(a[0]), cm(a[1]), cm(b[0]), cm(b[1])];
      const tile = of((row[0]! + row[2]!) / 2, (row[1]! + row[3]!) / 2);
      if (!tile) continue;
      const post = postOf(style);
      tile.fences.push([number(tile.models, `${style}-feld`), post ? number(tile.models, post) : -1, ...row, endPost ? 1 : 0] as unknown as FenceRow);
    }
    for (const { kind, x, z, yaw, text } of this.signs) of(cm(x), cm(z))?.signs.push([kind, cm(x), cm(z), Math.round((yaw + 720) % 360), text]);
    for (const { a, b } of this.wires) {
      const row: WireRow = [cm(a[0]), cm(a[1]), cm(b[0]), cm(b[1])];
      const tile = of(...wireCenter(row));
      if (tile) (tile.wires ??= []).push(row);
    }
    return tiles;
  }
}

const cm = (v: number): number => Math.round(v * 100) / 100;

/** Zellen unter einer Linie, so dicht, dass man in vier Richtungen nicht hindurchkommt */
export function fenceCells({ a, b }: Pick<Fence, 'a' | 'b'>, visit: (x: number, z: number) => void): void {
  const count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL / 3));
  for (let i = 0; i <= count; i++) visit(a[0] + ((b[0] - a[0]) * i) / count, a[1] + ((b[1] - a[1]) * i) / count);
}
