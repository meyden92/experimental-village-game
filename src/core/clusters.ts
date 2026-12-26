import * as THREE from 'three/webgpu';
import { MeshletDrawingPipeline } from 'three/addons/pipelines/MeshletDrawingPipeline.js';
import { MOVING } from './app.ts';

/**
 * Zeichnet große feste Netze in Päckchen von 64 Dreiecken. Die Grafikkarte wählt die Feinheit nach der
 * Größe im Bild und lässt Verdecktes weg. Nur WebGPU, alles andere läuft über den gewöhnlichen Weg.
 */

/** Darunter lohnt sich die Verwaltung nicht. */
const MIN_TRIANGLES = 1000;

/** Innenleben von three.js r188, siehe MeshletDrawingPipeline.js. Bei einer neuen Fassung prüfen. */
interface Internals {
  _isMeshlet(object: THREE.Mesh, geometry: THREE.BufferGeometry, material: THREE.NodeMaterial, group: object | null): boolean;
  _getClusters(geometry: THREE.BufferGeometry, group?: object | null, prepare?: boolean): object | null;
  _hasClusters(geometry: THREE.BufferGeometry, group: object | null): boolean;
}

export interface ClusterStats {
  /** Zeit zum Zerlegen je Netz: Dreiecke, ms */
  built: { triangles: number; ms: number }[];
}

const trianglesOf = ({ index, attributes }: THREE.BufferGeometry): number => (index?.count ?? attributes.position?.count ?? 0) / 3;

/** Nur feste Netze ohne Verformung im Shader; Instanzen ordnen sich je Bild neu und hätten falsche Bewegungsvektoren. */
function suits(object: THREE.Mesh, geometry: THREE.BufferGeometry, material: THREE.NodeMaterial): boolean {
  return (object as Partial<THREE.InstancedMesh>).isInstancedMesh !== true
    && !(geometry instanceof THREE.InstancedBufferGeometry)
    && !object.layers.isEnabled(MOVING)
    && !material.positionNode
    && trianglesOf(geometry) >= MIN_TRIANGLES;
}

export function drawInClusters(renderer: THREE.WebGPURenderer, dag: boolean): ClusterStats {
  const stats: ClusterStats = { built: [] };
  const pipeline = new MeshletDrawingPipeline({ lodThreshold: 1, lodTransition: 0.3, shadowLodThreshold: 1, dag });
  const inner = pipeline as unknown as Internals;
  const isMeshlet = inner._isMeshlet.bind(pipeline);
  inner._isMeshlet = (object, geometry, material, group) => suits(object, geometry, material) && isMeshlet(object, geometry, material, group);
  const getClusters = inner._getClusters.bind(pipeline);
  inner._getClusters = (geometry, group = null, prepare = false) => {
    if (inner._hasClusters(geometry, group)) return getClusters(geometry, group, prepare);
    const start = performance.now();
    const clusters = getClusters(geometry, group, prepare);
    if (clusters) stats.built.push({ triangles: trianglesOf(geometry), ms: performance.now() - start });
    return clusters;
  };
  renderer.drawingPipeline = pipeline;
  return stats;
}
