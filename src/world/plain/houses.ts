import * as THREE from 'three/webgpu';
import landmarkIds from '../../../data/landmarks.json' with { type: 'json' };
import { SKY_BLOCKER } from '../../sky/skylight-field.ts';
import { TILE_SIZE } from '../grid.ts';
import type { Cell, CellPart, LayerFactory } from '../layer.ts';
import type { Building } from '../schema.ts';

/** Schlichte Häuser aus den amtlichen Flächen, bis der Häuser-Generator sie ersetzt. */
const COLORS = { wall: 0xe4dccb, shed: 0xa08a6c, roof: 0x8a4a38 };
const VISIBLE = 700;
const SOLID = 60;

export const plainHouses: LayerFactory = (_app, world) => {
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9 });
  return {
    id: 'haeuser',
    replaces: 'houses',
    cellSize: 125,
    levels: [{ until: VISIBLE }],
    build(cell): CellPart | null {
      const geometry = houseGeometry(buildingsIn(cell, world.tile(cell.entry).tile.buildings), cell);
      if (!geometry) return null;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.layers.enable(SKY_BLOCKER);
      return { object: mesh, dispose: () => geometry.dispose() };
    },
    dispose: () => material.dispose(),
  };
};

export const plainHouseSolids: LayerFactory = (_app, world) => ({
  id: 'haeuser-fest',
  cellSize: 62.5,
  levels: [{ until: SOLID }],
  build(cell): CellPart | null {
    const solids = buildingsIn(cell, world.tile(cell.entry).tile.buildings).flatMap((b) => {
      const geometry = houseGeometry([b], cell);
      return geometry ? [{ id: b.id, geometry, footing: 'tile' as const }] : [];
    });
    return solids.length > 0 ? { solids, dispose() {} } : null;
  },
});

/** Ein Gebäude gehört zu der Zelle, in der die Mitte seines Umrisses liegt. */
function buildingsIn(cell: Cell, buildings: readonly Building[]): Building[] {
  const { x: left, z: top, size, entry } = cell;
  // Die Mitte kann knapp außerhalb der Kachel liegen, dann zählt die nächste Zelle.
  const clamp = (v: number, min: number) => Math.min(Math.max(v, min), min + TILE_SIZE - 1e-6);
  return buildings.filter(({ id, footprint }) => {
    if (id in landmarkIds) return false; // eigenes Modell in src/landmarks/
    const xs = footprint.map((p) => p[0]);
    const zs = footprint.map((p) => p[1]);
    const x = clamp((Math.min(...xs) + Math.max(...xs)) / 2, entry.ix * TILE_SIZE);
    const z = clamp((Math.min(...zs) + Math.max(...zs)) / 2, entry.iz * TILE_SIZE);
    return x >= left && x < left + size && z >= top && z < top + size;
  });
}

export function houseGeometry(
  buildings: readonly Building[],
  { x: x0, z: z0 }: Pick<Cell, 'x' | 'z'>,
): THREE.BufferGeometry | null {
  const position: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  const normal = new THREE.Vector3();
  for (const building of buildings) {
    for (const { t, ring, holes = [] } of building.surfaces) {
      if (t === 'ground') continue;
      newell(ring, normal);
      if (normal.lengthSq() === 0) continue;
      if (t === 'roof') color.set(building.roofColor ?? COLORS.roof);
      else color.set(building.kind === 'structure' ? COLORS.shed : COLORS.wall);
      const flat = flatten(normal);
      const all = [ring, ...holes].flat();
      const faces = THREE.ShapeUtils.triangulateShape(ring.map(flat), holes.map((h) => h.map(flat)));
      for (const face of faces) {
        for (const i of face) {
          const [x, y, z] = all[i]!;
          position.push(x - x0, y, z - z0);
          normals.push(normal.x, normal.y, normal.z);
          colors.push(color.r, color.g, color.b);
        }
      }
    }
  }
  if (position.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

type Point3 = [number, number, number];

/** Normale eines ebenen Rings, zeigt bei Umlauf gegen den Uhrzeigersinn zum Betrachter. */
function newell(ring: readonly Point3[], target: THREE.Vector3): void {
  target.set(0, 0, 0);
  ring.forEach(([ax, ay, az], i) => {
    const [bx, by, bz] = ring[(i + 1) % ring.length]!;
    target.x += (ay - by) * (az + bz);
    target.y += (az - bz) * (ax + bx);
    target.z += (ax - bx) * (ay + by);
  });
  target.normalize();
}

/** Projektion auf die Ebene quer zur längsten Achse der Normale, ohne den Umlaufsinn zu drehen. */
function flatten(n: THREE.Vector3): (p: Point3) => THREE.Vector2 {
  const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
  if (ay >= ax && ay >= az) return ([x, , z]) => (n.y > 0 ? new THREE.Vector2(z, x) : new THREE.Vector2(x, z));
  if (ax >= az) return ([, y, z]) => (n.x > 0 ? new THREE.Vector2(y, z) : new THREE.Vector2(z, y));
  return ([x, y]) => (n.z > 0 ? new THREE.Vector2(x, y) : new THREE.Vector2(y, x));
}
