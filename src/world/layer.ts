import type * as THREE from 'three/webgpu';
import type { ColliderOptions } from '../cat/collision.ts';
import type { App } from '../core/app.ts';
import type { World } from './world.ts';
import type { Tile, TileEntry } from './schema.ts';

/**
 * Schnittstelle zwischen dem Streaming und allem, was in der Welt steht.
 * Ein Paket meldet Schichten an, das Streaming entscheidet, wann welche Zelle in welcher
 * Stufe gebaut, gezeigt und freigegeben wird. Anleitung: docs/streaming.md
 */

/** Geladene Daten einer Kachel. Nicht verändern, alle Schichten teilen sie. */
export interface TileData {
  readonly entry: TileEntry;
  readonly tile: Tile;
  /** Höhen in Metern, 251 × 251, siehe sampleTerrain */
  readonly heights: Float32Array;
  /** Bodenarten, 1000 × 1000, Index in world.index.groundClasses */
  readonly classes: Uint8Array;
}

/** Quadratischer Ausschnitt einer Kachel, die kleinste Einheit des Ladens. */
export interface Cell {
  /** In der ganzen Welt eindeutig, auch über Schichten hinweg */
  readonly id: string;
  readonly entry: TileEntry;
  /** Nordwestecke in Weltmetern */
  readonly x: number;
  readonly z: number;
  readonly size: number;
  /** Liegt der Punkt in dieser Zelle? Ost- und Südkante gehören zum Nachbarn. */
  contains(x: number, z: number): boolean;
}

export interface Level {
  /** Die Stufe gilt bis zu dieser Entfernung (m) zwischen Blickpunkt und Zellenrand. */
  until: number;
  /**
   * Was vor build geladen sein muss. `tile`: die eigene Kachel (Vorgabe), `neighbors`: auch
   * die acht Nachbarn, `none`: nichts, für vorberechnete Fernsicht.
   */
  needs?: 'none' | 'tile' | 'neighbors';
}

/** Fester Körper für app.colliders. Lage wie bei `object` relativ zur Zellenecke. */
export interface Solid extends ColliderOptions {
  id: string;
  geometry: THREE.BufferGeometry;
}

/** Was eine Schicht für eine Zelle in einer Stufe liefert. */
export interface CellPart {
  /**
   * Geometrie relativ zur Nordwestecke der Zelle, y in Weltmetern.
   * Das Streaming setzt die Position und hängt das Objekt ein und aus.
   */
  object?: THREE.Object3D;
  solids?: Solid[];
  /** Läuft einmal pro Bild, solange der Teil gezeigt wird. */
  update?(dt: number): void;
  /** Gibt alles frei, was nur diesem Teil gehört. */
  dispose(): void;
}

/** Was die Fernsicht zeigt, solange keine nahe Schicht es übernimmt */
export type FarKind = 'ground' | 'houses' | 'trees';

export interface TileLayer {
  readonly id: string;
  /**
   * Diese Schicht ersetzt einen Teil der Fernsicht. Der verschwindet in einer Kachel, sobald
   * alle ihre Zellen gebaut sind. Die Schicht muss dafür bis etwa 700 m reichen.
   */
  readonly replaces?: FarKind;
  /** Kantenlänge der Zellen. Kleiner heißt: genauere Stufen, mehr Zeichenaufrufe. */
  readonly cellSize: 250 | 125 | 62.5;
  /** Von nah nach fern, `until` aufsteigend. Hinter der letzten Stufe gibt es die Zelle nicht. */
  readonly levels: readonly Level[];
  /**
   * Baut eine Zelle. null heißt: hier ist nichts. Bis der neue Teil fertig ist, bleibt der
   * alte stehen. Mehr als etwa 3 ms am Stück gehören in einen Worker.
   */
  build(cell: Cell, level: number, signal: AbortSignal): CellPart | null | Promise<CellPart | null>;
  /** Gibt gemeinsame Materialien und Texturen frei. */
  dispose?(): void;
}

export type LayerFactory = (app: App, world: World) => TileLayer | Promise<TileLayer>;
