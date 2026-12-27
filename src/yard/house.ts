import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { SKY_BLOCKER } from '../sky/skylight-field.ts';
import { SHADOW_ONLY } from '../sky/sun-shadow.ts';
import { createYardHouseMaterials } from './house-material.ts';
import { SHADE as SHADE_ATTRIBUTE } from './shade.ts';

/** Eigene Modelle aus tools/yard/house/ statt des Generators, siehe models.ts. */

/** Ursprung des Modells in Weltmetern (x, z); Höhen sind Welthöhen. */
const ORIGIN = [-592, -510] as const;

/** Die Ziegel werfen selbst keinen Schatten, dafür steht ein leichteres Modell. */
const TILES = 'ziegel';
const SHADE = 'schatten';

export interface YardHouse {
  /** Haus oder Garage, eingehängt in eine Zelle mit eigenem Ursprung. */
  model(id: string, cell: { x: number; z: number }): THREE.Group;
  dispose(): void;
}

/** file: Schlüssel aus YARD_MODELS, houses: Ordner mit den Texturen des Generators, environment: Spiegelung der Szene */
export async function loadYardHouse(file: string, environment: THREE.Texture): Promise<YardHouse> {
  const base = `${import.meta.env.BASE_URL}yard/`;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [{ scene }, looks] = await Promise.all([loader.loadAsync(`${base}${file}.glb`), createYardHouseMaterials(`${file}-mask`, environment)]);
  const shade = new THREE.MeshBasicNodeMaterial();
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
  });
  for (const mesh of meshes) {
    const name = (mesh.material as THREE.Material).name;
    const isShade = name === SHADE;
    const look = isShade ? shade : looks.materials[name];
    if (!look) throw new Error(`${file}.glb: kein Material für "${name}"`);
    (mesh.material as THREE.Material).dispose();
    mesh.material = look;
    mesh.castShadow = name !== TILES;
    mesh.receiveShadow = !isShade;
    if (isShade) mesh.layers.set(SHADOW_ONLY);
    if (name !== TILES) mesh.layers.enable(SKY_BLOCKER);
    widenShade(mesh.geometry);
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

/** WebGPU kennt Attribute mit nur einem Wert je Ecke in three.js nur in 32 Bit, in der Datei ist es ein Byte. */
function widenShade(geometry: THREE.BufferGeometry): void {
  const name = SHADE_ATTRIBUTE.toLowerCase();
  const stored = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
  if (stored) geometry.setAttribute(name, new THREE.BufferAttribute(Float32Array.from({ length: stored.count }, (_, i) => stored.getX(i)), 1));
}
