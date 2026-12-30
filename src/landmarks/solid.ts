import * as THREE from 'three/webgpu';

/**
 * Feste Körper eines Wahrzeichens in Weltmetern, ein Netz je Material.
 * Die Dateien speichern Positionen gepackt, die Kollision rechnet mit Metern.
 */
export function solidGeometry(object: THREE.Object3D, matrix: THREE.Matrix4): { geometry: THREE.BufferGeometry; material: string }[] {
  const out: { geometry: THREE.BufferGeometry; material: string }[] = [];
  const point = new THREE.Vector3();
  object.updateWorldMatrix(true, true);
  object.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const world = new THREE.Matrix4().multiplyMatrices(matrix, o.matrixWorld);
    const packed = o.geometry.getAttribute('position');
    const position = new Float32Array(packed.count * 3);
    for (let i = 0; i < packed.count; i++) {
      point.fromBufferAttribute(packed, i).applyMatrix4(world).toArray(position, i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setIndex(o.geometry.index);
    out.push({ geometry, material: (o.material as THREE.Material).name });
  });
  return out;
}
