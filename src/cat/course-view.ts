import * as THREE from 'three/webgpu';
import type { App, SystemFactory } from '../core/app.ts';
import { settle } from '../core/loop.ts';
import { TILE_SIZE } from '../world/grid.ts';
import { COURSE, coursePieces, type CoursePilot } from './course.ts';
import type { CatPlayer } from './player.ts';
import { fadeInFrontOfCat } from './occlusion.ts';

const GROUND = { size: 1000, color: 0x7d8564 };
const LEAVES = { color: 0x5f7d3a, z: 21.2, count: 160 };

/** Schnittstelle für tools/cat/course.ts, nur mit ?course&manual aktiv. */
export interface CourseAutomation {
  /** Namen aller Abschnitte in Reihenfolge */
  legs: string[];
  /** Läuft bis in den Abschnitt hinein und gibt die Lage der Katze zurück. */
  runInto(leg: number, frames: number): Promise<string>;
  /** Läuft bis zur Stelle z und zeigt die Katze von der Seite. */
  beside(z: number, frames: number): Promise<string>;
}

declare global {
  interface Window {
    __course?: CourseAutomation;
  }
}

/** Ebene mit dem Testparcours, ersetzt die Welt bei ?course. */
export const courseWorld: SystemFactory = ({ scene, colliders }) => {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials = new Map<string, THREE.MeshStandardNodeMaterial>();
  const material = (color: number, fades = false) => {
    const key = `${color} ${fades}`;
    let found = materials.get(key);
    if (!found) {
      materials.set(key, (found = new THREE.MeshStandardNodeMaterial({ color, roughness: 1 })));
      if (fades) fadeInFrontOfCat(found);
    }
    return found;
  };

  const cells = GROUND.size / TILE_SIZE;
  const ground = new THREE.PlaneGeometry(GROUND.size, GROUND.size, cells, cells).rotateX(-Math.PI / 2);
  geometries.push(ground);
  const floor = new THREE.Mesh(ground, material(GROUND.color));
  floor.receiveShadow = true;
  group.add(floor);

  const pieces = coursePieces();
  for (const piece of pieces) {
    geometries.push(piece.geometry);
    const mesh = new THREE.Mesh(piece.geometry, material(piece.color, piece.blocksCamera === false));
    mesh.applyMatrix4(piece.matrix);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    colliders.add(piece.id, piece.geometry, piece);
  }

  // Blätter ohne Kollision vor dem Tor: Sie blenden aus, wenn sie die Katze verdecken.
  const leaf = new THREE.PlaneGeometry(0.09, 0.05);
  geometries.push(leaf);
  const green = material(LEAVES.color, true);
  green.side = THREE.DoubleSide;
  const leaves = new THREE.InstancedMesh(leaf, green, LEAVES.count);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < LEAVES.count; i++) {
    const t = i * 2.399963;
    matrix.makeRotationFromEuler(new THREE.Euler(t * 3, t * 5, t * 7));
    matrix.setPosition(Math.sin(t * 11) * 1.2, 0.35 + Math.abs(Math.sin(t * 13)) * 0.7, LEAVES.z + Math.sin(t * 17) * 0.25);
    leaves.setMatrixAt(i, matrix);
  }
  leaves.castShadow = true;
  group.add(leaves);

  scene.add(group);
  return {
    dispose() {
      scene.remove(group);
      for (const piece of pieces) colliders.remove(piece.id);
      leaves.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials.values()) m.dispose();
    },
  };
};

export function exposeCourse(app: App, player: CatPlayer, pilot: CoursePilot): void {
  let station = '';
  window.__course = {
    legs: COURSE.map((leg) => (station = leg.station ?? station)),
    async runInto(leg, frames) {
      // Nur rechnen, nicht zeichnen: In der Cloud dauert jedes Bild lange.
      while (pilot.leg < leg && !pilot.done) player.update(1 / 60);
      await settle(app, frames);
      return pilot.state();
    },
    async beside(z, frames) {
      while (player.motion.position.z < z && !pilot.done) player.update(1 / 60);
      const camera = () => {
        const at = player.motion.position;
        app.camera.position.set(at.x + 1.3, at.y + 0.45, at.z);
        app.camera.lookAt(at.x, at.y + 0.18, at.z);
      };
      const side = { update: camera, dispose() {} };
      await app.add(() => side);
      await settle(app, frames);
      return pilot.state();
    },
  };
}
