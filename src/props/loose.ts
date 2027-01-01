import * as THREE from 'three/webgpu';
import type { Colliders } from '../cat/collision.ts';
import type { Solid } from '../world/layer.ts';
import type { World } from '../world/world.ts';
import extrasData from '../../data/unfug.json' with { type: 'json' };
import { HOME } from '../home/index.ts';
import type { PropField } from './field.ts';
import { catalog, groundLine, type Placed } from './format.ts';

/** Was die Katze umwerfen, herunterschubsen oder klauen kann. Anleitung: docs/unfug.md */

export type Stuff = 'ton' | 'porzellan' | 'glas' | 'stein' | 'holz' | 'blech' | 'kunststoff' | 'essen' | 'ding';

export interface Trait {
  /** Masse in kg */
  mass: number;
  stuff: Stuff;
  /** Zerbricht in Scherben dieser Sorte, sobald der Aufprall (m/s) hart genug ist */
  breaks?: { shards: 'ton' | 'weiss' | 'braun'; from: number };
  /** Kommt ins Maul statt unter die Pfote */
  mouth?: 'food' | 'find';
  /** Rollt weit */
  round?: boolean;
}

const clay = (mass: number): Trait => ({ mass, stuff: 'ton', breaks: { shards: 'ton', from: 1.15 } });

export const TRAITS: Readonly<Record<string, Trait>> = {
  'tontopf-geranie': clay(3.5), 'tontopf-hortensie': clay(4), 'tontopf-immergruen': clay(3.5), 'tontopf-gold': clay(4),
  tontopf: clay(2), 'tontopf-liegend': clay(2), 'topf-klein': clay(1.4),
  topfpflanze: clay(4), 'topfpflanze-hoch': clay(4.5),
  sukkulente: { mass: 0.7, stuff: 'porzellan', breaks: { shards: 'weiss', from: 1.3 } },
  gartenzwerg: { mass: 1.6, stuff: 'stein' },
  katzenfigur: { mass: 1.8, stuff: 'stein' },
  eimer: { mass: 1.2, stuff: 'holz' },
  zinkeimer: { mass: 0.9, stuff: 'blech' }, 'zinkeimer-liegend': { mass: 0.9, stuff: 'blech' },
  giesskanne: { mass: 0.8, stuff: 'blech' }, 'giesskanne-gruen': { mass: 0.5, stuff: 'kunststoff' },
  kanister: { mass: 0.7, stuff: 'kunststoff' }, oelkanne: { mass: 0.5, stuff: 'blech' },
  gummistiefel: { mass: 0.9, stuff: 'kunststoff' },
  hocker: { mass: 2, stuff: 'holz' }, klapphocker: { mass: 1.8, stuff: 'holz' },
  korb: { mass: 0.6, stuff: 'holz' }, holzkiste: { mass: 5, stuff: 'holz' },
  fussball: { mass: 0.42, stuff: 'kunststoff', round: true },
  tasse: { mass: 0.32, stuff: 'porzellan', breaks: { shards: 'weiss', from: 1.7 } },
  teller: { mass: 0.45, stuff: 'porzellan', breaks: { shards: 'weiss', from: 1.7 } },
  krug: { mass: 0.9, stuff: 'porzellan', breaks: { shards: 'weiss', from: 2 } },
  bierflasche: { mass: 0.7, stuff: 'glas', breaks: { shards: 'braun', from: 2.2 } },
  wurst: { mass: 0.1, stuff: 'essen', mouth: 'food' }, breze: { mass: 0.09, stuff: 'essen', mouth: 'food' },
  kuchen: { mass: 0.1, stuff: 'essen', mouth: 'food' }, steak: { mass: 0.2, stuff: 'essen', mouth: 'food' },
  loeffel: { mass: 0.05, stuff: 'ding', mouth: 'find' }, gloeckchen: { mass: 0.03, stuff: 'ding', mouth: 'find' },
  schluessel: { mass: 0.03, stuff: 'ding', mouth: 'find' }, muenze: { mass: 0.01, stuff: 'ding', mouth: 'find' },
  ring: { mass: 0.01, stuff: 'ding', mouth: 'find' }, murmel: { mass: 0.01, stuff: 'ding', mouth: 'find' },
  kronkorken: { mass: 0.01, stuff: 'ding', mouth: 'find' }, feder: { mass: 0.01, stuff: 'ding', mouth: 'find' },
};

/** Ein Gegenstand, wie er in der Nähe der Katze bereitsteht */
export interface LooseItem {
  key: string;
  placed: Placed;
  trait: Trait;
  /** Höhe des Fußpunkts in der Welt */
  y: number;
  /** Kennung des Kollisionskörpers, wie das Streaming ihn anmeldet */
  solid: string;
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  /** Nur bei Stücken aus data/unfug.json */
  id?: string;
}

const keyOf = ({ model, x, z }: Placed): string => `${model} ${x.toFixed(2)} ${z.toFixed(2)}`;

export const isLoose = (placed: Placed): boolean => placed.model in TRAITS;

// Gedeckte Tische ---------------------------------------------------------------------

/** Höhe der Platte, halbe Breite und Tiefe, soweit etwas darauf stehen kann (m) */
const TABLES: Record<string, readonly [top: number, w: number, d: number]> = {
  tisch: [0.74, 0.62, 0.32], 'tisch-holz': [0.74, 0.62, 0.32], 'tisch-kunststoff': [0.74, 0.52, 0.26], bistro: [0.713, 0.2, 0.2],
  biertisch: [0.765, 0.22, 0.95], stammtisch: [0.77, 0.26, 0.85], picknicktisch: [0.61, 0.26, 0.85],
};
const FOOD = ['wurst', 'breze', 'kuchen', 'steak', 'wurst'] as const;
/** Farben der Tassen */
const GLAZE = ['#3f6d8e', '#a33b2e', '#d9d3c3', '#5d7a4c', '#c79a3a'] as const;
/** So viele Tische sind gedeckt */
const SET = 0.6;

/** Zufall, der nur am Ort hängt: Bild und Kollision decken denselben Tisch gleich. */
function dice(x: number, z: number): () => number {
  let a = (Math.round(x * 100) * 73856093) ^ (Math.round(z * 100) * 19349663);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Geschirr und Essen für einen Tisch, leer bei allem anderen */
export function dress(table: Placed): Placed[] {
  const shape = TABLES[table.model];
  // Tische der Geschichte deckt data/unfug.json.
  if (!shape || table.on || EXTRAS.some((e) => e.table && Math.hypot(e.table[0] - table.x, e.table[1] - table.z) < 0.1)) return [];
  const random = dice(table.x, table.z);
  if (random() > SET) return [];
  const [top, w, d] = shape;
  const [c, s] = [Math.cos(table.yaw), Math.sin(table.yaw)];
  const placed: Placed[] = [];
  const put = (model: string, u: number, v: number, lift = 0, color: string | null = null, yaw = random() * Math.PI * 2) => {
    const [lx, lz] = [u * table.scale, v * table.scale];
    placed.push({
      // Auf Zentimeter gerundet: Danach finden sich Bild und Körper wieder.
      model, x: Math.round((table.x + lx * c + lz * s) * 1000) / 1000, z: Math.round((table.z - lx * s + lz * c) * 1000) / 1000,
      yaw, length: 1, scale: 1, color, span: 0, on: { x: table.x, z: table.z, y: top * table.scale + lift },
    });
  };
  const long = w >= d;
  const places = Math.max(w, d) < 0.3 ? 2 : 2 + Math.floor(random() * 2);
  const drink = random() < 0.45 ? 'tasse' : random() < 0.5 ? 'krug' : 'bierflasche';
  for (let i = 0; i < places; i++) {
    // Reihum an beiden Längsseiten, wie Leute sitzen
    const along = (places === 2 ? 0 : (Math.floor(i / 2) - 0.25) * 1.1) * Math.max(w, d) + (random() - 0.5) * 0.08;
    const side = i % 2 ? 1 : -1;
    const across = side * (Math.min(w, d) - 0.13);
    const at = (a: number, b: number): [number, number] => (long ? [a, b] : [b, a]);
    if (Math.max(w, d) < 0.3) {
      put(i ? 'tasse' : drink, ...at((i - 0.5) * 0.24, side * 0.08), 0, GLAZE[Math.floor(random() * GLAZE.length)]!);
      continue;
    }
    put('teller', ...at(along, across));
    if (random() < 0.62) put(FOOD[Math.floor(random() * FOOD.length)]!, ...at(along + 0.005, across), 0.009);
    put(drink, ...at(along + side * 0.19, across - side * 0.05), 0, drink === 'tasse' ? GLAZE[Math.floor(random() * GLAZE.length)]! : null);
  }
  return placed;
}

// Feste Stücke der Geschichte ----------------------------------------------------------

export interface Extra {
  id: string;
  model: string;
  x: number;
  z: number;
  /** Grad */
  yaw?: number;
  /** Höhe über dem Boden an dieser Stelle oder am Fuß des Tischs */
  y?: number;
  table?: readonly [number, number];
  color?: string;
  scale?: number;
}

/** Was nicht an festen Orten liegt, sondern beim Zuhause des Spielers */
const atHome: readonly Extra[] = [
  { id: 'napf', model: 'napf', x: HOME.bowl[0], z: HOME.bowl[1], yaw: 135 },
  ...HOME.trail.map(([x, z], i): Extra => (i < 2 ? { id: `feder-${i + 1}`, model: 'feder', x, z, yaw: 40 - i * 40 } : { id: 'loeffel-1', model: 'loeffel', x, z, yaw: 77 })),
];

export const EXTRAS: readonly Extra[] = [...atHome, ...(extrasData as unknown as readonly Extra[])];

function placeExtra({ model, x, z, yaw = 0, y, table, color, scale = 1 }: Extra): Placed {
  const placed: Placed = { model, x, z, yaw: (yaw * Math.PI) / 180, length: 1, scale, color: color ?? null, span: 0 };
  return y === undefined ? placed : { ...placed, on: { x: table?.[0] ?? x, z: table?.[1] ?? z, y } };
}

export const placedExtras = (contains: (x: number, z: number) => boolean): Placed[] => EXTRAS.filter(({ x, z }) => contains(x, z)).map(placeExtra);
const extraIds = new Map(EXTRAS.map((extra) => [keyOf(placeExtra(extra)), extra.id]));

// Verzeichnis --------------------------------------------------------------------------

const boxes = new Map<string, THREE.BufferGeometry>();

/** Alle Quader eines Modells als ein Körper, den sich seine Exemplare teilen */
function bodyOf(model: string): THREE.BufferGeometry {
  let geometry = boxes.get(model);
  if (geometry) return geometry;
  const { size, boxes: given } = catalog[model]!;
  const parts = given.length ? given : [[0, size[1] / 2, 0, size[0] * 0.8, size[1], size[2] * 0.8, 0, 0] as const];
  const position: number[] = [];
  const index: number[] = [];
  for (const [x, y, z, w, h, d, turn] of parts) {
    const box = new THREE.BoxGeometry(w, h, d).rotateY((turn * Math.PI) / 180).translate(x, y, z);
    const base = position.length / 3;
    position.push(...(box.getAttribute('position').array as Float32Array));
    index.push(...Array.from(box.index!.array, (i) => i + base));
  }
  geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  boxes.set(model, geometry);
  return geometry;
}

/** So klein (m) ist nichts im Weg: Darüber läuft die Katze einfach hinweg. */
const FLAT = 0.1;

/** Kennt alles Lose in der Nähe und nimmt es aus Bild und Kollision, sobald es sich bewegt. */
export class LooseProps {
  readonly items = new Map<string, LooseItem>();
  /** Aus dem Bild genommen */
  private readonly gone = new Map<string, Placed>();
  /** Für immer weg, etwa ein eingesammeltes Fundstück */
  private readonly kept = new Set<string>();
  /** Eine Zelle verschwindet: Was daraus lose herumliegt, wird vergessen. */
  onLeave: (item: LooseItem) => void = () => {};
  field: PropField | null = null;
  colliders: Colliders | null = null;
  private readonly world: World;

  private constructor(world: World) {
    this.world = world;
  }

  private static readonly all = new WeakMap<World, LooseProps>();

  static of(world: World): LooseProps {
    let own = LooseProps.all.get(world);
    if (!own) LooseProps.all.set(world, (own = new LooseProps(world)));
    return own;
  }

  isGone(placed: Placed): boolean {
    const key = keyOf(placed);
    return this.gone.has(key) || this.kept.has(key);
  }

  /** Meldet das Lose einer Zelle an. Gibt die Körper für das Streaming und die Abmeldung zurück. */
  enter(cell: { id: string; x: number; z: number }, layer: string, placed: readonly Placed[]): { solids: Solid[]; leave: () => void } {
    const heightAt = (x: number, z: number) => this.world.heightAt(x, z);
    const solids: Solid[] = [];
    const mine: LooseItem[] = [];
    for (const one of placed) {
      const key = keyOf(one);
      if (this.items.has(key)) continue;
      const { y } = groundLine(one, heightAt);
      const matrix = new THREE.Matrix4().compose(new THREE.Vector3(one.x, y, one.z), new THREE.Quaternion().setFromAxisAngle(UP, one.yaw), new THREE.Vector3().setScalar(one.scale));
      const geometry = bodyOf(one.model);
      const id = `${cell.id} ${key}`;
      const item: LooseItem = { key, placed: one, trait: TRAITS[one.model]!, y, solid: `${layer}:${id}`, geometry, matrix, id: extraIds.get(key) };
      this.items.set(key, item);
      mine.push(item);
      if (this.isGone(one) || !this.blocks(item)) continue;
      const local = matrix.clone();
      local.elements[12]! -= cell.x;
      local.elements[14]! -= cell.z;
      solids.push({ id, geometry, matrix: local, blocksCamera: false });
    }
    return {
      solids,
      leave: () => {
        for (const item of mine) {
          this.items.delete(item.key);
          this.onLeave(item);
          this.gone.delete(item.key);
          if (!this.kept.has(item.key)) this.field?.hide(item.placed, false);
        }
      },
    };
  }

  /** Nimmt es aus Bild und Kollision. */
  take(item: LooseItem, forever = false): void {
    this.gone.set(item.key, item.placed);
    if (forever) this.kept.add(item.key);
    this.field?.hide(item.placed, true);
    this.colliders?.remove(item.solid);
  }

  /** Stellt es wieder hin, wie es war. */
  putBack(item: LooseItem): void {
    if (!this.gone.delete(item.key) || this.kept.has(item.key)) return;
    this.field?.hide(item.placed, false);
    if (this.items.get(item.key) === item && this.blocks(item)) this.colliders?.add(item.solid, item.geometry, { matrix: item.matrix, blocksCamera: false });
  }

  /** Vergisst, dass das Stück mit dieser Kennung für immer weg war, oder merkt es sich, bevor es geladen ist. */
  keep(id: string, away: boolean): void {
    const extra = EXTRAS.find((e) => e.id === id);
    if (!extra) return;
    const placed = placeExtra(extra);
    const key = keyOf(placed);
    const item = this.items.get(key);
    if (away) {
      this.kept.add(key);
      if (item) this.take(item, true);
      else this.field?.hide(placed, true);
    } else if (this.kept.delete(key)) {
      this.gone.set(key, placed);
      if (item) this.putBack(item);
      else {
        this.gone.delete(key);
        this.field?.hide(placed, false);
      }
    }
  }

  find(id: string): LooseItem | null {
    for (const item of this.items.values()) if (item.id === id) return item;
    return null;
  }

  private blocks({ placed: { model } }: LooseItem): boolean {
    return catalog[model]!.size[1] > FLAT;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
