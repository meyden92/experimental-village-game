import * as THREE from 'three/webgpu';
import { Fn, getViewPosition, int, screenCoordinate, texture, uniform, uniformArray, vec4 } from 'three/tsl';

/** Abstand der Nachbarpunkte für die Normale, in Bildpunkten des Fensters */
const SPREAD = 3;
/** Dahinter ist Himmel (Anteil der Fernebene). */
const SKY = 0.9;

export interface Seen {
  position: THREE.Vector3;
  /** Zur Kamera gewandt */
  normal: THREE.Vector3;
}

/**
 * Welche Stelle der Welt liegt unter einem Bildpunkt? Liest die Tiefe des letzten Bildes. Das trifft
 * alles, was zu sehen ist, auch Dinge, deren Lage nur die Grafikkarte kennt: Zaunfelder, Laub, Gras.
 */
export class DepthProbe {
  private readonly renderer: THREE.WebGPURenderer;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly target = new THREE.RenderTarget(5, 1, { type: THREE.FloatType, depthBuffer: false });
  private readonly places = Array.from({ length: 5 }, () => new THREE.Vector2());
  private readonly material = new THREE.NodeMaterial();
  private readonly quad = new THREE.QuadMesh(this.material);

  constructor(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, depth: THREE.DepthTexture) {
    this.renderer = renderer;
    this.camera = camera;
    this.target.texture.minFilter = this.target.texture.magFilter = THREE.NearestFilter;
    const places = uniformArray(this.places, 'vec2');
    const inverse = uniform(camera.projectionMatrixInverse);
    this.material.fragmentNode = Fn(() => {
      const at = places.element(int(screenCoordinate.x)) as unknown as THREE.Node<'vec2'>;
      const raw = (texture(depth).sample(at) as unknown as THREE.Node<'vec4'>).r;
      return vec4(getViewPosition(at, raw, inverse) as unknown as THREE.Node<'vec3'>, 1);
    })();
  }

  /** x und y von 0 bis 1 ab der linken oberen Ecke. null, wo Himmel ist. */
  async at(x: number, y: number): Promise<Seen | null> {
    const { renderer, camera } = this;
    const [dx, dy] = [SPREAD / innerWidth, SPREAD / innerHeight];
    [[0, 0], [dx, 0], [-dx, 0], [0, dy], [0, -dy]].forEach(([u, v], i) => this.places[i]!.set(x + u!, y + v!));
    const toWorld = camera.matrixWorld.clone();
    const eye = camera.position.clone();
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
    const data = (await renderer.readRenderTargetPixelsAsync(this.target, 0, 0, 5, 1)) as Float32Array;
    const points = this.places.map((_, i) => new THREE.Vector3().fromArray(data, i * 4));
    const center = points[0]!;
    if (!Number.isFinite(center.z) || -center.z > camera.far * SKY) return null;
    // Auf jeder Achse der Nachbar mit dem kleineren Tiefensprung, sonst kippt die Normale an Kanten.
    const along = (a: THREE.Vector3, b: THREE.Vector3) =>
      Math.abs(a.z - center.z) < Math.abs(b.z - center.z) ? a.clone().sub(center) : center.clone().sub(b);
    const normal = along(points[1]!, points[2]!).cross(along(points[3]!, points[4]!)).normalize();
    const position = center.clone().applyMatrix4(toWorld);
    normal.transformDirection(toWorld);
    if (normal.dot(eye.sub(position)) < 0) normal.negate();
    return { position, normal };
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
  }
}
