import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { SKY_BLOCKER } from '../sky/skylight-field.ts';
import { createYardHouseMaterials } from './house-material.ts';

/** Neuburger Straße 19a und ihre Garage: eigenes Modell aus tools/yard/house/ statt des Generators. */
export const YARD_HOUSE: readonly string[] = ['DEBY_LOD2_3961925', 'DEBY_LOD2_3962420'];
/** Ursprung des Modells in Weltmetern (x, z); Höhen sind Welthöhen. */
const ORIGIN = [-592, -510] as const;

/** Die Dachziegel sind zu fein für jede Schattenkarte, an ihrer Stelle wirft eine Platte den Schatten. */
const TILES = 'ziegel';
const SHADE = 'schatten';

export interface YardHouse {
  /** Haus oder Garage, eingehängt in eine Zelle mit eigenem Ursprung. */
  model(id: string, cell: { x: number; z: number }): THREE.Group;
  dispose(): void;
}

/** houses: Ordner mit den Texturen des Generators */
export async function loadYardHouse(houses: string): Promise<YardHouse> {
  const base = `${import.meta.env.BASE_URL}yard/`;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [{ scene }, looks] = await Promise.all([loader.loadAsync(`${base}house.glb`), createYardHouseMaterials(base, houses)]);
  // Zeichnet nichts, wirft nur Schatten.
  const shade = new THREE.MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false });
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  for (const mesh of meshes) {
    const name = (mesh.material as THREE.Material).name;
    const isShade = name === SHADE;
    const look = isShade ? shade : looks.materials[name];
    if (!look) throw new Error(`house.glb: kein Material für "${name}"`);
    (mesh.material as THREE.Material).dispose();
    mesh.material = look;
    mesh.castShadow = name !== TILES;
    mesh.receiveShadow = !isShade;
    if (name !== TILES) mesh.layers.enable(SKY_BLOCKER);
  }
  return {
    model(id, cell) {
      const group = new THREE.Group();
      group.position.set(ORIGIN[0] - cell.x, 0, ORIGIN[1] - cell.z);
      const key = id.slice(-7);
      for (const mesh of meshes) if (mesh.name.startsWith(key)) group.add(mesh.clone());
      return group;
    },
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      looks.dispose();
      shade.dispose();
    },
  };
}
