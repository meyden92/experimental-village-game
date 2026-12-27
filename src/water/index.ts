import * as THREE from 'three/webgpu';
import { attribute, cameraViewMatrix, float, Fn, mix, positionView, smoothstep, sRGBTransferEOTF, vec3, vec4 } from 'three/tsl';
import type { App, System } from '../core/app.ts';
import { unpackMesh } from './mesh.ts';
import { waveLean } from './waves.ts';

const LOOK = {
  /** Zum Ufer hin scheint der Grund durch. Linear. */
  shallow: [0.03, 0.033, 0.023] as const,
  /** Abstand vom Ufer (m), ab dem man keinen Grund mehr sieht */
  clear: 3.2,
  /** Im Luftbild liegt über der Farbe des Wassers noch Himmel. */
  body: 0.6,
  roughness: 0.05,
};

/** Wasserflächen aller Seen und Teiche des Dorfs in einem Netz, siehe tools/water/build.ts */
export async function water(app: App): Promise<System> {
  const response = await fetch(`${import.meta.env.BASE_URL}water/lakes.bin`);
  if (!response.ok) throw new Error(`water/lakes.bin: ${response.status}`);
  const { vertices, index, colors } = unpackMesh(await response.arrayBuffer());
  const packed = new THREE.InterleavedBuffer(vertices, 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(packed, 3, 0));
  geometry.setAttribute('shore', new THREE.InterleavedBufferAttribute(packed, 1, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array((vertices.length / 4) * 4).map((_, i) => (i % 4 === 1 ? 127 : 0)), 4, true));
  geometry.setAttribute('body', new THREE.BufferAttribute(colors, 4, true));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));

  const material = waterMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Wasser';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  app.scene.add(mesh);
  return {
    dispose() {
      app.scene.remove(mesh);
      geometry.dispose();
      material.dispose();
    },
  };
}

function waterMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  material.userData.weather = false;
  const shore = attribute<'float'>('shore', 'float');
  material.colorNode = mix(vec3(...LOOK.shallow), (sRGBTransferEOTF(attribute<'vec4'>('body', 'vec4').rgb) as THREE.Node<'vec3'>).mul(LOOK.body), smoothstep(0, LOOK.clear, shore));
  material.roughnessNode = float(LOOK.roughness);
  material.normalNode = Fn(() => {
    const lean = waveLean(positionView.length());
    return cameraViewMatrix.mul(vec4(lean.x.negate(), 1, lean.y.negate(), 0)).xyz.normalize();
  })();
  return material;
}
