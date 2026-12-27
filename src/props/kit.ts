import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { WIRE } from './format.ts';
import { PART_NAMES, type PartName } from './materials.ts';

export interface KitPart {
  part: PartName;
  geometry: THREE.BufferGeometry;
}

/** Je Modell vier Stufen von nah nach fern, je Stufe ein Netz pro Material. */
export type Kit = Map<string, KitPart[][]>;

export async function loadKit(url = `${import.meta.env.BASE_URL}models/props/kit.glb`): Promise<Kit> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.loadAsync(url);
  const kit: Kit = new Map();
  scene.updateMatrixWorld(true);
  for (const node of scene.children) {
    const [name, level] = String(node.userData['name'] ?? node.name).split('@') as [string, string];
    let levels = kit.get(name);
    if (!levels) kit.set(name, (levels = [[], [], [], []]));
    node.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      const part = PART_NAMES.find((p) => p === (child.material as THREE.Material).name);
      if (!part) throw new Error(`Unbekanntes Material in ${name}: ${(child.material as THREE.Material).name}`);
      levels[Number(level)]!.push({ part: name === WIRE ? 'line' : part, geometry: unpack(child.geometry, child.matrixWorld) });
    });
  }
  // Einfache Modelle haben für die Ferne keine eigene Stufe.
  for (const levels of kit.values()) if (levels[3]!.length === 0) levels[3] = levels[2]!;
  return kit;
}

/** Macht aus den gepackten Ecken eine Geometrie in Metern, die sich alle Exemplare teilen. */
function unpack(source: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const packed = source.getAttribute('position');
  const position = new THREE.Float32BufferAttribute(new Float32Array(packed.count * 3), 3);
  const point = new THREE.Vector3();
  for (let i = 0; i < packed.count; i++) {
    point.fromBufferAttribute(packed, i).applyMatrix4(matrix);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  const surface = source.getAttribute('_mat') as THREE.BufferAttribute;
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(source.index);
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', source.getAttribute('normal'));
  geometry.setAttribute('uv', source.getAttribute('uv'));
  geometry.setAttribute('color', source.getAttribute('color'));
  // Als Anteil 0 bis 1 übergeben, damit WebGPU und WebGL 2 dasselbe lesen.
  geometry.setAttribute('_mat', new THREE.BufferAttribute(surface.array, surface.itemSize, true));
  return geometry;
}
