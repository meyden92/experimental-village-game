import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import block1 from '../../data/survey/block-1.json' with { type: 'json' };
import { distanceToLine } from '../world/survey.ts';
import { COVER } from './cover.ts';
import { fillRing, KIND, type Kind } from './kinds.ts';

/** Welche Bodenart eine erfasste Fläche bekommt. Der Hof der 19a hat sein eigenes Modell. */
const SURFACES: Record<string, Kind> = {
  '21-gemuesebeet': 'soil',
  '21-vorplatz': 'gravel-dark',
  '21-strassenbeet': 'gravel-fine',
  sandbeet: 'sand',
};

export function applySurveyKinds(kinds: Uint8Array, { ix, iz }: TileIndex): void {
  for (const { id, ring } of block1.items as { id: string; ring?: number[][] }[]) {
    const kind = SURFACES[id];
    if (kind && ring) fillRing(ring as [number, number][], ix * TILE_SIZE, iz * TILE_SIZE, GROUND_PIXELS / TILE_SIZE, GROUND_PIXELS, (i) => void (kinds[i] = KIND[kind]));
  }
}

/** Höhe und Radius je Stück, bis zu der ein flacher Busch als dichtes Polster aus Halmen gilt */
const CUSHION = { below: 0.5, density: 255, height: 0.11 };

/** Ausgetretene Graswege und die Polster unter flachen Büschen */
export function applySurveyCover(cover: Uint8Array, { ix, iz }: TileIndex): void {
  const per = GROUND_PIXELS / TILE_SIZE;
  const around = (x0: number, z0: number, x1: number, z1: number, visit: (at: number, x: number, z: number) => void) => {
    const [c0, r0, c1, r1] = [(x0 - ix * TILE_SIZE) * per, (z0 - iz * TILE_SIZE) * per, (x1 - ix * TILE_SIZE) * per, (z1 - iz * TILE_SIZE) * per];
    for (let r = Math.max(Math.floor(r0), 0); r < Math.min(r1, GROUND_PIXELS); r++) {
      for (let c = Math.max(Math.floor(c0), 0); c < Math.min(c1, GROUND_PIXELS); c++) visit((r * GROUND_PIXELS + c) * 4, ix * TILE_SIZE + (c + 0.5) / per, iz * TILE_SIZE + (r + 0.5) / per);
    }
  };
  for (const { id, kind, at, d, h, line, w } of block1.items as { id: string; kind: string; at?: number[]; d?: number; h?: number; line?: number[][]; w?: number }[]) {
    if (kind === 'shrub' && at && d && h && h < CUSHION.below && id.startsWith('sandbeet')) {
      const [x, z] = at as [number, number];
      around(x - d / 2, z - d / 2, x + d / 2, z + d / 2, (i, px, pz) => {
        const near = 1 - Math.hypot(px - x, pz - z) / (d / 2);
        if (near <= 0) return;
        cover.set([CUSHION.density, 255 * CUSHION.height * Math.min(0.5 + near, 1), COVER.lawn, 60], i);
      });
    }
    if (kind === 'surface' && line && w) {
      const xs = line.map(([x]) => x!), zs = line.map(([, z]) => z!);
      around(Math.min(...xs) - w, Math.min(...zs) - w, Math.max(...xs) + w, Math.max(...zs) + w, (i, x, z) => {
        const beaten = Math.min(Math.max((w * 0.62 - distanceToLine(x, z, line)) / (w * 0.35), 0), 1);
        if (beaten === 0 || cover[i] === 0) return;
        cover[i + 1] = cover[i + 1]! * (1 - 0.4 * beaten);
        cover[i + 3] = Math.max(cover[i + 3]!, 215 * beaten);
      });
    }
  }
}

/** x und z von, x und z bis */
export const SURVEY_BOUNDS = block1.bounds as [number, number, number, number];

/** Ausgebesserte Asphaltstreifen: Mittellinie und Breite in Metern */
export const surveyPatches = (): { line: [number, number][]; w: number }[] =>
  (block1.items as { kind: string; line?: number[][]; w?: number }[]).flatMap(({ kind, line, w }) => (kind === 'patch' && line && w ? [{ line: line as [number, number][], w }] : []));
