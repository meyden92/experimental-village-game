import { readFileSync } from 'node:fs';
import { catalog } from '../../src/props/format.ts';
import type { Road } from '../../src/world/schema.ts';
import { FLAG, flat, isStreet, type Land, type Vec } from './land.ts';
import { along, facing, type Item, type Plan } from './plan.ts';
import { Random } from './random.ts';
import { CAR_COLORS, middle } from './yards.ts';
import { vary } from './variety.ts';
import { spanWires } from './wires.ts';

export interface OsmObject {
  kind: string;
  points: Vec[];
  name?: string;
  tags?: Record<string, string>;
}

/** Punkt an einer Straße: Lage, Richtung der Linie, halbe Fahrbahn und Gehwege */
interface Along {
  x: number;
  z: number;
  ux: number;
  uz: number;
}

const LAMP_SPACING = 38;
const DELINEATOR_SPACING = 50;
const MAIN = new Set(['secondary', 'tertiary']);
const BLOCKED = FLAG.building | FLAG.road | FLAG.lane | FLAG.item | FLAG.fence | FLAG.trunk | FLAG.keep;

/** Laternen, Schilder, Haltestellen, Masten und Kästen an allen Straßen. */
export function furnishStreets(plan: Plan, isSurveyed: (x: number, z: number) => boolean, hasCars: (x: number, z: number) => boolean): void {
  const { land } = plan;
  const osm = JSON.parse(readFileSync('data/props/osm.json', 'utf8')) as OsmObject[];
  const streets = land.roads.filter(isStreet).map((road) => new Street(road));
  const houses = houseIndex(land);
  placeStops(plan, osm, streets);
  placeMapped(plan, osm, streets);
  placeJunctions(plan, streets, houses);
  placeTownSigns(plan, streets, houses, osm);
  for (const street of streets) {
    placeLamps(plan, street, houses);
    placeDelineators(plan, street, houses);
    parkAlong(plan, street, houses, (x, z) => isSurveyed(x, z) || hasCars(x, z));
    if (street.road.bridge) railings(plan, street);
  }
  placeTracks(plan, land);
  spanWires(plan, osm);
}

class Street {
  readonly road: Road;
  readonly line: Vec[];
  readonly length: number;

  constructor(road: Road) {
    this.road = road;
    this.line = road.line.map(flat);
    this.length = this.line.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - this.line[i]![0], p[1] - this.line[i]![1]), 0);
  }

  at(distance: number): Along {
    let rest = Math.max(0, distance);
    for (let i = 1; i < this.line.length; i++) {
      const [ax, az] = this.line[i - 1]!;
      const [bx, bz] = this.line[i]!;
      const length = Math.hypot(bx - ax, bz - az);
      if (rest <= length || i === this.line.length - 1) {
        const t = length > 0 ? Math.min(1, rest / length) : 0;
        return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, ux: (bx - ax) / (length || 1), uz: (bz - az) / (length || 1) };
      }
      rest -= length;
    }
    throw new Error('leere Straße');
  }

  /** Abstand von der Mitte bis hinter den Bordstein; side 1: rechts, -1: links in Linienrichtung */
  edge(side: number): number {
    const walk = this.road.sidewalk?.[side > 0 ? 1 : 0] ?? 0;
    // Laternen und Schilder stehen am hinteren Rand des Gehwegs, sonst 0,5 m neben der Fahrbahn.
    return this.road.width / 2 + (walk > 0.6 ? walk + 0.1 : 0.5);
  }

  closest(x: number, z: number): { distance: number; along: number; side: number } {
    let best = { distance: Infinity, along: 0, side: 1 };
    let done = 0;
    for (let i = 1; i < this.line.length; i++) {
      const [ax, az] = this.line[i - 1]!;
      const [bx, bz] = this.line[i]!;
      const [dx, dz] = [bx - ax, bz - az];
      const length = Math.hypot(dx, dz);
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (length * length || 1)));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best.distance) best = { distance: d, along: done + t * length, side: dx * (z - az) - dz * (x - ax) >= 0 ? 1 : -1 };
      done += length;
    }
    return best;
  }
}

/** Rechts der Linienrichtung (u) liegt (-uz, ux), weil z nach Süden zeigt. */
const beside = ({ x, z, ux, uz }: Along, side: number, offset: number): Vec => [x - uz * side * offset, z + ux * side * offset];

/** Steht hier noch nichts? Kleine Teile brauchen nur ihre eigene Zelle. */
function isFree(plan: Plan, item: Item, blocked = BLOCKED, margin = 0): boolean {
  let ok = true;
  plan.footprint(item, margin, (x, z) => {
    if (ok && plan.land.flag(x, z) & blocked) ok = false;
  });
  return ok;
}

/** Abstand von Laternen, Masten und Schildern zu einem Stamm oder Strauch, in m */
const TRUNK_GAP = 1.6;

/**
 * Stellt etwas an den Straßenrand. Ist die Stelle belegt, rückt es entlang der Straße weiter,
 * zuerst wenig, dann bis `slide` m.
 */
function putBeside(
  plan: Plan,
  street: Street,
  model: string,
  distance: number,
  side: number,
  { slide = 8, offset = 0, look = 'road' as 'road' | 'back' | 'against' | 'with', color = undefined as string | undefined } = {},
): Item | null {
  const pole = Math.min(catalog[model]!.size[0], catalog[model]!.size[2]) < 1.2 || catalog[model]!.size[1] > 1.8;
  for (let d = 0; d <= slide; d += 1) {
    for (const s of d === 0 ? [0] : [d, -d]) {
      const t = distance + s;
      if (t < 0 || t > street.length) continue;
      const p = street.at(t);
      const [x, z] = beside(p, side, street.edge(side) + offset);
      const toRoad: Vec = [p.uz * side, -p.ux * side];
      const [fx, fz] =
        look === 'road' ? toRoad : look === 'back' ? [-toRoad[0], -toRoad[1]] : look === 'with' ? [p.ux, p.uz] : [-p.ux, -p.uz];
      const item: Item = { model, x, z, yaw: facing(fx, fz) };
      if (color) item.color = color;
      // Bei Masten und Schildern zählt der Fuß, nicht der Ausleger.
      const ok = pole
        ? !plan.land.near(x, z, 0.3, BLOCKED & ~FLAG.road) && !plan.land.near(x, z, TRUNK_GAP, FLAG.trunk) && !roadUnder(plan.land, x, z, street)
        : isFree(plan, item, BLOCKED & ~FLAG.road);
      if (!ok) continue;
      if (pole) {
        plan.items.push(item);
        plan.land.stroke([[x - 0.01, z], [x + 0.01, z]], 0.15, FLAG.item);
      } else plan.add(item);
      return item;
    }
  }
  return null;
}

/** Trifft die Stelle die Fahrbahn einer anderen Straße? */
function roadUnder(land: Land, x: number, z: number, street: Street): boolean {
  if (!(land.flag(x, z) & FLAG.road)) return false;
  const own = street.closest(x, z).distance;
  return own > street.road.width / 2 + Math.max(...(street.road.sidewalk ?? [0])) + 0.3 || own < street.road.width / 2 + 0.2 || land.className(x, z) === 'asphalt' && own > street.road.width / 2 + 2.2;
}

function houseIndex(land: Land): (x: number, z: number, r: number) => boolean {
  const cells = Map.groupBy(land.buildings.filter((b) => b.use.startsWith('31001_1')).map((b) => middle(b.footprint)), ([x, z]) => `${Math.floor(x / 50)}_${Math.floor(z / 50)}`);
  return (x, z, r) => {
    const n = Math.ceil(r / 50);
    const [cx, cz] = [Math.floor(x / 50), Math.floor(z / 50)];
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) if (cells.get(`${cx + i}_${cz + j}`)?.some(([hx, hz]) => Math.hypot(hx - x, hz - z) < r)) return true;
    }
    return false;
  };
}

type Houses = ReturnType<typeof houseIndex>;

const nearest = (streets: readonly Street[], x: number, z: number) =>
  streets.map((street) => ({ street, ...street.closest(x, z) })).sort((a, b) => a.distance - b.distance)[0];

/** Haltestellen aus OpenStreetMap, die es dort nicht gibt (Ortskenntnis von Dennis, 27.12.2026) */
const NO_STOP: readonly Vec[] = [[-416.87, -401.01]];

/** Haltestellen stehen, wo OpenStreetMap sie zeigt, Wartehäuschen nur wo eines eingetragen ist. */
function placeStops(plan: Plan, osm: readonly OsmObject[], streets: readonly Street[]): void {
  for (const { kind, points, tags } of osm) {
    if (kind !== 'bus_stop' || !plan.land.has(...points[0]!)) continue;
    const [x, z] = points[0]!;
    if (NO_STOP.some(([nx, nz]) => Math.hypot(nx - x, nz - z) < 2)) continue;
    const hit = nearest(streets, x, z);
    if (!hit || hit.distance > 25) continue;
    const sign = putBeside(plan, hit.street, 'haltestelle', hit.along, hit.side, { slide: 12, look: 'against' });
    if (!sign) continue;
    if (tags?.['shelter'] === 'yes') {
      const depth = catalog['wartehaus']!.size[2] / 2;
      putBeside(plan, hit.street, 'wartehaus', hit.along + 3, hit.side, { slide: 14, offset: depth + 0.3 });
    } else if (tags?.['bench'] === 'yes') putBeside(plan, hit.street, 'parkbank', hit.along + 2.5, hit.side, { offset: 0.6 });
    putBeside(plan, hit.street, 'abfallkorb', hit.along + 1.2, hit.side, { slide: 4 });
  }
}

/** Alles Übrige, dessen Ort in OpenStreetMap steht */
function placeMapped(plan: Plan, osm: readonly OsmObject[], streets: readonly Street[]): void {
  const { land } = plan;
  for (const { kind, points } of osm) {
    const [x, z] = points[0]!;
    if (!land.has(x, z)) continue;
    const hit = nearest(streets, x, z);
    const byRoad = (model: string, options = {}) => hit && hit.distance < 30 && putBeside(plan, hit.street, model, hit.along, hit.side, options);
    const look = hit ? facing(...towards([x, z], hit.street)) : 0;
    if (kind === 'fire_hydrant') byRoad('schild-hydrant', { slide: 6, offset: 0.1 });
    else if (kind === 'post_box') byRoad('briefkasten-gelb', { slide: 6 });
    else if (kind === 'bench') putFree(plan, { model: 'parkbank', x, z, yaw: look });
    else if (kind === 'power_pole') putFree(plan, { model: 'holzmast', x, z, yaw: look });
    else if (kind === 'recycling') {
      const u = (look * Math.PI) / 180;
      for (const k of [-1, 0, 1]) putFree(plan, { model: 'glascontainer', x: x + Math.cos(u) * k * 1.7, z: z - Math.sin(u) * k * 1.7, yaw: look });
    } else if (kind === 'transformer') putFree(plan, { model: 'kasten-gross', x, z, yaw: look });
    else if (kind === 'bicycle_parking') putFree(plan, { model: 'radstaender', x, z, yaw: look });
  }
}

function towards([x, z]: Vec, street: Street): Vec {
  const { along } = street.closest(x, z);
  const p = street.at(along);
  return [p.x - x, p.z - z];
}

/** Stellt etwas an einen festen Ort und weicht höchstens 3 m aus. */
function putFree(plan: Plan, item: Item): boolean {
  const pole = catalog[item.model]!.size[1] > 5;
  for (let r = 0; r <= 3; r += 0.5) {
    for (let k = 0; k < (r === 0 ? 1 : 8); k++) {
      const at = { ...item, x: item.x + Math.cos((k * Math.PI) / 4) * r, z: item.z + Math.sin((k * Math.PI) / 4) * r };
      if (pole ? plan.land.near(at.x, at.z, 0.4, BLOCKED) : !isFree(plan, at)) continue;
      if (pole) {
        plan.items.push(at);
        plan.land.stroke([[at.x - 0.01, at.z], [at.x + 0.01, at.z]], 0.2, FLAG.item);
      } else plan.add(at);
      return true;
    }
  }
  return false;
}

/** Straßennamen, Vorfahrt und Zone 30 an den Einmündungen */
function placeJunctions(plan: Plan, streets: readonly Street[], houses: Houses): void {
  const named = streets.filter((s) => s.road.name);
  const cells = new Map<string, Street[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 40)}_${Math.floor(z / 40)}`;
  for (const street of named) {
    const seen = new Set<string>();
    for (let t = 0; t <= street.length; t += 10) {
      const p = street.at(t);
      seen.add(key(p.x, p.z));
    }
    for (const k of seen) cells.set(k, [...(cells.get(k) ?? []), street]);
  }
  const done: Vec[] = [];
  const limits = new Set<string>();
  for (const street of named) {
    for (const end of [0, 1]) {
      const [x, z] = end === 0 ? street.line[0]! : street.line.at(-1)!;
      if (done.some(([a, b]) => Math.hypot(a - x, b - z) < 12)) continue;
      const around = [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(key(x + i * 40, z + j * 40)) ?? []));
      const main = [...new Set(around)]
        .filter((s) => s.road.name !== street.road.name)
        .map((s) => ({ street: s, ...s.closest(x, z) }))
        .filter((s) => s.distance < 2)
        .sort((a, b) => b.street.road.width - a.street.road.width)[0];
      if (!main) continue;
      done.push([x, z]);
      const rng = new Random(`kreuzung ${x.toFixed(0)} ${z.toFixed(0)}`);
      const inTown = houses(x, z, 70);

      // Von der Kreuzung aus in die Nebenstraße hinein
      const p = street.at(end === 0 ? Math.min(3, street.length) : Math.max(0, street.length - 3));
      const [ux, uz] = end === 0 ? [p.ux, p.uz] : [-p.ux, -p.uz];
      const across = main.street.at(main.along);
      const mainHalf = main.street.edge(1);
      const sideHalf = street.edge(1);
      const inTown30 = !MAIN.has(street.road.cls);

      nameSign: for (const s of rng.chance(0.5) ? [1, -1] : [-1, 1]) {
        for (const extra of [0.3, 0.9, 1.6, 2.4]) {
          const sx = x + ux * (mainHalf + extra) - uz * s * (sideHalf + extra * 0.6);
          const sz = z + uz * (mainHalf + extra) + ux * s * (sideHalf + extra * 0.6);
          if (plan.land.near(sx, sz, 0.3, BLOCKED & ~FLAG.road) || plan.land.className(sx, sz) === 'asphalt') continue;
          plan.items.push({ model: 'strassenname', x: sx, z: sz, yaw: facing(across.ux, across.uz) });
          plan.land.stroke([[sx - 0.01, sz], [sx + 0.01, sz]], 0.15, FLAG.item);
          // Jedes Schild liegt in Richtung seiner Straße; lesbar von beiden Seiten.
          plan.signs.push({ kind: 'strasse', x: sx, z: sz, yaw: facing(-across.uz, across.ux), text: main.street.road.name! });
          plan.signs.push({ kind: 'strasse', x: sx, z: sz, yaw: facing(-uz, ux), text: street.road.name! });
          break nameSign;
        }
      }
      const into = (t: number) => (end === 0 ? t : street.length - t);
      // Fahrtrichtung zur Kreuzung hin: rechts ist bei end=1 die rechte Seite der Linie.
      const arriving = end === 1 ? 1 : -1;
      if (MAIN.has(main.street.road.cls) || main.street.road.width > street.road.width + 1) {
        const model = rng.chance(0.07) ? 'schild-stop' : 'schild-vorfahrt-achten';
        putBeside(plan, street, model, into(mainHalf + 2.5), arriving, { slide: 5, look: end === 1 ? 'against' : 'with' });
      }
      if (inTown && inTown30 && MAIN.has(main.street.road.cls)) {
        const model = street.road.cls === 'living_street' ? 'schild-spielstrasse' : 'schild-zone30';
        // Für alle, die einbiegen
        putBeside(plan, street, model, into(mainHalf + 11), -arriving, { slide: 6, look: end === 1 ? 'with' : 'against' });
      }
      if (inTown && MAIN.has(main.street.road.cls) && rng.chance(0.45)) {
        const id = `${main.street.road.id} ${Math.floor(main.along / 350)}`;
        if (!limits.has(id)) {
          limits.add(id);
          putBeside(plan, main.street, 'schild-vorfahrtstrasse', main.along - 25, 1, { slide: 10, look: 'against' });
        }
      }
      if (inTown && rng.chance(0.4)) putBeside(plan, street, rng.pick(['kasten-klein', 'kasten-klein', 'kasten-gross']), into(mainHalf + rng.range(5, 14)), rng.pick([1, -1]), { slide: 8, offset: 0.3 });
      if (inTown && rng.chance(0.07)) putBeside(plan, street, 'streukiste', into(mainHalf + 9), rng.pick([1, -1]), { slide: 8, offset: 0.4 });
    }
  }
}

/** Ortstafeln, wo eine größere Straße die letzten Häuser verlässt */
function placeTownSigns(plan: Plan, streets: readonly Street[], houses: Houses, osm: readonly OsmObject[]): void {
  const places = osm.filter((o) => o.kind === 'bus_stop' && o.name?.includes(', ')).map((o) => ({ at: o.points[0]!, name: o.name!.split(', ')[0]! }));
  const done: Vec[] = [];
  for (const street of streets) {
    if (!MAIN.has(street.road.cls) && street.road.width < 5) continue;
    if (!street.road.name) continue;
    let built: boolean | null = null;
    for (let t = 0; t <= street.length; t += 10) {
      const p = street.at(t);
      const now = houses(p.x, p.z, 55);
      if (built !== null && now !== built) {
        const out = now ? -1 : 1;
        const far = street.at(t + out * 110);
        const deep = street.at(t - out * 90);
        const reach = t + out * 110 > 0 && t + out * 110 < street.length;
        if (reach && !houses(far.x, far.z, 90) && houses(deep.x, deep.z, 60) && done.every(([x, z]) => Math.hypot(x - p.x, z - p.z) > 250)) {
          // Rechts für alle, die in den Ort hineinfahren
          const side = out > 0 ? -1 : 1;
          const sign = putBeside(plan, street, 'ortstafel', t, side, { slide: 12, offset: 0.7, look: out > 0 ? 'with' : 'against' });
          const name = places.toSorted((a, b) => Math.hypot(a.at[0] - p.x, a.at[1] - p.z) - Math.hypot(b.at[0] - p.x, b.at[1] - p.z))[0]?.name;
          if (sign && name) plan.signs.push({ kind: 'ort', x: sign.x, z: sign.z, yaw: sign.yaw, text: name });
          done.push([p.x, p.z]);
        }
      }
      built = now;
    }
  }
}

function placeLamps(plan: Plan, street: Street, houses: Houses): void {
  if (!street.road.name || street.length < 20) return;
  const rng = new Random(`laternen ${street.road.name}`);
  const side = rng.chance(0.5) ? 1 : -1;
  const model = MAIN.has(street.road.cls) ? 'laterne' : new Random(`laternenart ${street.road.name}`).weighted({ 'laterne-alt': 42, laterne: 22, 'laterne-pilz': 36 });
  for (let t = LAMP_SPACING / 3; t < street.length - 4; t += LAMP_SPACING) {
    const p = street.at(t);
    if (!houses(p.x, p.z, 45)) continue;
    if (!putBeside(plan, street, model, t, side, { slide: 7 })) putBeside(plan, street, model, t, -side, { slide: 7 });
  }
}

/** Leitpfosten außerhalb des Ortes, gegenüberliegend */
function placeDelineators(plan: Plan, street: Street, houses: Houses): void {
  if (street.road.width < 4.8 || street.length < 60) return;
  for (let t = DELINEATOR_SPACING / 2; t < street.length; t += DELINEATOR_SPACING) {
    const p = street.at(t);
    if (houses(p.x, p.z, 70)) continue;
    for (const side of [1, -1]) putBeside(plan, street, 'leitpfosten', t, side, { slide: 3, look: side > 0 ? 'against' : 'with' });
  }
}

/** Einzelne Autos am Straßenrand in Wohnstraßen */
function parkAlong(plan: Plan, street: Street, houses: Houses, isSurveyed: (x: number, z: number) => boolean): void {
  if (MAIN.has(street.road.cls) || !street.road.name || street.road.width < 5) return;
  const rng = new Random(`parken ${street.road.id}`);
  for (let t = rng.range(12, 60); t < street.length - 14; t += rng.range(35, 130)) {
    const side = rng.chance(0.75) ? 1 : -1;
    const p = street.at(t);
    if (!houses(p.x, p.z, 35) || isSurveyed(p.x, p.z)) continue;
    const [x, z] = beside(p, side, street.road.width / 2 - 1.05);
    const model = rng.pick(['auto-kompakt', 'auto-kombi', 'auto-klein', 'auto-suv']);
    const item: Item = { model, x, z, yaw: facing(p.ux * side, p.uz * side) + rng.range(-1, 1), color: rng.pick(CAR_COLORS) };
    // Vor Einfahrten und Einmündungen parkt niemand.
    const [ox, oz] = beside(p, side, street.edge(side) + 1.4);
    const clear = [-3, -1.5, 0, 1.5, 3].every((d) => !(plan.land.flag(ox + p.ux * d, oz + p.uz * d) & (FLAG.lane | FLAG.road)) && !plan.land.isPaved(ox + p.ux * d, oz + p.uz * d));
    if (clear && isFree(plan, item, BLOCKED & ~FLAG.road)) plan.add(vary(item, 'strasse'));
  }
}

function railings(plan: Plan, street: Street): void {
  for (const side of [1, -1]) {
    const offset = street.road.width / 2 + Math.max(0.15, (street.road.sidewalk?.[side > 0 ? 1 : 0] ?? 0) - 0.1);
    const width = catalog['gelaender']!.size[0];
    const count = Math.max(1, Math.round(street.length / width));
    for (let i = 0; i < count; i++) {
      // Das Modell läuft wie ein Zaunfeld von seinem Anfang aus.
      const p = street.at((i * street.length) / count);
      const [x, z] = beside(p, side, offset);
      plan.items.push({ model: 'gelaender', x, z, yaw: along(p.ux, p.uz) });
    }
  }
}

/** Schilder am Anfang von Feldwegen und Radwegen */
function placeTracks(plan: Plan, land: Land): void {
  for (const road of land.roads) {
    if (road.cls !== 'track' && road.cls !== 'cycleway') continue;
    const rng = new Random(`weg ${road.id}`);
    const track = new Street(road);
    if (track.length < 40 || !rng.chance(road.cls === 'track' ? 0.35 : 1)) continue;
    for (const end of [0, 1]) {
      const [x, z] = end === 0 ? track.line[0]! : track.line.at(-1)!;
      if (!land.near(x, z, 3, FLAG.road)) continue;
      const [t, side, look] = end === 0 ? ([7, 1, 'against'] as const) : ([track.length - 7, -1, 'with'] as const);
      putBeside(plan, track, road.cls === 'track' ? 'schild-landwirtschaft' : 'schild-radweg', t, side, { slide: 5, look });
      break;
    }
  }
}
