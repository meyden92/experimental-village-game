import * as THREE from 'three/webgpu';
import type { App } from '../core/app.ts';
import { TILE_SIZE, type TileIndex } from '../world/grid.ts';
import type { Hedge } from '../world/schema.ts';
import type { World } from '../world/world.ts';
import { drift, generator, mixed, smooth } from './drift.ts';
import type { GroundTiles } from './ground-tiles.ts';
import type { TileResult } from './ground.worker.ts';
import { edgesAt, type RoadField } from './roads.ts';
import { YARD } from './yard-data.ts';
import { addDepth, RANGE, type Piece } from './yard-scatter.ts';
import { quality } from '../core/quality.ts';

/**
 * Laub, Splitt, Moos und Unkraut an den Rändern von Gehweg und Fahrbahn im ganzen Ort, mit den
 * Modellen aus dem Hof. Die Lagen entstehen erst, wenn die Kamera in die Nähe kommt, und sind
 * an derselben Stelle immer gleich.
 */

/** Kantenlänge eines Feldes und Umkreis in Metern */
const FIELD = 4;
const REACH = 18 * quality.detail;
/** Neue Felder je Bild, damit beim Laufen nichts stockt */
const PER_FRAME = 4;
/** So viele Felder bleiben höchstens gemerkt. */
const KEEP = 400;
/** Stücke je Modell, die zugleich gezeichnet werden */
const CAPACITY = 2500;

type Trash = 'leaf' | 'grit' | 'twig' | 'moss' | 'grass' | 'weed';
/** Modelle, Versuche je Feld, Größe von bis und Neigung */
const TRASH: Record<Trash, { models: readonly string[]; tries: number; size: readonly [number, number]; tilt: number; lift: number }> = {
  leaf: { models: ['leaf-0', 'leaf-2', 'leaf-3'], tries: 420, size: [0.026, 0.07], tilt: 0.18, lift: 0.002 },
  grit: { models: ['stone-1', 'stone-4'], tries: 1100, size: [0.004, 0.017], tilt: 0.5, lift: 0 },
  twig: { models: ['twig-1'], tries: 40, size: [0.05, 0.16], tilt: 0.03, lift: 0.002 },
  moss: { models: ['moss-0'], tries: 700, size: [0.8, 2.2], tilt: 0.1, lift: -0.012 },
  grass: { models: ['bermuda-a', 'bermuda-c', 'tuft-tiny'], tries: 1500, size: [0.8, 2.1], tilt: 0.16, lift: -0.006 },
  weed: { models: ['tuft-small', 'dandelion-c'], tries: 330, size: [0.45, 0.95], tilt: 0.1, lift: -0.006 },
};
const KINDS = Object.keys(TRASH) as Trash[];

/** Wie wahrscheinlich an dieser Stelle etwas liegt oder wächst. */
export function chanceOf(kind: Trash, edges: { road: number; paved: number }, nest: number): number {
  const { road, paved } = edges;
  // Neben der Straße übernehmen Gras und Boden der Kachel.
  if (paved > -0.015) return 0;
  const walk = road > 0.02;
  /** hintere Kante des Gehwegs; Zäune und Mauern stehen mit ihrem Sockel 0,2 bis 0,4 m auf ihm */
  const back = walk ? smooth(1.25, 0.4, -paved) : 0;
  /** Rinne vor dem Bordstein oder unbefestigter Rand der Fahrbahn */
  const gutter = walk ? 0 : smooth(0.45, 0.05, -road);
  /** Fuge hinter dem Bordstein */
  const kerb = walk ? smooth(0.22, 0.04, Math.abs(road - 0.16)) : 0;
  /** Fuß von Zaun und Mauer */
  const foot = walk ? smooth(0.7, 0.42, -paved) : 0;
  const gathered = smooth(0.4, 0.75, nest);
  switch (kind) {
    case 'leaf': return (back * 0.75 + gutter * 0.6) * (0.12 + gathered) + (walk ? 0.035 : 0.003);
    case 'grit': return (back * 0.7 + gutter * 0.9) * (0.25 + 0.75 * gathered) + (walk ? 0.03 : 0.004);
    case 'twig': return (back + gutter) * 0.4 * gathered + (walk ? 0.01 : 0);
    case 'moss': return foot * gathered * 0.7;
    case 'grass': return (foot * 0.8 + kerb * 0.3) * smooth(0.38, 0.62, nest);
    case 'weed': return (foot * 0.7 + kerb * 0.08) * smooth(0.48, 0.72, nest);
  }
}

/** Je Modell: x, y, z, Größe und vier Zahlen Drehung */
export type Field = Map<string, number[]>;

const euler = new THREE.Euler();
const quaternion = new THREE.Quaternion();
const inYard = (x: number, z: number): boolean => x > YARD.x && z > YARD.z && x < YARD.x + YARD.size && z < YARD.z + YARD.size;

export function litter(road: RoadField, tile: TileIndex, column: number, row: number, heightAt: (x: number, z: number) => number): Field {
  const found: Field = new Map();
  const [x0, z0] = [column * FIELD, row * FIELD];
  // Weit weg von jeder Kante lohnt kein Versuch.
  const middle = edgesAt(road, tile, x0 + FIELD / 2, z0 + FIELD / 2);
  if (middle.paved > FIELD * 0.75) return found;
  const random = generator(mixed(column, row));
  for (const kind of KINDS) {
    const { models, tries, size: [small, large], tilt, lift } = TRASH[kind];
    for (let i = 0; i < tries; i++) {
      const x = x0 + random() * FIELD, z = z0 + random() * FIELD;
      const luck = random(), which = random(), grown = random(), yaw = random() * Math.PI * 2;
      const lean = [random() - 0.5, random() - 0.5] as const;
      if (inYard(x, z)) continue;
      const edges = edgesAt(road, tile, x, z);
      if (luck >= chanceOf(kind, edges, 1)) continue;
      const nest = drift(x, z, 2.3) * 0.65 + drift(x, z, 0.6) * 0.35;
      if (luck >= chanceOf(kind, edges, nest)) continue;
      const model = models[Math.floor(which * models.length)]!;
      const size = small + (large - small) * (kind === 'grit' ? grown ** 2.5 : grown);
      quaternion.setFromEuler(euler.set(lean[0] * 2 * tilt, yaw, lean[1] * 2 * tilt, 'XZY'));
      const own = found.get(model) ?? found.set(model, []).get(model)!;
      own.push(x, heightAt(x, z) + lift, z, size, quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
  }
  return found;
}

class Batch {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.NodeMaterial>;
  readonly reach: number;
  private readonly place = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly turn = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private count = 0;

  constructor({ geometry: make, material, sort }: Piece, largest: number, furthest: number) {
    const geometry = make();
    geometry.computeBoundingSphere();
    const { radius } = geometry.boundingSphere!;
    geometry.setAttribute('radius', new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY).fill(radius), 1));
    geometry.setAttribute('place', this.place);
    geometry.setAttribute('turn', this.turn);
    geometry.instanceCount = 0;
    const { per, low, high } = RANGE[sort];
    this.reach = Math.min(Math.max(largest * radius * per, low), high, furthest);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    addDepth(this.mesh);
  }
  begin(): void {
    this.count = 0;
  }
  add(pieces: readonly number[]): void {
    for (let i = 0; i < pieces.length && this.count < CAPACITY; i += 8, this.count++) {
      for (let k = 0; k < 4; k++) {
        this.place.array[this.count * 4 + k] = pieces[i + k]!;
        this.turn.array[this.count * 4 + k] = pieces[i + 4 + k]!;
      }
    }
  }
  end(): void {
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    for (const attribute of [this.place, this.turn]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * 4);
      attribute.needsUpdate = true;
    }
  }
}

/** Eine Ebene Kleinteile: welche Modelle, wie weit sichtbar, Kantenlänge der Felder und was in einem Feld liegt */
export interface Layer {
  name: string;
  /** Modell und größte Größe */
  models: readonly (readonly [string, number])[];
  reach: number;
  size: number;
  perFrame: number;
  fill(ground: TileResult, tile: TileIndex, column: number, row: number, heightAt: (x: number, z: number) => number, hedges: readonly Hedge[]): Field;
}
const STREETS: Layer = {
  name: 'Straßenränder, Kleinteile',
  models: KINDS.flatMap((kind) => TRASH[kind].models.map((model) => [model, TRASH[kind].size[1]] as const)),
  reach: REACH, size: FIELD, perFrame: PER_FRAME,
  fill: ({ field }, tile, column, row, heightAt) => (field ? litter(field, tile, column, row, heightAt) : new Map()),
};

export function createStreetScatter(app: App, world: World, tiles: GroundTiles, pieces: ReadonlyMap<string, Piece>, layer = STREETS): { update(): void; dispose(): void } {
  const { reach: REACH, size: FIELD, perFrame: PER_FRAME } = layer;
  const batches = new Map(layer.models.map(([model, largest]) => [model, new Batch(pieces.get(model)!, largest, layer.reach)] as const));
  const group = new THREE.Group();
  group.name = layer.name;
  for (const { mesh } of batches.values()) group.add(mesh);
  app.scene.add(group);

  const fields = new Map<string, Field>();
  const frustum = new THREE.Frustum();
  const matrix = new THREE.Matrix4();
  const box = new THREE.Box3();
  const heightAt = (x: number, z: number) => world.heightAt(x, z);
  let shown = '';

  /** null, solange die Kachel noch rechnet */
  const fieldAt = (column: number, row: number): Field | null => {
    const [ix, iz] = [Math.floor((column * FIELD) / TILE_SIZE), Math.floor((row * FIELD) / TILE_SIZE)];
    const data = world.tileAt((column + 0.5) * FIELD, (row + 0.5) * FIELD);
    const ready = data && tiles.peek(data.entry.id);
    if (!ready) return null;
    return layer.fill(ready, { ix, iz }, column, row, heightAt, data.tile.hedges);
  };

  return {
    update() {
      const { camera } = app;
      const { x: ex, y: ey, z: ez } = camera.position;
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
      const near: { key: string; away: number; column: number; row: number }[] = [];
      for (let row = Math.floor((ez - REACH) / FIELD); row <= (ez + REACH) / FIELD; row++) {
        for (let column = Math.floor((ex - REACH) / FIELD); column <= (ex + REACH) / FIELD; column++) {
          box.min.set(column * FIELD - 0.2, ey - 6, row * FIELD - 0.2);
          box.max.set((column + 1) * FIELD + 0.2, ey + 6, (row + 1) * FIELD + 0.2);
          const away = box.distanceToPoint(camera.position);
          if (away < REACH && frustum.intersectsBox(box)) near.push({ key: `${column},${row}`, away: Math.floor(away), column, row });
        }
      }
      near.sort((a, b) => a.away - b.away);
      let made = 0;
      for (const { key, column, row } of near) {
        if (fields.has(key)) continue;
        if (made === PER_FRAME) break;
        const field = fieldAt(column, row);
        if (!field) continue;
        fields.set(key, field);
        made++;
      }
      const now = near.filter(({ key }) => fields.has(key));
      const state = now.map(({ key, away }) => `${key}:${away}`).join(';');
      if (state === shown) return;
      shown = state;
      for (const batch of batches.values()) batch.begin();
      for (const { key, away } of now) {
        for (const [model, own] of fields.get(key)!) {
          const batch = batches.get(model)!;
          if (away < batch.reach) batch.add(own);
        }
      }
      for (const batch of batches.values()) batch.end();
      if (fields.size > KEEP) {
        const inUse = new Set(now.map(({ key }) => key));
        for (const key of fields.keys()) {
          if (fields.size <= KEEP / 2) break;
          if (!inUse.has(key)) fields.delete(key);
        }
      }
    },
    dispose() {
      app.scene.remove(group);
      for (const { mesh } of batches.values()) mesh.geometry.dispose();
    },
  };
}
