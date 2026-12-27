import { TERRAIN_SAMPLES } from '../world/grid.ts';
import { distanceToLine, inRing } from '../world/survey.ts';
import type { Paint, RoadField, RoadLine } from './roads.ts';

/**
 * Baut das Bodennetz einer nahen Kachel: Gelände mit ausgeschnittenen Straßen, dazu Fahrbahn,
 * Gehweg, Bordsteine und Rinnen. Alles liegt auf denselben Dreiecken wie sampleTerrain.
 * Reine Rechnung ohne three.js, läuft im Worker.
 */

/** Was ein Teil des Straßennetzes ist, siehe materials.ts. `open`: Fahrbahn, die hier breiter ist als ihre Straße, ohne Splitt am Rand. */
export const PART = { sidewalk: 0, road: 1, marked: 2, kerb: 3, gutter: 4, edging: 5, edge: 6, paint: 7, open: 8, turf: 9, court: 10, yellow: 11, stone: 12, seam: 13, white: 14, mint: 15 } as const;

export interface MeshData {
  position: Float32Array<ArrayBuffer>;
  normal: Float32Array<ArrayBuffer>;
  index: Uint32Array<ArrayBuffer>;
}

export interface PavedData extends MeshData {
  /** Längs, quer (Meter), halbe Breite, Teil */
  part: Float32Array<ArrayBuffer>;
  /** Helligkeit der Fahrbahn gegenüber der Neuburger Straße, sonst 1 */
  tone: Float32Array<ArrayBuffer>;
}

export interface GroundData {
  terrain: MeshData;
  paved: PavedData | null;
}

/** Kanaldeckel auf der Fahrbahn: Meter dazwischen, Halbmesser, Lage quer als Anteil der halben Breite */
export const MANHOLE = { every: 38, radius: 0.31, across: 0.42 } as const;
/** Deckel im Gehweg: Abstand, Halbmesser der Straßenkappe und des Schachts */
export const COVER = { every: 17, small: 0.085, large: 0.3 } as const;
/** Lage eines Deckels im Gehweg: Versatz längs und Abstand zur Fahrbahn. materials.ts rechnet genauso. */
export const coverAt = (nook: number): { along: number; depth: number } => {
  const fract = (x: number) => x - Math.floor(x);
  return { along: (nook + 0.5) * COVER.every + (fract(nook * 0.618) - 0.5) * 9, depth: fract(nook * 0.414) * 0.6 + 1.05 };
};
/** Zuschlag auf `part`, wo der Deckel dieses Abschnitts nicht ganz auf seine Fläche passt */
export const NO_LID = 0.25;

const N = TERRAIN_SAMPLES;
const LAST = N - 1;
/** Ebene Blöcke bekommen weniger Dreiecke. Alle Randpunkte bleiben, so entstehen keine Spalten. */
const BLOCKS = [25, 5];
export interface GroundDetail {
  /** So weit (m) darf ein vereinfachter Block vom Gelände abweichen. */
  tolerance: number;
  /** Straßen ausschneiden; in der Ferne genügt das Luftbild */
  roads: boolean;
  /** Bordstein mit Profil und Rinne statt einer glatten Stufe */
  kerbs: boolean;
}
export const DETAIL: readonly GroundDetail[] = [
  { tolerance: 0.018, roads: true, kerbs: true },
  { tolerance: 0.1, roads: true, kerbs: false },
  { tolerance: 0.4, roads: false, kerbs: false },
];
/** Erfasste Markierung: Schrittweite, Höhe über dem Belag nah und fern, Umkreis ohne die gemalte Mittellinie, außerhalb der Straße und zwischen den Halmen eines Sportrasens */
const PAINT = { step: 0.5, near: 0.004, court: 0.0015, far: 0.03, clear: 7, turf: 0.005 };
/** So weit (m) reicht das Loch unter den Beckenrand: Auf dem 1-m-Raster werden seine Ecken rund. */
const POOL_GAP = 0.35;
/** Schürze am Zellenrand, verdeckt Spalten zur gröberen Fernsicht. */
const SKIRT = 0.6;
const KERB_WIDTH = 0.13;
const EDGING_WIDTH = 0.07;
const GUTTER_WIDTH = 0.32;

/** x, z, Geländehöhe, Abstand Fahrbahn, Abstand befestigt, Höhe Fahrbahn, Höhe Gehweg */
type V = [number, number, number, number, number, number, number];
const ROAD = 3;
const PAVED = 4;

class Builder {
  position: number[] = [];
  normal: number[] = [];
  part: number[] = [];
  tone: number[] = [];
  index: number[] = [];

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, s = 0, t = 0, half = 0, part = 0, tone = 1): number {
    this.position.push(x, y, z);
    this.normal.push(nx, ny, nz);
    this.part.push(s, t, half, part);
    this.tone.push(tone);
    return this.position.length / 3 - 1;
  }
}

/** Teilt ein Vieleck an der Nulllinie eines Feldes. Schnittpunkte sind auf beiden Seiten einer Kante gleich. */
function split(poly: V[], field: number): { inside: V[]; outside: V[]; cut: V[] } {
  const inside: V[] = [];
  const outside: V[] = [];
  const cut: V[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    (a[field]! < 0 ? inside : outside).push(a);
    if (a[field]! < 0 !== b[field]! < 0) {
      const [p, q] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a];
      const t = p[field]! / (p[field]! - q[field]!);
      const m = p.map((value, k) => value + t * (q[k]! - value)) as V;
      m[field] = 0;
      inside.push(m);
      outside.push(m);
      cut.push(m);
    }
  }
  return { inside, outside, cut };
}

/** Ausschnitt ab Spalte c0 und Zeile r0; die Geometrie liegt relativ zu dieser Ecke. */
export function buildGround(
  heights: Float32Array,
  roads: RoadField | null,
  c0: number,
  r0: number,
  size: number,
  { tolerance, kerbs, roads: cutRoads }: GroundDetail,
  /** Höhen, nach denen das Licht fällt, wenn das Netz selbst abgesenkt ist */
  lit: Float32Array = heights,
  /** Linien außerhalb der Fahrbahn, relativ zur Kachelecke */
  lines: readonly Paint[] = [],
  /** Löcher für eingelassene Becken, relativ zur Kachelecke */
  pools: readonly (readonly (readonly [number, number])[])[] = [],
): GroundData {
  const field = cutRoads ? roads : null;
  const at = (c: number, r: number) =>
    lit[Math.min(Math.max(r, 0), LAST) * N + Math.min(Math.max(c, 0), LAST)]!;
  const normals = new Float32Array(N * N * 3);
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      // Über zwei Meter gemittelt, sonst zeichnet das Messrauschen Flecken ins Licht.
      const dx = (at(c + 2, r) - at(c - 2, r)) / (Math.min(c + 2, LAST) - Math.max(c - 2, 0));
      const dz = (at(c, r + 2) - at(c, r - 2)) / (Math.min(r + 2, LAST) - Math.max(r - 2, 0));
      const len = Math.hypot(dx, 1, dz);
      normals.set([-dx / len, 1 / len, -dz / len], (r * N + c) * 3);
    }
  }

  const inCell = (x: number, z: number) => x >= c0 && z >= r0 && x < c0 + size && z < r0 + size;
  // Unter einer Linie bleibt das Gelände unvereinfacht, sonst schaut es durch sie hindurch.
  const strokes = cutRoads ? lines.flatMap((line) => dabs(line).filter(([a, b]) => inCell((a.x + b.x) / 2, (a.z + b.z) / 2)).map(([a, b]) => ({ a, b, w: line.w, look: line.look ?? 'court' }))) : [];
  const lined = new Uint8Array(N * N);
  for (const { a, b } of strokes) for (const p of [a, b]) lined[Math.min(Math.floor(p.z), LAST) * N + Math.min(Math.floor(p.x), LAST)] = 1;

  // Abstand zum Rand der Löcher, innen negativ. In der Ferne fehlt das Becken, dort bleibt der Boden zu.
  const holes = new Map<number, number>();
  for (const ring of cutRoads ? pools : []) {
    const edge = [...ring, ring[0]!];
    const xs = ring.map(([x]) => x), zs = ring.map(([, z]) => z);
    for (let r = Math.max(Math.floor(Math.min(...zs)) - 2, 0); r <= Math.min(Math.ceil(Math.max(...zs)) + 2, LAST); r++) {
      for (let c = Math.max(Math.floor(Math.min(...xs)) - 2, 0); c <= Math.min(Math.ceil(Math.max(...xs)) + 2, LAST); c++) {
        holes.set(r * N + c, distanceToLine(c, r, edge) * (inRing(c, r, ring) ? -1 : 1) - POOL_GAP);
        lined[Math.min(r, LAST - 1) * N + Math.min(c, LAST - 1)] = 1;
      }
    }
  }

  const land = new Builder();
  const paved = new Builder();
  const gridVertex = new Int32Array(N * N).fill(-1);
  const landAt = (k: number): number => {
    if (gridVertex[k]! < 0) {
      gridVertex[k] = land.vertex(k % N, heights[k]!, Math.floor(k / N), normals[k * 3]!, normals[k * 3 + 1]!, normals[k * 3 + 2]!);
    }
    return gridVertex[k]!;
  };
  const kerbCuts: V[][] = [];
  const softCuts: V[][] = [];
  const edgingCuts: V[][] = [];

  const vertexAt = (k: number): V => [
    k % N, Math.floor(k / N), heights[k]!,
    field!.road[k]!, field!.paved[k]!, field!.roadOffset[k]!, field!.walkOffset[k]!,
  ];

  const triangle = (a: number, b: number, c: number): void => {
    if ([a, b, c].some((k) => (holes.get(k) ?? 1) < 0)) {
      const corners = [a, b, c].map((k): V => [k % N, Math.floor(k / N), heights[k]!, holes.get(k) ?? 1, 0, 0, 0]);
      const ids = split(corners, ROAD).outside.map((v) => land.vertex(v[0], v[2], v[1], ...lerpNormal(v[0], v[1])));
      for (let i = 1; i + 1 < ids.length; i++) land.index.push(ids[0]!, ids[i]!, ids[i + 1]!);
      return;
    }
    const f = field?.paved;
    if (!f || (f[a]! >= 0 && f[b]! >= 0 && f[c]! >= 0)) {
      land.index.push(landAt(a), landAt(b), landAt(c));
      return;
    }
    const { inside, outside, cut: outer } = split([vertexAt(a), vertexAt(b), vertexAt(c)], PAVED);
    if (outside.length > 2) {
      const ids = outside.map((v) => {
        const [nx, ny, nz] = lerpNormal(v[0], v[1]);
        return land.vertex(v[0], v[2], v[1], nx, ny, nz);
      });
      for (let i = 1; i + 1 < ids.length; i++) land.index.push(ids[0]!, ids[i]!, ids[i + 1]!);
    }
    const road = split(inside, ROAD);
    emitPaved(road.inside, true);
    emitPaved(road.outside, false);
    if (road.cut.length === 2) {
      const middle = (road.cut[0]![PAVED] + road.cut[1]![PAVED]) / 2;
      if (middle < -0.05) kerbCuts.push(orient(road.cut, road.outside));
    }
    if (outer.length === 2) ((outer[0]![ROAD] + outer[1]![ROAD]) / 2 > 0.05 ? edgingCuts : softCuts).push(orient(outer, outside));
  };

  const lerpNormal = (x: number, z: number): [number, number, number] => {
    const k = Math.min(Math.round(z), LAST) * N + Math.min(Math.round(x), LAST);
    return [normals[k * 3]!, normals[k * 3 + 1]!, normals[k * 3 + 2]!];
  };

  const roadAt = (x: number, z: number): number => {
    const c = Math.floor(x), r = Math.floor(z), u = x - c, v = z - r;
    const at = (dc: number, dr: number) => field!.road[(r + dr) * N + c + dc]!;
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  };
  const lids = new Map<string, boolean>();
  /** Ob der Deckel dieses Abschnitts ganz auf einer Fläche mit durchgehendem Maß liegt. Sonst schnitte eine Dreieckskante ihn durch. */
  const lidFits = (line: RoadLine, s: number, side: number, isRoad: boolean): boolean => {
    const cell = Math.floor(s / (isRoad ? MANHOLE : COVER).every);
    const key = `${line.id}/${cell}/${isRoad ? 0 : side}`;
    const known = lids.get(key);
    if (known !== undefined) return known;
    const { along, depth } = isRoad ? { along: (cell + 0.5) * MANHOLE.every, depth: 0 } : coverAt(cell);
    const across = isRoad ? line.halfWidth * MANHOLE.across : side * (line.halfWidth + depth);
    const p = line.points;
    let i = 0;
    while (i + 6 < p.length && p[i + 5]! < along) i += 3;
    const long = p[i + 5]! - p[i + 2]!;
    const [ux, uz] = [(p[i + 3]! - p[i]!) / long, (p[i + 4]! - p[i + 1]!) / long];
    let fits = along > 0.5 && along < p[p.length - 1]! - 0.5;
    // In welche Richtung `t` wächst, sagt eine Probe neben der Linie.
    const probe = project(line, i / 3, p[i]! + ux * long / 2 - uz, p[i + 1]! + uz * long / 2 + ux).t;
    for (let k = 0; fits && k < 8; k++) {
      const [a, b] = [Math.cos((k * Math.PI) / 4) * 0.42, Math.sin((k * Math.PI) / 4) * 0.42];
      const [s1, t1] = [along - p[i + 2]! + a, (across + b) * Math.sign(probe)];
      const x = p[i]! + ux * s1 - uz * t1, z = p[i + 1]! + uz * s1 + ux * t1;
      if (x < 1 || z < 1 || x > LAST - 1 || z > LAST - 1) return lids.set(key, false).get(key)!;
      const near = nearestLine(field!.lines, x, z);
      const own = project(near.line, near.segment, x, z);
      const road = roadAt(x, z);
      fits = near.line === line && !near.junction && Math.abs(own.s - along - a) < 0.08 && Math.abs(own.t - across - b) < 0.08
        && (isRoad ? road < -0.05 : Math.abs(road - depth - b * side) < 0.12);
    }
    lids.set(key, fits);
    return fits;
  };

  const emitPaved = (poly: V[], isRoad: boolean): void => {
    if (poly.length < 3) return;
    const cx = poly.reduce((sum, v) => sum + v[0], 0) / poly.length;
    const cz = poly.reduce((sum, v) => sum + v[1], 0) / poly.length;
    const near = nearestLine(field!.lines, cx, cz);
    const middle = project(near.line, near.segment, cx, cz);
    // Ein Dreieck kann zwei Abschnitte berühren, die Deckel liegen aber weit von deren Grenzen.
    const wide = isRoad && Math.abs(middle.t) - poly.reduce((sum, v) => sum + v[ROAD], 0) / poly.length > near.line.halfWidth + 0.5;
    const part = (!isRoad ? PART.sidewalk : wide ? PART.open : near.line.marked && !near.junction && !field!.paint.some(({ line }) => distanceToLine(cx, cz, line) < PAINT.clear) ? PART.marked : PART.road) + (lidFits(near.line, middle.s, Math.sign(middle.t) || 1, isRoad) ? 0 : NO_LID);
    const ids = poly.map((v) => {
      const [nx, ny, nz] = lerpNormal(v[0], v[1]);
      const { s, t } = project(near.line, near.segment, v[0], v[1]);
      return paved.vertex(v[0], v[2] + (isRoad ? v[5] : v[6]), v[1], nx, ny, nz, s, t, isRoad ? near.line.halfWidth : v[ROAD], part, isRoad ? toneAt(field!.lines, v[0], v[1], near.line.tone) : 1);
    });
    for (let i = 1; i + 1 < ids.length; i++) paved.index.push(ids[0]!, ids[i]!, ids[i + 1]!);
  };

  const block = (bc: number, br: number, level: number): void => {
    const width = BLOCKS[level];
    if (width === undefined) {
      const k = br * N + bc;
      triangle(k, k + N, k + 1);
      triangle(k + 1, k + N, k + N + 1);
    } else if (!hasLine(lined, bc, br, width) && isFlat(heights, field, bc, br, width, tolerance)) {
      fanBlock(land, landAt, bc, br, width);
    } else {
      const next = BLOCKS[level + 1] ?? 1;
      for (let r = 0; r < width; r += next) for (let c = 0; c < width; c += next) block(bc + c, br + r, level + 1);
    }
  };
  for (let r = r0; r < r0 + size; r += BLOCKS[0]!) for (let c = c0; c < c0 + size; c += BLOCKS[0]!) block(c, r, 0);
  skirt(land, landAt, field, c0, r0, size);

  for (const { a, b, w, look } of strokes) {
    const lift = kerbs ? (look === 'turf' ? PAINT.turf : PAINT.court) : PAINT.far;
    stroke(paved, a, b, w, PART[look === 'road' ? 'paint' : look], (x, z) => surfaceHeight(heights, x, z) + lift, lerpNormal);
  }
  if (field) {
    const lift = kerbs ? PAINT.near : PAINT.far;
    for (const paint of field.paint) {
      for (const [a, b] of dabs(paint)) {
        const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
        if (!inCell(x, z) || roadAt(Math.min(x, LAST - 0.001), Math.min(z, LAST - 0.001)) > -0.05) continue;
        stroke(paved, a, b, paint.w, PART.paint, (px, pz) => roadHeight(heights, field, px, pz) + lift, lerpNormal, toneAt(field.lines, x, z, 1));
      }
    }
  }
  if (field && !kerbs) {
    for (const cut of [...kerbCuts, ...edgingCuts]) {
      const kerb = kerbCuts.includes(cut);
      sweep(paved, cut, PART.kerb, (v) => (kerb ? [[0, v[2] + v[5]], [0, v[2] + v[6]]] : [[0, v[2] + v[6]], [0, v[2] - 0.05]]));
    }
  }
  if (field && kerbs) {
    for (const chain of chains(kerbCuts)) {
      const top = (v: V) => v[2] + v[6];
      const road = (v: V) => v[2] + v[5];
      sweep(paved, chain, PART.kerb, (v) => [
        [0, road(v) - 0.02], [0, top(v) - 0.012], [0.014, top(v) + 0.004], [KERB_WIDTH, top(v) + 0.004], [KERB_WIDTH, top(v) - 0.02],
      ]);
    }
    // Die Rinne liegt auf der Fahrbahn und folgt ihr deshalb ohne vereinfachte Linie.
    for (const chain of chains(kerbCuts, false)) {
      sweep(paved, chain, PART.gutter, (_v, nx, nz) => {
        const at = (u: number) => roadHeight(heights, field, _v[0] + nx * u, _v[1] + nz * u);
        const inner = at(-GUTTER_WIDTH);
        return [[-GUTTER_WIDTH, inner - 0.005], [-GUTTER_WIDTH, inner + 0.009], [-0.12, at(-0.12) + 0.006], [0, at(0) + 0.008]];
      });
    }
    for (const chain of chains(edgingCuts)) {
      const top = (v: V) => v[2] + Math.max(v[6], 0);
      sweep(paved, chain, PART.edging, (v) => [
        [-EDGING_WIDTH, v[2] + v[6] - 0.02], [-EDGING_WIDTH, top(v) + 0.006], [-0.008, top(v) + 0.006], [0, top(v) - 0.004], [0, v[2] - 0.12],
      ]);
    }
    for (const chain of chains(softCuts)) {
      sweep(paved, chain, PART.edge, (v) => [[0, v[2] + v[5] - 0.01], [0, v[2] + 0.002]]);
    }
  }

  for (const b of [land, paved]) {
    for (let i = 0; i < b.position.length; i += 3) {
      b.position[i]! -= c0;
      b.position[i + 2]! -= r0;
    }
  }
  return { terrain: finish(land), paved: paved.index.length ? { ...finish(paved), part: new Float32Array(paved.part), tone: new Float32Array(paved.tone) } : null };
}

/** Ein kurzes Stück einer Linie, das dem Boden folgt */
function stroke(out: Builder, a: PaintPoint, b: PaintPoint, w: number, part: number, height: (x: number, z: number) => number, normal: (x: number, z: number) => [number, number, number], tone = 1): void {
  // Breite Farbflächen folgen dem Boden auch quer.
  const across = Math.ceil(w / PAINT.step);
  // Zwischen den Ecken kann der Boden eine Kuppe haben. Ohne Zugabe stäche sie als Dreieck durch die Farbe.
  const spot = (t: number, side: number): [number, number] => {
    const [ax, az, bx, bz] = [a.x + (a.nx * side * w) / 2, a.z + (a.nz * side * w) / 2, b.x + (b.nx * side * w) / 2, b.z + (b.nz * side * w) / 2];
    return [ax + (bx - ax) * t, az + (bz - az) * t];
  };
  let hump = 0;
  for (let i = 0; i < across; i++) {
    const [low, high] = [(2 * i) / across - 1, (2 * i + 2) / across - 1];
    const [p, q, r, s] = [height(...spot(0, low)), height(...spot(1, low)), height(...spot(0, high)), height(...spot(1, high))];
    for (const u of [0, 0.25, 0.5, 0.75, 1]) for (const v of [0, 0.5, 1]) {
      const flat = (p * (1 - u) + q * u) * (1 - v) + (r * (1 - u) + s * u) * v;
      hump = Math.max(hump, height(...spot(u, low + (high - low) * v)) - flat);
    }
  }
  const ids = [a, b].flatMap((p) => Array.from({ length: across + 1 }, (_, i) => (2 * i) / across - 1).map((side) => {
    const x = p.x + (p.nx * side * w) / 2, z = p.z + (p.nz * side * w) / 2;
    return out.vertex(x, height(x, z) + hump, z, ...normal(p.x, p.z), p.s, (side * w) / 2, w / 2, part, tone);
  }));
  for (let i = 0, j = across + 1; i < across; i++, j++) out.index.push(ids[i]!, ids[j]!, ids[i + 1]!, ids[i + 1]!, ids[j]!, ids[j + 1]!);
}

interface PaintPoint { x: number; z: number; nx: number; nz: number; s: number }
/** Kurze Stücke einer Markierung mit Gehrung an den Knicken; Striche enden genau an ihrem Maß. */
export function dabs({ line, w, dash }: Paint): [PaintPoint, PaintPoint][] {
  const found: [PaintPoint, PaintPoint][] = [];
  const last = line.length - 1;
  const closed = Math.hypot(line[0]![0] - line[last]![0], line[0]![1] - line[last]![1]) < w;
  const normal = (i: number): [number, number] => {
    const [ax, az] = line[i]!, [bx, bz] = line[i + 1]!, l = Math.hypot(bx - ax, bz - az);
    return [(bz - az) / l, -(bx - ax) / l];
  };
  const miter = (i: number, own: [number, number]): [number, number] => {
    const before = i > 0 ? normal(i - 1) : closed ? normal(last - 1) : own, after = i < last ? normal(i) : closed ? normal(0) : own;
    const [x, z] = [before[0] + after[0], before[1] + after[1]], k = 1 / Math.max((x * own[0] + z * own[1]), 0.7);
    return [x * k, z * k];
  };
  let start = 0;
  for (let i = 0; i < last; i++) {
    const [ax, az] = line[i]!, [bx, bz] = line[i + 1]!, length = Math.hypot(bx - ax, bz - az);
    const own = normal(i), first = miter(i, own), end = miter(i + 1, own);
    const at = (d: number): PaintPoint => {
      const t = d / length, [nx, nz] = d === 0 ? first : d === length ? end : own;
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, nx, nz, s: start + d };
    };
    const cuts = new Set([0, length]);
    for (let d = PAINT.step; d < length; d += PAINT.step) cuts.add(d);
    const period = dash ? dash[0] + dash[1] : 0;
    if (dash) for (let k = Math.floor(start / period) * period; k < start + length; k += period) for (const d of [k - start, k + dash[0] - start]) if (d > 0 && d < length) cuts.add(d);
    const sorted = [...cuts].sort((p, q) => p - q);
    sorted.slice(1).forEach((to, k) => {
      const from = sorted[k]!, middle = start + (from + to) / 2;
      if (to - from > 1e-6 && (!dash || middle % period < dash[0])) found.push([at(from), at(to)]);
    });
    start += length;
  }
  return found;
}

function finish(b: Builder): MeshData {
  return {
    position: new Float32Array(b.position),
    normal: new Float32Array(b.normal),
    index: new Uint32Array(b.index),
  };
}

function hasLine(lined: Uint8Array, bc: number, br: number, size: number): boolean {
  for (let r = br; r < br + size; r++) for (let c = bc; c < bc + size; c++) if (lined[r * N + c]) return true;
  return false;
}

function isFlat(
  heights: Float32Array,
  field: RoadField | null,
  bc: number,
  br: number,
  size: number,
  tolerance: number,
): boolean {
  const at = (c: number, r: number) => heights[(br + r) * N + bc + c]!;
  const mid = (size - 1) / 2;
  const center = at(mid, mid);
  for (let r = 0; r <= size; r++) {
    for (let c = 0; c <= size; c++) {
      if (field && field.paved[(br + r) * N + bc + c]! < 0.01) return false;
      // Fächer um die Mitte: Höhe auf dem Strahl zum Rand linear.
      const u = c - mid;
      const v = r - mid;
      const reach = Math.max(u / (size - mid), -u / mid, v / (size - mid), -v / mid);
      if (reach === 0 || reach === 1) continue;
      const eu = mid + u / reach;
      const ev = mid + v / reach;
      const col = Math.min(Math.floor(eu), size - 1);
      const row = Math.min(Math.floor(ev), size - 1);
      const onSide = Math.max(u / (size - mid), -u / mid) === reach;
      const edge = onSide
        ? at(Math.round(eu), row) + (ev - row) * (at(Math.round(eu), row + 1) - at(Math.round(eu), row))
        : at(col, Math.round(ev)) + (eu - col) * (at(col + 1, Math.round(ev)) - at(col, Math.round(ev)));
      if (Math.abs(center + (edge - center) * reach - at(c, r)) > tolerance) return false;
    }
  }
  return true;
}

function fanBlock(land: Builder, landAt: (k: number) => number, bc: number, br: number, size: number): void {
  const k = (c: number, r: number) => (br + r) * N + bc + c;
  const center = landAt(k((size - 1) / 2, (size - 1) / 2));
  for (let i = 0; i < size; i++) {
    land.index.push(center, landAt(k(i + 1, 0)), landAt(k(i, 0)));
    land.index.push(center, landAt(k(i, size)), landAt(k(i + 1, size)));
    land.index.push(center, landAt(k(0, i)), landAt(k(0, i + 1)));
    land.index.push(center, landAt(k(size, i + 1)), landAt(k(size, i)));
  }
}

function skirt(land: Builder, landAt: (k: number) => number, field: RoadField | null, c0: number, r0: number, size: number): void {
  const rim: number[] = [];
  for (let i = 0; i < size; i++) rim.push(r0 * N + c0 + i);
  for (let i = 0; i < size; i++) rim.push((r0 + i) * N + c0 + size);
  for (let i = size; i > 0; i--) rim.push((r0 + size) * N + c0 + i);
  for (let i = size; i > 0; i--) rim.push((r0 + i) * N + c0);
  // Die Fahrbahn liegt tiefer als das Gelände. Stünde die Schürze dort auf Geländehöhe, liefe eine Kante quer über die Straße.
  const top = rim.map((k) => {
    const v = landAt(k);
    if (!field || field.paved[k]! > 1) return v;
    const [p, n] = [land.position, land.normal];
    return land.vertex(p[v * 3]!, p[v * 3 + 1]! + Math.min(field.roadOffset[k]!, field.walkOffset[k]!, 0) - 0.015, p[v * 3 + 2]!, n[v * 3]!, n[v * 3 + 1]!, n[v * 3 + 2]!);
  });
  const low = top.map((v) => {
    const p = land.position, n = land.normal;
    return land.vertex(p[v * 3]!, p[v * 3 + 1]! - SKIRT, p[v * 3 + 2]!, n[v * 3]!, n[v * 3 + 1]!, n[v * 3 + 2]!);
  });
  top.forEach((a, i) => {
    const j = (i + 1) % top.length;
    land.index.push(a, top[j]!, low[i]!, top[j]!, low[j]!, low[i]!);
  });
}

/** Dreht ein Schnittstück so, dass die Außenseite links der Laufrichtung (-dz, dx) liegt. */
function orient(cut: V[], outside: V[]): V[] {
  const [a, b] = cut as [V, V];
  const side = outside.reduce((sum, v) => sum - (v[0] - a[0]) * (b[1] - a[1]) + (v[1] - a[1]) * (b[0] - a[0]), 0);
  return side < 0 ? [b, a] : [a, b];
}

interface Near {
  line: RoadLine;
  segment: number;
  junction: boolean;
}

/** So weit (m) mischen sich zwei Straßen an der Einmündung. Weniger als MARGIN in roads.ts, sonst sähe man die Kachelgrenze. */
const BLEND = 12;
/** Helligkeit des Belags an einer Stelle, an Einmündungen weich gemischt */
export function toneAt(lines: readonly RoadLine[], x: number, z: number, fallback: number): number {
  let sum = 0, weight = 0;
  for (const { points: p, halfWidth, tone } of lines) {
    let d = Infinity;
    for (let i = 0; i + 5 < p.length; i += 3) {
      const ax = p[i]!, az = p[i + 1]!;
      const dx = p[i + 3]! - ax, dz = p[i + 4]! - az;
      const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0), 1);
      d = Math.min(d, Math.hypot(x - ax - t * dx, z - az - t * dz));
    }
    if (d >= BLEND) continue;
    const w = ((1 - d / BLEND) / (Math.max(d - halfWidth, 0) + 0.5)) ** 3;
    sum += w * tone;
    weight += w;
  }
  return weight ? sum / weight : fallback;
}

function nearestLine(lines: readonly RoadLine[], x: number, z: number): Near {
  let best = Infinity;
  let bestLine = lines[0]!;
  let bestSegment = 0;
  let bestDir = 0;
  const hits: { id: string; d: number; dir: number }[] = [];
  for (const line of lines) {
    const p = line.points;
    let own = Infinity;
    let ownDir = 0;
    for (let i = 0; i + 5 < p.length; i += 3) {
      const ax = p[i]!, az = p[i + 1]!;
      const dx = p[i + 3]! - ax, dz = p[i + 4]! - az;
      const t = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0), 1);
      const d = Math.hypot(x - ax - t * dx, z - az - t * dz) - line.halfWidth;
      if (d < own) { own = d; ownDir = Math.atan2(dz, dx); }
      if (d < best) { best = d; bestLine = line; bestSegment = i / 3; bestDir = ownDir; }
    }
    if (own < 2.5) hits.push({ id: line.id, d: own, dir: ownDir });
  }
  const junction = hits.some((h) => Math.abs(Math.sin(h.dir - bestDir)) > 0.35);
  return { line: bestLine, segment: bestSegment, junction };
}

function project(line: RoadLine, segment: number, x: number, z: number): { s: number; t: number } {
  const p = line.points;
  const i = segment * 3;
  const ax = p[i]!, az = p[i + 1]!;
  let dx = p[i + 3]! - ax, dz = p[i + 4]! - az;
  const len = Math.hypot(dx, dz);
  dx /= len; dz /= len;
  return { s: p[i + 2]! + (x - ax) * dx + (z - az) * dz, t: (x - ax) * dz - (z - az) * dx };
}

/** Verbindet Schnittstücke zu Linienzügen. */
function chains(cuts: V[][], simplify = true): V[][] {
  const key = (v: V) => `${Math.round(v[0] * 500)}_${Math.round(v[1] * 500)}`;
  const ends = new Map<string, number[]>();
  cuts.forEach((cut, i) => {
    for (const v of cut) {
      const k = key(v);
      const list = ends.get(k);
      if (list) list.push(i); else ends.set(k, [i]);
    }
  });
  const used = new Uint8Array(cuts.length);
  const result: V[][] = [];
  const walk = (from: V): V[] => {
    const line: V[] = [];
    let current = from;
    for (;;) {
      const next = ends.get(key(current))?.find((i) => !used[i]);
      if (next === undefined) return line;
      used[next] = 1;
      const [a, b] = cuts[next]! as [V, V];
      current = key(a) === key(current) ? b : a;
      line.push(current);
    }
  };
  cuts.forEach((cut, i) => {
    if (used[i]) return;
    used[i] = 1;
    const [a, b] = cut as [V, V];
    const line = [...walk(a).reverse(), a, b, ...walk(b)];
    const clean = simplify ? thin(line) : distinct(line);
    if (clean.length > 1) result.push(clean);
  });
  return result;
}

/** Lässt Punkte weg, die fast auf der Geraden zwischen ihren Nachbarn liegen. */
function thin(line: V[]): V[] {
  const flat = 0.006;
  const level = 0.014;
  const keep: V[] = [line[0]!];
  let from = 0;
  for (let i = 2; i < line.length; i++) {
    const a = line[from]!;
    const b = line[i]!;
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    const straight = len > 0 && len < 6 && line.slice(from + 1, i).every((p) => {
      const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (len * len);
      const off = Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / len;
      const y = (v: V, k: number) => v[2] + v[k]!;
      return off < flat && [5, 6].every((k) => Math.abs(y(a, k) + t * (y(b, k) - y(a, k)) - y(p, k)) < level);
    });
    if (!straight) {
      keep.push(line[i - 1]!);
      from = i - 1;
    }
  }
  keep.push(line.at(-1)!);
  return distinct(keep);
}

const distinct = (line: V[]): V[] =>
  line.filter((v, i) => i === 0 || Math.hypot(v[0] - line[i - 1]![0], v[1] - line[i - 1]![1]) > 0.02);

/** Höhe der Fahrbahn auf den Dreiecken des Geländes. */
const roadHeight = (heights: Float32Array, { roadOffset }: RoadField, x: number, z: number): number => surfaceHeight(heights, x, z, roadOffset);

function surfaceHeight(heights: Float32Array, x: number, z: number, offset?: Float32Array): number {
  const u = Math.min(Math.max(x, 0), LAST);
  const v = Math.min(Math.max(z, 0), LAST);
  const k = Math.min(Math.floor(v), LAST - 1) * N + Math.min(Math.floor(u), LAST - 1);
  const fu = u - (k % N);
  const fv = v - Math.floor(k / N);
  const upper = fu + fv <= 1;
  const corner = upper ? k : k + N + 1;
  const wx = upper ? fu : 1 - fv;
  const wz = upper ? fv : 1 - fu;
  const at = (i: number) => heights[i]! + (offset?.[i] ?? 0);
  return at(corner) * (1 - wx - wz) + at(k + 1) * wx + at(k + N) * wz;
}

/**
 * Zieht einen Querschnitt an einem Linienzug entlang. Positive Abstände zeigen von der
 * ausgeschnittenen Fläche weg: bei der Fahrbahnkante also auf den Gehweg.
 */
function sweep(out: Builder, chain: V[], part: number, profile: (v: V, nx: number, nz: number) => [number, number][]): void {
  const first = chain[0]!, last = chain.at(-1)!;
  const closed = chain.length > 3 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.02;
  let s = 0;
  let before: number[] | null = null;
  chain.forEach((v, i) => {
    const a = chain[i > 0 ? i - 1 : closed ? chain.length - 2 : 0]!;
    const c = chain[i + 1 < chain.length ? i + 1 : closed ? 1 : i]!;
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const nx = -(c[1] - a[1]) / len;
    const nz = (c[0] - a[0]) / len;
    if (i > 0) s += Math.hypot(v[0] - chain[i - 1]![0], v[1] - chain[i - 1]![1]);
    const points = profile(v, nx, nz);
    // Je Fläche eigene Punkte, damit die Kanten hart bleiben.
    const row: number[] = [];
    let across = 0;
    for (let j = 0; j + 1 < points.length; j++) {
      const [u0, y0] = points[j]!;
      const [u1, y1] = points[j + 1]!;
      const step = Math.hypot(u1 - u0, y1 - y0) || 1;
      const side = -(y1 - y0) / step;
      const up = (u1 - u0) / step;
      row.push(out.vertex(v[0] + nx * u0, y0, v[1] + nz * u0, nx * side, up, nz * side, s, across, 0, part));
      across += step;
      row.push(out.vertex(v[0] + nx * u1, y1, v[1] + nz * u1, nx * side, up, nz * side, s, across, 0, part));
    }
    if (before) {
      for (let j = 0; j < row.length; j += 2) {
        const [p, q, r, t] = [before[j]!, before[j + 1]!, row[j]!, row[j + 1]!];
        out.index.push(p, q, r, q, t, r);
      }
    }
    before = row;
  });
}
