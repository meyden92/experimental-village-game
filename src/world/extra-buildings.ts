import extras from '../../data/extra-buildings.json' with { type: 'json' };
import gone from '../../data/false-buildings.json' with { type: 'json' };
import type { TileIndex } from './grid.ts';
import { tileAt } from './grid.ts';
import type { Building, Tile } from './schema.ts';
import { sampleTerrain } from './terrain.ts';

/**
 * Nebengebäude, die das Luftbild zeigt und die amtlichen Daten nicht oder falsch kennen (data/extra-buildings.json).
 * Was dort nicht mehr steht, nennt data/false-buildings.json.
 * Sie kommen beim Laden in die Kachel, damit Häuser, Kollision, Boden und Pflanzen sie gleich behandeln.
 */
interface Extra {
  id: string;
  /** Vier Ecken, umlaufend wie in den Kacheln; an der ersten Kante liegt die Traufe */
  ring: number[][];
  /** Höhe über Gelände an der Traufe und gegenüber */
  low: number;
  high: number;
  roofColor: string;
  /** Amtlicher Nutzungsschlüssel, ohne Angabe ein Schuppen */
  use?: string;
  /** Amtliches Gebäude, das dafür entfällt, weil sein Umriss nicht stimmt */
  replaces?: string;
}

/** Amtlicher Schlüssel für ein Dach auf Pfosten, etwa Carport oder Terrassendach */
const OPEN = '51009_1610';

/** Pultdach auf vier Wänden oder, mit `OPEN`, auf Pfosten */
export function extraBuilding({ id, ring, low, high, roofColor, use = '31001_2523' }: Extra, heightAt: (x: number, z: number) => number): Building {
  const footprint = ring.map(([x, z]): [number, number] => [x!, z!]);
  const heights = footprint.map(([x, z]) => heightAt(x, z)).sort((a, b) => a - b);
  const baseY = heights[1]!;
  const corner = (i: number, top: boolean): [number, number, number] => {
    const [x, z] = footprint[i % 4]!;
    return [x, baseY + (top ? (i % 4 < 2 ? low : high) : 0), z];
  };
  return {
    id, kind: use === OPEN ? 'structure' : 'building', use, street: null, number: null, roof: 'shed',
    baseY, eaveY: baseY + low, ridgeY: baseY + high, storeys: 1, footprint, roofColor, solar: [],
    surfaces: [
      { t: 'roof', ring: [3, 2, 1, 0].map((i) => corner(i, true)) },
      ...[0, 1, 2, 3].map((i) => ({ t: 'wall' as const, ring: [corner(i, false), corner(i, true), corner(i + 1, true), corner(i + 1, false)] })),
      { t: 'ground', ring: [0, 1, 2, 3].map((i) => corner(i, false)) },
    ],
  };
}

export function withExtraBuildings(tile: Tile, heights: Float32Array, entry: TileIndex): Tile {
  const here = extras.filter(({ ring }) => {
    const [x, z] = [0, 1].map((k) => ring.reduce((sum, p) => sum + p[k]!, 0) / ring.length) as [number, number];
    const { ix, iz } = tileAt(x, z);
    return ix === entry.ix && iz === entry.iz;
  });
  const wrong = new Set([...Object.keys(gone), ...here.map((e) => e.replaces)]);
  if (here.length === 0 && !tile.buildings.some((b) => wrong.has(b.id))) return tile;
  return { ...tile, buildings: [...tile.buildings.filter((b) => !wrong.has(b.id)), ...here.map((e) => extraBuilding(e, (x, z) => sampleTerrain(heights, entry, x, z)))] };
}
