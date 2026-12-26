import * as THREE from 'three/webgpu';
import type { ShadowView } from '../core/app.ts';
import { catalog, type Placed } from './format.ts';
import type { Kit, KitPart } from './kit.ts';
import type { PropMaterials } from './materials.ts';

/**
 * Zeichnet alle Teile der geladenen Zellen. Jedes Modell ist je Stufe und Material ein
 * Zeichenaufruf, egal wie viele Exemplare stehen und zu welcher Kachel sie gehören.
 *
 * Das Bild und jede Schattenkarte haben eigene Listen: Gezeichnet wird nur, was dort wirklich
 * vorkommt, und jede Karte nimmt die Stufe, deren Umriss zu ihrer Auflösung passt.
 */

/** Reichweite der Stufen als Vielfaches der Größe des Modells, mit Grenzen in m */
const REACH = [
  { factor: 6, min: 7, max: 20 },
  { factor: 14, min: 24, max: 60 },
  { factor: 24, min: 36, max: 110 },
  { factor: 120, min: 45, max: 320 },
];
const LEVELS = REACH.length;
const VISIBLE = REACH.at(-1)!.max;
/** Ab hier (m) sind einzelne Drähte dünner als ein Bildpunkt, das Bild des Geflechts übernimmt. */
const WIRE_REACH = 4;
/** Erst nach so viel Weg (m) oder Drehung (Bogenmaß) wird neu ausgewählt. Die Auswahl hat so viel Rand. */
const STALE = { distance: 0.5, angle: 0.05 };
/**
 * Was in eine Schattenkarte kommt, je nach Größe ihrer Bildpunkte (m): feinste Stufe, deren
 * Umriss dort noch einen Unterschied macht, und das kleinste Modell (m), dessen Schatten auffällt.
 */
const SHADOW_DETAIL = [
  { texel: 0.012, level: 0, smallest: 0.05 },
  { texel: 0.05, level: 1, smallest: 0.3 },
  { texel: Infinity, level: 3, smallest: 1.5 },
];
/** Der Boden kann unter einem Gegenstand so viel (m) tiefer liegen, dort endet sein Schatten. */
const GROUND_DROP = 2;
/** Die Lage zählt ab einem Rasterpunkt nahe der Kamera, damit Fließkommazahlen genau bleiben. */
const ORIGIN_GRID = 256;
const STRIDE = 12;
const MIN_CAPACITY = 16;

interface Bucket {
  mesh: THREE.Mesh;
  buffer: THREE.InstancedInterleavedBuffer | null;
}

interface Kind {
  name: string;
  size: number;
  /** Abstand der fernsten Ecke vom Ursprung des Modells bei Maßstab und Streckung 1 */
  radius: number;
  /** Quadrate der Entfernungen, bis zu denen die Stufen gelten */
  reach: readonly number[];
  levels: KitPart[][];
}

/** Die Exemplare eines Modells in einer Stufe für ein Bild oder eine Schattenkarte. */
interface Draw {
  buckets: Bucket[];
  rows: number[];
  /** Was zuletzt hochgeladen wurde */
  shown: number[];
  shownBatches: PropBatch[];
  batches: PropBatch[];
}

/** Exemplare einer Zelle: je Zeile Modell, dann die Werte für die Grafikkarte. */
export interface PropBatch {
  kinds: Uint16Array;
  /** x, y, z, Drehung, Streckung, Steigung, Maßstab, Rest, r, g, b, Rest */
  data: Float32Array;
  /** Umkreis je Exemplar um seinen Fußpunkt in m */
  radii: Float32Array;
  center: readonly [number, number];
  radius: number;
}

export class PropField {
  readonly object = new THREE.Group();
  private readonly materials: PropMaterials;
  private readonly kinds: Kind[] = [];
  private readonly kindIndex = new Map<string, number>();
  private readonly batches = new Set<PropBatch>();
  private readonly views = new Map<number, View>();

  constructor(kit: Kit, materials: PropMaterials) {
    this.materials = materials;
    this.object.name = 'Ausstattung';
    for (const [name, levels] of kit) {
      const size = Math.max(...(catalog[name]?.size ?? [1]));
      const reach = REACH.map(({ factor, min, max }) => THREE.MathUtils.clamp(size * factor, min, max) ** 2);
      const wired = levels[1]!.some(({ part }) => part === 'veil') && !levels[0]!.some(({ part }) => part === 'veil');
      if (wired) reach[0] = WIRE_REACH ** 2;
      this.kindIndex.set(name, this.kinds.length);
      this.kinds.push({ name, size, radius: extent(levels[0]!), reach, levels });
    }
  }

  /** Rechnet Exemplare in das Format der Grafikkarte um. */
  createBatch(placed: readonly Placed[], heightAt: (x: number, z: number) => number): PropBatch {
    const radii = new Float32Array(placed.length);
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
      radii[i] = this.kinds[kind]!.radius * Math.max(length, scale) * Math.hypot(1, slope);
      box.expandByPoint(point.set(x, z));
    });
    const center = box.getCenter(new THREE.Vector2());
    return { kinds, data, radii, center: [center.x, center.y], radius: box.getSize(point).length() / 2 };
  }

  add(batch: PropBatch): void {
    this.batches.add(batch);
    this.invalidate();
  }

  remove(batch: PropBatch): void {
    this.batches.delete(batch);
    this.invalidate();
  }

  /** Wählt aus, was in diesem Bild und seinen Schattenkarten vorkommt. */
  select(camera: THREE.PerspectiveCamera, shadows: readonly ShadowView[]): void {
    const origin = _origin.set(
      Math.round(camera.position.x / ORIGIN_GRID) * ORIGIN_GRID, 0, Math.round(camera.position.z / ORIGIN_GRID) * ORIGIN_GRID,
    );
    if (!origin.equals(this.object.position)) {
      this.object.position.copy(origin);
      this.object.updateMatrixWorld(true);
      this.invalidate();
    }
    const picture = this.view(0);
    if (picture.isStale(camera, camera.position)) this.fill(picture, camera, null);
    for (const shadow of shadows) {
      const view = this.view(shadow.layer);
      if (view.isStale(camera, shadow.position)) this.fill(view, camera, shadow);
    }
  }

  dispose(): void {
    for (const view of this.views.values()) view.dispose();
    this.object.removeFromParent();
  }

  private invalidate(): void {
    for (const view of this.views.values()) view.dirty = true;
  }

  private view(layer: number): View {
    let view = this.views.get(layer);
    if (!view) this.views.set(layer, (view = new View(layer, this.object, this.kinds, this.materials)));
    return view;
  }

  private fill(view: View, camera: THREE.PerspectiveCamera, shadow: ShadowView | null): void {
    const { position } = camera;
    const planes = viewPlanes(camera);
    const detail = shadow && SHADOW_DETAIL.find(({ texel }) => shadow.texel <= texel)!;
    view.begin();
    for (const batch of this.batches) {
      const { data, radii, center, radius: extent } = batch;
      if (Math.hypot(center[0] - position.x, center[1] - position.z) - extent > VISIBLE) continue;
      for (let i = 0; i < radii.length; i++) {
        const o = i * STRIDE;
        const [x, y, z] = [data[o]!, data[o + 1]!, data[o + 2]!];
        const kind = this.kinds[batch.kinds[i]!]!;
        const d = (x - position.x) ** 2 + (y - position.y) ** 2 + (z - position.z) ** 2;
        if (d >= kind.reach[LEVELS - 1]! || (detail && kind.size < detail.smallest)) continue;
        const r = radii[i]!;
        if (shadow) {
          if (outsideMap(shadow, x, y, z, r)) continue;
          // Nur die Karten, die jedes Bild neu entstehen, dürfen wissen, wohin die Kamera schaut.
          if (shadow.live && outsideView(planes, position, x, y, z, r, shadow.sun, (r + GROUND_DROP) / shadow.sun.y)) continue;
        } else if (outsideView(planes, position, x, y, z, r, null, 0)) continue;
        let level = detail ? detail.level : 0;
        while (d >= kind.reach[level]!) level++;
        view.put(batch.kinds[i]!, level, batch, i);
      }
    }
    view.finish(camera, shadow ? shadow.position : position);
  }
}

/** Die Netze für das Bild (Ebene 0) oder für eine Schattenkarte. */
class View {
  dirty = true;
  private readonly layer: number;
  private readonly parent: THREE.Group;
  private readonly kinds: readonly Kind[];
  private readonly materials: PropMaterials;
  private readonly draws = new Map<number, Draw>();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly projection = new THREE.Vector2();

  constructor(layer: number, parent: THREE.Group, kinds: readonly Kind[], materials: PropMaterials) {
    this.layer = layer;
    this.parent = parent;
    this.kinds = kinds;
    this.materials = materials;
  }

  isStale(camera: THREE.PerspectiveCamera, at: THREE.Vector3): boolean {
    return (
      this.dirty ||
      this.at.distanceTo(at) > STALE.distance ||
      this.turn.angleTo(camera.quaternion) > STALE.angle ||
      this.projection.x !== camera.fov || this.projection.y !== camera.aspect
    );
  }

  begin(): void {
    for (const draw of this.draws.values()) draw.rows.length = draw.batches.length = 0;
  }

  put(kind: number, level: number, batch: PropBatch, row: number): void {
    const key = kind * LEVELS + level;
    let draw = this.draws.get(key);
    if (!draw) this.draws.set(key, (draw = this.createDraw(this.kinds[kind]!, level)));
    draw.rows.push(row);
    draw.batches.push(batch);
  }

  finish(camera: THREE.PerspectiveCamera, at: THREE.Vector3): void {
    for (const draw of this.draws.values()) this.upload(draw);
    this.dirty = false;
    this.at.copy(at);
    this.turn.copy(camera.quaternion);
    this.projection.set(camera.fov, camera.aspect);
  }

  dispose(): void {
    for (const { buckets } of this.draws.values()) for (const { mesh } of buckets) mesh.geometry.dispose();
  }

  private createDraw(kind: Kind, level: number): Draw {
    const parts = this.layer === 0 ? kind.levels[level]! : kind.levels[level]!.filter(({ part }) => part !== 'veil');
    const buckets = parts.map(({ part, geometry }): Bucket => {
      const mesh = new THREE.Mesh(geometry, this.materials.byPart[part]);
      mesh.name = `${kind.name}@${level}`;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      mesh.receiveShadow = this.layer === 0;
      mesh.castShadow = this.layer !== 0;
      mesh.layers.set(this.layer);
      this.parent.add(mesh);
      mesh.updateMatrixWorld(true);
      return { mesh, buffer: null };
    });
    return { buckets, rows: [], shown: [], batches: [], shownBatches: [] };
  }

  private upload(draw: Draw): void {
    const { rows, batches, shown, shownBatches } = draw;
    const count = rows.length;
    const same = !this.dirty && count === shown.length && rows.every((row, i) => row === shown[i] && batches[i] === shownBatches[i]);
    if (same) return;
    [draw.rows, draw.shown] = [shown, rows];
    [draw.batches, draw.shownBatches] = [shownBatches, batches];
    const { x: ox, z: oz } = this.parent.position;
    for (const bucket of draw.buckets) {
      bucket.mesh.visible = count > 0;
      if (count === 0) continue;
      reserve(bucket, count);
      const buffer = bucket.buffer!;
      const target = buffer.array as Float32Array;
      for (let n = 0; n < count; n++) {
        const { data } = batches[n]!;
        const from = rows[n]! * STRIDE;
        const slot = n * STRIDE;
        for (let k = 0; k < STRIDE; k++) target[slot + k] = data[from + k]!;
        target[slot] = data[from]! - ox;
        target[slot + 2] = data[from + 2]! - oz;
      }
      (bucket.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = count;
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, count * STRIDE);
      buffer.needsUpdate = true;
    }
  }
}

const _origin = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _planes = Array.from({ length: 4 }, () => new THREE.Vector3());

/** Nach innen zeigende Normalen der vier Seiten des Blickfelds, um den Rand von STALE geweitet. */
function viewPlanes(camera: THREE.PerspectiveCamera): readonly THREE.Vector3[] {
  const up = THREE.MathUtils.degToRad(camera.fov) / 2;
  const side = Math.atan(Math.tan(up) * camera.aspect);
  const margin = STALE.angle * 1.5;
  [side, -side, up, -up].forEach((half, i) => {
    const angle = Math.abs(half) + margin;
    const sign = Math.sign(half);
    _axis.set(i < 2 ? -sign * Math.cos(angle) : 0, i < 2 ? 0 : -sign * Math.cos(angle), -Math.sin(angle));
    _planes[i]!.copy(_axis).applyQuaternion(camera.quaternion);
  });
  return _planes;
}

/** Liegt die Kugel, bei `sun` samt ihrem Schatten der Länge `reach`, ganz neben dem Blickfeld? */
function outsideView(
  planes: readonly THREE.Vector3[], eye: THREE.Vector3, x: number, y: number, z: number, r: number,
  sun: THREE.Vector3 | null, reach: number,
): boolean {
  for (const n of planes) {
    const distance = n.x * (x - eye.x) + n.y * (y - eye.y) + n.z * (z - eye.z);
    const shade = sun ? Math.max(0, -n.dot(sun) * reach) : 0;
    if (distance + shade < -r - STALE.distance) return true;
  }
  return false;
}

/** Liegt die Kugel neben dem Ausschnitt der Schattenkarte? */
function outsideMap({ right, up, position, radius, live }: ShadowView, x: number, y: number, z: number, r: number): boolean {
  // Die Mitte liegt vor der Kamera und wandert deshalb beim Drehen mit.
  const reach = radius + r + STALE.distance + (live ? 0 : STALE.angle * radius);
  const [dx, dy, dz] = [x - position.x, y - position.y, z - position.z];
  return Math.abs(right.x * dx + right.y * dy + right.z * dz) > reach || Math.abs(up.x * dx + up.y * dy + up.z * dz) > reach;
}

function extent(parts: readonly KitPart[]): number {
  return Math.sqrt(Math.max(...parts.map(({ geometry }) => {
    const { array } = geometry.getAttribute('position');
    let far = 0;
    for (let i = 0; i < array.length; i += 3) far = Math.max(far, array[i]! ** 2 + array[i + 1]! ** 2 + array[i + 2]! ** 2);
    return far;
  })));
}

/** Sorgt für Platz. Wächst in Zweierpotenzen, damit selten neue Puffer entstehen. */
function reserve(bucket: Bucket, count: number): void {
  if (bucket.buffer && bucket.buffer.count >= count) return;
  // Die gemeinsamen Ecken bleiben, nur die Hülle mit den alten Exemplaren geht.
  const capacity = Math.max(MIN_CAPACITY, THREE.MathUtils.ceilPowerOfTwo(count));
  const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE);
  buffer.setUsage(THREE.DynamicDrawUsage);
  const { geometry: shared } = bucket.mesh;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(shared.index);
  for (const [key, value] of Object.entries(shared.attributes)) {
    if (!key.startsWith('prop')) geometry.setAttribute(key, value);
  }
  geometry.setAttribute('propA', new THREE.InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('propB', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('propC', new THREE.InterleavedBufferAttribute(buffer, 4, 8));
  bucket.buffer = buffer;
  bucket.mesh.geometry = geometry;
}
