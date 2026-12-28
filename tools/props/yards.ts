import { catalog } from '../../src/props/format.ts';
import type { Building } from '../../src/world/schema.ts';
import { isHome } from './fences.ts';
import { FLAG, flat, isStreet, ringArea, walkRing, type Land, type Vec, type Yard } from './land.ts';
import { facing, type Item, type Plan } from './plan.ts';
import { Random } from './random.ts';
import { paint, vary } from './variety.ts';

/** Weiter weg vom Haus steht nichts mehr, dort beginnt Wiese oder Acker. */
const REACH = 26;
/** Vor Hauswänden zur Straße bleibt frei, dort sind Türen und Fenster (Absprache mit den Häusern). */
const FRONT_CLEAR = 1.5;
const TRIES = 70;

/** Häufigkeit nach Zulassungen in Deutschland, vereinfacht */
export const CAR_COLORS: readonly string[] = [
  '#8d9093', '#8d9093', '#5a5e63', '#5a5e63', '#3a3d42', '#0f1012', '#0f1012', '#0f1012', '#17181b', '#e4e5e3', '#e4e5e3',
  '#e4e5e3', '#223a5e', '#2f5d92', '#7d1518', '#a32422', '#4b5a48', '#8a7a63', '#c7c9c8',
];
const CARS = { 'auto-kompakt': 34, 'auto-kombi': 26, 'auto-klein': 16, 'auto-suv': 20, 'auto-transporter': 6 };

type Ground = 'paved' | 'green' | 'any';

interface Spot {
  x: number;
  z: number;
  yaw: number;
}

/** Ein Hof mit allem, was man zum Aufstellen wissen muss. */
class Site {
  readonly plan: Plan;
  readonly land: Land;
  readonly yard: Yard;
  readonly rng: Random;
  readonly main: Building;
  readonly center: Vec;
  /** Richtung zur Straße */
  readonly street: Vec;
  readonly paved: Vec[] = [];
  readonly green: Vec[] = [];
  /** Befestigte Stellen, die ein Auto von der Straße aus erreicht */
  drivable: Vec[] = [];
  readonly walls: { x: number; z: number; nx: number; nz: number }[] = [];
  readonly borders: { x: number; z: number; nx: number; nz: number }[] = [];

  constructor(plan: Plan, yard: Yard, main: Building, streetLines: readonly Vec[][]) {
    this.plan = plan;
    this.land = plan.land;
    this.yard = yard;
    this.main = main;
    this.rng = new Random(`hof ${yard.id}`);
    this.center = middle(main.footprint);
    this.street = directionTo(this.center, streetLines);
    this.collect();
  }

  private collect(): void {
    const { land, yard, main } = this;
    const xs = main.footprint.map((p) => p[0]);
    const zs = main.footprint.map((p) => p[1]);
    for (let x = Math.min(...xs) - REACH; x < Math.max(...xs) + REACH; x += 0.5) {
      for (let z = Math.min(...zs) - REACH; z < Math.max(...zs) + REACH; z += 0.5) {
        if (land.yardAt(x, z) !== yard.index || land.flag(x, z) & ~(FLAG.lane | FLAG.keep)) continue;
        if (land.isPaved(x, z)) this.paved.push([x, z]);
        else if (land.isGreen(x, z)) this.green.push([x, z]);
      }
    }
    this.drivable = this.reachableByCar();
    for (const b of yard.buildings) {
      if (b.kind !== 'building' || distance(middle(b.footprint), this.center) > REACH + 20) continue;
      walkRing(b.footprint, 0.6, (x, z, nx, nz) => {
        if (land.yardAt(x + nx, z + nz) === yard.index) this.walls.push({ x, z, nx, nz });
      });
    }
    for (const ring of yard.rings) {
      walkRing(ring, 0.6, (x, z, nx, nz) => {
        const inside = land.yardAt(x + nx * 0.6, z + nz * 0.6) !== yard.index;
        if (inside && distance([x, z], this.center) < REACH + 12) this.borders.push({ x, z, nx: -nx, nz: -nz });
      });
    }
  }

  /** Breitet sich von Straße und Zufahrt über das Pflaster aus, mit 1 m Abstand zu allem Festen. */
  private reachableByCar(): Vec[] {
    const { land } = this;
    const key = (x: number, z: number) => `${Math.round(x * 2)}_${Math.round(z * 2)}`;
    const solid = FLAG.building | FLAG.fence | FLAG.hedge | FLAG.trunk;
    const open = new Map(this.paved.filter(([x, z]) => !land.near(x, z, 1, solid)).map((c) => [key(...c), c]));
    const queue = [...open.values()].filter(([x, z]) => land.flag(x, z) & FLAG.lane || land.near(x, z, 1.25, FLAG.road));
    for (const c of queue) open.delete(key(...c));
    for (let i = 0; i < queue.length; i++) {
      const [x, z] = queue[i]!;
      for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]] as const) {
        const next = open.get(key(x + dx, z + dz));
        if (next && open.delete(key(...next))) queue.push(next);
      }
    }
    return queue;
  }

  /** Passt der Gegenstand mit Luft ringsum auf freien Boden der gewünschten Art? */
  fits(item: Item, ground: Ground, margin: number, ignore = 0): boolean {
    const { land, yard } = this;
    let ok = true;
    let matching = 0;
    let all = 0;
    this.plan.footprint(item, margin, (x, z) => {
      if (!ok) return;
      if (land.yardAt(x, z) !== yard.index || land.flag(x, z) & ~ignore) {
        ok = false;
        return;
      }
      all++;
      if (ground === 'any' || (ground === 'paved' ? land.isPaved(x, z) : land.isGreen(x, z))) matching++;
    });
    return ok && all > 0 && matching >= all * 0.85;
  }

  isFrontWall(nx: number, nz: number): boolean {
    return nx * this.street[0] + nz * this.street[1] > 0.6;
  }

  put(model: string, spot: Spot | null, options: Partial<Item> = {}): boolean {
    if (!spot) return false;
    const item = { model, ...spot, ...options };
    this.plan.add(item, 0.1);
    // Erst jetzt tauschen: Der Platz bleibt der des ersten Modells, und alle anderen Sachen stehen wie zuvor.
    this.plan.items[this.plan.items.length - 1] = vary(item, this.yard.id);
    return true;
  }

  /** Freie Stelle auf einer Fläche. Von mehreren gewinnt die mit dem kleinsten `score`. */
  open(
    model: string,
    ground: 'paved' | 'green' | 'drive',
    { margin = 0.4, yaws, score = () => 0, ignore = 0 }: { margin?: number; yaws?: readonly number[]; score?: (s: Spot) => number; ignore?: number } = {},
  ): Spot | null {
    const cells = ground === 'drive' ? this.drivable : ground === 'paved' ? this.paved : this.green;
    if (cells.length === 0) return null;
    let best: Spot | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < TRIES; i++) {
      const [x, z] = this.rng.pick(cells);
      const spot = { x, z, yaw: yaws ? this.rng.pick(yaws) : this.rng.range(0, 360) };
      const value = score(spot) + this.rng.next() * 0.5;
      if (value >= bestScore || !this.fits({ model, ...spot }, ground === 'drive' ? 'paved' : ground, margin, ignore)) continue;
      best = spot;
      bestScore = value;
    }
    return best;
  }

  /** Mit dem Rücken an einer Hauswand oder am Zaun */
  against(
    model: string,
    where: 'wall' | 'border',
    { ground = 'any', gap = 0.06, score = () => 0, jitter = 2, front = false }: { ground?: Ground; gap?: number; score?: (s: Spot) => number; jitter?: number; front?: boolean } = {},
  ): Spot | null {
    const lines = where === 'wall' ? this.walls : this.borders;
    if (lines.length === 0) return null;
    const depth = catalog[model]!.size[2];
    // Zäune stehen 12 cm innerhalb der Grenze, Hauswände füllen ihre Rasterzellen auf.
    const off = depth / 2 + gap + (where === 'wall' ? 0.12 : 0.3);
    let best: Spot | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < TRIES; i++) {
      const { x, z, nx, nz } = this.rng.pick(lines);
      if (where === 'wall' && !front && this.isFrontWall(nx, nz)) continue;
      const spot = { x: x + nx * off, z: z + nz * off, yaw: facing(nx, nz) + this.rng.range(-jitter, jitter) };
      const value = score(spot) + this.rng.next() * 0.5;
      if (value >= bestScore || !this.fits({ model, ...spot }, ground, 0, 0)) continue;
      best = spot;
      bestScore = value;
    }
    return best;
  }

  /** Meter vor (+) oder hinter (-) der Hausmitte, von der Straße aus gesehen */
  toStreet({ x, z }: { x: number; z: number }): number {
    return (x - this.center[0]) * this.street[0] + (z - this.center[1]) * this.street[1];
  }

  fromHouse({ x, z }: { x: number; z: number }): number {
    let best = Infinity;
    for (const w of this.walls) best = Math.min(best, Math.hypot(w.x - x, w.z - z));
    return best;
  }
}

/** Stellt Autos, Tonnen, Gartenmöbel und Gerät auf alle bebauten Grundstücke. */
export function furnishYards(plan: Plan, skip: ReadonlySet<number>, isSurveyed: (x: number, z: number) => boolean, hasCars: (x: number, z: number) => boolean): void {
  const streets = plan.land.roads.filter(isStreet).map((r) => r.line.map(flat));
  const near = lineIndex(streets);
  for (const yard of plan.land.yards) {
    if (!isHome(yard) || skip.has(yard.index)) continue;
    const houses = yard.buildings.filter((b) => b.kind === 'building');
    const homes = houses.filter((b) => b.use.startsWith('31001_1'));
    const main = (homes.length > 0 ? homes : houses).toSorted((a, b) => area(b) - area(a))[0]!;
    const site = new Site(plan, yard, main, near(middle(main.footprint)));
    if (isSurveyed(...site.center)) {
      if (homes.length > 0) furnishWalls(site);
      continue;
    }
    const isFarm = yard.use === 'farm' || (homes.length > 0 && houses.reduce((s, b) => s + area(b), 0) > 700);
    parkCars(site, yard.use, homes.length, hasCars(...site.center));
    if (homes.length > 0 && hasCars(...site.center)) parkUnderCarports(site);
    if (yard.use === 'commercial') furnishBusiness(site);
    if (isFarm) furnishFarm(site);
    if (homes.length > 0) furnishHome(site);
    else if (yard.use === 'public' || yard.use === 'sport') furnishPublic(site);
  }
}

/** Mit `seen` stehen die Autos schon nach dem Luftbild, dann kommen nur Anhänger und Abgedecktes dazu. */
function parkCars(site: Site, use: string, homes: number, seen: boolean): void {
  const { rng, land } = site;
  const axis = axisOf(site.main.footprint);
  const yaws = [axis, axis + 90, axis + 180, axis + 270];
  const count = seen ? 0 : use === 'commercial' ? rng.int(2, 7) : use === 'public' || use === 'sport' ? rng.int(1, 4) : homes === 0 ? 0 : rng.weighted({ '0': 22, '1': 46, '2': 26, '3': 6 });
  let last: Spot | null = null;
  for (let i = 0; i < Number(count); i++) {
    const model = rng.weighted(use === 'commercial' ? { ...CARS, 'auto-transporter': 24 } : CARS);
    const spot = site.open(model, 'drive', {
      margin: 0.35,
      yaws: last ? [last.yaw, last.yaw + 180] : yaws,
      // Nebeneinander parken; sonst neben, nicht mitten in der Zufahrt
      score: (s) => (last ? Math.hypot(s.x - last.x, s.z - last.z) * 0.6 : 0) + (land.flag(s.x, s.z) & FLAG.lane ? 2 : 0),
      ignore: FLAG.lane,
    });
    if (!spot) continue;
    site.put(model, spot, { color: rng.pick(CAR_COLORS) });
    last = spot;
  }
  if (homes > 0 && rng.chance(0.03)) site.put('auto-plane', site.open('auto-plane', 'drive', { yaws, margin: 0.3 }));
  if (homes > 0 && rng.chance(0.05)) site.put('wohnwagen', site.open('wohnwagen', 'drive', { yaws, margin: 0.4, ignore: 0 }));
  if (homes > 0 && rng.chance(0.09)) site.put('anhaenger', site.open('anhaenger', 'drive', { yaws, margin: 0.3 }));
}

/** Unter Dächern sieht das Luftbild nichts: Im Carport steht je Stellplatz oft ein Auto, längs zu der Seite, von der man hineinfährt. */
function parkUnderCarports({ yard, land, plan, rng }: Site): void {
  for (const { kind, footprint, baseY, eaveY } of yard.buildings) {
    if (kind !== 'structure' || eaveY - baseY < 2.1) continue;
    const [cx, cz] = middle(footprint);
    const turn = (axisOf(footprint) * Math.PI) / 180;
    const sides = [turn, turn + Math.PI / 2].map((a) => ({ a, u: [Math.sin(a), Math.cos(a)] as Vec }));
    const reach = ([ux, uz]: Vec) => { const s = footprint.map(([x, z]) => (x - cx) * ux + (z - cz) * uz); return [Math.min(...s), Math.max(...s)] as const; };
    const ways = sides.flatMap(({ a, u }, i) => {
      const [from, to] = reach(u);
      const [left, right] = reach(sides[1 - i]!.u);
      if (to - from < 4.6 || to - from > 9 || right - left < 2.6) return [];
      return [[to, a], [from, a + Math.PI]].flatMap(([end, yaw]) => {
        const [x, z] = [cx + u[0] * (end! + Math.sign(end!) * 1.5), cz + u[1] * (end! + Math.sign(end!) * 1.5)];
        return land.isPaved(x, z) && !(land.flag(x, z) & (FLAG.building | FLAG.fence | FLAG.hedge)) ? [{ u, v: sides[1 - i]!.u, mid: (from + to) / 2, left, right, yaw: yaw! }] : [];
      });
    });
    const way = ways[0];
    if (!way) continue;
    const bays = Math.min(Math.floor((way.right - way.left) / 2.6), 4);
    for (let k = 0; k < bays; k++) {
      if (!rng.chance(0.45)) continue;
      const across = way.left + ((k + 0.5) * (way.right - way.left)) / bays;
      const [x, z] = [cx + way.u[0] * way.mid + way.v[0] * across, cz + way.u[1] * way.mid + way.v[1] * across];
      const spot = { model: rng.weighted(CARS), x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round((way.yaw * 180) / Math.PI + (rng.chance(0.3) ? 180 : 0)) % 360 };
      plan.add({ ...spot, color: rng.pick(CAR_COLORS) }, 0.1);
    }
  }
}

/** Nur, was auf einem Luftbild an der Hauswand nicht zu erkennen ist */
function furnishWalls(site: Site): void {
  const { rng } = site;
  bins(site);
  if (rng.chance(0.42)) site.put('regentonne', site.against('regentonne', 'wall', { gap: 0.08 }));
  if (rng.chance(0.35)) site.put('gartenbank', site.against('gartenbank', 'wall', { gap: 0.1 }));
  if (rng.chance(0.3)) site.put('fahrrad', site.against('fahrrad', 'wall', { ground: 'paved', gap: 0.05, jitter: 6 }));
  if (rng.chance(0.3)) site.put('holzstapel', site.against('holzstapel', 'wall', { gap: 0.1 }));
  if (rng.chance(0.2)) site.put('schlauchwagen', site.against('schlauchwagen', 'wall', { gap: 0.1 }));
  pots(site, 1);
}

function bins(site: Site): void {
  const { rng } = site;
  // Tonnen an einer Wand abseits der Straßenseite, sonst am Zaun
  const count = rng.int(2, 3);
  const first = site.against('tonne', 'wall', { ground: 'any', score: (s) => Math.abs(site.toStreet(s)) * 0.1 }) ?? site.against('tonne', 'border');
  if (first) {
    site.put('tonne', first);
    const a = (first.yaw * Math.PI) / 180;
    for (let i = 1; i < count; i++) {
      const spot = { x: first.x + Math.cos(a) * 0.68 * i, z: first.z - Math.sin(a) * 0.68 * i, yaw: first.yaw + rng.range(-4, 4) };
      const model = i === 2 && rng.chance(0.25) ? 'tonne-gross' : 'tonne';
      if (site.fits({ model, ...spot }, 'any', -0.05, FLAG.item)) site.put(model, spot, { color: rng.pick(['#2f5b33', '#2b4d80', '#6b4a2e']) });
    }
  }
  if (rng.chance(0.75)) {
    site.put('briefkasten', site.against('briefkasten', 'border', { gap: 0.02, score: (s) => -site.toStreet(s) * 0.5 + (site.land.near(s.x, s.z, 1.2, FLAG.fence | FLAG.hedge) || site.land.isGreen(s.x, s.z) ? 0 : 3) }), {});
  }
}

function furnishHome(site: Site): void {
  const { rng } = site;
  const behind = (s: Spot) => Math.max(0, site.toStreet(s) + 3) * 0.7;

  bins(site);
  terrace(site, behind);

  if (rng.chance(0.42)) site.put('waeschespinne', site.open('waeschespinne', 'green', { margin: 0.3, score: (s) => behind(s) + site.fromHouse(s) * 0.12 }));
  if (rng.chance(0.05)) site.put('trampolin', site.open('trampolin', 'green', { margin: 0.6, score: behind }));
  if (rng.chance(0.16)) site.put('schaukel', site.open('schaukel', 'green', { margin: 0.6, score: behind }));
  if (rng.chance(0.18)) site.put('sandkasten', site.open('sandkasten', 'green', { margin: 0.3, score: (s) => behind(s) + site.fromHouse(s) * 0.1 }));
  if (rng.chance(0.1)) site.put('rutsche', site.open('rutsche', 'green', { margin: 0.6, score: behind }));
  // Schwimmbecken stehen nur dort, wo das Luftbild sie zeigt (pools.json, ergaenzungen.json).
  if (rng.chance(0.13)) site.put('gewaechshaus', site.against('gewaechshaus', 'border', { ground: 'green', gap: 0.5, score: behind }));
  if (rng.chance(0.36)) site.put('komposter', site.against('komposter', 'border', { ground: 'green', gap: 0.2, score: behind }));
  if (rng.chance(0.34)) {
    const count = rng.int(1, 3);
    const bed = site.against('hochbeet', 'border', { ground: 'green', gap: 0.7, score: behind });
    if (bed) {
      site.put('hochbeet', bed);
      const a = (bed.yaw * Math.PI) / 180;
      const gap = catalog['hochbeet']!.size[0] + 0.5;
      for (let i = 1; i < count; i++) {
        const spot = { ...bed, x: bed.x + Math.cos(a) * gap * i, z: bed.z - Math.sin(a) * gap * i };
        if (site.fits({ model: 'hochbeet', ...spot }, 'green', 0)) site.put('hochbeet', spot);
      }
    }
  }
  if (rng.chance(0.42)) {
    const model = rng.pick(['holzstapel', 'holzstapel', 'holzstapel-kurz']);
    const wall = rng.chance(0.5);
    site.put(model, site.against(model, wall ? 'wall' : 'border', { gap: 0.1, score: behind }));
    if (rng.chance(0.3)) site.put('hackstock', site.open('hackstock', 'green', { margin: 0.2, score: behind }));
  }
  if (rng.chance(0.42)) site.put('regentonne', site.against('regentonne', 'wall', { gap: 0.08 }));
  if (rng.chance(0.3)) site.put('gartenbank', site.against('gartenbank', 'wall', { gap: 0.1, score: behind }));
  if (rng.chance(0.24)) site.put('fahrrad', site.against('fahrrad', 'wall', { ground: 'paved', gap: 0.05, jitter: 6 }));
  if (rng.chance(0.1)) site.put('schubkarre', site.open('schubkarre', 'green', { margin: 0.2, score: behind }));
  if (rng.chance(0.13)) site.put('vogelhaus', site.open('vogelhaus', 'green', { margin: 0.2 }));
  if (rng.chance(0.08)) site.put('vogeltraenke', site.open('vogeltraenke', 'green', { margin: 0.2 }));
  if (rng.chance(0.06)) site.put('gartenzwerg', site.open('gartenzwerg', 'green', { margin: 0.2, score: (s) => -site.toStreet(s) * 0.3 }));
  if (rng.chance(0.03)) site.put('katzenfigur', site.open('katzenfigur', 'green', { margin: 0.2 }));
  if (rng.chance(0.1)) site.put('schlauchwagen', site.against('schlauchwagen', 'wall', { gap: 0.1, score: behind }));
  if (rng.chance(0.1)) site.put('feuerstelle', site.open('feuerstelle', 'green', { margin: 1, score: behind }));
  if (rng.chance(0.08)) site.put('trog', site.open('trog', 'green', { margin: 0.2, score: (s) => -site.toStreet(s) * 0.3 }));
  pots(site, 0);
}

function pots(site: Site, least: number): void {
  const { rng } = site;
  const count = rng.int(least, 4);
  for (let i = 0; i < count; i++) {
    const model = rng.pick(['kuebel', 'kuebel-grau', 'topf-klein', 'topfpflanze', 'topfpflanze-hoch', 'pflanzkasten', 'giesskanne', 'eimer']);
    site.put(model, site.against(model, 'wall', { gap: rng.range(0.05, 0.25), jitter: 40 }));
  }
}

/** Sitzplatz hinter dem Haus: Tisch, Stühle, oft Schirm und Grill */
function terrace(site: Site, behind: (s: Spot) => number): void {
  const { rng } = site;
  if (rng.chance(0.12)) return;
  const table = rng.weighted({ tisch: 60, bistro: 20, picknicktisch: 20 });
  const margin = table === 'tisch' ? 0.95 : 0.5;
  const axis = axisOf(site.main.footprint);
  const nearHouse = (s: Spot) => behind(s) + Math.abs(site.fromHouse(s) - 2.4) * 1.2;
  const yaws = [axis, axis + 90];
  const spot = site.open(table, 'paved', { margin, yaws, score: nearHouse }) ?? site.open(table, 'green', { margin, yaws, score: nearHouse });
  if (!spot || site.fromHouse(spot) > 9 || site.toStreet(spot) > 6) return;
  // Niemand sitzt vor der Motorhaube.
  if (site.plan.items.some((i) => i.model.startsWith('auto') && Math.hypot(i.x - spot.x, i.z - spot.z) < 4.5)) return;
  site.put(table, spot);
  const a = (spot.yaw * Math.PI) / 180;
  const at = (u: number, v: number): Vec => [spot.x + u * Math.cos(a) + v * Math.sin(a), spot.z - u * Math.sin(a) + v * Math.cos(a)];
  if (table === 'tisch') {
    const chair = rng.pick(['stuhl', 'stuhl', 'plastikstuhl']);
    const depth = catalog['tisch']!.size[2] / 2;
    for (const [u, side] of [[-0.42, 1], [0.42, 1], [-0.42, -1], [0.42, -1]] as const) {
      if (rng.chance(0.08)) continue;
      const [x, z] = at(u + rng.range(-0.05, 0.05), side * (depth + rng.range(0.15, 0.42)));
      // Stühle blicken zum Tisch
      site.put(chair, { x, z, yaw: spot.yaw + (side > 0 ? 180 : 0) + rng.range(-14, 14) });
    }
  }
  if (rng.chance(0.4)) {
    const [x, z] = at(catalog[table]!.size[0] / 2 + 0.45, 0);
    if (!(site.land.flag(x, z) & (FLAG.building | FLAG.fence | FLAG.hedge))) site.put(rng.pick(['schirm', 'schirm-zu', 'schirm-zu']), { x, z, yaw: spot.yaw });
  }
  const around = (s: Spot) => Math.abs(Math.hypot(s.x - spot.x, s.z - spot.z) - 2.6);
  // Der Gasgrill ist breiter als der Kugelgrill und sucht deshalb selbst seinen Platz.
  const grill = new Random(`grill ${site.yard.id}`).chance(0.35) ? 'grill-gas' : 'grill';
  if (rng.chance(0.4)) site.put(grill, site.open(grill, 'paved', { margin: 0.2, score: around }) ?? site.open(grill, 'green', { margin: 0.2, score: around }));
  const loungers = rng.chance(0.3) ? rng.int(1, 2) : 0;
  let last: Spot | null = null;
  for (let i = 0; i < loungers; i++) {
    const from: Spot = last ?? spot;
    const lounger: Spot | null = site.open('liege', 'green', { margin: 0.25, yaws: [last?.yaw ?? rng.range(0, 360)], score: (s) => Math.hypot(s.x - from.x, s.z - from.z) + behind(s) });
    site.put('liege', lounger);
    last = lounger;
  }
}

function furnishFarm(site: Site): void {
  const { rng } = site;
  const axis = axisOf(site.main.footprint);
  const yaws = [axis, axis + 90, axis + 180, axis + 270];
  if (rng.chance(0.6)) site.put('traktor', site.open('traktor', 'drive', { yaws, margin: 0.4 }));
  if (rng.chance(0.55)) site.put('kipper', site.open('kipper', 'drive', { yaws, margin: 0.4 }));
  if (rng.chance(0.45)) site.put('wassertank', site.against('wassertank', 'wall', { gap: 0.2 }));
  if (rng.chance(0.5)) site.put('paletten', site.against('paletten', 'wall', { gap: 0.2, jitter: 8 }));
  if (rng.chance(0.5)) site.put('holzstapel', site.against('holzstapel', 'wall', { gap: 0.1 }));
  if (rng.chance(0.35)) site.put('fass', site.against('fass', 'wall', { gap: 0.2 }));
  if (rng.chance(0.3)) site.put('reifen', site.against('reifen', 'wall', { gap: 0.1 }));
  if (rng.chance(0.55)) baleRow(site, rng.pick(['siloballen', 'siloballen', 'heuballen']), rng.int(4, 11));
}

/** Ballen in einer Reihe am Rand des Hofs, hinter dem Haus und nie vorn an der Straße */
function baleRow(site: Site, model: string, count: number): void {
  const first = site.against(model, 'border', { gap: 0.6, score: (s) => Math.max(0, site.toStreet(s)) });
  if (!first) return;
  const a = (first.yaw * Math.PI) / 180;
  const pitch = catalog[model]!.size[0] + 0.06;
  for (let i = 0; i < count; i++) {
    const spot = { x: first.x + Math.cos(a) * pitch * i, z: first.z - Math.sin(a) * pitch * i, yaw: first.yaw + site.rng.range(-3, 3) };
    if (site.toStreet(spot) > 0 || !site.fits({ model, ...spot }, 'any', -0.05)) break;
    site.plan.add(paint({ model, ...spot }, site.yard.id));
  }
}

function furnishBusiness(site: Site): void {
  const { rng } = site;
  for (let i = rng.int(1, 3); i > 0; i--) site.put('paletten', site.against('paletten', 'wall', { gap: 0.2, jitter: 6 }));
  if (rng.chance(0.4)) site.put('wassertank', site.against('wassertank', 'wall', { gap: 0.2 }));
  for (let i = rng.int(1, 2); i > 0; i--) site.put('tonne-gross', site.against('tonne-gross', 'wall', { gap: 0.1 }));
  if (rng.chance(0.3)) site.put('radstaender', site.against('radstaender', 'wall', { gap: 0.3, ground: 'paved' }));
  if (rng.chance(0.4)) site.put('kuebel-grau', site.against('kuebel-grau', 'wall', { gap: 0.2 }));
}

function furnishPublic(site: Site): void {
  const { rng } = site;
  for (let i = rng.int(2, 5); i > 0; i--) {
    const bench = site.against('parkbank', rng.chance(0.5) ? 'border' : 'wall', { gap: 0.4 });
    if (site.put('parkbank', bench) && bench && rng.chance(0.5)) {
      const a = (bench.yaw * Math.PI) / 180;
      const bin = { x: bench.x + Math.cos(a) * 1.4, z: bench.z - Math.sin(a) * 1.4, yaw: bench.yaw };
      if (site.fits({ model: 'abfallkorb', ...bin }, 'any', 0)) site.put('abfallkorb', bin);
    }
  }
  if (rng.chance(0.6)) site.put('radstaender', site.against('radstaender', 'wall', { gap: 0.4, ground: 'paved' }));
  if (rng.chance(0.4)) site.put('schaukasten', site.against('schaukasten', 'border', { gap: 0.3, score: (s) => -site.toStreet(s) }));
}

const area = (b: Building): number => Math.abs(ringArea(b.footprint));
const distance = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function middle(ring: readonly Vec[]): Vec {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
}

/** Drehung in Grad, bei der ein Teil längs zur längsten Wand steht */
function axisOf(ring: readonly Vec[]): number {
  let best = 0;
  let yaw = 0;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(bx - ax, bz - az);
    if (length > best) {
      best = length;
      yaw = facing(bx - ax, bz - az);
    }
  });
  return yaw;
}

/** Linien nach 60-m-Feldern, damit nicht jeder Hof alle Straßen prüft */
function lineIndex(lines: readonly Vec[][]): (at: Vec) => Vec[][] {
  const SIZE = 60;
  const cells = new Map<string, Set<Vec[]>>();
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const segment = [a, b];
      const count = Math.ceil(distance(a, b) / 20) || 1;
      for (let k = 0; k <= count; k++) {
        const key = `${Math.floor((a[0] + ((b[0] - a[0]) * k) / count) / SIZE)}_${Math.floor((a[1] + ((b[1] - a[1]) * k) / count) / SIZE)}`;
        let cell = cells.get(key);
        if (!cell) cells.set(key, (cell = new Set()));
        cell.add(segment);
      }
    }
  }
  return ([x, z]) => {
    const found = new Set<Vec[]>();
    const [cx, cz] = [Math.floor(x / SIZE), Math.floor(z / SIZE)];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const s of cells.get(`${cx + i}_${cz + j}`) ?? []) found.add(s);
    return [...found];
  };
}

function directionTo(from: Vec, lines: readonly Vec[][]): Vec {
  let best = Infinity;
  let to: Vec = [0, 1];
  for (const [a, b] of lines as [Vec, Vec][]) {
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.min(1, Math.max(0, ((from[0] - a[0]) * dx + (from[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const [px, pz] = [a[0] + dx * t - from[0], a[1] + dz * t - from[1]];
    const d = Math.hypot(px, pz);
    if (d < best && d > 0.1) {
      best = d;
      to = [px / d, pz / d];
    }
  }
  return to;
}

/** Hält den Streifen vor Straßenfassaden frei. Muss vor furnishYards laufen. */
export function keepFacadesClear(plan: Plan): void {
  const streets = lineIndex(plan.land.roads.filter(isStreet).map((r) => r.line.map(flat)));
  for (const yard of plan.land.yards) {
    if (!isHome(yard)) continue;
    for (const b of yard.buildings) {
      if (b.kind !== 'building' || !b.use.startsWith('31001_1')) continue;
      const street = directionTo(middle(b.footprint), streets(middle(b.footprint)));
      walkRing(b.footprint, 0.5, (x, z, nx, nz) => {
        if (nx * street[0] + nz * street[1] > 0.6) plan.land.stroke([[x, z], [x + nx * FRONT_CLEAR, z + nz * FRONT_CLEAR]], 0.3, FLAG.keep);
      });
    }
  }
}
