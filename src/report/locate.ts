import * as THREE from 'three/webgpu';
import landmarks from '../../data/landmarks.json' with { type: 'json' };
import yardPlants from '../../tools/yard/plants/layout.json' with { type: 'json' };
import type { App } from '../core/app.ts';
import { catalog, expandFence, expandItem, type TileProps } from '../props/format.ts';
import { GROUND_PIXELS, gameToUtm, TILE_SIZE, tileAt, tileId } from '../world/grid.ts';
import type { TileData } from '../world/layer.ts';
import type { Building, Hedge } from '../world/schema.ts';
import type { Nearby, Pin, Vector } from './format.ts';

/** So weit (m) um den Pin steht alles in der Meldung, höchstens so viele Einträge */
const REACH = 3;
const MOST = 12;
/** So nah (m) am Pin muss etwas sein, um als getroffen zu gelten */
const HIT = 0.35;
const COLLIDER_REACH = 0.25;
/** So nah (m) liegt die gezeichnete Wand am Kollisionskörper des Hauses. */
const TOUCH = 0.1;
/** Auf dem Boden (m) */
const FLAT = 0.12;
/** Was flach auf dem Boden liegt, gilt dort trotzdem als getroffen. */
const LIES_FLAT = 0.25;

const GROUND: Record<string, string> = {
  building: 'Boden am Haus', asphalt: 'Asphalt', paving: 'Pflaster', gravel: 'Kies', soil: 'Erde', field: 'Acker',
  bed: 'Beet', forest: 'Waldboden', lawn: 'Rasen', meadow: 'Wiese', water: 'Wasser',
};
const TREES = { deciduous: 'Laubbaum', conifer: 'Nadelbaum', shrub: 'Strauch', unknown: 'Baum' };
/** Grundstücke und Straßen liegen fast überall, sie benennen den Pin nur, wenn sonst nichts passt. */
const BACKDROP = new Set<Nearby['kind']>(['plot', 'road', 'water']);

type Point = readonly number[];

/** x und z eines Punkts, der zwei oder drei Zahlen hat */
const flat = (p: Point): [number, number] => (p.length === 3 ? [p[0]!, p[2]!] : [p[0]!, p[1]!]);

export function distanceToLine(line: readonly Point[], x: number, z: number, closed = false): number {
  let best = Infinity;
  const count = closed ? line.length : line.length - 1;
  for (let i = 0; i < count; i++) {
    const [ax, az] = flat(line[i]!);
    const [bx, bz] = flat(line[(i + 1) % line.length]!);
    const [dx, dz] = [bx - ax, bz - az];
    const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

/** 0 im Inneren, sonst der Abstand zum Rand */
export function distanceToRing(ring: readonly Point[], x: number, z: number): number {
  let inside = false;
  ring.forEach((p, i) => {
    const [ax, az] = flat(p);
    const [bx, bz] = flat(ring[(i + 1) % ring.length]!);
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  });
  return inside ? 0 : distanceToLine(ring, x, z, true);
}

const round = (n: number, digits = 2) => Number(n.toFixed(digits));
export const vector = (v: THREE.Vector3, digits = 3): Vector => [round(v.x, digits), round(v.y, digits), round(v.z, digits)];

const addressOf = ({ street, number }: Building): string | null => (street ? [street, number].filter(Boolean).join(' ') : null);

function buildingLabel(b: Building): string {
  const landmark = (landmarks as Record<string, string>)[b.id];
  return landmark ?? `${b.kind === 'structure' ? 'Überdachung' : 'Gebäude'}${addressOf(b) ? ` ${addressOf(b)}` : ''}`;
}

/** Alles aus den Daten einer Kachel, was höchstens REACH vom Punkt entfernt ist */
export function nearbyInTile({ entry, tile }: Pick<TileData, 'entry' | 'tile'>, [x, y, z]: Vector): Nearby[] {
  const found: Nearby[] = [];
  const file = `tiles/${entry.id}/tile.json`;
  const add = (item: Nearby) => {
    if (item.distance <= REACH) found.push({ ...item, distance: round(Math.max(0, item.distance)) });
  };
  tile.buildings.forEach((b, i) => {
    add({
      kind: 'building', id: b.id, label: buildingLabel(b), distance: distanceToRing(b.footprint, x, z), source: `${file} buildings[${i}]`,
      data: { address: addressOf(b), use: b.use, roof: b.roof, baseY: b.baseY, eaveY: b.eaveY, ridgeY: b.ridgeY, storeys: b.storeys },
    });
  });
  for (const t of tile.trees) {
    // Der Bestand je Block setzt Bäume um, deshalb zählt die Lage und nicht die Nummer in der Datei.
    const above = Math.max(0, y - t.y - t.h);
    add({
      kind: 'tree', id: `${t.type} ${round(t.x)}, ${round(t.z)}`, label: TREES[t.type],
      distance: Math.hypot(Math.max(0, Math.hypot(t.x - x, t.z - z) - t.r), above), source: `${file} trees`, data: { ...t },
    });
  }
  for (const h of tile.hedges) {
    const across = Math.max(0, distanceToLine(h.line, x, z) - h.w / 2);
    add({ kind: 'hedge', id: (h as Hedge).leaf ?? 'hecke', label: 'Hecke', distance: across, source: `${file} hedges`, data: { ...h } });
  }
  for (const r of tile.roads) {
    add({
      kind: 'road', id: r.id, label: r.name ?? 'Weg ohne Namen', distance: distanceToLine(r.line, x, z) - r.width / 2, source: `${file} roads`,
      data: { cls: r.cls, width: r.width, surface: r.surface, sidewalk: r.sidewalk ?? null },
    });
  }
  for (const p of tile.plots) {
    if (distanceToRing(p.ring, x, z) === 0) add({ kind: 'plot', id: p.id, label: 'Grundstück', distance: 0, source: `${file} plots`, data: { use: p.use ?? null } });
  }
  for (const w of tile.waters) {
    const distance = w.kind === 'line' ? distanceToLine(w.line, x, z) - w.width / 2 : distanceToRing(w.ring, x, z);
    add({ kind: 'water', id: w.id, label: 'Gewässer', distance, source: `${file} waters` });
  }
  return found;
}

/** Gegenstände, Zäune und Schilder aus public/props/ */
export function nearbyProps(id: string, props: TileProps, [x, , z]: Vector): Nearby[] {
  const found: Nearby[] = [];
  const file = `public/props/${id}.json`;
  props.items.forEach((row, i) => {
    const { model, x: px, z: pz, yaw, scale, color } = expandItem(props, row);
    const [w = 1, h = 1, d = 1] = catalog[model]?.size ?? [];
    // Abstand zum gedrehten Grundriss
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const [dx, dz] = [x - px, z - pz];
    const across = Math.max(0, Math.abs(dx * c - dz * s) - (w * scale) / 2);
    const along = Math.max(0, Math.abs(dx * s + dz * c) - (d * scale) / 2);
    const distance = Math.hypot(across, along);
    if (distance > REACH) return;
    found.push({
      kind: 'prop', id: model, label: model, distance: round(distance), source: `${file} items[${i}]`,
      data: { x: px, z: pz, yaw: row[3], scale, color, size: [w, h, d] },
    });
  });
  props.fences.forEach((row, i) => {
    const [, , x1, z1, x2, z2] = row;
    const distance = distanceToLine([[x1, z1], [x2, z2]], x, z);
    if (distance > REACH) return;
    const { model } = expandFence(props, row)[0]!;
    found.push({ kind: 'fence', id: model, label: `Zaun ${model.replace(/-feld$/, '')}`, distance: round(distance), source: `${file} fences[${i}]`, data: { from: [x1, z1], to: [x2, z2] } });
  });
  props.signs.forEach(([kind, px, pz, yaw, text], i) => {
    const distance = Math.hypot(px - x, pz - z);
    if (distance > REACH) return;
    found.push({ kind: 'sign', id: `${kind}:${text}`, label: `Schild ${text}`, distance: round(distance), source: `${file} signs[${i}]`, data: { x: px, z: pz, yaw } });
  });
  return found;
}

function nearbyYardPlants([x, , z]: Vector): Nearby[] {
  return yardPlants.flatMap((p, i) => {
    const distance = Math.max(0, Math.hypot(p.x - x, p.z - z) - p.wide / 2);
    if (distance > REACH) return [];
    return [{ kind: 'yard-plant' as const, id: `${p.species} ${p.variant}`, label: `Gehölz ${p.species}`, distance: round(distance), source: `tools/yard/plants/layout.json [${i}]`, data: { ...p } }];
  });
}

/** Sagt in einem Wort, was der Pin trifft. */
export function labelOf(nearby: readonly Nearby[], heightAboveGround: number, ground: string | null, touched: string | null = null): string | null {
  const onGround = Math.abs(heightAboveGround) < FLAT;
  // Der Kollisionskörper eines Hauses am Pin zählt mehr als eine Krone, die darüber hängt.
  const house = !onGround && nearby.find(({ kind, id }) => kind === 'building' && touched?.endsWith(`haus-${id}`));
  if (house) return house.label;
  const hit = nearby.find(({ kind, distance, data }) => {
    if (BACKDROP.has(kind) || distance > HIT) return false;
    if (kind === 'cat' || !onGround) {
      const size = data?.['size'] as number[] | undefined;
      // Unter dem Pin liegt etwas Flaches, getroffen ist aber etwas darüber.
      return !size || heightAboveGround <= size[1]! * ((data?.['scale'] as number) ?? 1) + HIT;
    }
    return kind === 'prop' && ((data?.['size'] as number[] | undefined)?.[1] ?? 1) < LIES_FLAT;
  });
  if (hit) return hit.label;
  if (!onGround) return nearby.find(({ kind, distance }) => !BACKDROP.has(kind) && distance < 1)?.label ?? null;
  const road = nearby.find(({ kind, distance }) => kind === 'road' && distance === 0);
  const surface = ground ? (GROUND[ground] ?? ground) : 'Boden';
  return road ? `${surface}, ${road.label}` : surface;
}

const loadedProps = new Map<string, Promise<TileProps | null>>();
function propsOf(id: string): Promise<TileProps | null> {
  let file = loadedProps.get(id);
  if (!file) {
    file = fetch(`${import.meta.env.BASE_URL}props/${id}.json`).then(
      // Für Kacheln ohne Ausstattung antwortet Vite mit der Startseite.
      (r) => (r.ok && r.headers.get('content-type')?.includes('json') ? (r.json() as Promise<TileProps>) : null),
      () => null,
    );
    loadedProps.set(id, file);
  }
  return file;
}

/** Netze, die der Blick im Umkreis des Pins trifft. Was erst die Grafikkarte aufstellt, fehlt hier. */
function meshesAt(app: App, position: THREE.Vector3): string[] {
  const eye = app.camera.position;
  const distance = eye.distanceTo(position);
  const ray = new THREE.Raycaster(eye.clone(), position.clone().sub(eye).normalize(), Math.max(0, distance - HIT), distance + HIT);
  const names = new Set<string>();
  const visit = (object: THREE.Object3D): void => {
    if (!object.visible) return;
    if (object instanceof THREE.Mesh && object.layers.test(ray.layers) && !(object.geometry instanceof THREE.InstancedBufferGeometry)) {
      const hits: THREE.Intersection[] = [];
      try {
        object.raycast(ray, hits);
      } catch {
        // Netze, deren Ecken nur auf der Grafikkarte liegen
      }
      if (hits.length > 0) names.add(pathOf(object));
    }
    for (const child of object.children) visit(child);
  };
  visit(app.scene);
  return [...names].slice(0, MOST);
}

function pathOf(mesh: THREE.Mesh): string {
  const path: string[] = [];
  for (let o: THREE.Object3D | null = mesh; o; o = o.parent) if (o.name) path.push(o.name);
  const material = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => m.name || m.type).join('+');
  return [...path, `Material ${material}`].join(' < ');
}

export type Place = Omit<Pin, 'view' | 'screen'>;

export const SKY: Place = {
  label: null, position: null, normal: null, utm: null, heightAboveGround: null, tile: null, ground: null, collider: null, meshes: [], nearby: [],
};

/** Sammelt alles, was über eine Stelle der Welt bekannt ist. */
export async function locate(app: App, position: THREE.Vector3, normal: THREE.Vector3, cat: { position: THREE.Vector3 }): Promise<Place> {
  const at = vector(position);
  const [x, y, z] = at;
  const meshes = meshesAt(app, position);
  const collider = app.colliders.closest(position, COLLIDER_REACH);
  const heightAboveGround = round(y - app.ground.heightAt(x, z), 3);
  const { world } = app;
  const data = world?.tileAt(x, z) ?? null;
  // Dicht an der Kante gehört manches zur Nachbarkachel.
  const tiles = new Set([-REACH, REACH].flatMap((dx) => [-REACH, REACH].map((dz) => tileId(tileAt(x + dx, z + dz)))));
  const props = world ? await Promise.all([...tiles].map(async (id) => [id, await propsOf(id)] as const)) : [];
  const around = new Set([-REACH, REACH].flatMap((dx) => [-REACH, REACH].map((dz) => world?.tileAt(x + dx, z + dz))));
  const nearby: Nearby[] = [
    ...[...around].flatMap((t) => (t ? nearbyInTile(t, at) : [])),
    ...props.flatMap(([id, file]) => (file ? nearbyProps(id, file, at) : [])),
    ...(world ? nearbyYardPlants(at) : []),
  ];
  if (position.distanceTo(cat.position) < 0.6 && meshes.some((name) => /fell|deckhaare/.test(name))) nearby.push({ kind: 'cat', id: 'katze', label: 'Katze', distance: 0 });
  nearby.sort((a, b) => a.distance + penalty(a) - b.distance - penalty(b));
  let ground: string | null = null;
  if (data && world) {
    const pixel = (v: number, corner: number) => Math.min(GROUND_PIXELS - 1, Math.floor(((v - corner) / TILE_SIZE) * GROUND_PIXELS));
    const kind = data.classes[pixel(z, data.entry.iz * TILE_SIZE) * GROUND_PIXELS + pixel(x, data.entry.ix * TILE_SIZE)]!;
    ground = world.index.groundClasses[kind] ?? null;
  }
  return {
    label: labelOf(nearby, heightAboveGround, ground, collider && collider.distance < TOUCH ? collider.id : null),
    position: at,
    normal: vector(normal),
    utm: gameToUtm(...at).map((n) => round(n)) as Vector,
    heightAboveGround,
    tile: tileId(tileAt(x, z)),
    ground,
    collider: collider?.id ?? null,
    meshes,
    // Straße und Grundstück gehören immer dazu.
    nearby: [...nearby.filter(({ kind }) => !BACKDROP.has(kind)).slice(0, MOST), ...nearby.filter(({ kind }) => BACKDROP.has(kind))],
  };
}

/** Bei fast gleichem Abstand zuerst das Kleinere: der Blumentopf vor dem Haus, das Haus vor der Krone darüber */
const ORDER: Nearby['kind'][] = ['cat', 'sign', 'prop', 'fence', 'yard-plant', 'building', 'hedge', 'tree', 'water', 'road', 'plot'];
const penalty = ({ kind }: Nearby): number => ORDER.indexOf(kind) * 0.03;
