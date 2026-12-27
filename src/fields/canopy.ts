import earcut from 'earcut';
import * as THREE from 'three/webgpu';
import { groundTextures } from '../ground/textures.ts';
import type { CellPart, LayerFactory } from '../world/layer.ts';
import { sampleTerrain } from '../world/terrain.ts';
import { contains, CROPS, fieldAt, fieldsIn, type Field, type Point } from './data.ts';
import { createCanopyMaterial, createVergeMaterial } from './materials.ts';
import { loadPlants } from './plants.ts';
import { wildness } from './scatter.ts';

/** Bestellte Felder in der Ferne als Flächen auf Pflanzenhöhe, bis die Fernsicht übernimmt. */

const CELL = 125;
const UNTIL = 700;
/** Raster, in dem die Fläche dem Gelände folgt */
const GRID = 6.25;
/** Grasstreifen um jedes Feld: Schritt entlang des Rands und Querschnitt als [Abstand nach außen in m, Anteil der Höhe] */
const VERGE = { step: 2.2, profile: [[-0.35, 0], [0.25, 0.85], [0.9, 1], [1.6, 0]] } as const;

/** Schneidet einen Ring an einem achsparallelen Quadrat ab (Sutherland-Hodgman). */
export function clip(ring: readonly Point[], x0: number, z0: number, x1: number, z1: number): Point[] {
  let points = [...ring];
  for (const [axis, limit, sign] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]] as const) {
    const next: Point[] = [];
    points.forEach((b, i) => {
      const a = points[(i + points.length - 1) % points.length]!;
      const [da, db] = [(a[axis] - limit) * sign, (b[axis] - limit) * sign];
      if (da >= 0 !== db >= 0) {
        const t = da / (da - db);
        next.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      if (db >= 0) next.push(b);
    });
    points = next;
  }
  return points;
}

export interface CanopyMesh {
  position: number[];
  normal: number[];
  row: number[];
  index: number[];
}

/** Fläche und Rand eines Felds in einem Quadrat, Lage relativ zu dessen Ecke */
export function buildCanopy(field: Field, x0: number, z0: number, size: number, heightAt: (x: number, z: number) => number, out: CanopyMesh): void {
  const kind = CROPS.indexOf(field.crop);
  const vertex = (x: number, z: number, high: number, nx = 0, nz = 0): number => {
    out.position.push(x - x0, heightAt(x, z) + (high === 0 ? -0.1 : 0), z - z0);
    const length = Math.hypot(nx, 0.7, nz);
    out.normal.push(nx / length, 0.7 / length, nz / length);
    out.row.push(field.dx, field.dz, kind, high);
    return out.position.length / 3 - 1;
  };
  const shared = new Map<string, number>();
  const corner = (x: number, z: number): number => {
    const key = `${x}_${z}`;
    let at = shared.get(key);
    if (at === undefined) shared.set(key, (at = vertex(x, z, 1)));
    return at;
  };
  // Quadrate, durch die ein Rand läuft
  const cut = new Set<number>();
  const n = Math.round(size / GRID);
  for (const ring of field.rings) {
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      const part = clipLine(ax, az, bx, bz, x0, z0, x0 + size, z0 + size);
      if (!part) return;
      const [px, pz, qx, qz] = part;
      const steps = Math.max(Math.ceil(Math.hypot(qx - px, qz - pz) / GRID), 1);
      const long = Math.hypot(bx - ax, bz - az) || 1;
      let [nx, nz] = [(bz - az) / long, -(bx - ax) / long];
      if (contains(field, (px + qx) / 2 + nx * 0.05, (pz + qz) / 2 + nz * 0.05)) [nx, nz] = [-nx, -nz];
      let last: [number, number] | null = null;
      for (let s = 0; s <= steps; s++) {
        const [x, z] = [px + ((qx - px) * s) / steps, pz + ((qz - pz) * s) / steps];
        const pair: [number, number] = [vertex(x, z, 0, nx, nz), vertex(x, z, 1, nx, nz)];
        if (last) out.index.push(last[0], pair[0], last[1], pair[0], pair[1], last[1]);
        last = pair;
      }
      for (let s = 0; s <= steps * 8; s++) {
        const c = Math.floor((px + ((qx - px) * s) / (steps * 8) - x0) / GRID), r = Math.floor((pz + ((qz - pz) * s) / (steps * 8) - z0) / GRID);
        for (const [dc, dr] of [[0, 0], [-1, 0], [0, -1]] as const) if (c + dc >= 0 && r + dr >= 0 && c + dc < n && r + dr < n) cut.add((r + dr) * n + c + dc);
      }
    });
  }
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const [x, z] = [x0 + c * GRID, z0 + r * GRID];
      if (x > field.x1 || z > field.z1 || x + GRID < field.x0 || z + GRID < field.z0) continue;
      if (!cut.has(r * n + c)) {
        if (!contains(field, x + GRID / 2, z + GRID / 2)) continue;
        const [a, b, d, e] = [corner(x, z), corner(x + GRID, z), corner(x, z + GRID), corner(x + GRID, z + GRID)];
        out.index.push(a, d, b, b, d, e);
        continue;
      }
      const [outer, ...holes] = field.rings.map((ring) => clip(ring, x, z, x + GRID, z + GRID));
      if (!outer || outer.length < 3) continue;
      const flat = outer.flat() as number[];
      const starts: number[] = [];
      for (const hole of holes) {
        if (hole.length < 3) continue;
        starts.push(flat.length / 2);
        flat.push(...(hole.flat() as number[]));
      }
      const triangles = earcut(flat, starts.length ? starts : undefined);
      for (let i = 0; i < triangles.length; i += 3) {
        const [a, b, d] = [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!].map((k) => [flat[k * 2]!, flat[k * 2 + 1]!] as const) as [Point, Point, Point];
        const turn = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
        if (Math.abs(turn) < 1e-4) continue;
        const [ia, ib, id] = [corner(...a), corner(...b), corner(...d)];
        out.index.push(...(turn > 0 ? [ia, id, ib] : [ia, ib, id]));
      }
    }
  }
}

export interface VergeMesh {
  position: number[];
  /** Richtung nach außen x, z und Anteil der Höhe */
  edge: number[];
  index: number[];
}

/** Hohes Gras am Rand eines Felds als flacher Wall. Aus der Ferne schließt er die Lücken zwischen den einzelnen Pflanzen des Rains. */
export function buildVerge(field: Field, x0: number, z0: number, size: number, heightAt: (x: number, z: number) => number, out: VergeMesh): void {
  const inside = (x: number, z: number) => x >= x0 && z >= z0 && x <= x0 + size && z <= z0 + size;
  for (const ring of field.rings) {
    ring.forEach(([ax, az], i) => {
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      const part = clipLine(ax, az, bx, bz, x0, z0, x0 + size, z0 + size);
      if (!part) return;
      const [px, pz, qx, qz] = part;
      const long = Math.hypot(bx - ax, bz - az) || 1;
      let [nx, nz] = [(bz - az) / long, -(bx - ax) / long];
      if (contains(field, (px + qx) / 2 + nx * 0.05, (pz + qz) / 2 + nz * 0.05)) [nx, nz] = [-nx, -nz];
      const steps = Math.max(Math.ceil(Math.hypot(qx - px, qz - pz) / VERGE.step), 1);
      const width = VERGE.profile.length;
      const first = out.position.length / 3;
      for (let s = 0; s <= steps; s++) {
        const [x, z] = [px + ((qx - px) * s) / steps, pz + ((qz - pz) * s) / steps];
        const wild = wildness(x, z, nx, nz), narrow = 0.45 + 0.55 * wild;
        for (const [off, high] of VERGE.profile) {
          const [vx, vz] = [x + nx * off * narrow, z + nz * off * narrow];
          // Die Höhe außerhalb der Zelle kennt sie nicht, dort gilt die des Rands.
          out.position.push(vx - x0, inside(vx, vz) ? heightAt(vx, vz) : heightAt(x, z), vz - z0);
          out.edge.push(nx, nz, high * wild);
        }
        if (s === 0) continue;
        // Wo gleich das nächste Feld beginnt, ist kein Platz für einen Rain.
        const [mx, mz] = [x - ((qx - px) * 0.5) / steps, z - ((qz - pz) * 0.5) / steps];
        if (fieldAt(mx + nx * 0.8, mz + nz * 0.8)) continue;
        for (let k = 0; k < width - 1; k++) {
          const a = first + (s - 1) * width + k, b = a + width;
          out.index.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    });
  }
}

function clipLine(ax: number, az: number, bx: number, bz: number, x0: number, z0: number, x1: number, z1: number): [number, number, number, number] | null {
  let [from, to] = [0, 1];
  for (const [p, q] of [[ax - bx, ax - x0], [bx - ax, x1 - ax], [az - bz, az - z0], [bz - az, z1 - az]] as const) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
  }
  return from < to ? [ax + (bx - ax) * from, az + (bz - az) * from, ax + (bx - ax) * to, az + (bz - az) * to] : null;
}

export const canopy: LayerFactory = async (_app, world) => {
  const [textures, plants] = await Promise.all([groundTextures(), loadPlants()]);
  const material = createCanopyMaterial(textures, plants.colors);
  const grass = createVergeMaterial(textures);
  return {
    id: 'felder',
    cellSize: CELL,
    levels: [{ until: UNTIL }],
    async build(cell): Promise<CellPart> {
      const { heights, entry } = world.tile(cell.entry);
      const mesh: CanopyMesh = { position: [], normal: [], row: [], index: [] };
      const verge: VergeMesh = { position: [], edge: [], index: [] };
      const heightAt = (x: number, z: number) => sampleTerrain(heights, entry, x, z);
      for (const field of fieldsIn(cell.x, cell.z, cell.x + CELL, cell.z + CELL)) {
        buildCanopy(field, cell.x, cell.z, CELL, heightAt, mesh);
        buildVerge(field, cell.x, cell.z, CELL, heightAt, verge);
      }
      if (mesh.index.length === 0) return { dispose() {} };
      const object = new THREE.Group();
      const add = (part: { position: number[]; index: number[] }, own: Record<string, [values: number[], size: number]>, look: THREE.Material) => {
        if (part.index.length === 0) return;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(part.position, 3));
        geometry.setAttribute('corner', new THREE.Float32BufferAttribute(new Float32Array(part.position.length).map((_, i) => [cell.x, 0, cell.z][i % 3]!), 3));
        for (const [name, [values, size]] of Object.entries(own)) geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
        geometry.setIndex(part.index);
        const made = new THREE.Mesh(geometry, look);
        made.receiveShadow = true;
        object.add(made);
      };
      add(mesh, { normal: [mesh.normal, 3], row: [mesh.row, 4] }, material);
      add(verge, { edge: [verge.edge, 3] }, grass);
      return { object, dispose: () => object.children.forEach((made) => (made as THREE.Mesh).geometry.dispose()) };
    },
    dispose() {
      material.dispose();
      grass.dispose();
    },
  };
};
