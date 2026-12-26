import * as THREE from 'three/webgpu';
import { catalog, type Placed } from './format.ts';
import type { Kit } from './kit.ts';
import type { PropMaterials } from './materials.ts';

/**
 * Zeichnet alle Teile der geladenen Zellen. Jedes Modell ist je Stufe und Material ein
 * Zeichenaufruf, egal wie viele Exemplare stehen und zu welcher Kachel sie gehören.
 */

/** Erst nach so viel Weg (m) der Kamera werden die Stufen neu verteilt. */
const REFRESH_DISTANCE = 4;
/** Reichweite der Stufen als Vielfaches der Größe des Modells, mit Grenzen in m */
const NEAR = { factor: 6, min: 7, max: 20 };
const MIDDLE = { factor: 24, min: 24, max: 75 };
const FAR = { factor: 120, min: 45, max: 320 };
/** Was kleiner ist, wirft nur nah einen Schatten. */
const SHADOW_SIZE = 0.8;
/** Die Lage zählt ab einem Rasterpunkt nahe der Kamera, damit Fließkommazahlen genau bleiben. */
const ORIGIN_GRID = 256;
const STRIDE = 12;
const MIN_CAPACITY = 16;

interface Bucket {
  mesh: THREE.Mesh;
  geometry: THREE.InstancedBufferGeometry;
  buffer: THREE.InstancedInterleavedBuffer | null;
}

interface Kind {
  /** Quadrate der Entfernungen, bis zu denen die Stufen gelten */
  reach: readonly [number, number, number];
  /** Je Stufe ein Eimer pro Material */
  buckets: Bucket[][];
  counts: number[];
}

/** Exemplare einer Zelle: je Zeile Modell, dann die Werte für die Grafikkarte. */
export interface PropBatch {
  kinds: Uint16Array;
  /** x, y, z, Drehung, Streckung, Steigung, Maßstab, Rest, r, g, b, Rest */
  data: Float32Array;
  center: readonly [number, number];
  radius: number;
}

export class PropField {
  readonly object = new THREE.Group();
  private readonly kinds: Kind[] = [];
  private readonly kindIndex = new Map<string, number>();
  private readonly batches = new Set<PropBatch>();
  private readonly last = new THREE.Vector3(Infinity, 0, Infinity);
  private dirty = false;

  constructor(kit: Kit, materials: PropMaterials) {
    this.object.name = 'Ausstattung';
    for (const [name, levels] of kit) {
      const size = Math.max(...(catalog[name]?.size ?? [1]));
      const reach = [NEAR, MIDDLE, FAR].map(
        ({ factor, min, max }) => THREE.MathUtils.clamp(size * factor, min, max) ** 2,
      ) as [number, number, number];
      const buckets = levels.map((parts, level) =>
        parts.map(({ part, geometry: shared }): Bucket => {
          const geometry = new THREE.InstancedBufferGeometry();
          geometry.setIndex(shared.index);
          for (const [key, value] of Object.entries(shared.attributes)) geometry.setAttribute(key, value);
          geometry.instanceCount = 0;
          const mesh = new THREE.Mesh(geometry, materials.byPart[part]);
          mesh.name = `${name}@${level}`;
          mesh.frustumCulled = false;
          mesh.visible = false;
          mesh.receiveShadow = true;
          mesh.castShadow = part !== 'veil' && (level === 0 || size > SHADOW_SIZE);
          this.object.add(mesh);
          return { mesh, geometry, buffer: null };
        }),
      );
      this.kindIndex.set(name, this.kinds.length);
      this.kinds.push({ reach, buckets, counts: [0, 0, 0] });
    }
  }

  /** Rechnet Exemplare in das Format der Grafikkarte um. */
  createBatch(placed: readonly Placed[], heightAt: (x: number, z: number) => number): PropBatch {
    const kinds = new Uint16Array(placed.length);
    const data = new Float32Array(placed.length * STRIDE);
    const color = new THREE.Color();
    const box = new THREE.Box2();
    const point = new THREE.Vector2();
    placed.forEach(({ model, x, z, yaw, length, scale, color: paint, span }, i) => {
      const kind = this.kindIndex.get(model);
      if (kind === undefined) throw new Error(`Modell "${model}" fehlt in kit.glb`);
      kinds[i] = kind;
      const y = heightAt(x, z);
      const slope = span > 0 ? (heightAt(x + Math.cos(yaw) * span, z - Math.sin(yaw) * span) - y) / span : 0;
      color.set(paint ?? 0xbcbcbc);
      data.set([x, y, z, yaw, length, slope, scale, 0, color.r, color.g, color.b, 0], i * STRIDE);
      box.expandByPoint(point.set(x, z));
    });
    const center = box.getCenter(new THREE.Vector2());
    return { kinds, data, center: [center.x, center.y], radius: box.getSize(point).length() / 2 };
  }

  add(batch: PropBatch): void {
    this.batches.add(batch);
    this.dirty = true;
  }

  remove(batch: PropBatch): void {
    this.batches.delete(batch);
    this.dirty = true;
  }

  /** Mehrfacher Aufruf im selben Bild kostet nichts. */
  update(camera: THREE.Vector3): void {
    if (!this.dirty && this.last.distanceToSquared(camera) < REFRESH_DISTANCE ** 2) return;
    this.dirty = false;
    this.last.copy(camera);
    this.distribute(camera);
  }

  dispose(): void {
    for (const { buckets } of this.kinds) for (const b of buckets.flat()) b.geometry.dispose();
    this.object.removeFromParent();
  }

  private distribute(camera: THREE.Vector3): void {
    const { kinds } = this;
    const near = [...this.batches].filter(
      ({ center: [x, z], radius }) => Math.hypot(x - camera.x, z - camera.z) - radius < FAR.max,
    );
    const levelOf = (batch: PropBatch, i: number): number => {
      const o = i * STRIDE;
      const d =
        (batch.data[o]! - camera.x) ** 2 + (batch.data[o + 1]! - camera.y) ** 2 + (batch.data[o + 2]! - camera.z) ** 2;
      const { reach } = kinds[batch.kinds[i]!]!;
      return d < reach[0] ? 0 : d < reach[1] ? 1 : d < reach[2] ? 2 : 3;
    };

    // Erst zählen, damit die Puffer nur wachsen, wenn sie müssen.
    for (const kind of kinds) kind.counts.fill(0);
    for (const batch of near) {
      for (let i = 0; i < batch.kinds.length; i++) {
        const level = levelOf(batch, i);
        if (level < 3) kinds[batch.kinds[i]!]!.counts[level]!++;
      }
    }
    for (const kind of kinds) {
      kind.buckets.forEach((level, l) => {
        for (const bucket of level) reserve(bucket, kind.counts[l]!);
      });
      kind.counts.fill(0);
    }

    const ox = Math.round(camera.x / ORIGIN_GRID) * ORIGIN_GRID;
    const oz = Math.round(camera.z / ORIGIN_GRID) * ORIGIN_GRID;
    this.object.position.set(ox, 0, oz);
    this.object.updateMatrixWorld(true);
    for (const batch of near) {
      for (let i = 0; i < batch.kinds.length; i++) {
        const level = levelOf(batch, i);
        if (level === 3) continue;
        const kind = kinds[batch.kinds[i]!]!;
        const slot = kind.counts[level]!++ * STRIDE;
        const from = i * STRIDE;
        for (const { buffer } of kind.buckets[level]!) {
          const target = buffer!.array as Float32Array;
          for (let k = 0; k < STRIDE; k++) target[slot + k] = batch.data[from + k]!;
          target[slot] = batch.data[from]! - ox;
          target[slot + 2] = batch.data[from + 2]! - oz;
        }
      }
    }
    for (const { buckets, counts } of kinds) {
      buckets.forEach((level, l) => {
        for (const { mesh, geometry, buffer } of level) {
          const count = counts[l]!;
          geometry.instanceCount = count;
          mesh.visible = count > 0;
          if (count === 0) continue;
          buffer!.clearUpdateRanges();
          buffer!.addUpdateRange(0, count * STRIDE);
          buffer!.needsUpdate = true;
        }
      });
    }
  }
}

/** Sorgt für Platz. Wächst in Zweierpotenzen, damit selten neue Puffer entstehen. */
function reserve(bucket: Bucket, count: number): void {
  if (count === 0 || (bucket.buffer && bucket.buffer.count >= count)) return;
  const capacity = Math.max(MIN_CAPACITY, THREE.MathUtils.ceilPowerOfTwo(count));
  const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(bucket.geometry.index);
  for (const [key, value] of Object.entries(bucket.geometry.attributes)) {
    if (!key.startsWith('prop')) geometry.setAttribute(key, value);
  }
  geometry.setAttribute('propA', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('propB', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('propC', new THREE.InterleavedBufferAttribute(buffer, 4, 8));
  bucket.buffer = buffer;
  bucket.geometry = geometry;
  bucket.mesh.geometry = geometry;
}
