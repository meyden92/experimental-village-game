/** Die markierten Stellen und was sie zusammen ergeben. Kennt weder Bild noch Ton. */
import { blockAt, type Block } from '../ui/blocks.ts';
import type { MarkKind } from './gesture.ts';

export interface Mark {
  kind: MarkKind;
  x: number;
  y: number;
  z: number;
  /** Richtung von der Fläche weg, als Winkel (sin, cos) */
  facing: number;
  /** Neigung des Stamms (rad), 0 bei älteren Ständen */
  tilt?: number;
}

export const MARKS = {
  /** So weit reicht eine Marke (m). */
  reach: 22,
  /** Näher beieinander riecht es schon nach ihr (m). */
  apart: 11,
  /** So viele behält der Browser; danach verfliegt die älteste. */
  most: 400,
};
/** Raster, in dem die Fläche gezählt wird (m) */
const CELL = 4;

export class Marks {
  readonly list: Mark[];

  constructor(list: Mark[] = []) {
    this.list = list;
  }

  /** Riecht es hier schon nach der Katze? */
  near(x: number, z: number, within = MARKS.apart): boolean {
    return this.list.some((m) => Math.hypot(m.x - x, m.z - z) < within);
  }

  /** Meldet den Block, in den das Revier damit zum ersten Mal reicht. */
  add(mark: Mark, blockOf: (x: number, z: number) => Block | null = blockAt): Block | null {
    const block = blockOf(mark.x, mark.z);
    const fresh = block !== null && !this.list.some((m) => blockOf(m.x, m.z) === block);
    this.list.push(mark);
    if (this.list.length > MARKS.most) this.list.shift();
    return fresh ? block : null;
  }

  /** Fläche in Quadratmetern, Überlappungen zählen einmal. */
  area(): number {
    const cells = new Set<string>();
    const steps = Math.ceil(MARKS.reach / CELL);
    for (const { x, z } of this.list) {
      const [cx, cz] = [Math.round(x / CELL), Math.round(z / CELL)];
      for (let i = -steps; i <= steps; i++) for (let j = -steps; j <= steps; j++) {
        if (Math.hypot((cx + i) * CELL - x, (cz + j) * CELL - z) <= MARKS.reach) cells.add(`${cx + i}_${cz + j}`);
      }
    }
    return cells.size * CELL * CELL;
  }
}

const KEY = 'karlshuld.revier';
const usable = (m: Partial<Mark> | null): m is Mark =>
  m !== null && typeof m === 'object' && (m.kind === 'rub' || m.kind === 'scratch') && [m.x, m.y, m.z, m.facing].every(Number.isFinite);

/** Übernimmt nur, was brauchbar ist; ein verdorbener Stand darf das Spiel nicht aufhalten. */
export function parseMarks(text: string | null): Mark[] {
  try {
    const saved: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(saved) ? saved.filter(usable).slice(-MARKS.most) : [];
  } catch {
    return [];
  }
}

/** Der Browser kann das Speichern verbieten, dann zählt nur dieses Spiel. */
export const markStore = {
  load(): Mark[] {
    try {
      return parseMarks(localStorage.getItem(KEY));
    } catch {
      return [];
    }
  },
  save(list: readonly Mark[]): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      // siehe oben
    }
  },
};
