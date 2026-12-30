import * as THREE from 'three/webgpu';
import type { ShadowView } from '../core/app.ts';
import { catalog, groundLine, type Placed } from './format.ts';
import type { Kit, KitPart } from './kit.ts';
import type { PartName, PropMaterials } from './materials.ts';
import { PropPool } from './pool.ts';
import type { ThinBars } from './thin.ts';

/**
 * Zeichnet alle Teile der geladenen Zellen. In der nächsten Stufe ist jedes Modell je Material
 * ein Zeichenaufruf. Alle weiteren Stufen teilen sich einen Aufruf je Material, siehe pool.ts.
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
/** Die Lage zählt ab einem Rasterpunkt nahe der Kamera, damit Fließkommazahlen genau bleiben. */
const ORIGIN_GRID = 256;
const STRIDE = 12;
/** Stelle in STRIDE für die Nummer des Päckchens */
const CLUSTER_SLOT = 7;
const MIN_CAPACITY = 16;

interface Kind {
  name: string;
  size: number;
  /** Abstand der fernsten Ecke vom Ursprung des Modells bei Maßstab und Streckung 1 */
  radius: number;
  /** Quadrate der Entfernungen, bis zu denen die Stufen gelten */
  reach: readonly number[];
  levels: KitPart[][];
}

/** Exemplare einer Zelle: je Zeile Modell, dann die Werte für die Grafikkarte. */
export interface PropBatch {
  kinds: Uint16Array;
  /** x, y, z, Drehung, Streckung, Steigung, Maßstab, Rest, r, g, b, Rest */
  data: Float32Array;
  /** Umkreis je Exemplar um seinen Fußpunkt in m, negativ: gerade ausgeblendet */
  radii: Float32Array;
  center: readonly [number, number];
  radius: number;
}

export class PropField {
  readonly object = new THREE.Group();
  private readonly pool: PropPool;
  private readonly materials: Materials;
  private readonly thin: ThinBars;
  private readonly kinds: Kind[] = [];
  private readonly kindIndex = new Map<string, number>();
  private readonly batches = new Set<PropBatch>();
  private readonly views = new Map<number, View>();
  private mirrors = false;

  constructor(kit: Kit, materials: PropMaterials) {
    this.pool = new PropPool(kit);
    this.materials = { byPart: materials.byPart, pooled: materials.pooled(this.pool.texture) };
    this.thin = materials.thin;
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
    placed.forEach((item, i) => {
      const { model, x, z, yaw, length, scale, color: paint } = item;
      const kind = this.kindIndex.get(model);
      if (kind === undefined) throw new Error(`Modell "${model}" fehlt in kit.glb`);
      kinds[i] = kind;
      const { y, slope } = groundLine(item, heightAt);
      color.set(paint ?? 0xbcbcbc);
      data.set([x, y, z, yaw, length, slope, scale, 0, color.r, color.g, color.b, 0], i * STRIDE);
      radii[i] = this.kinds[kind]!.radius * Math.max(length, scale) * Math.hypot(1, slope);
      box.expandByPoint(point.set(x, z));
    });
    const center = box.getCenter(new THREE.Vector2());
    return { kinds, data, radii, center: [center.x, center.y], radius: box.getSize(point).length() / 2 };
  }

  /** Blendet ein Exemplar aus oder wieder ein, etwa einen umgeworfenen Topf. */
  hide({ model, x, z }: Placed, away: boolean): void {
    const kind = this.kindIndex.get(model);
    const [px, pz] = [Math.fround(x), Math.fround(z)];
    for (const { kinds, data, radii } of this.batches) {
      for (let i = 0; i < radii.length; i++) {
        if (kinds[i] !== kind || data[i * STRIDE] !== px || data[i * STRIDE + 2] !== pz) continue;
        radii[i] = Math.abs(radii[i]!) * (away ? -1 : 1);
        this.invalidate();
      }
    }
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
  select(camera: THREE.PerspectiveCamera, renderer: THREE.WebGPURenderer, shadows: readonly ShadowView[], mirrored: THREE.Frustum | null = null): void {
    const origin = _origin.set(
      Math.round(camera.position.x / ORIGIN_GRID) * ORIGIN_GRID, 0, Math.round(camera.position.z / ORIGIN_GRID) * ORIGIN_GRID,
    );
    if (!origin.equals(this.object.position)) {
      this.object.position.copy(origin);
      this.object.updateMatrixWorld(true);
      this.invalidate();
    }
    this.thin.update(camera, renderer, origin);
    const picture = this.view(0);
    // Beginnt oder endet eine Spiegelung, stimmt die Auswahl nicht mehr.
    if ((mirrored !== null) !== this.mirrors) picture.dirty = true;
    this.mirrors = mirrored !== null;
    if (picture.isStale(camera, camera.position)) this.fill(picture, camera, null, mirrored);
    for (const shadow of shadows) {
      if (!shadow.due) continue;
      const view = this.view(shadow.layer);
      if (view.isStale(camera, shadow.position)) this.fill(view, camera, shadow);
    }
  }

  /** Legt je Material ein Netz an, für das Bild und jede Schattenkarte. Der erste Fund am Weg übersetzt sonst Shader. */
  warmUp(): void {
    for (const view of this.views.values()) view.createAll();
  }

  dispose(): void {
    for (const view of this.views.values()) view.dispose();
    this.pool.dispose();
    this.object.removeFromParent();
  }

  private invalidate(): void {
    for (const view of this.views.values()) view.dirty = true;
  }

  private view(layer: number): View {
    let view = this.views.get(layer);
    if (!view) this.views.set(layer, (view = new View(layer, this.object, this.kinds, this.pool, this.materials)));
    return view;
  }

  private fill(view: View, camera: THREE.PerspectiveCamera, shadow: ShadowView | null, mirrored: THREE.Frustum | null = null): void {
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
        if (r < 0) continue;
        if (shadow) {
          if (outsideMap(shadow, x, y, z, r)) continue;
        } else if (outsideView(planes, position, x, y, z, r) && !(mirrored && mirrors(mirrored, x, y, z, r))) continue;
        let level = detail ? detail.level : 0;
        while (d >= kind.reach[level]!) level++;
        view.put(batch.kinds[i]!, level, batch, i);
      }
    }
    view.finish(camera, shadow ? shadow.position : position);
  }
}

interface Materials {
  byPart: PropMaterials['byPart'];
  pooled: PropMaterials['byPart'];
}

/** Die Netze für das Bild (Ebene 0) oder für eine Schattenkarte. */
class View {
  dirty = true;
  private readonly layer: number;
  private readonly parent: THREE.Group;
  private readonly kinds: readonly Kind[];
  private readonly pool: PropPool;
  private readonly materials: Materials;
  private readonly draws = new Map<string, Draw>();
  /** Je Modell die Aufrufe seiner nächsten Stufe */
  private readonly nearDraws = new Map<number, Draw[]>();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly projection = new THREE.Vector2();

  constructor(layer: number, parent: THREE.Group, kinds: readonly Kind[], pool: PropPool, materials: Materials) {
    this.layer = layer;
    this.parent = parent;
    this.kinds = kinds;
    this.pool = pool;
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
    for (const draw of this.draws.values()) draw.begin();
  }

  put(kind: number, level: number, batch: PropBatch, row: number): void {
    if (level === 0) {
      for (const draw of this.nearOf(kind)) draw.put(batch, row, 0);
      return;
    }
    for (const { part, first, count } of this.pool.rangesOf(this.kinds[kind]!.levels[level]!)) {
      if (this.skips(part)) continue;
      const draw = this.pooledDraw(part);
      for (let i = 0; i < count; i++) draw.put(batch, row, first + i);
    }
  }

  createAll(): void {
    for (const part of Object.keys(this.materials.pooled) as PartName[]) {
      if (!this.skips(part)) this.pooledDraw(part).reserve(1);
    }
    // Netze mit gleichem Material und gleichen Attributen teilen sich den Shader.
    const seen = new Set<string>();
    this.kinds.forEach((kind, i) => {
      const shaders = kind.levels[0]!.map(({ part, geometry }) => `${part} ${layoutOf(geometry)}`);
      if (shaders.every((s) => seen.has(s))) return;
      for (const s of shaders) seen.add(s);
      for (const draw of this.nearOf(i)) draw.reserve(1);
    });
  }

  finish(camera: THREE.PerspectiveCamera, at: THREE.Vector3): void {
    for (const draw of this.draws.values()) draw.upload(this.parent.position, this.dirty);
    this.dirty = false;
    this.at.copy(at);
    this.turn.copy(camera.quaternion);
    this.projection.set(camera.fov, camera.aspect);
  }

  dispose(): void {
    for (const { mesh } of this.draws.values()) mesh.geometry.dispose();
  }

  /** Netze und Folien werfen keinen Schatten. */
  private skips(part: PartName): boolean {
    return this.layer !== 0 && part === 'veil';
  }

  private pooledDraw(part: PartName): Draw {
    return this.draws.get(part) ?? this.create(part, 'Päckchen', this.pool.createGeometry(), this.materials.pooled[part]);
  }

  private nearOf(kind: number): Draw[] {
    let draws = this.nearDraws.get(kind);
    if (!draws) this.nearDraws.set(kind, (draws = this.createNear(this.kinds[kind]!)));
    return draws;
  }

  private createNear({ name, levels }: Kind): Draw[] {
    return levels[0]!
      .filter(({ part }) => !this.skips(part))
      .map(({ part, geometry }) => this.create(`${name}/${part}`, name, geometry, this.materials.byPart[part]));
  }

  private create(key: string, name: string, geometry: THREE.BufferGeometry, material: THREE.Material): Draw {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.receiveShadow = this.layer === 0;
    mesh.castShadow = this.layer !== 0;
    mesh.layers.set(this.layer);
    this.parent.add(mesh);
    mesh.updateMatrixWorld(true);
    const draw = new Draw(mesh);
    this.draws.set(key, draw);
    return draw;
  }
}

/** Ein Zeichenaufruf mit seinen Exemplaren. Lädt nur hoch, wenn sich die Auswahl geändert hat. */
class Draw {
  readonly mesh: THREE.Mesh;
  private buffer: THREE.InstancedInterleavedBuffer | null = null;
  private next: Selection = { batches: [], rows: [], clusters: [] };
  private shown: Selection = { batches: [], rows: [], clusters: [] };

  constructor(mesh: THREE.Mesh) {
    this.mesh = mesh;
  }

  begin(): void {
    this.next.batches.length = this.next.rows.length = this.next.clusters.length = 0;
  }

  put(batch: PropBatch, row: number, cluster: number): void {
    this.next.batches.push(batch);
    this.next.rows.push(row);
    this.next.clusters.push(cluster);
  }

  upload(origin: THREE.Vector3, force: boolean): void {
    const { next, shown } = this;
    const { batches, rows, clusters } = next;
    const count = rows.length;
    const same = count === shown.rows.length &&
      rows.every((row, i) => row === shown.rows[i] && clusters[i] === shown.clusters[i] && batches[i] === shown.batches[i]);
    if (same && !force) return;
    [this.next, this.shown] = [shown, next];
    this.mesh.visible = count > 0;
    if (count === 0) return;
    const buffer = this.reserve(count);
    const target = buffer.array as Float32Array;
    for (let n = 0; n < count; n++) {
      const { data } = batches[n]!;
      const from = rows[n]! * STRIDE;
      const slot = n * STRIDE;
      for (let k = 0; k < STRIDE; k++) target[slot + k] = data[from + k]!;
      target[slot] = data[from]! - origin.x;
      target[slot + 2] = data[from + 2]! - origin.z;
      target[slot + CLUSTER_SLOT] = clusters[n]!;
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = count;
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, count * STRIDE);
    buffer.needsUpdate = true;
  }

  /** Sorgt für Platz. Wächst in Zweierpotenzen, damit selten neue Puffer entstehen. */
  reserve(count: number): THREE.InstancedInterleavedBuffer {
    if (this.buffer && this.buffer.count >= count) return this.buffer;
    // Die gemeinsamen Ecken bleiben, nur die Hülle mit den alten Exemplaren geht.
    const capacity = Math.max(MIN_CAPACITY, THREE.MathUtils.ceilPowerOfTwo(count));
    const buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(capacity * STRIDE), STRIDE);
    buffer.setUsage(THREE.DynamicDrawUsage);
    const { geometry: shared } = this.mesh;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(shared.index);
    for (const [key, value] of Object.entries(shared.attributes)) if (!key.startsWith('prop')) geometry.setAttribute(key, value);
    ['propA', 'propB', 'propC'].forEach((name, i) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
    geometry.instanceCount = 0;
    this.mesh.geometry = geometry;
    this.buffer = buffer;
    return buffer;
  }
}

/** Je Exemplar Zelle, Zeile darin und Päckchen */
interface Selection {
  batches: PropBatch[];
  rows: number[];
  clusters: number[];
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

/** Liegt die Kugel ganz neben dem Blickfeld? */
function outsideView(planes: readonly THREE.Vector3[], eye: THREE.Vector3, x: number, y: number, z: number, r: number): boolean {
  return planes.some((n) => n.x * (x - eye.x) + n.y * (y - eye.y) + n.z * (z - eye.z) < -r - STALE.distance);
}

const _ball = new THREE.Sphere();

/** Spiegelt sich die Kugel im Wasser? Mit demselben Rand wie im Bild, die Auswahl gilt für mehrere Bilder. */
function mirrors(view: THREE.Frustum, x: number, y: number, z: number, r: number): boolean {
  _ball.center.set(x, y, z);
  _ball.radius = r + STALE.distance + STALE.angle * _ball.center.distanceTo(_origin);
  return view.intersectsSphere(_ball);
}

/** Liegt die Kugel neben dem Ausschnitt der Schattenkarte? */
export function outsideMap({ right, up, position, radius }: ShadowView, x: number, y: number, z: number, r: number): boolean {
  // Die Mitte liegt vor der Kamera und wandert deshalb beim Drehen mit.
  const reach = radius + r + STALE.distance + STALE.angle * radius;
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


const layoutOf = (geometry: THREE.BufferGeometry): string =>
  Object.entries(geometry.attributes).map(([name, a]) => `${name} ${a.array.constructor.name} ${a.itemSize} ${a.normalized}`).sort().join();
