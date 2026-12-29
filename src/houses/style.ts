import type { Building } from '../world/schema.ts';
import { areaOf, randomOf, shellOf } from './context.ts';
import { KIND, rgb, surface, type LayerName, type Surface } from './layers.ts';

/** Haustypen aus docs/stil/stil.md */
export type HouseType =
  | 'settler' | 'seventies' | 'nineties' | 'twoStorey' | 'villa'
  | 'garageGable' | 'garageFlat' | 'carport' | 'barn' | 'hall' | 'shed';

export type DoorPart = 'doorModern' | 'doorPanel' | 'doorWood' | 'doorGlass' | 'doorSlit' | 'doorRibs' | 'doorCottage' | 'doorSteel' | 'doorBoards';
export type Shutter = 'box' | 'flush' | 'blind' | 'boards' | 'panel' | 'none';
export type CanopyPart = 'canopyGlass' | 'canopySlab' | 'canopyWood' | 'canopyArch' | 'canopyGable';
/** Geländer: Bretter, geschnitzte Bretter, Querbretter, Stäbe, Glas, gemauert */
export type Rail = 'boards' | 'carved' | 'slats' | 'bars' | 'glass' | 'solid';
/** Teilung der Fenster: glatt, Sprossen, Oberlicht, festes Feld neben einem Flügel */
export type Panes = 'plain' | 'bars' | 'cross' | 'transom' | 'fixed';

/** Alles, was ein Haus von seinem Nachbarn unterscheidet. Von Hand überschreibbar. */
export interface Style {
  type: HouseType;
  wall: string;
  wallLayer: LayerName;
  /** zweite Oberfläche über dieser Höhe ab Erdgeschossboden, sonst null */
  upper: { layer: LayerName; color: string; from: 'storey' | 'gable' | 'middle' | 'fascia' } | null;
  base: string;
  /** Oberfläche des Sockels, sonst Putz */
  baseLayer: LayerName | null;
  /** Sockelhöhe über Gelände */
  baseHeight: number;
  frame: string;
  accent: string;
  door: DoorPart;
  doorColor: string;
  roof: string;
  roofLayer: LayerName;
  wood: string;
  /** Untersicht des Dachüberstands */
  soffit: string;
  gutter: string;
  gate: string;
  gatePart: 'gateSectional' | 'gateCassette' | 'gateTilt' | 'gateSwing' | 'gateBarn' | 'gateSliding' | 'gateRoller';
  shutter: Shutter;
  shutterColor: string;
  bars: boolean;
  /** Teilung der Fenster; ohne Angabe entscheidet bars */
  panes: Panes | null;
  /** Farbe der Blüten in Blumenkästen, null ohne */
  flowers: string | null;
  awning: string | null;
  /** Rundholz statt Gitter als Schneefang */
  snowLog: boolean;
  antenna: boolean;
  /** Laufrost unter dem Kamin */
  roofStep: boolean;
  /** Rahmen der Solarmodule, schwarz oder Aluminium */
  moduleFrame: string;
  /** helle Umrandung der Fenster */
  surround: boolean;
  surroundColor: string;
  /** Farbe der Eckstreifen und des Bands zwischen den Geschossen, null ohne */
  corners: string | null;
  belt: string | null;
  /** Verteilung der Fenster: gleichmäßig, paarweise, ungleich */
  rhythm: 'even' | 'pairs' | 'loose';
  eave: number;
  verge: number;
  canopy: CanopyPart | null;
  balcony: Rail | null;
  chimney: 'brick' | 'clad' | 'render';
  /** Aufsatz des ersten Schornsteins; ohne Angabe nach der Verkleidung */
  chimneyTop: 'chimneyHood' | 'chimneyCap' | 'chimneyPots' | 'chimneyCowl' | null;
  snowGuard: boolean;
  spacing: number;
  wide: number;
  storeyHeight: number;
  skylights: number;
  dish: boolean;
  /** Jeder Ziegel als eigener Körper, nur für Häuser, an denen die Katze lange ist */
  realTiles: boolean;
  /** Alterung am eigenen Modell, 1 ist üblich */
  wear?: number;
}

export function typeOf(b: Building): HouseType {
  const area = areaOf(b);
  const eave = b.eaveY - b.baseY;
  if (b.kind === 'structure') return 'carport';
  if (b.use === '31001_2463') return b.roof === 'gable' || b.roof === 'hip' || b.roof === 'other' ? 'garageGable' : 'garageFlat';
  if (b.use === '31001_2000' || b.use === '31001_2523' || b.use.startsWith('5')) {
    const pitched = b.roof === 'gable' || b.roof === 'hip' || b.roof === 'other';
    if (isPrefabGarage(b)) return 'garageFlat';
    if (area < 24) return 'shed';
    if (area >= 250) return pitched && isRed(b.roofColor) && b.ridgeY - b.eaveY > 3 ? 'barn' : 'hall';
    if (area >= 70) return pitched ? 'barn' : 'hall';
    return pitched ? 'garageGable' : 'garageFlat';
  }
  if (b.roof === 'hip' || (b.roof === 'flat' && eave > 4.5)) return 'villa';
  const pitch = roofPitch(b);
  if (eave > 5) return 'twoStorey';
  if (eave < 3.8 && pitch > 43) return 'settler';
  return isRed(b.roofColor) ? 'nineties' : 'seventies';
}

/** Fertiggaragen sind rund 3 x 6 m groß und flach gedeckt; Gartenhäuser haben andere Maße. */
export function isPrefabGarage({ roof, footprint }: Building): boolean {
  if (roof !== 'flat' || footprint.length !== 4) return false;
  const sides = footprint.map(([x, z], i) => Math.hypot(footprint[(i + 1) % 4]![0] - x, footprint[(i + 1) % 4]![1] - z)).toSorted((a, b) => a - b);
  return sides[0]! >= 2.6 && sides[1]! <= 3.4 && sides[2]! >= 5 && sides[3]! <= 6.8;
}

function roofPitch(b: Building): number {
  let best = 0;
  let pitch = 0;
  for (const { ring } of shellOf(b).roofs) {
    const [a, c, d] = [ring[0]!, ring[1]!, ring.at(-1)!];
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const l = Math.hypot(...n);
    if (l > best) {
      best = l;
      pitch = (Math.acos(Math.min(Math.abs(n[1]) / l, 1)) * 180) / Math.PI;
    }
  }
  return pitch;
}

function channels(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function isRed(hex: string | null): boolean {
  if (!hex) return false;
  const [r, g, b] = channels(hex);
  return r - b > 38 && r > g * 1.12;
}

/** Helligkeit im Luftbild und passender Grauwert im Spiel: Dunst und Sonne hellen das Luftbild auf. */
const GREYS = [[70, 54], [105, 66], [130, 90], [155, 114], [185, 146], [225, 196]] as const;
/** So warm erscheint ein graues Dach im Sonnenlicht des Luftbilds; ab BROWN sind es braune, ab RED rote Ziegel. */
const NEUTRAL = 0.1;
const BROWN = 0.25;
const RED = 0.46;

type Rgb = [number, number, number];
const blend = (a: Rgb, b: Rgb, t: number): Rgb => a.map((c, i) => c + (b[i]! - c) * Math.min(Math.max(t, 0), 1)) as Rgb;

/** Helligkeit im Spiel zu einer Helligkeit im Luftbild */
function greyOf(light: number): number {
  const at = Math.max(GREYS.findIndex(([seen]) => light < seen), 1);
  const [low, high] = light >= GREYS.at(-1)![0] ? GREYS.slice(-2) as unknown as [typeof GREYS[0], typeof GREYS[1]] : [GREYS[at - 1]!, GREYS[at]!];
  return low[1] + (high[1] - low[1]) * Math.min(Math.max((light - low[0]) / (high[0] - low[0]), 0), 1);
}

/** Dachfarbe aus dem Luftbild, von Dunst und Sonne befreit und zum üblichen Ziegelton gezogen. tiles: Das Dach kann Ziegel tragen. */
export function roofColor(hex: string | null, tone: number, tiles = true): string {
  if (!hex) return tiles ? '#5d4a40' : '#55575a';
  const [r, g, b] = channels(hex);
  const warm = (r - b) / Math.max(r, 1);
  const light = (r + g + b) / 3;
  const grey = greyOf(light);
  // Graue Dachsteine verwittern ins Beige, Blech und Schiefer stehen ins Blaue.
  const neutral = tiles ? NEUTRAL : 0.02;
  const t = Math.min(Math.max((warm - neutral) / (BROWN - neutral), -1), 1);
  const plain: Rgb = t > 0 ? [grey * (1 + t * 0.06), grey, grey * (1 - t * 0.1)] : [grey * (1 + t * 0.05), grey, grey * (1 - t * 0.04)];
  const sun = 0.68 + (light / 128) * 0.32;
  const brown: Rgb = [116 * sun, 80 * sun, 68 * sun];
  // Weinrote Ziegel: Grün und Blau liegen gleichauf, bei Ziegelrot fällt Blau weiter ab.
  const wine = Math.min(Math.max((b / Math.max(g, 1) - 0.89) / 0.04, 0), 1) * Math.min(Math.max(((r - g) / Math.max(r, 1) - 0.29) / 0.05, 0), 1);
  const red: Rgb = blend([152 * sun, 91 * sun, 69 * sun], [134 * sun, 66 * sun, 57 * sun], wine);
  const target = tiles ? blend(blend(plain, brown, (warm - BROWN + 0.02) / 0.04), red, (warm - BROWN - 0.03) / (RED - BROWN - 0.03)) : plain;
  const k = 0.8 + tone * 0.38;
  return `#${target.map((c) => Math.round(Math.min(Math.max(c * k, 0), 255)).toString(16).padStart(2, '0')).join('')}`;
}

/** Blech trägt im Unterschied zu Ziegeln jede Farbe: nur das Licht aus dem Luftbild nehmen. */
export function sheetColor(hex: string): string {
  return `#${channels(hex).map((c) => Math.round(c * 0.72).toString(16).padStart(2, '0')).join('')}`;
}

/** Farbe eines Blechdachs nach dem Luftbild: Rot wie bei Ziegeln, sonst der gesehene Ton in der Helligkeit der grauen Dächer. Weiß bleibt weiß, Blau bleibt blau. */
function metalColor(hex: string): string {
  const [r, g, b] = channels(hex);
  const light = (r + g + b) / 3;
  const k = greyOf(light) / Math.max(light, 1);
  // Grün sind Moos und Bäume, nicht das Blech.
  const plain: Rgb = [r * k, Math.min(g, Math.max(r, b)) * k, b * k];
  // Glattes Blech spiegelt den blauen Himmel: Orange stünde sonst ins Weinrote. Weinrotes bleibt, wie es ist.
  const orange = Math.min(Math.max((0.92 - b / Math.max(g, 1)) / 0.2, 0), 1);
  const red = channels(roofColor(hex, 0.5)).map((c, i) => c * (1 + [0.2, 0.12, -0.15][i]! * orange)) as Rgb;
  const share = (r - b) / Math.max(r, 1) > BROWN ? (r / Math.max(g, 1) - 1.15) / 0.2 : 0;
  return `#${blend(plain, red, share).map((c) => Math.round(Math.min(c, 255)).toString(16).padStart(2, '0')).join('')}`;
}

/** Deckung kleiner Nebengebäude nach dem Luftbild: rote Ziegel oder rotes Blech, helles Blech, sonst Dachpappe. */
function lightRoof(b: Building): Pick<Style, 'roof' | 'roofLayer'> {
  const felt = { roof: '#4b4d4c', roofLayer: 'felt' } as const;
  if (!b.roofColor) return felt;
  const [red, green, blue] = channels(b.roofColor);
  const light = (red + green + blue) / 3;
  // Blaugraues Blech; dunkler ist es meist nur Schatten.
  if (light > 85 && blue > red * 1.25 && blue >= green) return { roof: sheetColor(b.roofColor), roofLayer: 'trapezoid' };
  // Dunkles Grün ist der Baum darüber, sehr Dunkles sein Schatten.
  if (light < 62 || (light < 150 && green > red + 6 && green > blue + 6)) return felt;
  if ((red - blue) / red > 0.32 && red > green * 1.15) {
    if (b.roof === 'gable' || b.roof === 'hip') return { roof: roofColor(b.roofColor, 0.5), roofLayer: 'waveTile' };
    return { roof: metalColor(b.roofColor), roofLayer: 'trapezoid' };
  }
  return { roof: roofColor(b.roofColor, 0.5, false), roofLayer: light > 172 && b.roof !== 'flat' ? 'trapezoid' : 'felt' };
}

type Random = () => number;

/** Rote und helle Dächer wie bei Schuppen, graue als Dachpappe oder Blech. */
function carportRoof(b: Building, random: Random): Pick<Style, 'roof' | 'roofLayer'> {
  const roofLayer = random() < 0.5 ? 'felt' : 'trapezoid';
  const seen = lightRoof(b);
  return seen.roofLayer === 'felt' ? { roof: roofColor(b.roofColor, 0.5, false), roofLayer } : seen;
}

const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

const WHITE = ['#e9e5dc', '#ece9e2', '#e4e0d6', '#efece6'];
const CREAM = ['#e6dcc3', '#e2d5b8', '#e9dfc9', '#ddd0b3'];
const YELLOW = ['#e6d59d', '#e8cf8e', '#ead9ac', '#e2c98c'];
const EARTH = ['#d9b793', '#d6c1a4', '#cdb79b', '#dcb79c', '#c9c2b2'];
const COOL = ['#d3d5d2', '#c6cac9', '#d5dbd0', '#cfd8dc', '#c9d3bd'];
const ACCENT = ['#3f5a3c', '#2f4a35', '#5a3a26', '#6b4a30', '#7a2f28', '#36506a', '#4f6b52'];
const WOODS = ['#5f4a3a', '#6e5540', '#4f3e32', '#7d6449', '#453730'];

/** Unter 9 Grad halten Ziegel kein Wasser ab: solche Dächer sind aus Blech, ganz flache aus Bahnen. Hallen, Ställe und Schuppen tragen nach dem Luftbild bis 22 Grad Blech. Steile Teile von einem Drittel an behalten die Ziegel. */
const LOW = Math.PI / 20;
const LOW_HALL = (22.5 * Math.PI) / 180;
/** Ab 30 Grad sind auch große Ställe mit Ziegeln gedeckt. */
const PITCHED = Math.PI / 6;

function flatRoof(b: Building, hall: boolean): Partial<Style> {
  let [whole, steep, sloped, pitched] = [0, 0, 0, 0];
  const low = Math.cos(b.use === '31001_1000' || b.roof === 'hip' ? LOW : LOW_HALL);
  for (const { ring } of shellOf(b).roofs) {
    const n = [0, 0, 0] as [number, number, number];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      for (const k of [0, 1, 2] as const) n[k] += (p[(k + 1) % 3]! - q[(k + 1) % 3]!) * (p[(k + 2) % 3]! + q[(k + 2) % 3]!);
    });
    const area = Math.hypot(...n);
    const flat = Math.abs(n[1]) / (area || 1);
    whole += area;
    if (flat < Math.cos(PITCHED)) pitched += area;
    if (flat < low) steep += area;
    else if (flat < Math.cos(Math.PI / 180)) sloped += area;
  }
  if (whole > 0 && hall && pitched > whole / 2) return { roof: roofColor(b.roofColor, 0.5), roofLayer: 'waveTile' };
  if (whole === 0 || steep > whole / 3) return {};
  const metal = sloped > whole / 3;
  if (metal && b.roofColor) return { roof: metalColor(b.roofColor), roofLayer: 'trapezoid', snowGuard: false };
  const red = b.roofColor !== null && isRed(b.roofColor);
  return { roof: roofColor(b.roofColor, 0.5, red), roofLayer: metal ? 'trapezoid' : 'felt', snowGuard: false };
}

export function styleOf(b: Building, random: Random): Style {
  const style = typicalStyle(b, random);
  const tiled = style.roofLayer === 'pantile' || style.roofLayer === 'waveTile' || style.roofLayer === 'beaver';
  return b.kind !== 'structure' && (tiled || style.type === 'hall') ? { ...style, ...flatRoof(b, style.type === 'hall') } : style;
}

function typicalStyle(b: Building, random: Random): Style {
  const type = typeOf(b);
  const base: Style = {
    type,
    wall: pick(random, [...WHITE, ...CREAM]),
    wallLayer: 'renderCoarse',
    upper: null,
    base: pick(random, ['#9b978e', '#8d8a83', '#a39a8b', '#867f76']),
    baseLayer: null,
    baseHeight: 0.35,
    frame: '#e8e8e4',
    accent: pick(random, ACCENT),
    door: 'doorPanel',
    doorColor: '#e4e4e0',
    roof: roofColor(b.roofColor, random()),
    roofLayer: 'pantile',
    wood: pick(random, WOODS),
    soffit: '#6a5341',
    gutter: pick(random, ['#8f9496', '#8f9496', '#7d8385', '#6b5245']),
    gate: pick(random, ['#d9dad6', '#cfd1ce', '#8b8f91', '#6b4a35', '#dfe0dc']),
    gatePart: 'gateSectional',
    shutter: 'none',
    shutterColor: pick(random, ['#d8d8d2', '#c9c8c0', '#b9b2a4', '#e2e2de']),
    bars: false,
    panes: null,
    flowers: null,
    awning: null,
    snowLog: false,
    antenna: false,
    roofStep: false,
    moduleFrame: '#24262a',
    surround: false,
    surroundColor: '#f0eee8',
    corners: null,
    belt: null,
    rhythm: 'even',
    eave: 0.55,
    verge: 0.4,
    canopy: 'canopyGlass',
    balcony: null,
    chimney: 'brick',
    chimneyTop: null,
    snowGuard: random() < 0.6,
    spacing: 2.4 + random() * 0.75,
    wide: 1.35 + random() * 0.35,
    storeyHeight: 2.75,
    skylights: 0,
    dish: random() < 0.35,
    realTiles: false,
  };
  const r = random();
  switch (type) {
    case 'settler':
      return {
        ...base,
        wall: pick(random, [...CREAM, ...WHITE, ...EARTH]),
        wallLayer: r < 0.45 ? 'renderOld' : 'renderCoarse',
        frame: r < 0.6 ? '#dcd9d0' : '#e8e8e4',
        door: pick(random, ['doorWood', 'doorPanel', 'doorWood'] as const),
        doorColor: pick(random, WOODS),
        roofLayer: r < 0.4 ? 'beaver' : 'waveTile',
        shutter: pick(random, ['blind', 'blind', 'boards', 'none'] as const),
        bars: r < 0.6,
        eave: 0.35,
        verge: 0.18,
        canopy: pick(random, ['canopyWood', 'canopyGlass', null] as const),
        wide: 1.05 + random() * 0.15,
        storeyHeight: 2.6,
        skylights: random() < 0.4 ? 1 : 0,
        surround: random() < 0.25,
      };
    case 'seventies':
      return {
        ...base,
        wall: pick(random, [...WHITE, ...CREAM, ...EARTH.slice(0, 2)]),
        baseHeight: 0.45 + random() * 0.45,
        upper: random() < 0.3 ? { layer: 'boards', color: pick(random, WOODS), from: 'gable' } : null,
        frame: pick(random, ['#e6e4dd', '#5f4230', '#e8e8e4', '#6b4c36']),
        door: pick(random, ['doorWood', 'doorGlass', 'doorWood'] as const),
        doorColor: pick(random, [...WOODS, '#8c8f90']),
        shutter: pick(random, ['flush', 'flush', 'box'] as const),
        eave: 0.7,
        verge: 0.65,
        canopy: pick(random, ['canopySlab', 'canopyWood', 'canopyGlass'] as const),
        balcony: pick(random, ['boards', 'boards', 'bars', null] as const),
        wide: 1.6 + random() * 0.5,
        skylights: random() < 0.5 ? 1 : 0,
      };
    case 'nineties':
      return {
        ...base,
        wall: pick(random, [...YELLOW, ...CREAM, ...EARTH, ...WHITE]),
        wallLayer: random() < 0.5 ? 'renderFine' : 'renderCoarse',
        door: pick(random, ['doorPanel', 'doorPanel', 'doorModern', 'doorGlass'] as const),
        doorColor: pick(random, ['#e6e6e2', '#e6e6e2', '#6a4a33', '#4b5a4a']),
        soffit: pick(random, ['#8a6d50', '#7a5f47', '#e2ddd0']),
        wood: pick(random, ['#8a6d50', '#7a5f47', '#967556']),
        shutter: pick(random, ['flush', 'box', 'flush', 'blind'] as const),
        bars: random() < 0.25,
        surround: random() < 0.55,
        eave: 0.65,
        verge: 0.55,
        canopy: pick(random, ['canopyWood', 'canopyGlass', 'canopyWood'] as const),
        balcony: pick(random, ['boards', null, 'boards', 'bars'] as const),
        chimney: pick(random, ['clad', 'brick'] as const),
        skylights: random() < 0.6 ? 2 : 0,
      };
    case 'twoStorey':
      return {
        ...base,
        wall: pick(random, [...WHITE, ...YELLOW, ...EARTH, ...COOL]),
        baseHeight: 0.4 + random() * 0.6,
        door: pick(random, ['doorWood', 'doorGlass', 'doorPanel'] as const),
        doorColor: pick(random, [...WOODS, '#e4e4e0', '#8c8f90']),
        frame: pick(random, ['#e8e8e4', '#e8e8e4', '#62452f']),
        shutter: pick(random, ['flush', 'box', 'flush', 'none', 'blind'] as const),
        surround: random() < 0.4,
        eave: 0.7,
        verge: 0.6,
        canopy: pick(random, ['canopySlab', 'canopyGlass', 'canopyWood'] as const),
        balcony: pick(random, ['boards', 'bars', 'solid', null] as const),
        wide: 1.25 + random() * 0.35,
        skylights: random() < 0.3 ? 2 : 0,
      };
    case 'villa':
      return {
        ...base,
        wall: pick(random, ['#eeece7', '#eeece7', '#d9d7d0', '#c9c7c0', '#e9e4d8']),
        wallLayer: 'renderFine',
        base: pick(random, ['#6f7071', '#8a8a88', '#5a5c5e']),
        baseHeight: 0.18,
        frame: pick(random, ['#3b3f42', '#3b3f42', '#e8e8e4']),
        accent: '#3b3f42',
        door: 'doorModern',
        doorColor: pick(random, ['#3b3f42', '#3b3f42', '#7b2f2a', '#e4e4e0']),
        soffit: '#e6e4de',
        wood: '#e2e0da',
        gutter: '#8f9496',
        gate: '#5b5f62',
        shutter: 'flush',
        shutterColor: pick(random, ['#8f9294', '#c9cac8', '#5b5f62']),
        eave: 0.6,
        verge: 0.35,
        canopy: pick(random, ['canopySlab', 'canopyGlass'] as const),
        balcony: random() < 0.25 ? 'bars' : null,
        chimney: 'clad',
        wide: 1.5 + random() * 0.6,
        dish: random() < 0.15,
      };
    case 'garageGable':
      return {
        ...base,
        baseHeight: 0.22,
        upper: random() < 0.5 ? { layer: 'boards', color: base.wood, from: 'gable' } : null,
        soffit: base.wood,
        door: 'doorSteel',
        doorColor: '#9a9d9e',
        gatePart: random() < 0.6 ? 'gateSectional' : 'gateSwing',
        eave: 0.35,
        verge: 0.25,
        snowGuard: false,
      };
    case 'garageFlat':
      return {
        ...base,
        wall: pick(random, [...WHITE, '#b9b2a4', '#a8a194', ...CREAM]),
        baseHeight: 0.15,
        door: 'doorSteel',
        doorColor: '#8f9496',
        gatePart: random() < 0.65 ? 'gateSwing' : 'gateSectional',
        ...lightRoof(b),
        snowGuard: false,
      };
    case 'carport':
      return { ...base, ...carportRoof(b, random), soffit: '#8a6a48', wood: pick(random, ['#6b4a30', '#8a6a48', '#5a3d28', '#94846c']), eave: 0.05, verge: 0.05, snowGuard: false };
    case 'barn': {
      const masonry = random() < 0.62;
      return {
        ...base,
        wall: masonry ? pick(random, ['#d6cab2', '#cfc4b0', '#ddd6c6', '#c8b99d']) : '#6e6254',
        wallLayer: masonry ? 'renderOld' : 'boards',
        upper: masonry ? { layer: 'boards', color: pick(random, ['#5c4d3f', '#6e6254', '#4b3a2d', '#77695a']), from: random() < 0.6 ? 'middle' : 'gable' } : null,
        baseHeight: 0.4,
        frame: pick(randomOf(`${b.id}/rahmen`), ['#b9b2a4', '#6f5a47', '#dcd8cc', '#5d6b5c']),
        door: 'doorBoards',
        wood: '#5c4d3f',
        soffit: '#5a4a3c',
        roofLayer: random() < 0.35 ? 'beaver' : 'waveTile',
        gatePart: random() < 0.5 ? 'gateSliding' : 'gateBarn',
        eave: 0.45,
        verge: 0.25,
        snowGuard: false,
        // Gemauerte Ställe tragen oft helle Faschen um die Fenster, seltener auch Eckstreifen.
        surround: masonry && random() < 0.7,
        corners: masonry && random() < 0.35 ? '#ebe5d6' : null,
        surroundColor: '#ebe5d6',
        rhythm: pick(random, ['even', 'pairs', 'loose'] as const),
        doorColor: pick(randomOf(`${b.id}/tor`), ['#5c4a3a', '#7d6048', '#8a7b66', '#55624a']),
      };
    }
    case 'hall': {
      const sheet = random() < 0.72;
      // Farbiges Blech unter der Traufe, Kanten in derselben Farbe
      const trim = random() < 0.6 ? pick(random, ['#4a6178', '#5b6b5a', '#5a5f63', '#7a3f38', '#8b8f91']) : null;
      return {
        ...base,
        wall: pick(random, ['#c9cbc6', '#b4bcbd', '#d5d0c0', '#a9b3a6', '#bfc4c4']),
        wallLayer: sheet ? 'trapezoid' : 'renderCoarse',
        upper: trim ? { layer: 'trapezoid', color: trim, from: 'fascia' } : null,
        corners: sheet ? trim : null,
        rhythm: pick(random, ['even', 'pairs'] as const),
        baseHeight: 0.5,
        door: 'doorSteel',
        doorColor: '#7d8587',
        frame: '#c9cbc6',
        roofLayer: b.roof === 'flat' ? 'felt' : 'trapezoid',
        gutter: '#8f9496',
        gate: pick(random, ['#8f9799', '#a9adad', '#5f7285', '#6f7f70']),
        gatePart: random() < 0.55 ? 'gateRoller' : 'gateSectional',
        eave: 0.3,
        verge: 0.15,
        snowGuard: false,
      };
    }
    case 'shed': {
      const wood = random() < 0.75;
      return {
        ...base,
        wall: wood ? pick(random, ['#7a5a3c', '#6e6254', '#8a6a48', '#5a3d28', '#7d3a2c', '#4f5f4c']) : pick(random, WHITE),
        wallLayer: wood ? 'boards' : 'renderCoarse',
        baseHeight: 0.12,
        frame: pick(random, ['#dcd9d0', '#6a4a33']),
        door: wood ? 'doorBoards' : 'doorSteel',
        doorColor: pick(random, ['#6a4a33', '#7a5a3c', '#5c4a3a']),
        ...lightRoof(b),
        eave: 0.2,
        verge: 0.15,
        snowGuard: false,
      };
    }
  }
}

/** Eine Brettertür ist aus demselben Holz wie die Schalung daneben, im Mauerwerk hat sie ihre eigene Farbe. */
export function plankColor(style: Style): string {
  return style.wallLayer === 'boards' ? style.wall : style.doorColor;
}

/** Farben und Oberflächen je Rolle der Bauteile. */
export function paletteOf(style: Style): Record<string, Surface> {
  const metal = { metal: 1, rough: -0.1 };
  const planks = plankColor(style);
  return {
    frame: surface('plain', style.frame, { rough: -0.2 }),
    plank: surface('boards', planks, { kind: KIND.plank }),
    // Der Rahmen ist so verwittert wie die Bretter, aber ohne deren abgeblätterte Farbe.
    lath: { ...surface('timber', planks, { rough: 0.15 }), color: blend(rgb(planks), [0.42, 0.39, 0.35], 0.55) },
    strap: surface('plain', '#3a332e', { metal: 0.35, rough: 0.2, kind: KIND.aged }),
    door: surface('plain', style.doorColor, { rough: -0.1 }),
    accent: surface('plain', style.accent),
    wood: surface('timber', style.wood, { rough: 0.1 }),
    balcony: surface('timber', style.wood),
    sill: surface('plain', style.type === 'villa' ? '#4a4d4f' : '#b9bbb9', { rough: -0.1 }),
    stone: surface('concrete', '#a8a49a'),
    shutter: surface('plain', style.shutterColor, { rough: -0.05 }),
    shutterBox: surface('plain', style.shutter === 'box' ? style.shutterColor : style.frame),
    trim: surface('plain', '#cfd0cc'),
    gate: surface('plain', style.gate, { rough: -0.05, kind: KIND.painted }),
    zinc: surface('plain', style.gutter, { metal: style.gutter === '#6b5245' ? 0.4 : 0.55, rough: 0 , kind: KIND.aged }),
    steel: surface('plain', '#c4c6c8', { ...metal, rough: -0.35 }),
    iron: surface('plain', '#2b2c2e', { rough: 0.05 }),
    brass: surface('plain', '#a98a4e', { ...metal, rough: -0.2 }),
    cladding: surface('plain', '#54585b', { rough: -0.05, metal: 0.3 }),
    rubber: surface('plain', '#1c1c1d', { rough: 0.3 }),
    tile: surface('plain', style.roof, { rough: 0.25 }),
    clay: surface('plain', '#9a5f42', { rough: 0.3 }),
    dish: surface('plain', '#b9bcbc', { rough: 0 }),
    ceramic: surface('plain', '#d8d2c4', { rough: -0.3 }),
    lampGlass: surface('plain', '#e8e2d0', { rough: -0.4, kind: KIND.lamp }),
    mailbox: surface('plain', style.type === 'villa' ? '#3b3f42' : '#656b6e', { rough: -0.1, metal: 0.4 }),
    numberPlate: surface('plain', '#1d3f7a', { rough: -0.3 }),
    digit: surface('plain', '#e9e9e4', { rough: -0.2 }),
    railing: surface('plain', '#8b9092', { metal: 0.6, rough: -0.1 }),
    canopyGlass: { ...surface('plain', '#aebcb8'), kind: KIND.frosted },
    moduleFrame: surface('plain', style.moduleFrame, { rough: -0.1, metal: 0.5 }),
    solar: surface('solar', '#696969'),
    leaf: surface('plain', '#5d7a3a', { rough: 0.2 }),
    leafDark: surface('plain', '#34491f', { rough: 0.35 }),
    bloom: surface('plain', style.flowers ?? '#b3262b', { rough: 0.15 }),
    flowerBox: surface('plain', style.type === 'nineties' ? '#8c5a3f' : '#5b4334', { rough: 0.1 }),
    awning: surface('plain', style.awning ?? '#c9b98f', { rough: 0.3 }),
  };
}
