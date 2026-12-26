import * as THREE from 'three/webgpu';
import { context } from 'three/tsl';

/**
 * Teilt ein ausgestanztes Material in zwei: Das zurückgegebene zeichnet nur die Tiefe und stanzt
 * dabei aus, das übergebene rechnet danach Licht und Farbe, aber nur noch für das vorderste Blatt.
 * Die Grafikkarte kann Ausgestanztes sonst nicht vorab verwerfen und beleuchtet jedes verdeckte Blatt.
 * Beide brauchen ein eigenes Netz mit derselben Geometrie und Lage.
 */
export function splitCutout(material: THREE.NodeMaterial): THREE.NodeMaterial {
  const depth = new THREE.MeshBasicNodeMaterial({ colorWrite: false, side: material.side });
  depth.name = `${material.name} Tiefe`;
  depth.maskNode = material.maskNode;
  depth.positionNode = material.positionNode;
  material.maskNode = null;
  material.depthWrite = false;
  material.depthFunc = THREE.EqualDepth;
  // Beide Netze müssen auf das Bit genau dieselbe Tiefe ergeben.
  depth.contextNode = material.contextNode = context({ invariant: true }) as unknown as typeof material.contextNode;
  return depth;
}
