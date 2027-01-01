import { withBroadleaves } from './broadleaves.ts';
import type { TileIndex } from './grid.ts';
import { TILE_SIZE } from './grid.ts';
import type { Hedge, Road, Tile, Tree } from './schema.ts';
import { sampleTerrain } from './terrain.ts';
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
import rows from '../../data/survey/hecken.json' with { type: 'json' };
import centers from '../../data/survey/mittellinien.json' with { type: 'json' };
import extras from '../../data/survey/ergaenzungen.json' with { type: 'json' };
import walks from '../../data/gehwege.json' with { type: 'json' };
import shops from '../../data/survey/gewerbe.json' with { type: 'json' };

/**
 * Setzt den von Hand erfassten Bestand (docs/bestand.md) über die Pflanzen der Kacheln.
 * Läuft einmal je Kachel, damit Boden, Pflanzen und Katze dasselbe sehen.
 */
type Point = [number, number];
interface Item {
  id: string;
  kind: string;
  owner: string;
  at?: number[];
  d?: number;
  /** Umkreis in Metern, in dem die Bäume der Kachel wegfallen, wenn das Luftbild dort sonst nichts zeigt */
  clear?: number;
  h?: number;
  /** Abstand der Stämme in einem geschlossenen Bestand (`trees`) in Metern; füllt die Lücken zwischen den Bäumen der Kachel */
  step?: number;
  w?: number;
  /** Auf dem Luftbild nicht sicher zu erkennen */
  unsure?: boolean;
  line?: number[][];
  ring?: number[][];
}
type Bounds = [number, number, number, number];
interface Block {
  bounds: number[];
  items: Item[];
  /** Pflanzen und Wege der Kacheln, die es vor Ort nicht oder anders gibt */
  remove?: { kind: string; at: number[]; r?: number }[];
}

/** Näher als so viele Meter an `at`, dann ist die Hecke der Kachel gemeint. */
const REMOVE = 1.5;

/** Näher als so viele Meter, dann ist die Pflanze der Kachel dieselbe wie die im Bestand. */
const SAME = 2.2;
/** Eine Hecke der Kachel, deren Mitte so nah an einer erfassten Linie liegt, ist dieselbe oder in Wahrheit ein Zaun. */
const SAME_LINE = 2.6;
/** Bäume mit diesen Endungen sind im Bestand als Nadelbaum beschrieben. */
const CONIFER = /fichte|kiefer|konifere/;

/** Näher als so viele Meter an der Mitte, dann ist dieser Weg gemeint. */
const SAME_WAY = 2;
/** So weit um die Stelle herum fehlt eine Zufahrtslinie, wenn `r` nichts anderes sagt. */
const DRIVE_GAP = 5;

const inTile = ({ ix, iz }: TileIndex, x: number, z: number): boolean =>
  x >= ix * TILE_SIZE && x < (ix + 1) * TILE_SIZE && z >= iz * TILE_SIZE && z < (iz + 1) * TILE_SIZE;

export function distanceToLine(x: number, z: number, line: readonly (readonly number[])[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, az] = line[i] as Readonly<Point>, [bx, bz] = line[i + 1] as Readonly<Point>;
    const dx = bx - ax, dz = bz - az;
    const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0), 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

/** Anteil der Heckenpunkte, die auf der Linie liegen */
const follows = (hedge: Hedge, line: readonly number[][]): boolean =>
  hedge.line.filter(([x, , z]) => distanceToLine(x, z, line) < SAME_LINE).length > hedge.line.length / 2;

/** Dichtes Gebüsch: versetzte Reihen von Sträuchern, zur Straße im Nordosten hin höher */
const THICKET = { step: 1.35, radius: 1.15 };
function thicket(ring: readonly number[][], height: number): { x: number; z: number; r: number; h: number }[] {
  const xs = ring.map(([x]) => x!), zs = ring.map(([, z]) => z!);
  const wave = (a: number, b: number) => (((Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1) + 1) % 1;
  const found = [];
  for (let z = Math.min(...zs), row = 0; z <= Math.max(...zs); z += THICKET.step, row++) {
    for (let x = Math.min(...xs) + (row % 2) * THICKET.step * 0.5; x <= Math.max(...xs); x += THICKET.step) {
      const at = [x + (wave(x, z) - 0.5) * 0.7, z + (wave(z, x) - 0.5) * 0.7] as const;
      if (!inRing(at[0], at[1], ring)) continue;
      const street = (x - z - Math.min(...xs) + Math.max(...zs)) / (Math.max(...xs) - Math.min(...xs) + Math.max(...zs) - Math.min(...zs));
      const h = height * (0.62 + 0.55 * street + 0.25 * wave(x + 3, z));
      found.push({ x: at[0], z: at[1], r: THICKET.radius * (0.85 + 0.4 * wave(x, z + 5)), h });
    }
  }
  return found;
}

/** Geschlossener Bestand: versetzte Reihen, am Rand etwas niedriger, wo die Kachel schon Bäume hat bleibt frei */
function stand({ ring, step, h }: Item, own: readonly Tree[]): { x: number; z: number; r: number; h: number }[] {
  const xs = ring!.map(([x]) => x!), zs = ring!.map(([, z]) => z!);
  const wave = (a: number, b: number) => (((Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1) + 1) % 1;
  const edge = [...ring!, ring![0]!];
  const found = [];
  for (let z = Math.min(...zs), row = 0; z <= Math.max(...zs); z += step! * 0.87, row++) {
    for (let x = Math.min(...xs) + (row % 2) * step! * 0.5; x <= Math.max(...xs); x += step!) {
      const at = [x + (wave(x, z) - 0.5) * step! * 0.4, z + (wave(z, x) - 0.5) * step! * 0.4] as const;
      const inward = distanceToLine(at[0], at[1], edge);
      if (!inRing(at[0], at[1], ring!) || inward < 1) continue;
      if (own.some((tree) => Math.hypot(tree.x - at[0], tree.z - at[1]) < step! * 0.6)) continue;
      found.push({ x: at[0], z: at[1], r: step! * (0.55 + 0.15 * wave(x, z + 5)), h: (h ?? 10) * (0.84 + 0.2 * wave(x + 3, z)) * (inward < 2.5 ? 0.88 : 1) });
    }
  }
  return found;
}

export function inRing(x: number, z: number, ring: readonly (readonly number[])[]): boolean {
  let inside = false;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    if (az! > z !== bz! > z && x < ax! + ((z - az!) / (bz! - az!)) * (bx! - ax!)) inside = !inside;
  });
  return inside;
}

/** Sortiert die Einträge eines Blocks einmal nach dem, was withSurvey braucht. */
function sorted({ bounds, items, remove = [] }: Block, absorb = false) {
  const own = items.filter((item) => item.owner === 'boden');
  const hedges = own.filter((item) => item.kind === 'hedge' && item.line);
  return {
    bounds: bounds as Bounds,
    plants: own.filter((item) => item.at && item.d && ['tree', 'shrub'].includes(item.kind)),
    thickets: own.filter((item) => item.kind === 'shrubs' && item.ring),
    stands: own.filter((item) => item.kind === 'trees' && item.ring && item.step),
    hedges,
    /** Einzelne Büsche, die das Höhenmodell auf der Linie einer erkannten Hecke sah, gehören zu ihr. */
    absorbs: absorb ? hedges : [],
    lines: [...hedges, ...items.filter((item) => item.kind === 'fence' && item.line)].map((item) => item.line!),
    /** Was als Gegenstand erfasst ist, hat das Höhenmodell oft für einen Strauch gehalten. */
    things: items.filter((item) => item.owner === 'ausstattung' && item.kind === 'object' && item.at && item.d && !item.unsure),
    noShrub: remove.filter((item) => item.kind === 'shrub').map((item) => item.at as Point),
    noTree: remove.filter((item) => item.kind === 'tree').map((item) => item.at as Point),
    noHedge: remove.filter((item) => item.kind === 'hedge').map((item) => item.at as Point),
  };
}
type Survey = ReturnType<typeof sorted>;
const first = sorted(block1);
const surveys: readonly Survey[] = [first, sorted(block2), sorted(block3), sorted(block4), sorted(block5), sorted(block6), sorted(block7), sorted(block8), sorted(block9), sorted(block10), sorted(block11), sorted(block12), sorted(block28), sorted(block29), sorted(museum), ...([...places, ...shops] as Block[]).map((block) => sorted(block)), sorted(extras as Block), sorted(fronts as Block), ...(rows as Block[]).map((block) => sorted(block, true))];

/** Höher ist auf dem Luftbild kein Auto, Becken oder Schuppen mehr, sondern doch ein Baum. */
const THING = { height: 3, margin: 0.4 };
const isThing = ({ things, noShrub, noTree }: Survey, { x, z, h }: Tree): boolean =>
  noTree.some(([a, b]) => Math.hypot(x - a, z - b) < REMOVE) ||
  (h < THING.height && things.some(({ at, d }) => Math.hypot(x - at![0]!, z - at![1]!) < d! / 2 + THING.margin)) || noShrub.some(([a, b]) => Math.hypot(x - a, z - b) < REMOVE);

const within = ([minX, minZ, maxX, maxZ]: Bounds, x: number, z: number): boolean => x >= minX && z >= minZ && x <= maxX && z <= maxZ;

/** Ob an der Stelle der Bestandsplan statt des Baums der Kachel gilt */
const replaced = (survey: Survey, x: number, z: number): boolean =>
  nearbyOf(survey).get(plotAt(x, z))?.some(({ at, d, clear, ring }) => (at ? Math.hypot(x - at[0]!, z - at[1]!) < reachOf(d, clear) : inRing(x, z, ring!))) ?? false;
const reachOf = (d = 0, clear = 0): number => Math.max(SAME, d / 2, clear);

/** Kantenlänge (m) der Felder, nach denen der Bestand sortiert ist. Gefragt wird für jeden Baum jeder Kachel. */
const PLOT = 16;
const plotAt = (x: number, z: number): string => `${Math.floor(x / PLOT)},${Math.floor(z / PLOT)}`;
const nearby = new Map<Survey, Map<string, Item[]>>();

/** Pflanzen und Gebüsche eines Blocks nach Feldern, in die sie hineinreichen */
function nearbyOf(survey: Survey): Map<string, Item[]> {
  let plots = nearby.get(survey);
  if (plots) return plots;
  nearby.set(survey, (plots = new Map()));
  for (const item of [...survey.plants, ...survey.thickets]) {
    const points = item.at ? [item.at] : item.ring!;
    const reach = item.at ? reachOf(item.d, item.clear) : 0;
    const [xs, zs] = [points.map(([x]) => x!), points.map(([, z]) => z!)];
    const plot = (at: number) => Math.floor(at / PLOT);
    for (let x = plot(Math.min(...xs) - reach); x <= plot(Math.max(...xs) + reach); x++) {
      for (let z = plot(Math.min(...zs) - reach); z <= plot(Math.max(...zs) + reach); z++) {
        const key = `${x},${z}`;
        const list = plots.get(key);
        if (list) list.push(item.at ? item : { ...item, at: undefined });
        else plots.set(key, [item.at ? item : { ...item, at: undefined }]);
      }
    }
  }
  return plots;
}

/** Ob der Busch in einer Hecke aus dem Luftbild aufgeht */
const absorbed = ({ absorbs }: Survey, { x, z, h, r }: Tree): boolean =>
  h < 2.8 && r < 1.6 && absorbs.some(({ line, w = 1 }) => distanceToLine(x, z, line as Point[]) < w / 2 + 0.5);

/** Ob clear-roads.ts hier nichts verschieben darf: in Block 1 überall, sonst nur wo der Bestandsplan eine Pflanze ersetzt */
export const isSurveyed = (x: number, z: number): boolean => within(first.bounds, x, z) || surveys.some((survey) => replaced(survey, x, z));

/** Steht hier eine Pflanze aus dem Bestand von Block 1? Dort stehen Scans aus tools/yard/plants/, in den anderen Blöcken die gebauten Arten. */
export const isSurveyPlant = (x: number, z: number): boolean =>
  first.thickets.some(({ ring }) => inRing(x, z, ring!)) || first.plants.some(({ at }) => Math.hypot(x - at![0]!, z - at![1]!) < 0.05);

const blocks = [block1, block2, block3, block4, block5, block6, block7, block8, block9, block10, block11, block12, block28, block29, extras] as Block[];

/** Schilfgürtel entlang einer Linie, `w` breit und `h` hoch über dem Boden oder dem Wasser; gepflanzt in src/ground/reeds.ts */
export interface ReedBelt { line: Point[]; w: number; h: number }
export const reedBelts: readonly ReedBelt[] = [...blocks, museum as Block].flatMap(({ items }) => items)
  .filter((item) => item.kind === 'reed' && item.line).map(({ line, w = 3, h = 2 }) => ({ line: line as Point[], w, h }));

const planned = (kind: string) => blocks.flatMap(({ remove = [] }) => remove).filter((entry) => entry.kind === kind);
const [noPaths, noRoads, noDrives] = [planned('path'), planned('road'), planned('drive')];
const flat = (road: Road): Point[] => road.line.map(([x, , z]) => [x, z]);

interface Painted { kind: string; line?: number[][]; w?: number }
/** Gemalte Mittellinien aus dem Luftbild (`centerline`), wo die amtliche Straßenlinie daneben liegt */
const centerlines = [...blocks.flatMap(({ items }) => items), ...(centers.items as Painted[])].filter(({ kind, line }) => kind === 'centerline' && line).map(({ line }) => line as Point[]);
/** Breite der Fahrbahn zwischen den gemalten Randlinien, samt Asphalt dahinter */
const widths = new Map((centers.items as Painted[]).filter(({ kind, w }) => kind === 'centerline' && w).map(({ line, w }) => [line as Point[], w!]));
/** Weiter als so viele Meter neben der gemalten Linie ist es eine andere Straße. */
const ASIDE = 4;
/** Auf dieser Länge an beiden Enden geht die Straße in ihren amtlichen Verlauf über. */
const EASE = 10;

/** Schiebt einen Punkt einer Straße auf die gemalte Mittellinie */
export function ontoCenterline(x: number, z: number, lines: readonly Point[][] = centerlines): Point {
  for (const line of lines) {
    const whole = line.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - line[i - 1]![0], p[1] - line[i - 1]![1]) : 0), 0);
    let best = { d: ASIDE, at: [x, z] as Point, along: 0 };
    let before = 0;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const t = Math.min(Math.max(((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / long ** 2, 0), 1);
      const at: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const d = Math.hypot(x - at[0], z - at[1]);
      if (d < best.d) best = { d, at, along: before + t * long };
      before += long;
    }
    if (best.d === ASIDE) continue;
    const t = Math.min(Math.min(best.along, whole - best.along) / EASE, 1);
    const share = t * t * (3 - 2 * t);
    return [x + (best.at[0] - x) * share, z + (best.at[1] - z) * share];
  }
  return [x, z];
}

/** Eine Hauptstraße folgt der gemalten Linie auf ganzer Länge, eine einmündende Straße nur mit ihrem Ende. */
function centered(road: Road): Road {
  if (!centerlines.length || /path|foot|cycle/.test(road.cls)) return road;
  const moved = (p: Road['line'][number]): Road['line'][number] => {
    const [x, z] = ontoCenterline(p[0], p[2]);
    return [x, p[1], z];
  };
  const last = road.line.length - 1;
  // Auch eine Ortsstraße kann eine Mittellinie haben: Dann liegt auch die Mitte ihres Stücks an ihr, nicht nur die Einmündung.
  const [a, b] = [road.line[last >> 1]!, road.line[(last >> 1) + 1] ?? road.line[last]!];
  // Eine Zufahrt neben der Straße hat keine: Nur ihre Einmündung folgt.
  const own = /service|track/.test(road.cls) ? undefined : centerlines.find((line) => distanceToLine((a[0] + b[0]) / 2, (a[2] + b[2]) / 2, line) < ASIDE);
  const along = own || /^(primary|secondary|tertiary)/.test(road.cls);
  if (!along) return { ...road, line: road.line.map((p, i) => (i === 0 || i === last ? moved(p) : p)) };
  if (!road.line.some((p) => moved(p)[0] !== p[0])) return road;
  const line = road.line.flatMap((p, i) => {
    const next = road.line[i + 1];
    if (!next) return [p];
    const steps = Math.max(Math.round(Math.hypot(next[0] - p[0], next[2] - p[2]) / 3), 1);
    return Array.from({ length: steps }, (_, k) => (k ? ([0, 1, 2].map((n) => p[n]! + ((next[n]! - p[n]!) * k) / steps) as Road['line'][number]) : p));
  });
  // Zwischenpunkte, die sich nicht bewegen, braucht es nicht.
  return { ...road, width: widths.get(own!) ?? road.width, line: line.map(moved).filter((p, i) => road.line.includes(line[i]!) || p[0] !== line[i]![0]) };
}

/** Die Stücke einer Linie außerhalb des Kreises um `at` */
function around(road: Road, [cx, cz]: Point, radius: number): Road[] {
  const pieces: Road['line'][] = [[]];
  road.line.forEach((point, i) => {
    const last = road.line[i - 1];
    const steps = last ? Math.max(Math.ceil(Math.hypot(point[0] - last[0], point[2] - last[2])), 1) : 1;
    for (let k = 1; k <= steps; k++) {
      const at = last && k < steps ? ([0, 1, 2].map((n) => last[n]! + ((point[n]! - last[n]!) * k) / steps) as Road['line'][number]) : point;
      const inside = Math.hypot(at[0] - cx, at[2] - cz) < radius;
      if (inside) { if (pieces.at(-1)!.length) pieces.push([]); }
      // Zwischenpunkte braucht es nur dort, wo der Kreis die Linie schneidet.
      else if (k === steps || Math.hypot(at[0] - cx, at[2] - cz) < radius + 1.5) pieces.at(-1)!.push(at);
    }
  });
  return pieces.filter((line) => line.length > 1).map((line) => ({ ...road, line }));
}

const sidewalks = new Map(walks.map(({ id, was, walk }) => [`${id} ${was.join()}`, walk as [number, number]]));

/** Gehwege nach dem Luftbild (data/gehwege.json). Die Kacheln halten oft das Pflaster der Höfe dafür, kleine Straßen haben meist keinen. */
function walked(road: Road): Road {
  const walk = road.sidewalk && sidewalks.get(`${road.id} ${road.sidewalk.join()}`);
  if (!walk) return road;
  const { sidewalk: _old, ...rest } = road;
  return Math.max(...walk) ? { ...rest, sidewalk: walk } : rest;
}

/**
 * Straßen der Kacheln, wie der Bestand sie kennt: Wege, die es nicht gibt, fallen weg. Eine Straße ohne Asphalt
 * und Gehweg wird zur Zufahrt, dort zeigt der Boden die erfasste Fläche. Zufahrtslinien enden vor Hecken und Bäumen.
 */
export function surveyRoads(roads: readonly Road[]): Road[] {
  return roads.map(walked).map(centered).flatMap((road) => {
    const line = flat(road);
    const at = (entries: typeof noPaths) => entries.filter(({ at: [x, z] }) => distanceToLine(x!, z!, line) < SAME_WAY);
    if (/path|foot|cycle/.test(road.cls)) return at(noPaths).length ? [] : [road];
    if (road.cls === 'service') return at(noDrives).reduce<Road[]>((parts, { at: spot, r = DRIVE_GAP }) => parts.flatMap((part) => around(part, spot as Point, r)), [road]);
    if (!at(noRoads).length) return [road];
    const { sidewalk: _none, ...rest } = road;
    return [{ ...rest, cls: 'service', surface: 'gravel' }];
  });
}

const touches = ([minX, minZ, maxX, maxZ]: Bounds, { ix, iz }: TileIndex): boolean =>
  maxX >= ix * TILE_SIZE && minX <= (ix + 1) * TILE_SIZE && maxZ >= iz * TILE_SIZE && minZ <= (iz + 1) * TILE_SIZE;

export function withSurvey(raw: Tile, heights: Float32Array, index: TileIndex): Tile {
  const tile = withBroadleaves(raw);
  const near = surveys.filter(({ bounds }) => touches(bounds, index));
  if (!near.length) return tile;

  const ground = (x: number, z: number) => sampleTerrain(heights, index, x, z);
  const trees = tile.trees.filter((tree) => !near.some((survey) => replaced(survey, tree.x, tree.z) || absorbed(survey, tree) || (survey !== first && isThing(survey, tree))));
  const hedges = tile.hedges.filter((hedge) => !near.some(({ lines, noHedge }) =>
    lines.some((line) => follows(hedge, line)) || noHedge.some(([x, z]) => distanceToLine(x, z, hedge.line.map(([a, , b]) => [a, b])) < REMOVE)));

  for (const survey of near) {
    for (const { id, kind, at, d, h } of survey.plants) {
      const [x, z] = at as Point;
      if (!inTile(index, x, z)) continue;
      trees.push({ x, y: ground(x, z), z, h: h ?? 1, r: d! / 2, type: kind === 'shrub' ? 'shrub' : CONIFER.test(id) ? 'conifer' : 'deciduous', ...(id === 'kugelbusch' ? { leaf: 'evergreen' } : id.startsWith('sandbeet') ? { leaf: 'cushion' } : id.includes('birke') ? { leaf: 'birch' } : id.includes('linde') && { leaf: 'linden' }) } as Tree);
    }
    for (const { ring, h } of survey.thickets) {
      for (const bush of thicket(ring!, h ?? 2)) if (inTile(index, bush.x, bush.z) && (survey === first || !isThing(survey, bush as Tree))) trees.push({ ...bush, y: ground(bush.x, bush.z), type: 'shrub' } as Tree);
    }
    for (const item of survey.stands) {
      for (const tree of stand(item, tile.trees)) if (inTile(index, tree.x, tree.z)) trees.push({ ...tree, y: ground(tree.x, tree.z), type: CONIFER.test(item.id) ? 'conifer' : 'deciduous' } as Tree);
    }
    for (const { line, w, h } of survey.hedges) {
      const [x, z] = line![0] as Point;
      if (!inTile(index, x, z)) continue;
      hedges.push({ line: line!.map(([a, b]) => [a!, ground(a!, b!), b!]), w: w ?? 1, h: h ?? 1, leaf: 'privet' } as Hedge);
    }
  }
  return { ...tile, trees, hedges };
}
