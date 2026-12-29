import { GROUND_PIXELS, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import block1 from '../../data/survey/block-1.json' with { type: 'json' };
import block2 from '../../data/survey/block-2.json' with { type: 'json' };
import block3 from '../../data/survey/block-3.json' with { type: 'json' };
import block4 from '../../data/survey/block-4.json' with { type: 'json' };
import block5 from '../../data/survey/block-5.json' with { type: 'json' };
import block6 from '../../data/survey/block-6.json' with { type: 'json' };
import block7 from '../../data/survey/block-7.json' with { type: 'json' };
import block8 from '../../data/survey/block-8.json' with { type: 'json' };
import block9 from '../../data/survey/block-9.json' with { type: 'json' };
import block10 from '../../data/survey/block-10.json' with { type: 'json' };
import block11 from '../../data/survey/block-11.json' with { type: 'json' };
import block12 from '../../data/survey/block-12.json' with { type: 'json' };
import block28 from '../../data/survey/block-28.json' with { type: 'json' };
import block29 from '../../data/survey/block-29.json' with { type: 'json' };
import museum from '../../data/survey/haus-im-moos.json' with { type: 'json' };
import places from '../../data/survey/ortsbauten.json' with { type: 'json' };
import fronts from '../../data/survey/vorgaerten.json' with { type: 'json' };
import extras from '../../data/survey/ergaenzungen.json' with { type: 'json' };
import centers from '../../data/survey/mittellinien.json' with { type: 'json' };
import strips from '../../data/survey/gruenstreifen.json' with { type: 'json' };
import shops from '../../data/survey/gewerbe.json' with { type: 'json' };
import { distanceToLine, inRing } from '../world/survey.ts';
import { dabs } from './ground-mesh.ts';
import { localPaint, type PaintLook, type RoadParts } from './roads.ts';
import { COVER, COVER_HEIGHT, LINE, packLine, PITCH_HEIGHT } from './cover.ts';
import { fillRing, KIND, newerPaving, type Kind } from './kinds.ts';

interface Surface { id: string; ring?: number[][]; ground?: string; color?: string }

/** Bodenarten für Block 1, dort fehlt das Feld `ground`. Der Hof der 19a hat sein eigenes Modell. */
const FIRST: Record<string, Kind> = {
  '21-gemuesebeet': 'soil',
  '21-vorplatz': 'pavers',
  '21-strassenbeet': 'gravel-fine',
  sandbeet: 'sand',
};

/** Ab dieser Helligkeit im Luftbild (0 bis 255) ist erfasste Erde trocken und hell statt frisch umgegraben. */
const DRY_EARTH = 118;
/** Beete und Rindenmulch bleiben dunkel, auch wenn das Luftbild zwischen den Pflanzen hell ist. */
const DUG = /beet|garten|gemuese|acker|mulch|insel/;
const isDry = ({ id, color }: Surface): boolean => {
  if (!color || DUG.test(id)) return false;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as [number, number, number];
  return r * 0.3 + g * 0.55 + b * 0.15 > DRY_EARTH;
};

/** Die Verlegeart ist im Luftbild nicht zu sehen. Hof und Zufahrt eines Hauses bekommen dieselbe, Straßen und Parkplätze bleiben schlicht. */
const YARDS = /-(hof|vorplatz|zufahrt|einfahrt|terrasse)(-|$)/;
const laidAs = (id: string, kind: Kind | undefined): Kind | undefined =>
  kind === 'pavers' && !(id in FIRST) && YARDS.test(id) ? newerPaving(id.slice(0, id.search(YARDS))) ?? kind : kind;

const areaOf = (ring: readonly number[][]): number =>
  Math.abs(ring.reduce((sum, [x, z], i) => sum + x! * ring[(i + 1) % ring.length]![1]! - ring[(i + 1) % ring.length]![0]! * z!, 0)) / 2;

/** Erfasste Flächen aller Blöcke, große zuerst: ein Beet liegt auf dem Rasen, nicht darunter. */
export const surveySurfaces: readonly { id: string; kind: Kind; ring: [number, number][] }[] = [block1, block2, block3, block4, block5, block6, block7, block8, block9, block10, block11, block12, block28, block29, museum, ...places, ...shops, extras, strips, fronts]
  .flatMap(({ items }) => items as Surface[])
  .flatMap((item) => {
    const { id, ring, ground } = item;
    const kind = laidAs(id, (ground === 'soil' && isDry(item) ? 'earth' : ground ?? FIRST[id]) as Kind | undefined);
    return kind && kind in KIND && ring && ring.length > 2 ? [{ id, kind, ring: ring as [number, number][] }] : [];
  })
  .sort((a, b) => areaOf(b.ring) - areaOf(a.ring));

/** Grünstreifen und Grüninseln zwischen Fahrbahn und Radweg: Der Gehweg aus den Straßendaten läuft sonst darüber. */
export const VERGES: readonly [number, number][][] = surveySurfaces.filter(({ id }) => /strasse-gr|mittelinsel|^gruenstreifen/.test(id)).map(({ ring }) => ring);

const allBlocks = [block1, block2, block3, block4, block5, block6, block7, block8, block9, block10, block11, block12, block28, block29, ...places, ...shops, extras].flatMap(({ items }) => items as { id: string; kind: string; ring?: number[][]; line?: number[][]; w?: number; paint?: boolean | string; dash?: number[] }[]);
const ringsOf = (kind: string) => allBlocks.filter((item) => item.kind === kind && item.ring).map(({ ring }) => ring as [number, number][]);
/** Bauteile der Fahrbahn, die in den Straßendaten fehlen, siehe buildRoadField */
export const ROAD_PARTS: RoadParts = {
  verges: VERGES,
  islands: ringsOf('island'),
  roadways: ringsOf('roadway'),
  paint: [...allBlocks, ...(centers.items as typeof allBlocks)].flatMap(({ kind, paint, line, w, dash }) => (kind === 'marking' && paint && line ? [{ line: line as [number, number][], w: w ?? 0.12, dash: dash as [number, number] | undefined, look: (paint === true ? 'road' : paint) as PaintLook }] : [])),
};

/** Eingelassene Schwimmbecken (Umriss = Innenkante). Das Becken selbst baut die Ausstattung. Erst mit `hole` am Eintrag öffnet sich der Boden. */
export const POOLS: readonly [number, number][][] = allBlocks.filter((item) => item.kind === 'pool' && (item as { hole?: boolean }).hole && item.ring).map(({ ring }) => ring as [number, number][]);
/** So breit (m) ist der Beckenrand, dort wächst nichts. */
const POOL_RIM = 1;

/** Liefert 1 für jeden Bildpunkt, auf dem eine erfasste Fläche liegt. */
export function applySurveyKinds(kinds: Uint8Array, { ix, iz }: TileIndex): Uint8Array {
  const surveyed = new Uint8Array(kinds.length);
  const [x0, z0] = [ix * TILE_SIZE, iz * TILE_SIZE];
  for (const { kind, ring } of surveySurfaces) {
    if (!ring.some(([x, z]) => x > x0 - TILE_SIZE && z > z0 - TILE_SIZE && x < x0 + 2 * TILE_SIZE && z < z0 + 2 * TILE_SIZE)) continue;
    fillRing(ring, x0, z0, GROUND_PIXELS / TILE_SIZE, GROUND_PIXELS, (i) => {
      // Eine Wiese rund um einen Teich ist über ihn hinweg gezeichnet.
      if (kinds[i] !== KIND.water || (kind !== 'lawn' && kind !== 'meadow')) kinds[i] = KIND[kind];
      surveyed[i] = 1;
    });
  }
  return surveyed;
}

/** Ausgetretene Graswege und Sportrasen. Trockenheit 0 heißt gepflegt: ohne Kräuter, Horste und lichte Stellen, siehe grass.ts. */
export function applySurveyCover(cover: Uint8Array, { ix, iz }: TileIndex): void {
  const per = GROUND_PIXELS / TILE_SIZE;
  const around = (x0: number, z0: number, x1: number, z1: number, visit: (at: number, x: number, z: number) => void) => {
    const [c0, r0, c1, r1] = [(x0 - ix * TILE_SIZE) * per, (z0 - iz * TILE_SIZE) * per, (x1 - ix * TILE_SIZE) * per, (z1 - iz * TILE_SIZE) * per];
    for (let r = Math.max(Math.floor(r0), 0); r < Math.min(r1, GROUND_PIXELS); r++) {
      for (let c = Math.max(Math.floor(c0), 0); c < Math.min(c1, GROUND_PIXELS); c++) visit((r * GROUND_PIXELS + c) * 4, ix * TILE_SIZE + (c + 0.5) / per, iz * TILE_SIZE + (r + 0.5) / per);
    }
  };
  const far = (ring: readonly (readonly [number, number])[]) => !ring.some(([x, z]) => Math.abs(x - (ix + 0.5) * TILE_SIZE) < TILE_SIZE && Math.abs(z - (iz + 0.5) * TILE_SIZE) < TILE_SIZE);
  for (const { kind, ring } of surveySurfaces) {
    if (kind !== 'pitch' || far(ring)) continue;
    fillRing(ring, ix * TILE_SIZE, iz * TILE_SIZE, per, GROUND_PIXELS, (i) => cover.set([255, Math.round((PITCH_HEIGHT / COVER_HEIGHT) * 255), COVER.lawn, 0], i * 4));
  }
  for (const paint of localPaint(ROAD_PARTS.paint ?? [], { ix, iz })) {
    if (paint.look !== 'turf') continue;
    for (const [a, b] of dabs(paint)) {
      const long = Math.hypot(b.x - a.x, b.z - a.z);
      let [nx, nz] = [(b.z - a.z) / long, -(b.x - a.x) / long];
      if (nz < 0 || (nz === 0 && nx < 0)) [nx, nz] = [-nx, -nz];
      const code = (offset: number) => packLine(Math.atan2(nz, nx) % Math.PI, offset);
      const [c0, c1] = [Math.floor((Math.min(a.x, b.x) - LINE.reach) * per), Math.floor((Math.max(a.x, b.x) + LINE.reach) * per)];
      const [r0, r1] = [Math.floor((Math.min(a.z, b.z) - LINE.reach) * per), Math.floor((Math.max(a.z, b.z) + LINE.reach) * per)];
      for (let r = Math.max(r0, 0); r <= Math.min(r1, GROUND_PIXELS - 1); r++) {
        for (let c = Math.max(c0, 0); c <= Math.min(c1, GROUND_PIXELS - 1); c++) {
          const i = (r * GROUND_PIXELS + c) * 4;
          const [x, z] = [(c + 0.5) / per, (r + 0.5) / per];
          const offset = (a.x - x) * nx + (a.z - z) * nz, along = ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / long;
          if (Math.abs(offset) > LINE.reach || along < -0.08 || along > long + 0.08 || cover[i + 2] !== COVER.lawn || cover[i + 3]! > LINE.mark) continue;
          cover[i + 1] = code(offset);
          cover[i + 3] = LINE.mark;
        }
      }
    }
  }
  for (const ring of POOLS) {
    if (far(ring)) continue;
    const edge = [...ring, ring[0]!];
    const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
    around(Math.min(...xs) - POOL_RIM, Math.min(...zs) - POOL_RIM, Math.max(...xs) + POOL_RIM, Math.max(...zs) + POOL_RIM, (i, x, z) => {
      if (inRing(x, z, ring) || distanceToLine(x, z, edge) < POOL_RIM) cover[i] = 0;
    });
  }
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
  [block1, block2, block3, block4, block5, block6, block7, block8, block9, block10, block11, block12, block28, block29, museum, ...places, ...shops].some(({ bounds }) => x > bounds[0]! && z > bounds[1]! && x < bounds[2]! && z < bounds[3]!);
export const SURVEY_BOUNDS = block1.bounds as [number, number, number, number];

/** Ausgebesserte Asphaltstreifen: Mittellinie und Breite in Metern */
export const surveyPatches = (): { line: [number, number][]; w: number }[] =>
  (block1.items as { kind: string; line?: number[][]; w?: number }[]).flatMap(({ kind, line, w }) => (kind === 'patch' && line && w ? [{ line: line as [number, number][], w }] : []));
