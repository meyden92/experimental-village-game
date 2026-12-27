import { differenceD, EndType, FillRule, JoinType, inflatePathsD, unionD, type PathsD } from 'clipper2-ts';
import { TERRAIN_SAMPLES, TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Road } from '../world/schema.ts';
import tones from '../../data/road-tones.json' with { type: 'json' };

/**
 * Straßenflächen einer Kachel als Abstandsfelder auf dem 1-m-Raster des Geländes.
 * Aus ihnen schneidet ground-mesh.ts Fahrbahn und Gehweg, und die Bodenhöhe
 * rechnet mit denselben Zahlen.
 */

/** Befestigte Wege mit fester Kante. Alles andere malt das Bodenmaterial aus ground.png. */
const PAVED = new Set(['asphalt', 'concrete']);
/** Einfahrten gehen über den Gehweg hinweg, sie unterbrechen ihn nicht. */
const DRIVEWAY = 'service';

export const KERB = {
  /** Ausrundung an Einmündungen */
  junctionRadius: 4,
  sidewalkRadius: 1.2,
  /** Höhen relativ zum Gelände */
  roadFlush: -0.012,
  roadBesideKerb: -0.055,
  sidewalk: 0.055,
  /** abgesenkter Bordstein an Einfahrten */
  lowered: -0.028,
  /** halbe Breite der Absenkung über die Einfahrt hinaus, dann Rampe */
  loweredMargin: 0.5,
  ramp: 1.2,
} as const;

/** So weit reichen Straßen der Nachbarkacheln in die Berechnung hinein. */
const MARGIN = 14;
/** Eigene Wege näher als so viele Meter an einer Straße gehen in ihr auf. */
const SIDE_PATH = 1;
/** Weiter weg von einer Kante zählt der Abstand nicht mehr. */
const FAR = 3.2;
const N = TERRAIN_SAMPLES;

/** Laut Straßenfoto ohne Mittellinie */
const UNMARKED = new Set(['Neuburger Straße']);

export interface RoadLine {
  id: string;
  /** Punkte relativ zur Kachelecke: x, z, Weg ab Anfang */
  points: Float64Array;
  halfWidth: number;
  /** Mittelstreifen */
  marked: boolean;
  /** Helligkeit des Belags im Luftbild, 1 wie die Neuburger Straße; data/road-tones.json */
  tone: number;
}

type Ring = readonly (readonly [number, number])[];
/** Worauf eine Linie liegt: Fahrbahn, Rasen, Kunststoff (weiß oder verblasst gelblich), helle Steine im Pflaster, dunkle Fuge zwischen Stellplätzen */
export type PaintLook = 'road' | 'turf' | 'court' | 'yellow' | 'stone' | 'seam' | 'white' | 'mint';
/** Erfasste Linie: Mitte, Breite, Strich und Lücke in Metern; ohne `dash` durchgezogen */
export interface Paint {
  look?: PaintLook;
  line: Ring;
  w: number;
  dash?: readonly [number, number] | undefined;
}
/** Was die Straßendaten nicht kennen, in Weltmetern */
export interface RoadParts {
  /** Grün, das Gehweg und Radweg freilassen */
  verges?: readonly Ring[];
  /** Verkehrsinseln mit Bordstein mitten in der Fahrbahn */
  islands?: readonly Ring[];
  /** Zusätzliche Fahrbahn, etwa Parkstreifen */
  roadways?: readonly Ring[];
  paint?: readonly Paint[];
}
/** So breit ist die Fahrbahn neben einer Verkehrsinsel mindestens. */
const ISLAND_LANE = 3.7;

export interface RoadField {
  /** Abstand zur Fahrbahnkante, innen negativ */
  road: Float32Array;
  /** Abstand zur Kante von Fahrbahn und Gehweg zusammen, innen negativ */
  paved: Float32Array;
  /** Höhe der Fahrbahn und des Gehwegs über dem Gelände */
  roadOffset: Float32Array;
  walkOffset: Float32Array;
  lines: RoadLine[];
  /** Erfasste Markierungen, relativ zur Kachelecke. In ihrer Nähe entfällt die gemalte Mittellinie. */
  paint: Paint[];
}

type Path = { x: number; y: number }[];

const isMeshed = (road: Road): boolean => PAVED.has(road.surface ?? '') && road.cls !== DRIVEWAY && !(road.bridge && road.cls !== 'secondary');
/** Radwege und Fußwege: ohne Ausrundung, sonst wüchse der Streifen zur Straße zu. */
const isPath = (road: Road): boolean => road.width < 3.2;

function localPath(road: Road, x0: number, z0: number): Path {
  const path: Path = [];
  for (const [x, , z] of road.line) {
    const p = { x: x - x0, y: z - z0 };
    const last = path.at(-1);
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.05) path.push(p);
  }
  return path;
}

function nearTile(path: Path): boolean {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of path) {
    x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
  }
  return x1 > -MARGIN && y1 > -MARGIN && x0 < TILE_SIZE + MARGIN && y0 < TILE_SIZE + MARGIN;
}

/** Streifen links (side = 1) oder rechts (side = -1) der Linie, von `from` bis `to` Meter seitlich. */
function strip(path: Path, side: number, from: number, to: number): Path {
  const inner: Path = [];
  const outer: Path = [];
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(i - 1, 0)]!;
    const b = path[i]!;
    const c = path[Math.min(i + 1, path.length - 1)]!;
    let d1x = b.x - a.x, d1y = b.y - a.y, d2x = c.x - b.x, d2y = c.y - b.y;
    const l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y);
    if (l1 === 0) { d1x = d2x / l2; d1y = d2y / l2; } else { d1x /= l1; d1y /= l1; }
    if (l2 === 0) { d2x = d1x; d2y = d1y; } else { d2x /= l2; d2y /= l2; }
    // Links in Laufrichtung bei x = Ost, y = Süd
    let nx = d1y + d2y, ny = -(d1x + d2x);
    const len = Math.hypot(nx, ny) || 1;
    nx /= len; ny /= len;
    const miter = side / Math.max(nx * d1y - ny * d1x, 0.5);
    inner.push({ x: b.x + nx * from * miter, y: b.y + ny * from * miter });
    outer.push({ x: b.x + nx * to * miter, y: b.y + ny * to * miter });
  }
  return [...inner, ...outer.reverse()];
}

const signedArea = (path: Path): number =>
  path.reduce((sum, p, i) => { const q = path[(i + 1) % path.length]!; return sum + p.x * q.y - q.x * p.y; }, 0);
const positive = (path: Path): Path => (signedArea(path) < 0 ? path.toReversed() : path);

function close(paths: PathsD, radius: number): PathsD {
  const grown = inflatePathsD(paths, radius, JoinType.Round, EndType.Polygon, 2, 3, 0.02);
  return inflatePathsD(grown, -radius, JoinType.Round, EndType.Polygon, 2, 3, 0.02);
}

/** Abstand jedes Rasterpunkts zur Kante der Flächen, innen negativ, begrenzt auf FAR. */
function distanceField(paths: PathsD): Float32Array {
  const field = new Float32Array(N * N).fill(FAR);
  const crossings: number[][] = Array.from({ length: N }, () => []);
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      const a = path[i]!;
      const b = path[(i + 1) % path.length]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const [lo, hi] = a.y < b.y ? [a, b] : [b, a];
      for (let r = Math.max(Math.ceil(lo.y), 0); r < hi.y && r < N; r++) {
        crossings[r]!.push(lo.x + ((r - lo.y) / (hi.y - lo.y)) * (hi.x - lo.x));
      }
      if (len2 === 0) continue;
      const c0 = Math.max(Math.ceil(Math.min(a.x, b.x) - FAR), 0);
      const c1 = Math.min(Math.floor(Math.max(a.x, b.x) + FAR), N - 1);
      const r0 = Math.max(Math.ceil(Math.min(a.y, b.y) - FAR), 0);
      const r1 = Math.min(Math.floor(Math.max(a.y, b.y) + FAR), N - 1);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const t = Math.min(Math.max(((c - a.x) * dx + (r - a.y) * dy) / len2, 0), 1);
          const d = Math.hypot(c - a.x - t * dx, r - a.y - t * dy);
          const k = r * N + c;
          if (d < field[k]!) field[k] = d;
        }
      }
    }
  }
  for (let r = 0; r < N; r++) {
    const xs = crossings[r]!.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const end = Math.min(Math.floor(xs[i + 1]!), N - 1);
      for (let c = Math.max(Math.ceil(xs[i]!), 0); c <= end; c++) field[r * N + c]! *= -1;
    }
  }
  return field;
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** `roads` enthält die Straßen der Kachel und ihrer acht Nachbarn. */
export function buildRoadField(roads: Iterable<Road>, { ix, iz }: TileIndex, { verges = [], islands = [], roadways = [], paint = [] }: RoadParts = {}): RoadField | null {
  const x0 = ix * TILE_SIZE;
  const z0 = iz * TILE_SIZE;
  const wide: PathsD = [];
  const narrow: PathsD = [];
  const walks: PathsD = [];
  const lines: RoadLine[] = [];
  const driveways: { path: Path; halfWidth: number }[] = [];

  for (const road of roads) {
    const path = localPath(road, x0, z0);
    if (path.length < 2 || !nearTile(path)) continue;
    if (road.cls === DRIVEWAY || !isMeshed(road)) {
      if (road.cls === DRIVEWAY || road.cls === 'track') driveways.push({ path, halfWidth: road.width / 2 });
      continue;
    }
    const half = road.width / 2;
    const surface = inflatePathsD([path], half, JoinType.Round, EndType.Round, 2, 3, 0.01);
    (isPath(road) ? narrow : wide).push(...surface);
    const [left, right] = road.sidewalk ?? [0, 0];
    if (left >= 0.5) walks.push(positive(strip(path, 1, half - 0.3, half + left)));
    if (right >= 0.5) walks.push(positive(strip(path, -1, half - 0.3, half + right)));
    const points = new Float64Array(path.length * 3);
    let s = 0;
    path.forEach((p, i) => {
      const q = path[i - 1];
      if (q) s += Math.hypot(p.x - q.x, p.y - q.y);
      points.set([p.x, p.y, s], i * 3);
    });
    lines.push({
      id: road.id,
      points,
      halfWidth: half,
      tone: (tones as Record<string, number>)[road.id] ?? 1,
      marked: road.width >= 6 && !UNMARKED.has(road.name ?? '') && /^(primary|secondary|tertiary)/.test(road.cls),
    });
  }
  if (lines.length === 0) return null;

  const areas = (rings: readonly Ring[]): PathsD => rings.map((ring) => positive(ring.map(([x, z]) => ({ x: x - x0, y: z - z0 })))).filter(nearTile);
  const raised = areas(islands);
  if (raised.length) {
    wide.push(...inflatePathsD(raised, ISLAND_LANE, JoinType.Round, EndType.Polygon, 2, 3, 0.02));
    walks.push(...raised);
  }
  wide.push(...areas(roadways));
  const closed = close(unionD(wide, FillRule.NonZero, 3), KERB.junctionRadius);
  // Viele Gehwege sind doppelt erfasst: als Breite an der Straße und als eigener Weg daneben.
  const green = areas(verges);
  const without = (area: PathsD): PathsD => (green.length && area.length ? differenceD(area, green, FillRule.NonZero, 3) : area);
  const beside = inflatePathsD(without(unionD([...closed, ...walks], FillRule.NonZero, 3)), SIDE_PATH, JoinType.Round, EndType.Polygon, 2, 3, 0.05);
  const free = differenceD(without(unionD(narrow, FillRule.NonZero, 3)), beside, FillRule.NonZero, 3);
  const paths = inflatePathsD(inflatePathsD(free, -0.45, JoinType.Round, EndType.Polygon), 0.45, JoinType.Round, EndType.Polygon);
  const whole = unionD([...closed, ...paths], FillRule.NonZero, 3);
  const roadArea = raised.length ? differenceD(whole, raised, FillRule.NonZero, 3) : whole;
  const pavedArea = walks.length
    ? unionD([...without(close(unionD([...roadArea, ...walks], FillRule.NonZero, 3), KERB.sidewalkRadius)), ...roadArea], FillRule.NonZero, 3)
    : roadArea;
  const road = distanceField(roadArea);
  const paved = walks.length ? distanceField(pavedArea) : road.slice();

  const roadOffset = new Float32Array(N * N);
  const walkOffset = new Float32Array(N * N).fill(KERB.sidewalk);
  for (let k = 0; k < N * N; k++) {
    // Gleiche Kante beider Flächen: Rundung aus dem Verschneiden entfernen.
    if (road[k]! - paved[k]! < 0.15) paved[k] = road[k]!;
    const beside = smoothstep(0.15, 0.9, road[k]! - paved[k]!);
    roadOffset[k] = KERB.roadFlush + (KERB.roadBesideKerb - KERB.roadFlush) * beside;
  }
  for (const { path, halfWidth } of driveways) lowerKerb(walkOffset, road, paved, path, halfWidth);
  return { road, paved, roadOffset, walkOffset, lines, paint: localPaint(paint, { ix, iz }).filter(({ look = 'road' }) => look === 'road') };
}

/** Die Linien in der Nähe einer Kachel, relativ zu ihrer Ecke */
export const localPaint = (paint: readonly Paint[], { ix, iz }: TileIndex): Paint[] =>
  paint.map((p) => ({ ...p, line: p.line.map(([x, z]) => [x - ix * TILE_SIZE, z - iz * TILE_SIZE] as const) })).filter(({ line }) => nearTile(line.map(([x, y]) => ({ x, y }))));

/** Am Bordstein fast bündig mit der Fahrbahn, an der hinteren Gehwegkante auf Geländehöhe. */
function lowerKerb(offset: Float32Array, road: Float32Array, paved: Float32Array, path: Path, halfWidth: number): void {
  const flat = halfWidth + KERB.loweredMargin;
  const reach = flat + KERB.ramp;
  // Eine Einfahrt endet oft an der Straßenmitte oder kurz davor; ihr Ende zählt deshalb verlängert.
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    for (let r = Math.max(Math.ceil(Math.min(a.y, b.y) - reach), 0); r <= Math.min(Math.max(a.y, b.y) + reach, N - 1); r++) {
      for (let c = Math.max(Math.ceil(Math.min(a.x, b.x) - reach), 0); c <= Math.min(Math.max(a.x, b.x) + reach, N - 1); c++) {
        const k = r * N + c;
        if (paved[k]! > 2) continue;
        const t = Math.min(Math.max(((c - a.x) * dx + (r - a.y) * dy) / len2, 0), 1);
        const d = Math.hypot(c - a.x - t * dx, r - a.y - t * dy);
        const back = Math.min(Math.max(road[k]! / Math.max(road[k]! - paved[k]! - 0.5, 0.5), 0), 1);
        const low = KERB.lowered * (1 - back);
        const y = low + (KERB.sidewalk - low) * smoothstep(flat, reach, d);
        if (y < offset[k]!) offset[k] = y;
      }
    }
  }
}

/** Liest die Felder an einer Stelle der Welt, auf denselben Dreiecken wie sampleTerrain. */
function reader({ ix, iz }: TileIndex, x: number, z: number): (field: Float32Array) => number {
  const u = Math.min(Math.max(x - ix * TILE_SIZE, 0), N - 1);
  const v = Math.min(Math.max(z - iz * TILE_SIZE, 0), N - 1);
  const col = Math.min(Math.floor(u), N - 2);
  const row = Math.min(Math.floor(v), N - 2);
  const fu = u - col;
  const fv = v - row;
  const k = row * N + col;
  const upper = fu + fv <= 1;
  const corner = upper ? k : k + N + 1;
  // wx gehört zur Nordost-, wz zur Südwestecke.
  const wx = upper ? fu : 1 - fv;
  const wz = upper ? fv : 1 - fu;
  return (f) => f[corner]! * (1 - wx - wz) + f[k + 1]! * wx + f[k + N]! * wz;
}

/** Höhe der befestigten Oberfläche über dem Gelände; 0 neben den Straßen. x, z in Weltmetern. */
export function surfaceOffset(field: RoadField | null, tile: TileIndex, x: number, z: number): number {
  if (!field) return 0;
  const at = reader(tile, x, z);
  if (at(field.paved) >= 0) return 0;
  return at(field.road) < 0 ? at(field.roadOffset) : at(field.walkOffset);
}

/** Abstand zur Kante der Fahrbahn und zur Kante von Fahrbahn und Gehweg zusammen, innen negativ. */
export function edgesAt(field: RoadField, tile: TileIndex, x: number, z: number): { road: number; paved: number } {
  const at = reader(tile, x, z);
  return { road: at(field.road), paved: at(field.paved) };
}
