import * as THREE from 'three/webgpu';
import type { Hiding } from '../core/app.ts';
import { FOOT_LAYER } from '../sky/foot-shade.ts';
import { SHADOW_ONLY } from '../sky/sun-shadow.ts';

/** Größere Netze (m), etwa der Boden, sind nie ganz verdeckt. */
const HIDEABLE = 160;
/** Verdecktes wirft weiter Schatten. */
const ONLY_SHADOW = (1 << SHADOW_ONLY) | (1 << FOOT_LAYER);

/** Stehende Netze, die als Ganzes hinter etwas verschwinden können. */
export class Hideable {
  private readonly meshes = new Map<THREE.Mesh, { box: THREE.Box3; layers: number }>();

  /** Das Objekt muss schon an seinem Platz stehen (`matrixWorld`). */
  watch(object: THREE.Object3D): void {
    const { geometry, layers, frustumCulled, matrixWorld } = object as THREE.Mesh;
    if (!geometry?.boundingBox || !frustumCulled || (layers.mask & 1) === 0 || geometry instanceof THREE.InstancedBufferGeometry) return;
    const box = geometry.boundingBox.clone().applyMatrix4(matrixWorld);
    if (Math.max(box.max.x - box.min.x, box.max.z - box.min.z) < HIDEABLE) this.meshes.set(object as THREE.Mesh, { box, layers: layers.mask });
  }

  forget(mesh: THREE.Mesh): void {
    const known = this.meshes.get(mesh);
    if (!known) return;
    // Eigene Modelle zeigt eine andere Zelle vielleicht wieder.
    mesh.layers.mask = known.layers;
    this.meshes.delete(mesh);
  }

  /** Vor jedem Bild: Verdecktes steht nur noch in den Schattenkarten. */
  hide(hiding: Hiding | null): void {
    for (const [mesh, { box, layers }] of this.meshes) mesh.layers.mask = hiding?.box(box) ? (layers & ~1) | (mesh.castShadow ? ONLY_SHADOW : 0) : layers;
  }

  /** So viele Netze sind gerade verdeckt. */
  get hidden(): number {
    return [...this.meshes.keys()].filter(({ layers }) => (layers.mask & 1) === 0).length;
  }
}
