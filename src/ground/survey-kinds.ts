import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import block1 from '../../data/survey/block-1.json' with { type: 'json' };
import { fillRing, KIND, type Kind } from './kinds.ts';

/** Welche Bodenart eine erfasste Fläche bekommt. Der Hof der 19a hat sein eigenes Modell. */
const SURFACES: Record<string, Kind> = {
  '21-gemuesebeet': 'soil',
  '21-vorplatz': 'gravel',
  '21-strassenbeet': 'gravel-fine',
  sandbeet: 'gravel-fine',
};

export function applySurveyKinds(kinds: Uint8Array, { ix, iz }: TileIndex): void {
  for (const { id, ring } of block1.items as { id: string; ring?: number[][] }[]) {
    const kind = SURFACES[id];
    if (kind && ring) fillRing(ring as [number, number][], ix * TILE_SIZE, iz * TILE_SIZE, GROUND_PIXELS / TILE_SIZE, GROUND_PIXELS, (i) => void (kinds[i] = KIND[kind]));
  }
}

/** x und z von, x und z bis */
export const SURVEY_BOUNDS = block1.bounds as [number, number, number, number];

/** Ausgebesserte Asphaltstreifen: Mittellinie und Breite in Metern */
export const surveyPatches = (): { line: [number, number][]; w: number }[] =>
  (block1.items as { kind: string; line?: number[][]; w?: number }[]).flatMap(({ kind, line, w }) => (kind === 'patch' && line && w ? [{ line: line as [number, number][], w }] : []));
