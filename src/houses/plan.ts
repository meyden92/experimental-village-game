import type { Building } from '../world/schema.ts';
import { areaOf, randomOf, type Site } from './context.ts';
import { attachedOf, type Attached } from './attached.ts';
import { climberOf, type Climber } from './climber.ts';
import { climbsAt, edgingOf, facadeOf, fittingsOf } from './facade.ts';
import { composeFirst, composeLast, noExtras, type Beside, type Extras } from './compose.ts';
import { withoutFins } from './repair.ts';
import { isPrefabGarage, roofColor, sheetColor, styleOf, type Style } from './style.ts';
import { addDormer, addHip, addPitchedDormer, addGable, cutBack, dormerRoofs, type Cover, type RoofTerrace, type Parapet, type RoofBox, type Glazing, type Cut, type Dormer, type PitchedDormer, type Gable, type RoofItem, type SolarField } from './survey.ts';
import { fits, onWall, topAt, wallsOf, type Hole, type Wall } from './walls.ts';

/** Entwurf eines Hauses: Aussehen und Lage aller Öffnungen, noch ohne Geometrie. */

export type ItemKind = 'window' | 'cellar' | 'door' | 'terrace' | 'garage' | 'gate';

export interface Item {
  kind: ItemKind;
  /** Nummer der Wand in Plan.walls */
  wall: number;
  /** Mitte und Unterkante */
  u: number;
  y: number;
  w: number;
  h: number;
  part: string;
  /** Anteil, zu dem der Rollladen geschlossen ist */
  closed: number;
  blinds: boolean;
  /** 0 bis 1, für Vorhang und Zimmer */
  seed: number;
  curtain: number;
  /** Haustür mit festem Glas daneben, w ist dann die ganze Breite */
  beside?: Beside;
}

export interface Balcony {
  wall: number;
  u: number;
  y: number;
  w: number;
  depth: number;
  /** Pfosten bis zum Boden */
  posts?: boolean;
}

export interface Plan {
  building: Building;
  style: Style;
  walls: Wall[];
  /** Höhe des Geländes und des Erdgeschossbodens */
  base: number;
  floor: number;
  /** Hausnummer, kommt neben die Haustür */
  number?: string;
  /** Erker oder Balkonturm an einem Haus, siehe attached.ts */
  attached?: Attached;
  items: Item[];
  balconies: Balcony[];
  /** Was die Fassade über Türen und Fenster hinaus trägt, siehe compose.ts */
  extras: Extras;
  /** Hausecken am angebauten Nachbarn, der dort schon das Fallrohr hat */
  joints: [number, number][];
  /** Belegte Aufbauten; ohne Angabe verteilt house.ts sie nach Haustyp. */
  survey: Pick<Override, 'covers' | 'solar' | 'onRoof' | 'terraces' | 'parapet' | 'boxes' | 'glazing'>;
  climber?: Climber;
  roofParts?: { at: RoofPart['at']; style: Style }[];
}

/** Was andere Pakete über ein Haus wissen müssen, in Weltmetern. */
export interface Opening {
  kind: 'door' | 'garage' | 'terrace';
  x: number;
  z: number;
  nx: number;
  nz: number;
  width: number;
}

/** Ein Teil des Dachs, der anders gedeckt ist. color ist die Farbe im Luftbild. */
export interface RoofPart {
  /** [x, z], bei übereinander liegenden Flächen dazu die Höhe über dem Gelände */
  at: ([number, number] | [number, number, number])[];
  color: string;
  layer?: Style['roofLayer'];
}

/** Vorgaben von Hand oder aus Fotos, siehe data/houses.json. */
export interface Override {
  style?: Partial<Style>;
  /** Dachfarbe aus dem Luftbild, wo die Kachel eine falsche hat; anders als style.roof wird sie wie die der Kachel umgerechnet */
  roofColor?: string;
  /** Nutzungsschlüssel, wo der amtliche ein Wohnhaus als Nebengebäude führt */
  use?: string;
  /** Dachflächen mit eigener Deckung, je ein Punkt auf der Fläche */
  roofParts?: RoofPart[];
  /** Richtung zur Straße */
  front?: [number, number];
  /** Hausnummer aus data/house-numbers.json */
  number?: string;
  /** Dachflächen, die in den amtlichen Daten fehlen */
  roofs?: [number, number, number][][];
  /** Walmdach mit dieser Höhe statt eines falschen Flachdachs */
  hip?: number;
  /** Aus Luftbild und Fotos, siehe survey.ts */
  cuts?: Cut[];
  gables?: Gable[];
  dormers?: (Dormer | PitchedDormer)[];
  covers?: Cover[];
  terraces?: RoofTerrace[];
  parapet?: Parapet;
  boxes?: RoofBox[];
  glazing?: Glazing[];
  solar?: SolarField[];
  onRoof?: RoofItem[];
  /** Öffnungen, die feststehen. at ist ein Punkt nahe der Wand, y die Unterkante ab Erdgeschossboden. */
  openings?: { kind: ItemKind; at: [number, number]; y?: number; w: number; h: number; part?: string; closed?: number; curtain?: number }[];
  /** Punkte nahe der Wände, an denen nur diese Öffnungen stehen. */
  fixed?: [number, number][];
  /** Kein Erker, keine Balkonpfosten, kein Kamin vor der Wand: dort stehen schon Tonnen, Bänke oder Zäune */
  flat?: true;
}

/** Vorgaben je Haus zusammen mit den amtlichen Hausnummern. */
export function withNumbers(overrides: Record<string, Override>, numbers: Record<string, string>): Record<string, Override> {
  const all = { ...overrides };
  for (const [id, number] of Object.entries(numbers)) all[id] = { ...all[id], number };
  return all;
}

const CLEAR = 1.0;
/** So weit darf ein Tor unter den Hausfuß reichen; die Wand endet kurz darunter. */
const BELOW = 0.45;
const FREE_FOR_GATE = 2.5;
const RESIDENTIAL = new Set(['settler', 'seventies', 'nineties', 'twoStorey', 'villa']);

export function isResidential(style: Style): boolean {
  return RESIDENTIAL.has(style.type);
}

/** Ergänzt fehlende Flächen. */
export function repaired(building: Building, { roofs = [], cuts = [], gables = [], dormers = [], hip }: Override = {}): Building {
  let result = withoutFins(building);
  if (hip) result = addHip(result, hip);
  if (roofs.length > 0) result = { ...result, surfaces: [...result.surfaces, ...roofs.map((ring) => ({ t: 'roof' as const, ring }))] };
  for (const cut of cuts) result = cutBack(result, cut);
  for (const gable of gables) result = addGable(result, gable);
  for (const dormer of dormers) result = 'front' in dormer ? addPitchedDormer(result, dormer) : addDormer(result, dormer);
  return result;
}

/** Hebt alles, was über dem Boden liegt. */
function lifted(building: Building, by: number): Building {
  if (Math.abs(by) < 0.005) return building;
  const raise = (ring: [number, number, number][]) => ring.map(([x, y, z]): [number, number, number] => [x, y > building.baseY + 0.5 ? y + by : y, z]);
  return {
    ...building,
    eaveY: building.eaveY + by,
    ridgeY: building.ridgeY + by,
    surfaces: building.surfaces.map((s) => ({ ...s, ring: raise(s.ring), ...(s.holes && { holes: s.holes.map(raise) }) })),
  };
}

function jointsOf({ id, footprint }: Building, near: readonly Building[]): [number, number][] {
  return footprint.filter(([x, z]) => near.some((b) => b.id !== id && b.kind !== 'structure' && b.footprint.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < 0.4)));
}

/** Was Häuser unter einem gemeinsamen Dach teilen */
function sharedRoof({ building }: NonNullable<Site['twin']>, near: Site['near']): Partial<Style> {
  const { roof, roofLayer, eave, verge, soffit, wood, gutter, snowGuard } = { ...styleOf(building, randomOf(building.id)), ...edgingOf(building, near) };
  return { roof, roofLayer, eave, verge, soffit, wood, gutter, snowGuard, snowLog: false };
}

/** Erker und Quergiebel tragen Putz und Dach ihres Hauses, ein Balkonturm sein Geländer. */
function planAttached(raw: Building, site: Site, attached: Attached): Plan {
  const { host, out, bay } = attached;
  const typical = styleOf(host, randomOf(host.id));
  const facade: Style = { ...typical, ...facadeOf(host, site.near, typical), ...edgingOf(host, site.near) };
  // Über dem Erdgeschoss gilt die obere Wandfläche des Hauses.
  const style: Style = { ...facade, ...(facade.upper?.from === 'storey' && bay && bay.bottom > host.baseY + facade.baseHeight + facade.storeyHeight - 0.5 && { wall: facade.upper.color, wallLayer: facade.upper.layer }), upper: null, baseHeight: 0, eave: 0.3, verge: 0.2, snowGuard: false };
  const building = bay?.building ?? raw;
  const walls = bay ? wallsOf(building) : [];
  const plan: Plan = { building, style, walls, base: raw.baseY, floor: bay?.bottom ?? raw.baseY, attached, items: [], balconies: [], extras: noExtras(), joints: [], survey: {} };
  if (!bay) return plan;
  const random = randomOf(raw.id);
  const context: Context = { plan, site, random, facing: [], room: [], fixed: new Set() };
  walls.forEach((wall, i) => {
    if (wall.n[0] * out[0] + wall.n[1] * out[1] < 0.9 || wall.length < 1.2) return;
    const w = Math.min(wall.length - 0.7, 1.6);
    const y = bay.bottom + 1.05;
    const h = Math.min(1.25, Math.min(topAt(wall, wall.length / 2 - w / 2), topAt(wall, wall.length / 2 + w / 2)) - y - 0.3);
    if (h > 0.6) put(context, { kind: 'window', wall: i, u: wall.length / 2, y, w, h, part: windowPart(style, w) }, { side: 0.1, above: 0.1 });
  });
  return plan;
}

export function planHouse(given: Building, site: Site, override: Override = {}): Plan {
  const raw = { ...given, roofColor: override.roofColor ?? given.roofColor, use: override.use ?? given.use };
  const attached = attachedOf(raw, site.near, (host) => isResidential(styleOf(host, randomOf(host.id))));
  if (attached) return planAttached(raw, site, attached);
  const building = site.twin ? lifted(raw, site.twin.lift) : raw;
  const random = randomOf(building.id);
  const typical = styleOf(raw, random);
  // Von Hand beschriebene Häuser bleiben, wie sie sind.
  const facade = override.style ? {} : facadeOf(raw, site.near, typical);
  const style: Style = { ...typical, ...facade, ...(override.style ? {} : fittingsOf(raw, site.near, { ...typical, ...facade })), ...(site.twin && sharedRoof({ ...site.twin, building: { ...site.twin.building, roofColor: override.roofColor ?? site.twin.building.roofColor } }, site.near)), ...override.style };
  const walls = wallsOf(building);
  const base = building.baseY;
  const clad = (override.dormers ?? []).flatMap((d) => ('front' in d && d.color ? [{ at: dormerRoofs(building, d), color: d.color, layer: d.layer }] : []));
  const parts = [...clad, ...(override.roofParts ?? [])];
  const plan: Plan = { building, style, walls, base, floor: base + style.baseHeight, number: override.number, items: [], balconies: [], extras: noExtras(), joints: site.twin ? jointsOf(building, site.near) : [], survey: { covers: override.covers, solar: override.solar, onRoof: override.onRoof, terraces: override.terraces, parapet: override.parapet, boxes: override.boxes, glazing: override.glazing }, roofParts: parts.map(({ at, color, layer = style.roofLayer }) => ({ at, style: { ...style, roof: layer === 'trapezoid' ? sheetColor(color) : roofColor(color, 0.5), roofLayer: layer } })) };
  if (style.type === 'carport') return plan;
  const facing = walls.map((w) => w.n[0] * site.front[0] + w.n[1] * site.front[1]);
  const room = walls.map((w, i) => (walls[i]!.grounded ? site.free(...pointOf(w, w.length / 2), w.n) : 12));
  const context: Context = { plan, site, random, facing, room, fixed: new Set() };
  for (const { kind, at, y = 0.92, w, h, part, ...rest } of override.openings ?? []) {
    const spot = nearest(walls, at);
    if (!spot) continue;
    const bottom = (kind === 'garage' || kind === 'gate' ? base + 0.04 : plan.floor) + (kind === 'window' ? y : kind === 'terrace' || kind === 'door' ? (y === 0.92 ? 0 : y) : 0);
    put(context, { kind, wall: spot.wall, u: spot.u, y: bottom, w, h, part: part ?? (kind === 'door' ? style.door : kind === 'garage' || kind === 'gate' ? style.gatePart : windowPart(style, w)), ...rest }, { side: 0.05, above: 0.05 });
  }
  for (const at of override.fixed ?? []) {
    const spot = nearest(walls, at);
    if (spot) context.fixed.add(spot.wall);
  }
  // Beschriebene Fassaden bleiben, wie sie sind.
  const free = !override.style && !override.openings;
  if (isResidential(style)) residential(context, free, free && !override.flat);
  else if (style.type === 'garageGable' || style.type === 'garageFlat') garage(context);
  else if (style.type === 'shed') shed(context);
  else farm(context);
  for (const item of plan.items) if (item.kind === 'garage' || item.kind === 'gate') toGround(plan, item);
  const climbs = override.style || site.twin ? null : climbsAt(raw);
  if (climbs) plan.climber = climberOf(plan, room, climbs);
  return plan;
}

/** Tore stehen auf der Einfahrt, auch wenn der Hausfuß am Hang höher liegt. */
function toGround({ building, walls, base }: Plan, item: Item): void {
  const wall = walls[item.wall]!;
  const [x, z] = pointOf(wall, item.u);
  const before = (building.ground ?? []).filter(([gx, , gz]) => Math.hypot(gx - x, gz - z) < item.w / 2 + 1 && (gx - x) * wall.n[0] + (gz - z) * wall.n[1] > 0.3);
  if (item.y > base + 0.3 || before.length === 0) return;
  const drop = Math.min(item.y - before.reduce((sum, [, y]) => sum + y / before.length, 0) - 0.03, BELOW);
  if (drop < 0.03) return;
  item.y -= drop;
  item.h += drop;
}

export function openingsOf(plan: Plan): Opening[] {
  return plan.items.flatMap((item) => {
    const upstairs = item.y > plan.floor + 0.3;
    if (upstairs || item.kind === 'window' || item.kind === 'cellar') return [];
    const wall = plan.walls[item.wall]!;
    const [x, z] = pointOf(wall, item.u);
    const round = (v: number, k: number) => Math.round(v * k) / k;
    return [
      {
        kind: item.kind === 'gate' ? ('garage' as const) : item.kind,
        x: round(x, 100),
        z: round(z, 100),
        nx: round(wall.n[0], 1000),
        nz: round(wall.n[1], 1000),
        width: round(item.w, 100),
      },
    ];
  });
}

export interface Context {
  plan: Plan;
  site: Site;
  random: () => number;
  facing: number[];
  room: number[];
  /** Wände, an denen die Regeln nichts mehr setzen */
  fixed: Set<number>;
}

function nearest(walls: readonly Wall[], [x, z]: [number, number]): { wall: number; u: number } | null {
  let found: { wall: number; u: number } | null = null;
  let best = 2.5;
  walls.forEach((wall, i) => {
    const [, ax, az] = wall.chain[0]!;
    const u = Math.min(Math.max((x - ax) * wall.r[0] + (z - az) * wall.r[1], 0), wall.length);
    const [px, pz] = pointOf(wall, u);
    const d = Math.hypot(px - x, pz - z);
    // Wände auf dem Dach, etwa an einer Gaube, nur wenn der Punkt auf ihnen liegt
    if (d < best && (wall.grounded || d < 0.25)) {
      best = d;
      found = { wall: i, u };
    }
  });
  return found;
}

export function pointOf(wall: Wall, u: number): [number, number] {
  const [x, , z] = onWall(wall, u, 0);
  return [x, z];
}

function best(count: number, score: (i: number) => number): number {
  let index = -1;
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < count; i++) {
    const s = score(i);
    if (s > max) {
      max = s;
      index = i;
    }
  }
  return max === Number.NEGATIVE_INFINITY ? -1 : index;
}

/** Trägt eine Öffnung ein, wenn sie in die Wand passt, frei liegt und keine andere berührt. */
export function put(
  { plan, site, random, fixed }: Context,
  item: Omit<Item, 'closed' | 'blinds' | 'seed' | 'curtain'> & Partial<Item>,
  { side = 0.2, above = 0.2, gap = 0.18 }: { side?: number; above?: number; gap?: number } = {},
): Item | null {
  const wall = plan.walls[item.wall]!;
  if (fixed.has(item.wall)) return null;
  const hole = holeOf(item);
  if (!fits(wall, hole, side, above)) return null;
  const clash = plan.items.some((other) => {
    if (other.wall !== item.wall) return false;
    const o = holeOf(other);
    return hole.u0 < o.u1 + gap && hole.u1 > o.u0 - gap && hole.y0 < o.y1 + 0.12 && hole.y1 > o.y0 - 0.12;
  });
  if (clash) return null;
  for (const u of [hole.u0, item.u, hole.u1]) if (site.free(...pointOf(wall, u), wall.n, wall.grounded ? undefined : item.y, item.kind === 'window' ? hole.y1 + 0.1 : undefined) < CLEAR) return null;
  const placed: Item = { closed: 0, blinds: false, seed: random(), curtain: 0, ...item };
  plan.items.push(placed);
  return placed;
}

export function holeOf({ u, y, w, h }: Pick<Item, 'u' | 'y' | 'w' | 'h'>): Hole {
  return { u0: u - w / 2, u1: u + w / 2, y0: y, y1: y + h };
}

export function windowPart(style: Style, w: number): string {
  if (style.panes === 'cross' && w > 0.9) return 'windowCross';
  if (style.panes === 'transom' && w > 0.85) return 'windowTransom';
  if (style.panes === 'fixed' && w > 1.45) return 'windowFixed';
  if (style.bars) return w > 0.95 ? 'windowBars2' : 'windowBars1';
  return w > 1.12 ? 'window2' : 'window1';
}

function residential(context: Context, free: boolean, proud: boolean): void {
  const { plan, random, facing, room } = context;
  const { style, walls, floor, items } = plan;
  const settler = style.type === 'settler';
  const villa = style.type === 'villa';

  // Haustür: zur Straße oder an der Seite, wo Platz ist.
  const doorWall = best(walls.length, (i) => {
    const w = walls[i]!;
    if (!w.grounded || w.length < 1.9 || room[i]! < 1.4) return Number.NEGATIVE_INFINITY;
    return facing[i]! * 0.8 + random() * 0.6 + Math.min(w.length, 8) * 0.1;
  });
  if (doorWall >= 0 && !items.some((i) => i.kind === 'door')) {
    const w = walls[doorWall]!;
    const spots = [0.5, 0.36, 0.64, 0.28, 0.72, 0.2, 0.8];
    const first = Math.floor(random() * 3);
    for (const t of [spots[first]!, ...spots]) {
      const door = put(context, { kind: 'door', wall: doorWall, u: w.length * t, y: floor, w: 1.05, h: 2.1, part: style.door });
      if (door) {
        // Schmales Fenster neben der Tür
        const side = random() < 0.5 ? 1 : -1;
        if (random() < 0.45) put(context, { kind: 'window', wall: doorWall, u: door.u + side * 1.05, y: floor + 1.35, w: 0.55, h: 0.75, part: 'window1', curtain: 2 });
        break;
      }
    }
  }

  // Terrassentür zur Gartenseite
  const garden = best(walls.length, (i) => {
    const w = walls[i]!;
    if (!w.grounded || w.length < 3.2 || room[i]! < 3 || i === doorWall) return Number.NEGATIVE_INFINITY;
    return -facing[i]! + Math.min(w.length, 10) * 0.05 + random() * 0.4;
  });
  if (garden >= 0 && !items.some((i) => i.kind === 'terrace')) {
    const w = walls[garden]!;
    const wide = villa ? 2.6 : settler ? 1.3 : 1.9;
    for (const t of [0.3, 0.7, 0.5]) {
      if (put(context, { kind: 'terrace', wall: garden, u: w.length * t, y: floor, w: wide, h: 2.2, part: 'window2', curtain: 1 + Math.floor(random() * 2) })) break;
    }
  }

  if (free) composeFirst(context, proud);

  // Balkon im Obergeschoss, bevorzugt an einem Giebel nach Süden
  if (style.balcony) {
    const y = floor + style.storeyHeight;
    const wall = best(walls.length, (i) => {
      const w = walls[i]!;
      if (!w.grounded || w.length < 4.5 || room[i]! < 3 || topAt(w, w.length / 2) < y + 2.35) return Number.NEGATIVE_INFINITY;
      if (!free) return -facing[i]! * 0.6 + random();
      const gable = w.top - topAt(w, 0.05) > 1.2;
      return w.n[1] * 0.5 - w.n[0] * 0.15 + (gable ? 0.55 : 0) + random() * 0.8;
    });
    if (wall >= 0) {
      const w = walls[wall]!;
      const own = randomOf(`${plan.building.id}/balkon`);
      // Über die ganze Hausbreite, wie an vielen Giebeln, oder nur vor einem Zimmer
      const full = free && own() < (style.type === 'villa' ? 0.3 : 0.5);
      const width = full ? Math.min(w.length * 0.94, 11) : Math.min(w.length * 0.62, 3 + random() * 2.2);
      const reach = Math.min(width, 5.2);
      const door = put(context, { kind: 'terrace', wall, u: w.length / 2 - reach * 0.18, y: y + 0.05, w: 1.0, h: 2.05, part: 'window1', curtain: 1 });
      if (door) {
        put(context, { kind: 'window', wall, u: w.length / 2 + reach * 0.24, y: y + 0.9, w: 1.05, h: 1.2, part: windowPart(style, 1.05), curtain: 2 });
        const depth = free ? 1.15 + own() * 0.35 : 1.25;
        const blocked = items.some((o) => o.wall === wall && (o.kind === 'door' || o.kind === 'garage' || o.kind === 'gate' || o.part === 'oriel'));
        plan.balconies.push({ wall, u: w.length / 2, y, w: width, depth, posts: proud && !blocked && own() < (full ? 0.55 : 0.2) });
      }
    }
  }

  const height = settler ? 1.15 : villa ? 1.35 : 1.25;
  walls.forEach((wall, i) => {
    if (wall.length < 1.25) return;
    const peak = argTop(wall);
    const gable = wall.top - Math.max(topAt(wall, 0.02), topAt(wall, wall.length - 0.02)) > 1.2;
    const n = wall.length < 2 ? (random() < 0.4 ? 1 : 0) : Math.max(1, Math.floor((wall.length - 0.4) / style.spacing));
    const shift = gable ? 0 : (random() - 0.5) * 0.5;
    const small = Math.floor(random() * n * 1.6);
    const third = random();
    const space = wall.length / n;
    // Gleitet ein Fenster aus der Reihe, dann in allen Geschossen gleich.
    const off = (a: number) =>
      gable || n < 2 ? 0 : style.rhythm === 'pairs' ? (a % 2 ? -1 : a === n - 1 ? 0 : 1) * space * 0.14 : style.rhythm === 'loose' ? Math.sin(a * 2.4 + n) * space * 0.12 : 0;
    for (let k = 0; k < 4; k++) {
      const sill = floor + k * style.storeyHeight + (villa && k === 0 ? 0.8 : 0.92);
      if (sill > wall.top) break;
      for (let a = 0; a < n; a++) {
        let w = gable ? Math.min(style.wide, 1.3) : a === small ? 0.72 : a % 3 === 2 && third < 0.5 ? 0.95 : style.wide;
        w = Math.min(w, wall.length - 0.7, wall.length / n - 0.4);
        if (w < 0.5) continue;
        const h = w < 0.8 ? height * 0.78 : height;
        const y = sill + (height - h);
        const centre = (wall.length * (a + 0.5)) / n + shift + off(a);
        for (const pull of k === 0 || !gable ? [1] : [1, 0.8, 0.62, 0.45]) {
          const item = put(context, {
            kind: 'window', wall: i, u: peak + (centre - peak) * pull, y, w: k > 0 && gable ? Math.min(w, 1.15) : w, h,
            part: windowPart(style, w), curtain: Math.floor(random() * 5),
          });
          if (!item) continue;
          const drawn = random();
          if (style.shutter === 'box' || style.shutter === 'flush') item.closed = drawn < 0.1 ? 1 : drawn < 0.3 ? 0.18 + random() * 0.4 : drawn < 0.45 ? 0.08 : 0;
          item.blinds =
            (style.shutter === 'blind' || style.shutter === 'boards' || style.shutter === 'panel') &&
            w > 0.7 &&
            fits(wall, { u0: item.u - w, u1: item.u + w, y0: y, y1: y + h }, 0.05, 0.05);
          break;
        }
      }
    }
    // Kleines Dachbodenfenster im Giebel
    if (gable) {
      const y = wall.top - 1.75;
      if (y > floor + 2.5) put(context, { kind: 'window', wall: i, u: peak, y, w: 0.5, h: 0.65, part: 'window1', curtain: 0 }, { side: 0.12, above: 0.2 });
    }
    // Kellerfenster
    if (wall.grounded && style.baseHeight > 0.62) {
      for (let a = 0; a < n; a++) {
        put(context, { kind: 'cellar', wall: i, u: (wall.length * (a + 0.5)) / n, y: plan.base + 0.16, w: 0.8, h: Math.min(style.baseHeight - 0.26, 0.45), part: 'cellarGrille' });
      }
    }
  });
  // Läden dürfen kein Nachbarfenster verdecken.
  for (const item of items) {
    if (!item.blinds) continue;
    item.blinds = !items.some((o) => o !== item && o.wall === item.wall && Math.abs(o.u - item.u) < item.w + o.w / 2 + (o.blinds ? o.w / 2 : 0) + 0.06 && Math.abs(o.y - item.y) < 1.5);
  }
  if (free) composeLast(context, proud);
}

function argTop(wall: Wall): number {
  let [u, y] = [wall.length / 2, topAt(wall, wall.length / 2)];
  for (const polygon of wall.polygons) for (const [pu, py] of polygon) if (py > y + 0.05) [u, y] = [pu, py];
  return u;
}

/** Wand für das Tor: zur Zufahrt, mit Platz davor. */
function gateWall({ plan: { walls }, facing, room }: Context, width: number): number {
  return best(walls.length, (i) => {
    const w = walls[i]!;
    if (!w.grounded || w.length < width + 0.5 || room[i]! < FREE_FOR_GATE) return Number.NEGATIVE_INFINITY;
    const gable = w.top - topAt(w, 0.05) > 0.6;
    return facing[i]! + (gable ? 0.25 : 0) + Math.min(room[i]!, 8) * 0.03;
  });
}

/** Fertiggaragen öffnen sich an der schmalen Seite mit dem meisten Platz, in einer Reihe alle gleich. */
function narrowSide({ plan: { walls }, facing, room }: Context): number {
  return best(walls.length, (i) => (walls[i]!.length > 3.4 || walls[i]!.length < 2.6 || room[i]! < FREE_FOR_GATE ? Number.NEGATIVE_INFINITY : Math.min(room[i]!, 6) + facing[i]!));
}

function garage(context: Context): void {
  const { plan, random, facing, room } = context;
  const { style, walls, base } = plan;
  const given = plan.items.find((i) => i.kind === 'garage');
  const prefab = isPrefabGarage(plan.building);
  const wall = given?.wall ?? (prefab ? narrowSide(context) : gateWall(context, 2.3));
  if (wall >= 0 && !given) {
    const w = walls[wall]!;
    const height = Math.min(2.15, Math.min(topAt(w, 0.3), topAt(w, w.length - 0.3)) - base - 0.3);
    if (height > 1.7) {
      const double = style.gatePart === 'gateSectional' && w.length > 5.4 && random() < 0.6;
      const n = double ? 1 : Math.max(1, Math.floor((w.length - 0.2) / 3));
      const width = double ? Math.min(w.length - 0.9, 5) : Math.min(w.length / n - 0.45, 2.75);
      for (let a = 0; a < n; a++) put(context, { kind: 'garage', wall, u: (w.length * (a + 0.5)) / n, y: base + 0.04, w: width, h: height, part: style.gatePart }, { side: 0.12, above: 0.12 });
    }
  }
  if (prefab && plan.items.some((i) => i.kind === 'garage')) return;
  sideDoor(context, wall);
  walls.forEach((w, i) => {
    if (i === wall || !w.grounded || w.length < 3 || room[i]! < 1.5 || random() > 0.4 || facing[i]! < -0.99) return;
    put(context, { kind: 'window', wall: i, u: w.length * (0.4 + random() * 0.3), y: base + 1.35, w: 0.9, h: 0.6, part: 'window1', curtain: 0 });
  });
}

function sideDoor(context: Context, except: number): void {
  const { plan: { style, walls, base }, random, room, facing } = context;
  const wall = best(walls.length, (i) => {
    const w = walls[i]!;
    if (i === except || !w.grounded || w.length < 1.6 || room[i]! < 1.2) return Number.NEGATIVE_INFINITY;
    return facing[i]! * 0.4 + random();
  });
  if (wall < 0) return;
  const w = walls[wall]!;
  put(context, { kind: 'door', wall, u: w.length * (random() < 0.5 ? 0.25 : 0.75), y: base + 0.06, w: 0.95, h: 2.0, part: style.door }, { side: 0.12, above: 0.08 });
}

function shed(context: Context): void {
  const { plan: { walls, base }, random } = context;
  sideDoor(context, -1);
  walls.forEach((w, i) => {
    if (!w.grounded || w.length < 1.6 || random() > 0.5) return;
    put(context, { kind: 'window', wall: i, u: w.length * (0.35 + random() * 0.3), y: base + 1.1, w: 0.75, h: 0.7, part: random() < 0.5 ? 'windowBars1' : 'window1', curtain: 1 + Math.floor(random() * 3) });
  });
}

function isMasonry(style: Style): boolean {
  return style.wallLayer.startsWith('render');
}

function farm(context: Context): void {
  const { plan, random } = context;
  const { style, walls, base } = plan;
  const hall = style.type === 'hall';
  const wall = gateWall(context, 3);
  if (wall >= 0) {
    const w = walls[wall]!;
    const n = hall ? Math.max(1, Math.min(4, Math.floor(w.length / 7))) : w.length > 16 ? 2 : 1;
    for (let a = 0; a < n; a++) {
      const u = (w.length * (a + 0.5)) / n;
      const height = Math.min(hall ? 4 : 3.3, topAt(w, u) - base - 0.5);
      const width = Math.min(hall ? 3.9 : 3.2, w.length / n - 1);
      if (height > 2) put(context, { kind: 'gate', wall, u, y: base + 0.05, w: width, h: height, part: style.gatePart }, { side: 0.25, above: 0.25 });
    }
  }
  sideDoor(context, areaOf(plan.building) > 120 ? -1 : wall);
  // Stallfenster: breite Reihe, hohe Sprossenfenster oder nur kleine Luken; ein Gebäude hat überall dieselben.
  const stall = !isMasonry(style) || style.rhythm === 'loose' ? { w: 1, h: 0.75, y: 1.35, part: 'windowBars2', spacing: 3.4 }
    : style.rhythm === 'pairs' ? { w: 1.25, h: 0.85, y: 1.3, part: 'windowBars2', spacing: 2.9 }
      : { w: 0.95, h: 1.15, y: 1.05, part: 'windowBars1', spacing: 3 };
  walls.forEach((w, i) => {
    if (w.length < 3.5) return;
    const spacing = hall ? 5 : stall.spacing;
    const n = Math.floor(w.length / spacing);
    const keep = random();
    for (let a = 0; a < n; a++) {
      if (keep > 0.75 && a % 2) continue;
      if (hall && style.rhythm === 'pairs') {
        // Lichtband weit oben, wo die Halle hoch genug ist
        const top = Math.min(topAt(w, 0.3), topAt(w, w.length - 0.3)) - base;
        const y = base + Math.max(2.1, top * 0.78 - 1.5);
        put(context, { kind: 'window', wall: i, u: (w.length * (a + 0.5)) / n, y, w: Math.min(w.length / n - 0.5, 4.2), h: 1.1, part: 'window2', curtain: 0 });
      } else if (hall) put(context, { kind: 'window', wall: i, u: (w.length * (a + 0.5)) / n, y: base + 2.1, w: 1.8, h: 0.9, part: 'window2', curtain: 0 });
      else {
        const u = (w.length * (a + 0.5)) / n;
        put(context, { kind: 'window', wall: i, u, y: base + stall.y, w: stall.w, h: stall.h, part: stall.part, curtain: 0 });
        // Lüftung des Heubodens über jedem zweiten Fenster, wo unter der Traufe Platz ist
        if (a % 2 === 0 && isMasonry(style) && topAt(w, u) - base > 3.9) put(context, { kind: 'window', wall: i, u, y: base + 2.85, w: 0.6, h: 0.45, part: 'window1', curtain: 0 }, { side: 0.2, above: 0.35 });
      }
    }
    // Ladeluke im Giebel der Scheune
    if (!hall && w.top - topAt(w, 0.05) > 2) put(context, { kind: 'door', wall: i, u: argTop(w), y: w.top - 3, w: 1, h: 1.45, part: 'doorBoards' }, { side: 0.3, above: 0.3 });
  });
}
