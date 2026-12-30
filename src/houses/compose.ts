import { randomOf } from './context.ts';
import type { LayerName } from './layers.ts';
import { holeOf, pointOf, put, windowPart } from './placing.ts';
import type { Context, Item } from './plan.ts';
import type { HouseType, Style } from './style.ts';
import { topAt, type Wall } from './walls.ts';

/**
 * Was eine Fassade über das Fensterraster hinaus prägt: Eingang mit Seitenteil oder Windschutz, Treppenhausfenster,
 * Wohnzimmerfenster, Erker, verkleidete Wetterseite, Edelstahlkamin. Alles ist nach Haustyp erfunden. Eigene
 * Zufallsströme, damit Türen und Wege davor stehen bleiben, wo sie sind.
 */

/** Seitenteile neben der Haustür, von außen gesehen */
export type Beside = 'left' | 'right' | 'both';

export interface Oriel {
  wall: number;
  u: number;
  /** Boden, Höhe bis unter das Dach, Tiefe */
  y: number;
  w: number;
  h: number;
  depth: number;
}

export interface Extras {
  oriels: Oriel[];
  /** Windschutz unter dem Vordach neben der Haustür */
  screen: boolean;
  /** Verkleidetes Feld um die Haustür */
  field: { layer: LayerName; color: string } | null;
  /** Wände mit eigener Verkleidung */
  clad: Map<number, { layer: LayerName; color: string }>;
  /** Farbfelder zwischen übereinanderliegenden Fenstern */
  panels: { wall: number; u: number; y0: number; y1: number; w: number }[];
  panelColor: string;
  /** Edelstahlkamin vor der Wand */
  flue: { wall: number; u: number } | null;
}

export const noExtras = (): Extras => ({ oriels: [], screen: false, field: null, clad: new Map(), panels: [], panelColor: '#8a8f92', flue: null });

type Share = Partial<Record<HouseType, number>>;
const SHARE = {
  beside: { settler: 0.1, seventies: 0.5, nineties: 0.4, twoStorey: 0.48, villa: 0.65 },
  field: { seventies: 0.24, nineties: 0.06, twoStorey: 0.16, villa: 0.2 },
  screen: { settler: 0.25, seventies: 0.35, nineties: 0.3, twoStorey: 0.25, villa: 0.1 },
  stair: { settler: 0.15, seventies: 0.55, nineties: 0.45, twoStorey: 0.7, villa: 0.4 },
  living: { settler: 0.2, seventies: 0.7, nineties: 0.6, twoStorey: 0.5, villa: 0.7 },
  oriel: { seventies: 0.08, nineties: 0.3, twoStorey: 0.08, villa: 0.12 },
  french: { nineties: 0.18, twoStorey: 0.1, villa: 0.45 },
  clad: { settler: 0.16, seventies: 0.16, nineties: 0.05, twoStorey: 0.16 },
  panels: { twoStorey: 0.3, villa: 0.4, seventies: 0.15 },
  flue: { settler: 0.12, seventies: 0.16, nineties: 0.2, twoStorey: 0.14, villa: 0.16 },
} satisfies Record<string, Share>;

const CLADDINGS: readonly { layer: LayerName; color: string }[] = [
  { layer: 'beaver', color: '#8b8d8c' }, { layer: 'beaver', color: '#6f6c68' }, { layer: 'beaver', color: '#847b70' }, { layer: 'beaver', color: '#7a5648' },
  { layer: 'boards', color: '#7d6449' }, { layer: 'boards', color: '#5f4a3a' }, { layer: 'boards', color: '#8f8576' },
];
const FIELDS: readonly { layer: LayerName; color: string }[] = [
  { layer: 'brick', color: '#7b7873' }, { layer: 'brick', color: '#6a6560' }, { layer: 'boards', color: '#7d6449' }, { layer: 'boards', color: '#5b4636' }, { layer: 'concrete', color: '#9b958a' },
];

const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
const overlaps = (a: Item, u0: number, u1: number, y0: number, y1: number) => {
  const o = holeOf(a);
  return o.u0 < u1 && o.u1 > u0 && o.y0 < y1 && o.y1 > y0;
};
const lowest = (wall: Wall, u0: number, u1: number) => Math.min(topAt(wall, Math.max(u0, 0.02)), topAt(wall, (u0 + u1) / 2), topAt(wall, Math.min(u1, wall.length - 0.02)));

/** Vor dem Fensterraster: alles, was sich seinen Platz zuerst nimmt. */
export function composeFirst(given: Context, proud: boolean): void {
  const { plan, facing, room } = given;
  const { style, walls, floor, items, extras } = plan;
  const has = (what: keyof typeof SHARE) => randomOf(`${plan.building.id}/${what}`)() < ((SHARE[what] as Share)[style.type] ?? 0);
  const random = randomOf(`${plan.building.id}/komposition`);
  const context: Context = { ...given, random };

  const door = items.find((i) => i.kind === 'door' && Math.abs(i.y - floor) < 0.1);
  if (door) {
    const wall = walls[door.wall]!;
    if (has('beside')) widen(context, door);
    extras.screen = has('screen') && style.canopy !== null;
    if (has('field') && !extras.screen) extras.field = pick(random, FIELDS);
    if (has('stair')) {
      const y = floor + style.storeyHeight + 0.38;
      const h = Math.min(lowest(wall, door.u - 0.4, door.u + 0.4) - 0.45 - y, 1.9);
      const blocks = style.type !== 'villa' && random() < (style.type === 'nineties' ? 0.3 : 0.55);
      const w = blocks ? 0.8 : pick(random, [0.6, 0.7, 0.85]);
      if (h > 0.9) put(context, { kind: 'window', wall: door.wall, u: door.u, y, w, h, part: blocks ? 'glassBlocks' : 'window1', curtain: 0 });
    }
  }

  // Sichtbare Wohnseiten zuerst: Straße und Seiten, die Tür hat schon ihre Wand.
  const sides = walls
    .map((wall, i) => ({ wall, i, score: facing[i]! * 0.5 + random() * 0.8 - (i === door?.wall ? 0.4 : 0) }))
    .filter(({ wall, i }) => wall.grounded && wall.length > 4.2 && room[i]! > 3.5 && facing[i]! > -0.6)
    .sort((a, b) => b.score - a.score);

  if (proud && has('oriel')) {
    const w = pick(random, [1.9, 2.2, 2.6]);
    const depth = pick(random, [0.6, 0.75, 0.9]);
    const h = 2.35;
    const covers = (plan.survey.covers ?? []).flatMap(({ ring }) => ring.map((p) => [p[0]!, p.at(-1)!] as const));
    search: for (const { wall, i } of sides) {
      for (const t of [0.5, 0.3, 0.7, 0.22, 0.78]) {
        const u = wall.length * t;
        const [u0, u1] = [u - w / 2 - 0.35, u + w / 2 + 0.35];
        if (u0 < 0.35 || u1 > wall.length - 0.35 || lowest(wall, u0, u1) < floor + h + 0.75) continue;
        if (items.some((o) => o.wall === i && overlaps(o, u0, u1, floor - 1, floor + h + 0.6))) continue;
        const [x, z] = pointOf(wall, u);
        if (covers.some(([cx, cz]) => Math.hypot(cx - x, cz - z) < 4)) continue;
        // Die Öffnung hinter dem Erker hält den Platz im Raster frei.
        if (!put(context, { kind: 'window', wall: i, u, y: floor + 0.1, w: w - 0.3, h: h - 0.2, part: 'oriel' }, { side: 0.3, above: 0.7, gap: 0.45 })) continue;
        extras.oriels.push({ wall: i, u, y: floor, w, h, depth });
        break search;
      }
    }
  }

  if (has('living')) {
    const { wall, i } = sides.find((s) => !extras.oriels.some((o) => o.wall === s.i)) ?? {};
    if (wall && i !== undefined) {
      const w = Math.min(pick(random, [1.9, 2.2, 2.5, 2.8]), wall.length * 0.42);
      for (const t of [0.3, 0.7, 0.5, 0.22, 0.78]) {
        const part = w > 2.3 ? pick(random, ['windowFixed', 'window2']) : windowPart(style, w);
        if (put(context, { kind: 'window', wall: i, u: wall.length * t, y: floor + 0.72, w, h: 1.45, part, curtain: 1 + Math.floor(random() * 4) }, { side: 0.35 })) break;
      }
    }
  }
}

/** Macht aus der Tür einen breiteren Eingang mit festem Glas daneben. Die Mitte bleibt, dort endet der Weg. */
function widen({ plan: { items, walls }, random }: Context, door: Item): void {
  const beside = pick(random, ['left', 'right', 'both'] as const);
  const w = beside === 'both' ? 1.83 : pick(random, [1.5, 1.62]);
  const [u0, u1] = [door.u - w / 2 - 0.18, door.u + w / 2 + 0.18];
  const wall = walls[door.wall]!;
  if (u0 < 0.3 || u1 > wall.length - 0.3) return;
  const near = items.filter((o) => o !== door && o.wall === door.wall && overlaps(o, u0, u1, door.y - 0.2, door.y + door.h + 0.1));
  // Das schmale Fenster neben der Tür geht im Seitenteil auf.
  if (near.some((o) => o.kind !== 'window')) return;
  for (const o of near) items.splice(items.indexOf(o), 1);
  door.w = w;
  door.beside = beside;
}

/** Nach dem Fensterraster: was sich an fertigen Fenstern ausrichtet. */
export function composeLast({ plan, facing, room }: Context, proud: boolean): void {
  const { building, style, walls, items, floor, balconies, extras } = plan;
  const has = (what: keyof typeof SHARE) => randomOf(`${building.id}/${what}`)() < ((SHARE[what] as Share)[style.type] ?? 0);
  const random = randomOf(`${building.id}/feinschliff`);

  if (has('french')) {
    // Alle oberen Fenster einer Wand werden bodentief, einzelne wirkten wie ein Versehen.
    const upper = (i: number) => items.filter((o) => o.wall === i && o.kind === 'window' && o.w > 0.85 && o.h > 1 && o.part !== 'glassBlocks' && Math.abs(o.y - floor - style.storeyHeight - 0.9) < 0.25);
    const wall = walls.map((_, i) => i).filter((i) => facing[i]! > -0.6 && !balconies.some((b) => b.wall === i) && upper(i).length > 0).sort((a, b) => facing[b]! - facing[a]!)[0];
    if (wall !== undefined) {
      for (const item of upper(wall)) {
        const y = floor + style.storeyHeight + 0.06;
        if (items.some((o) => o !== item && o.wall === wall && overlaps(o, item.u - item.w / 2 - 0.1, item.u + item.w / 2 + 0.1, y - 0.3, item.y))) continue;
        if (extras.oriels.some((o) => o.wall === wall && Math.abs(o.u - item.u) < (o.w + item.w) / 2 + 0.2)) continue;
        item.h += item.y - y;
        item.y = y;
        item.kind = 'terrace';
        item.blinds = false;
      }
    }
  }

  if (has('panels') && !style.belt && !style.upper) {
    extras.panelColor = pick(random, style.type === 'villa' ? ['#5a5f62', '#8c8f8e', '#7a6552'] : ['#b8a98c', '#a3a9a6', '#b98f6a', '#9aa58c']);
    for (const top of items) {
      if (top.kind !== 'window' || top.y < floor + style.storeyHeight || top.w < 0.85) continue;
      const low = items.find((o) => o !== top && o.wall === top.wall && o.kind === 'window' && Math.abs(o.u - top.u) < 0.06 && Math.abs(o.w - top.w) < 0.25 && o.y < floor + 1.2 && o.part !== 'oriel');
      if (!low) continue;
      const [y0, y1] = [low.y + low.h + 0.04, top.y - 0.06];
      if (y1 - y0 > 0.5 && !balconies.some((b) => b.wall === top.wall)) extras.panels.push({ wall: top.wall, u: top.u, y0, y1, w: top.w });
    }
  }

  if (has('clad')) {
    // Die Wetterseite: im Westen, an Giebeln öfter
    const west = walls
      .map((wall, i) => ({ wall, i }))
      .filter(({ wall, i }) => wall.grounded && wall.length > 4 && wall.n[0] < -0.6 && room[i]! > 1.5 && !items.some((o) => o.wall === i && (o.kind === 'door' || o.part === 'oriel')))
      .sort((a, b) => b.wall.length - a.wall.length)[0];
    if (west) extras.clad.set(west.i, pick(random, CLADDINGS));
  }

  if (proud && has('flue')) {
    const spots = walls
      .flatMap((wall, i) => [0.38, 0.62, 0.2, 0.8, 0.5].map((t) => ({ wall, i, u: wall.length * t })))
      .filter(({ wall, i, u }) => wall.grounded && wall.length > 4 && room[i]! > 2 && facing[i]! < 0.7 && wall.top - Math.max(topAt(wall, 0.02), topAt(wall, wall.length - 0.02)) > 1.2
        && !items.some((o) => o.wall === i && Math.abs(o.u - u) < o.w / 2 + (o.blinds ? o.w / 2 : 0) + 0.3)
        && !balconies.some((b) => b.wall === i && Math.abs(b.u - u) < b.w / 2 + 0.3));
    if (spots.length) extras.flue = { wall: spots[0]!.i, u: spots[0]!.u };
  }
}

/** Farbe der Fensterrahmen, nach Baujahr */
const FRAMES: Partial<Record<HouseType, readonly string[]>> = {
  settler: ['#e8e8e4', '#e2dfd5', '#e8e8e4', '#d9d3c2', '#5f4230', '#6f4a30', '#4a5c48'],
  seventies: ['#e6e4dd', '#e8e8e4', '#5f4230', '#6b4c36', '#4d382b', '#7a5a3f'],
  nineties: ['#e8e8e4', '#e8e8e4', '#ececea', '#dfddd4', '#7a5436', '#8a6240', '#46586b'],
  twoStorey: ['#e8e8e4', '#e8e8e4', '#ececea', '#62452f', '#7a5436', '#4b4f52'],
  villa: ['#3d4245', '#4b5053', '#3d4245', '#e8e8e4', '#ececea', '#8c8f90'],
};

export function frameOf(id: string, type: HouseType): Partial<Style> {
  const list = FRAMES[type];
  return list ? { frame: pick(randomOf(`${id}/rahmen`), list) } : {};
}
