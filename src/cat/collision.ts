import * as THREE from 'three/webgpu';
import { MeshBVH } from 'three-mesh-bvh';
import type { Footing, Ground } from '../world/terrain.ts';

export interface ColliderOptions {
  /** Lage der Geometrie in der Welt, auch ungleichmäßig skaliert wie bei schlanken Bäumen */
  matrix?: THREE.Matrix4;
  /** Rinde, Holzzäune: Die Katze kann sich festkrallen und klettern. */
  climbable?: boolean;
  /** false bei dünnen Teilen (Pfosten, Äste), durch die die Kamera hindurchdarf. */
  blocksCamera?: boolean;
  /** Klang der Pfoten darauf, Vorgabe `stone` */
  footing?: Footing;
  /** Fährt oder läuft umher: Daran haftet keine Marke. */
  roams?: boolean;
}

export interface Contact {
  /** Kennung des Körpers */
  id: string;
  /** Nächster Punkt der Oberfläche */
  point: THREE.Vector3;
  /** Von der Oberfläche zur Kugelmitte */
  normal: THREE.Vector3;
  distance: number;
  /** Siehe ColliderOptions */
  roams: boolean;
}

export interface Surface {
  y: number;
  /** Außenseite der Fläche. Zeigt sie nach unten, lag der Punkt darüber im Inneren eines Körpers. */
  normal: THREE.Vector3;
  footing: Footing;
}

export type ColliderFilter = 'all' | 'climbable' | 'camera';

interface Collider {
  id: string;
  bvh: MeshBVH;
  toWorld: THREE.Matrix4;
  toLocal: THREE.Matrix4;
  normals: THREE.Matrix3;
  /** Kleinster Maßstab der drei Achsen. So groß gesucht, bleibt im Suchbaum nichts übersehen. */
  scale: number;
  climbable: boolean;
  blocksCamera: boolean;
  footing: Footing;
  roams: boolean;
  bounds: THREE.Box3;
  cells: string[];
}

const CELL = 16;
/** Ab dieser Neigung (52°) trägt eine Fläche die Katze nicht mehr; Hausdächer bis 45° schon. */
export const WALKABLE_NY = Math.cos(THREE.MathUtils.degToRad(52));

const box = new THREE.Box3();
const localCenter = new THREE.Vector3();
const worldNormal = new THREE.Vector3();
const worldPoint = new THREE.Vector3();
const axisOf = new THREE.Vector3();
const corners = new THREE.Triangle();
const sphere = new THREE.Sphere();
const ray = new THREE.Ray();
const DOWN = new THREE.Vector3(0, -1, 0);

/** Ecken eines Dreiecks in der Welt, gilt bis zum nächsten Aufruf */
function toWorldCorners({ a, b, c }: THREE.Triangle, { toWorld }: Collider): THREE.Triangle {
  corners.a.copy(a).applyMatrix4(toWorld);
  corners.b.copy(b).applyMatrix4(toWorld);
  corners.c.copy(c).applyMatrix4(toWorld);
  return corners;
}

/**
 * Alles Feste in der Welt außer dem Gelände. Arbeitspakete melden Geometrie an und beim
 * Entladen wieder ab. Flächen müssen nach außen zeigen, sonst gelten sie von oben als nicht
 * begehbar. Gleiche Geometrie mit verschiedener `matrix` teilt sich den Suchbaum.
 */
export class Colliders {
  private readonly all = new Map<string, Collider>();
  private readonly cells = new Map<string, Set<Collider>>();
  private readonly trees = new WeakMap<THREE.BufferGeometry, MeshBVH>();
  private readonly found = new Set<Collider>();

  get size(): number {
    return this.all.size;
  }

  add(id: string, geometry: THREE.BufferGeometry, options: ColliderOptions = {}): void {
    if (this.all.has(id)) throw new Error(`Kollisionskörper "${id}" gibt es schon`);
    let bvh = this.trees.get(geometry);
    if (!bvh) {
      // indirect: Die Geometrie bleibt unverändert, sie wird oft auch gezeichnet.
      bvh = new MeshBVH(geometry, { indirect: true });
      this.trees.set(geometry, bvh);
    }
    const toWorld = options.matrix?.clone() ?? new THREE.Matrix4();
    const bounds = bvh.getBoundingBox(new THREE.Box3()).applyMatrix4(toWorld);
    const collider: Collider = {
      id,
      bvh,
      toWorld,
      toLocal: toWorld.clone().invert(),
      normals: new THREE.Matrix3().getNormalMatrix(toWorld),
      scale: Math.min(...[0, 1, 2].map((axis) => axisOf.setFromMatrixColumn(toWorld, axis).length())),
      climbable: options.climbable ?? false,
      blocksCamera: options.blocksCamera ?? true,
      footing: options.footing ?? 'stone',
      roams: options.roams ?? false,
      bounds,
      cells: [],
    };
    for (let ix = Math.floor(bounds.min.x / CELL); ix <= Math.floor(bounds.max.x / CELL); ix++) {
      for (let iz = Math.floor(bounds.min.z / CELL); iz <= Math.floor(bounds.max.z / CELL); iz++) {
        const key = `${ix}_${iz}`;
        collider.cells.push(key);
        let cell = this.cells.get(key);
        if (!cell) this.cells.set(key, (cell = new Set()));
        cell.add(collider);
      }
    }
    this.all.set(id, collider);
  }

  remove(id: string): void {
    const collider = this.all.get(id);
    if (!collider) return;
    this.all.delete(id);
    for (const key of collider.cells) {
      const cell = this.cells.get(key)!;
      cell.delete(collider);
      if (cell.size === 0) this.cells.delete(key);
    }
  }

  /** Nächster Punkt der Oberfläche innerhalb von `radius`. `steepOnly` übergeht begehbare Flächen. */
  closest(center: THREE.Vector3, radius: number, filter: ColliderFilter = 'all', steepOnly = false): Contact | null {
    let best = radius;
    let hit: Contact | null = null;
    box.min.copy(center).subScalar(radius);
    box.max.copy(center).addScalar(radius);
    for (const c of this.near(box, filter)) {
      localCenter.copy(center).applyMatrix4(c.toLocal);
      sphere.center.copy(localCenter);
      sphere.radius = best / c.scale;
      c.bvh.shapecast({
        intersectsBounds: (b) => b.intersectsSphere(sphere),
        intersectsTriangle: (triangle) => {
          // In der Welt gemessen, denn ein gestreckter Körper verzerrt Abstände und Normalen.
          toWorldCorners(triangle, c);
          corners.closestPointToPoint(center, worldPoint);
          const distance = worldPoint.distanceTo(center);
          if (distance >= best) return false;
          corners.getNormal(worldNormal);
          if (steepOnly && Math.abs(worldNormal.y) > WALKABLE_NY) return false;
          best = distance;
          sphere.radius = best / c.scale;
          const point = worldPoint.clone();
          const normal = center.clone().sub(point);
          if (distance > 1e-6) normal.divideScalar(distance);
          else normal.copy(worldNormal);
          hit = { id: c.id, point, normal, distance, roams: c.roams };
          return false;
        },
      });
    }
    return hit;
  }

  overlaps(center: THREE.Vector3, radius: number, filter: ColliderFilter = 'all'): boolean {
    box.min.copy(center).subScalar(radius);
    box.max.copy(center).addScalar(radius);
    for (const c of this.near(box, filter)) {
      sphere.center.copy(center).applyMatrix4(c.toLocal);
      sphere.radius = radius / c.scale;
      const meets = c.bvh.shapecast({
        intersectsBounds: (b) => b.intersectsSphere(sphere),
        intersectsTriangle: (triangle) => toWorldCorners(triangle, c).closestPointToPoint(center, worldPoint).distanceTo(center) <= radius,
      });
      if (meets) return true;
    }
    return false;
  }

  /** Alle Flächen auf einer Senkrechten zwischen `top` und `bottom`, die höchste zuerst. */
  surfacesBelow(x: number, z: number, top: number, bottom: number): Surface[] {
    const surfaces: Surface[] = [];
    box.min.set(x, bottom, z);
    box.max.set(x, top, z);
    for (const c of this.near(box, 'all')) {
      ray.origin.set(x, top, z).applyMatrix4(c.toLocal);
      ray.direction.copy(DOWN).transformDirection(c.toLocal);
      for (const hit of c.bvh.raycast(ray, THREE.DoubleSide, 0, (top - bottom) / c.scale)) {
        const { y } = worldPoint.copy(hit.point).applyMatrix4(c.toWorld);
        if (y < bottom) continue;
        const normal = hit.face!.normal.clone().applyNormalMatrix(c.normals);
        surfaces.push({ y, normal, footing: c.footing });
      }
    }
    return surfaces.sort((a, b) => b.y - a.y);
  }

  private near(area: THREE.Box3, filter: ColliderFilter): Set<Collider> {
    this.found.clear();
    for (let ix = Math.floor(area.min.x / CELL); ix <= Math.floor(area.max.x / CELL); ix++) {
      for (let iz = Math.floor(area.min.z / CELL); iz <= Math.floor(area.max.z / CELL); iz++) {
        for (const c of this.cells.get(`${ix}_${iz}`) ?? []) {
          if (filter === 'climbable' && !c.climbable) continue;
          if (filter === 'camera' && !c.blocksCamera) continue;
          if (c.bounds.intersectsBox(area)) this.found.add(c);
        }
      }
    }
    return this.found;
  }
}

/** Neigung des Geländes als Normale. */
export function groundNormal(ground: Ground, x: number, z: number, target: THREE.Vector3): THREE.Vector3 {
  const e = 0.15;
  return target
    .set(
      ground.heightAt(x - e, z) - ground.heightAt(x + e, z),
      2 * e,
      ground.heightAt(x, z - e) - ground.heightAt(x, z + e),
    )
    .normalize();
}
