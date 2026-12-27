import * as THREE from 'three/webgpu';
import start from '../../data/start.json' with { type: 'json' };
import { TILE_SIZE } from './grid.ts';
import type { SystemFactory } from '../core/app.ts';

/** Leere Welt: ebener Boden mit Kachelraster und zwei Körpern zum Größenvergleich. */
type Triple = [number, number, number];

const GROUND = { size: 12000, color: 0x6f7a52 };
const GRID = { tiles: 8, color: 0x39422b };
/** Körper zum Größenvergleich, Lage relativ zum Startplatz. */
const MARKERS: { name: string; size: Triple; position: Triple; color: number }[] = [
  { name: 'Mensch', size: [0.45, 1.75, 0.3], position: [2.2, 0, -1.6], color: 0x3e5f8a },
  { name: 'Haus', size: [9, 6, 11], position: [-6, 0, 12], color: 0xe9e2d2 },
];

export const emptyWorld: SystemFactory = ({ scene, colliders }) => {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const add = (geometry: THREE.BufferGeometry, color: number): THREE.Mesh => {
    const material = new THREE.MeshStandardNodeMaterial({ color, roughness: 1 });
    geometries.push(geometry);
    materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // In Kachelgröße geteilt: Auf kilometergroßen Dreiecken rechnet die Grafikkarte
  // Positionen so ungenau, dass Schatten sichtbar neben ihren Körpern liegen.
  const cells = GROUND.size / TILE_SIZE;
  add(new THREE.PlaneGeometry(GROUND.size, GROUND.size, cells, cells).rotateX(-Math.PI / 2), GROUND.color);

  for (const { name, size, position, color } of MARKERS) {
    const [w, h, d] = size;
    const mesh = add(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), color);
    mesh.name = name;
    mesh.position.set(start.position[0]! + position[0], position[1], start.position[2]! + position[2]);
    mesh.castShadow = true;
    mesh.updateMatrix();
    colliders.add(name, mesh.geometry, { matrix: mesh.matrix });
  }

  const grid = new THREE.GridHelper(GRID.tiles * TILE_SIZE, GRID.tiles, GRID.color, GRID.color);
  grid.position.y = 0.02;
  group.add(grid);

  scene.add(group);
  return {
    dispose() {
      scene.remove(group);
      for (const { name } of MARKERS) colliders.remove(name);
      grid.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
};
