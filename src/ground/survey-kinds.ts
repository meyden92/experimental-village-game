import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import block1 from '../../data/survey/block-1.json' with { type: 'json' };
import block2 from '../../data/survey/block-2.json' with { type: 'json' };
import block3 from '../../data/survey/block-3.json' with { type: 'json' };
import block4 from '../../data/survey/block-4.json' with { type: 'json' };
import block5 from '../../data/survey/block-5.json' with { type: 'json' };
import museum from '../../data/survey/haus-im-moos.json' with { type: 'json' };
import places from '../../data/survey/ortsbauten.json' with { type: 'json' };
import type { Road } from '../world/schema.ts';
import { distanceToLine } from '../world/survey.ts';
import { fillRing, KIND, type Kind } from './kinds.ts';

interface Surface { id: string; ring?: number[][]; ground?: string }

/** Bodenarten für Block 1, dort fehlt das Feld `ground`. Der Hof der 19a hat sein eigenes Modell. */
const FIRST: Record<string, Kind> = {
  '21-gemuesebeet': 'soil',
  '21-vorplatz': 'pavers',
  '21-strassenbeet': 'gravel-fine',
  sandbeet: 'sand',
};

const areaOf = (ring: readonly number[][]): number =>
  Math.abs(ring.reduce((sum, [x, z], i) => sum + x! * ring[(i + 1) % ring.length]![1]! - ring[(i + 1) % ring.length]![0]! * z!, 0)) / 2;

/** Erfasste Flächen aller Blöcke, große zuerst: ein Beet liegt auf dem Rasen, nicht darunter. */
export const surveySurfaces: readonly { id: string; kind: Kind; ring: [number, number][] }[] = [block1, block2, block3, block4, block5, museum, ...places]
  .flatMap(({ items }) => items as Surface[])
  .flatMap(({ id, ring, ground }) => {
    const kind = (ground ?? FIRST[id]) as Kind | undefined;
    return kind && kind in KIND && ring && ring.length > 2 ? [{ id, kind, ring: ring as [number, number][] }] : [];
  })
  .sort((a, b) => areaOf(b.ring) - areaOf(a.ring));

/** Grünstreifen und Grüninseln zwischen Fahrbahn und Radweg: Der Gehweg aus den Straßendaten läuft sonst darüber. */
export const VERGES: readonly [number, number][][] = surveySurfaces.filter(({ id }) => id.includes('strasse-gr')).map(({ ring }) => ring);

/** Näher als so viele Meter an der Mitte des Weges */
const SAME_PATH = 1.5;
const removedPaths = [block2, block3, block4].flatMap(({ remove }) => remove as { kind: string; at: number[] }[]).filter(({ kind }) => kind === 'path').map(({ at }) => at);
/** Wege der Kacheln, die es vor Ort nicht gibt */
export const isRemovedPath = ({ cls, line }: Pick<Road, 'cls' | 'line'>): boolean =>
  /path|foot|cycle/.test(cls) && removedPaths.some(([x, z]) => distanceToLine(x!, z!, line.map(([a, , b]) => [a!, b!])) < SAME_PATH);

export function applySurveyKinds(kinds: Uint8Array, { ix, iz }: TileIndex): void {
  const [x0, z0] = [ix * TILE_SIZE, iz * TILE_SIZE];
  for (const { kind, ring } of surveySurfaces) {
    if (!ring.some(([x, z]) => x > x0 - TILE_SIZE && z > z0 - TILE_SIZE && x < x0 + 2 * TILE_SIZE && z < z0 + 2 * TILE_SIZE)) continue;
    fillRing(ring, x0, z0, GROUND_PIXELS / TILE_SIZE, GROUND_PIXELS, (i) => void (kinds[i] = KIND[kind]));
  }
}

/** Ausgetretene Graswege */
export function applySurveyCover(cover: Uint8Array, { ix, iz }: TileIndex): void {
  const per = GROUND_PIXELS / TILE_SIZE;
  const around = (x0: number, z0: number, x1: number, z1: number, visit: (at: number, x: number, z: number) => void) => {
    const [c0, r0, c1, r1] = [(x0 - ix * TILE_SIZE) * per, (z0 - iz * TILE_SIZE) * per, (x1 - ix * TILE_SIZE) * per, (z1 - iz * TILE_SIZE) * per];
    for (let r = Math.max(Math.floor(r0), 0); r < Math.min(r1, GROUND_PIXELS); r++) {
      for (let c = Math.max(Math.floor(c0), 0); c < Math.min(c1, GROUND_PIXELS); c++) visit((r * GROUND_PIXELS + c) * 4, ix * TILE_SIZE + (c + 0.5) / per, iz * TILE_SIZE + (r + 0.5) / per);
    }
  };
  for (const { kind, line, w } of block1.items as { kind: string; line?: number[][]; w?: number }[]) {
    if (kind === 'surface' && line && w) {
      const xs = line.map(([x]) => x!), zs = line.map(([, z]) => z!);
      around(Math.min(...xs) - w, Math.min(...zs) - w, Math.max(...xs) + w, Math.max(...zs) + w, (i, x, z) => {
        const beaten = Math.min(Math.max((w * 0.62 - distanceToLine(x, z, line)) / (w * 0.35), 0), 1);
        if (beaten === 0 || cover[i] === 0) return;
        cover[i + 1] = cover[i + 1]! * (1 - 0.5 * beaten);
        cover[i + 3] = Math.max(cover[i + 3]!, 255 * beaten);
      });
    }
  }
}

/** x und z von, x und z bis */
export const insideSurvey = (x: number, z: number): boolean =>
  [block1, block2, block3, block4, block5, museum, ...places].some(({ bounds }) => x > bounds[0]! && z > bounds[1]! && x < bounds[2]! && z < bounds[3]!);
export const SURVEY_BOUNDS = block1.bounds as [number, number, number, number];

/** Ausgebesserte Asphaltstreifen: Mittellinie und Breite in Metern */
export const surveyPatches = (): { line: [number, number][]; w: number }[] =>
  (block1.items as { kind: string; line?: number[][]; w?: number }[]).flatMap(({ kind, line, w }) => (kind === 'patch' && line && w ? [{ line: line as [number, number][], w }] : []));
