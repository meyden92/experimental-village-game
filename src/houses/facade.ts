import type { Building } from '../world/schema.ts';
import { areaOf, centerOf, randomOf } from './context.ts';
import type { ClimberKind } from './climber.ts';
import { frameOf } from './compose.ts';
import { typeOf, type CanopyPart, type DoorPart, type HouseType, type Panes, type Rail, type Style } from './style.ts';

/**
 * Putzfarbe und Gliederung der Wohnhäuser. Jedes Haus hat eine eigene Reihenfolge von Vorlieben und
 * nimmt die erste, die kein Nachbar mit Vorrang schon hat. So wiederholt sich nebeneinander nichts,
 * und die Mischung im Ort bleibt, wie die Gewichte sie vorgeben.
 */

type Tone = 'white' | 'cream' | 'yellow' | 'sand' | 'apricot' | 'green' | 'blue' | 'grey' | 'ochre' | 'rose' | 'terracotta' | 'slate';
type Trim = 'plain' | 'twoTone' | 'framed' | 'corners' | 'belt' | 'gableBoards' | 'highBase' | 'brickBase';

const TONES: Record<Tone, readonly string[]> = {
  white: ['#e9e5dc', '#ece9e2', '#e4e0d6', '#efece6'],
  cream: ['#e6dcc3', '#e2d5b8', '#e9dfc9', '#ddd0b3'],
  yellow: ['#e6d59d', '#e8cf8e', '#ead9ac', '#e2c98c'],
  sand: ['#d6c1a4', '#cdb79b', '#c9b99c', '#c9c2b2'],
  apricot: ['#dfb898', '#e3c2a2', '#d9ab8c', '#e0b7a0'],
  green: ['#ccd3b6', '#c1cbab', '#d4d9c3', '#b9c4a6'],
  blue: ['#c7d1d5', '#bccad0', '#d2dadc'],
  grey: ['#cfcfca', '#c2c3bf', '#b5b5b0', '#d6d5cf'],
  ochre: ['#d9b56e', '#d2a95f', '#dcb878'],
  rose: ['#dbb3a6', '#d8a99c', '#e2c0b4'],
  terracotta: ['#c78d6c', '#c9956f', '#bd8465'],
  slate: ['#8e9498', '#9aa0a0', '#a59f95'],
};

/** Gewichte je Haustyp; was fehlt, kommt dort nicht vor. */
const TONE_WEIGHT: Partial<Record<HouseType, Partial<Record<Tone, number>>>> = {
  settler: { white: 3, cream: 4, yellow: 2, sand: 2, apricot: 1, green: 1, grey: 1, ochre: 0.8, rose: 0.5 },
  seventies: { white: 5, cream: 3, yellow: 1, sand: 2, apricot: 1, grey: 1, ochre: 0.5, rose: 0.3, green: 0.4 },
  nineties: { white: 2, cream: 3, yellow: 4, sand: 1, apricot: 3, green: 1, blue: 1, ochre: 0.8, terracotta: 0.7, rose: 0.4 },
  twoStorey: { white: 3, cream: 2, yellow: 3, sand: 2, apricot: 2, green: 1, blue: 1, grey: 1, ochre: 0.7, terracotta: 0.6, rose: 0.6 },
  villa: { white: 5, grey: 3, sand: 1, cream: 1, slate: 0.9, terracotta: 0.2 },
};
const TRIM_WEIGHT: Partial<Record<HouseType, Partial<Record<Trim, number>>>> = {
  settler: { plain: 4, framed: 3, corners: 2, highBase: 2, gableBoards: 2 },
  seventies: { plain: 3, gableBoards: 3, twoTone: 2, brickBase: 2, highBase: 1 },
  nineties: { plain: 2, framed: 3, belt: 2, twoTone: 2, gableBoards: 2, corners: 1 },
  twoStorey: { plain: 2, framed: 2, belt: 3, twoTone: 3, corners: 2, brickBase: 1 },
  villa: { plain: 4, twoTone: 3, belt: 1 },
};

/** So weit reicht der Blick zum Nachbarn, von Mitte zu Mitte, und so viele Nachbarn hintereinander zählen. */
const SIGHT = 34;
const CHAIN = 4;

const pickFrom = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

/** Zufällige Reihenfolge, in der schwere Einträge eher vorn stehen. */
function preferences<K extends string>(id: string, weights: Partial<Record<K, number>>): K[] {
  const random = randomOf(id);
  return (Object.entries(weights) as [K, number][])
    .map(([key, weight]) => ({ key, at: -Math.log(1 - random()) / weight }))
    .sort((a, b) => a.at - b.at)
    .map(({ key }) => key);
}

/** Höherer Rang wählt zuerst. */
const rankOf = (b: Building) => randomOf(`${b.id}/rang`)();

function choose<K extends string>(building: Building, near: readonly Building[], salt: string, weights: Partial<Record<HouseType, Partial<Record<K, number>>>>, depth = 0): K | null {
  const own = weights[typeOf(building)];
  if (!own) return null;
  const list = preferences<K>(`${building.id}/${salt}`, own);
  if (depth >= CHAIN) return list[0]!;
  const rank = rankOf(building);
  const [x, z] = centerOf(building);
  const distance = (b: Building) => {
    const [bx, bz] = centerOf(b);
    return Math.hypot(bx - x, bz - z);
  };
  const taken = near
    .filter((b) => b.id !== building.id && weights[typeOf(b)] && rankOf(b) > rank)
    .map((b) => ({ b, d: distance(b) }))
    .filter(({ d }) => d < SIGHT)
    .sort((a, b) => a.d - b.d)
    .map(({ b }) => choose(b, near, salt, weights, depth + 1));
  // Ist alles vergeben, wiederholt sich lieber das Haus, das am weitesten weg steht.
  return list.find((key) => !taken.includes(key)) ?? list.toSorted((a, b) => taken.indexOf(b) - taken.indexOf(a))[0]!;
}

const mixed = (hex: string, target: number, share: number): string => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((c) => Math.round(c + (target - c) * share).toString(16).padStart(2, '0')).join('')}`;
};

/** Was die Fassade am Stil des Hauses ändert; nichts bei Nebengebäuden. */
export function facadeOf(building: Building, near: readonly Building[], style: Style): Partial<Style> {
  const tone = choose<Tone>(building, near, 'putz', TONE_WEIGHT);
  const trim = choose<Trim>(building, near, 'gliederung', TRIM_WEIGHT);
  if (!tone || !trim) return {};
  const random = randomOf(`${building.id}/fassade`);
  const wall = pickFrom(random, TONES[tone]);
  const pale = pickFrom(random, ['#f0eee8', '#ebe7dc', '#e6e1d4']);
  const light = tone === 'white' ? mixed(wall, 90, 0.3) : pale;
  const common: Partial<Style> = {
    wall,
    upper: null,
    surround: false,
    surroundColor: light,
    corners: null,
    belt: null,
    rhythm: pickFrom(random, ['even', 'even', 'pairs', 'loose'] as const),
  };
  // Zu kleine Häuser tragen keine Gliederung.
  if (areaOf(building) < 45) return common;
  switch (trim) {
    case 'twoTone': {
      const upper = tone === 'white' ? pickFrom(random, [...TONES.sand, ...TONES.yellow, ...TONES.grey]) : pale;
      return { ...common, wallLayer: 'renderCoarse', upper: { layer: 'renderFine', color: upper, from: 'storey' }, belt: random() < 0.4 ? light : null };
    }
    case 'framed':
      return { ...common, surround: true };
    case 'corners':
      return { ...common, corners: light, surround: random() < 0.6 };
    case 'belt':
      return { ...common, belt: light, surround: random() < 0.35 };
    case 'gableBoards':
      return { ...common, upper: { layer: 'boards', color: pickFrom(random, ['#5f4a3a', '#6e5540', '#7d6449', '#8a6d50', '#4f3e32']), from: 'gable' } };
    case 'highBase':
      return { ...common, base: mixed(wall, 70, 0.45), baseHeight: Math.max(style.baseHeight, 0.6) };
    case 'brickBase':
      // Die Ebene bringt ihr Ziegelrot mit, hier steht nur die Helligkeit.
      return { ...common, base: pickFrom(random, ['#74706b', '#7b7873', '#686562', '#807a71']), baseLayer: 'brick' };
    case 'plain':
      return common;
  }
}

/** Haustüren und Fensterteilungen je Haustyp; auch sie wiederholen sich nicht nebeneinander. */
const DOOR_WEIGHT: Partial<Record<HouseType, Partial<Record<DoorPart, number>>>> = {
  settler: { doorWood: 3, doorCottage: 4, doorPanel: 2, doorSlit: 1 },
  seventies: { doorRibs: 4, doorWood: 3, doorGlass: 3, doorSlit: 1, doorPanel: 1 },
  nineties: { doorPanel: 4, doorCottage: 2, doorModern: 2, doorSlit: 1, doorGlass: 1 },
  twoStorey: { doorGlass: 3, doorRibs: 2, doorWood: 2, doorPanel: 2, doorSlit: 1, doorCottage: 1 },
  villa: { doorSlit: 4, doorModern: 3, doorGlass: 1 },
};
const PANES_WEIGHT: Partial<Record<HouseType, Partial<Record<Panes, number>>>> = {
  settler: { bars: 4, transom: 3, plain: 2, cross: 2 },
  seventies: { plain: 4, fixed: 4, transom: 1 },
  nineties: { cross: 4, plain: 4, bars: 2, fixed: 1 },
  twoStorey: { plain: 5, fixed: 2, cross: 2, transom: 1 },
  villa: { plain: 5, fixed: 3 },
};
const CANOPY_WEIGHT: Partial<Record<HouseType, Partial<Record<CanopyPart, number>>>> = {
  settler: { canopyWood: 4, canopyGable: 3, canopyArch: 2, canopyGlass: 1 },
  seventies: { canopySlab: 4, canopyWood: 2, canopyArch: 2, canopyGlass: 2, canopyGable: 1 },
  nineties: { canopyGable: 4, canopyWood: 3, canopyGlass: 2, canopyArch: 1 },
  twoStorey: { canopySlab: 3, canopyWood: 2, canopyGlass: 2, canopyArch: 1, canopyGable: 1 },
  villa: { canopyGlass: 4, canopySlab: 4 },
};
const RAIL_WEIGHT: Partial<Record<HouseType, Partial<Record<Rail, number>>>> = {
  settler: { boards: 3, carved: 3, bars: 2 },
  seventies: { boards: 4, slats: 3, carved: 2, bars: 2, solid: 1 },
  nineties: { boards: 3, carved: 4, bars: 2, glass: 1 },
  twoStorey: { boards: 2, bars: 3, slats: 2, glass: 1, solid: 2, carved: 1 },
  villa: { glass: 5, bars: 3, slats: 1 },
};
/** Anstrich von Ortbrettern, Untersicht und Balkon: Von weitem unterscheidet er gleiche Giebel am deutlichsten. */
type Edging = 'natural' | 'dark' | 'white' | 'grey' | 'red' | 'silver';
const EDGING: Record<Edging, { wood: readonly string[]; soffit: readonly string[]; gutter: readonly string[] }> = {
  natural: { wood: ['#96714e', '#8a6d50', '#a07a55'], soffit: ['#8a6d50', '#96714e'], gutter: ['#8f9496', '#7a5a45'] },
  dark: { wood: ['#4a372b', '#543f30', '#3f3128'], soffit: ['#5a4536', '#6a5341'], gutter: ['#6b5245', '#8f9496'] },
  white: { wood: ['#dedbd2', '#d5d2c8'], soffit: ['#dedbd2', '#cfc9bb'], gutter: ['#8f9496', '#c9cac6'] },
  grey: { wood: ['#7d8082', '#5a5e61'], soffit: ['#b9bab6', '#8f918f'], gutter: ['#7d8385', '#5b6063'] },
  red: { wood: ['#6f3d2c', '#7a4632'], soffit: ['#7a5642', '#6a4a38'], gutter: ['#6b5245', '#8f9496'] },
  silver: { wood: ['#8d857a', '#7c7369'], soffit: ['#8a8176', '#7c7369'], gutter: ['#8f9496', '#7d8385'] },
};
const EDGING_WEIGHT: Partial<Record<HouseType, Partial<Record<Edging, number>>>> = {
  settler: { dark: 3, natural: 2, white: 2, silver: 3, red: 1 },
  seventies: { dark: 4, natural: 3, red: 2, white: 1, silver: 2 },
  nineties: { natural: 5, white: 2, dark: 2, red: 1 },
  twoStorey: { dark: 3, natural: 2, white: 3, grey: 1, red: 1 },
  villa: { white: 4, grey: 4, dark: 1 },
};
const WOODEN: readonly DoorPart[] = ['doorWood', 'doorCottage'];
const STAINS = ['#5f4a3a', '#6e5540', '#4f3e32', '#7d6449', '#7a4a2c'];
const PAINTS = ['#e4e4e0', '#dfe0dc', '#8c8f90', '#3b3f42', '#4b5a4a', '#6d2f2a', '#3e5266', '#6a4a33'];
const BLOOMS = ['#b3262b', '#b3262b', '#c2486a', '#d98a9c', '#e6e0dc', '#b5502a'];
const CLOTH = ['#c9b98f', '#b98a4a', '#8a4b3a', '#5d7360', '#9a9a94'];

/** Farben an Dachrand, Balkon und Rinne; nichts bei Nebengebäuden. */
export function edgingOf(building: Building, near: readonly Building[]): Partial<Style> {
  const edging = choose<Edging>(building, near, 'ortgang', EDGING_WEIGHT);
  if (!edging) return {};
  const random = randomOf(`${building.id}/ortgang`);
  const { wood, soffit, gutter } = EDGING[edging];
  return { wood: pickFrom(random, wood), soffit: pickFrom(random, soffit), gutter: pickFrom(random, gutter) };
}

/** Tür, Fenster, Läden und Zubehör; Tore auch an Garagen. */
export function fittingsOf(building: Building, near: readonly Building[], style: Style): Partial<Style> {
  const random = randomOf(`${building.id}/ausstattung`);
  if (style.type === 'garageGable' || style.type === 'garageFlat') {
    const gatePart = pickFrom(random, ['gateSectional', 'gateSectional', 'gateCassette', 'gateSwing', 'gateSwing', 'gateTilt'] as const);
    return { gatePart, wood: gatePart === 'gateTilt' ? pickFrom(random, STAINS) : style.wood };
  }
  const door = choose<DoorPart>(building, near, 'tür', DOOR_WEIGHT);
  const panes = choose<Panes>(building, near, 'fenster', PANES_WEIGHT);
  if (!door || !panes) return {};
  const old = style.type === 'settler' || style.type === 'seventies';
  const guard = random();
  return {
    ...edgingOf(building, near),
    ...frameOf(building.id, style.type),
    door,
    doorColor: pickFrom(random, WOODEN.includes(door) ? STAINS : door === 'doorRibs' ? ['#8c8f90', '#6b4a35', '#a9a69c'] : PAINTS),
    panes,
    bars: panes === 'bars',
    shutter: style.shutter === 'blind' && random() < 0.4 ? 'panel' : style.shutter,
    gatePart: pickFrom(random, ['gateSectional', 'gateCassette', 'gateSwing', 'gateTilt'] as const),
    flowers: style.type !== 'villa' && random() < 0.24 ? pickFrom(random, BLOOMS) : null,
    awning: random() < (old ? 0.3 : 0.4) ? pickFrom(random, CLOTH) : null,
    snowGuard: style.snowGuard || guard < 0.15,
    snowLog: guard < 0.3,
    antenna: random() < (old ? 0.4 : 0.15),
    roofStep: random() < 0.55,
    moduleFrame: random() < 0.5 ? '#8b8f92' : '#24262a',
    canopy: style.canopy && choose<CanopyPart>(building, near, 'vordach', CANOPY_WEIGHT),
    // Ob es einen Balkon gibt, entscheidet weiter der Haustyp.
    balcony: style.balcony && choose<Rail>(building, near, 'geländer', RAIL_WEIGHT),
    chimneyTop: pickFrom(random, ['chimneyHood', 'chimneyCap', 'chimneyPots', 'chimneyCowl', null] as const),
  };
}

/** Kletterpflanzen: an alten Häusern öfter, an neuen selten; null heißt keine. */
const CLIMBER_SHARE: Partial<Record<HouseType, number>> = { settler: 0.3, seventies: 0.22, twoStorey: 0.16, nineties: 0.14, villa: 0.06, barn: 0.22 };

export function climbsAt(building: Building): ClimberKind | null {
  const random = randomOf(`${building.id}/kletterpflanze`);
  if (random() > (CLIMBER_SHARE[typeOf(building)] ?? 0)) return null;
  return pickFrom(random, typeOf(building) === 'barn' ? ['ivy', 'vine'] : ['ivy', 'vine', 'vine', 'rose', 'rose'] as const);
}
