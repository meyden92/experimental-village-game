import * as THREE from 'three/webgpu';
import { mrt } from 'three/tsl';

/**
 * Wie das Material mischt, gilt auch für die Hilfsbilder `names`. Sonst löschte jeder Lichtschein in ihnen, was hinter ihm steht:
 * three.js r188 nimmt nur die Mischung des Durchgangs, nicht die eines `mrtNode` am Material.
 */
export function blendedMrt(outputs: Record<string, THREE.Node>, names: readonly string[]): THREE.MRTNode {
  keepAlpha();
  const parts = mrt(outputs);
  for (const name of names) parts.setBlendMode(name, new THREE.BlendMode(THREE.MaterialBlending));
  return parts;
}

let patched = false;

/**
 * Ein Hilfsbild mit zwei Kanälen bekommt in three.js nur zwei Werte. Zum Mischen verlangt WebGPU aber die Deckkraft,
 * sonst entsteht das Material gar nicht. WebGL sagt dazu nichts. Mehr Werte als Kanäle sind in beiden erlaubt.
 */
function keepAlpha(): void {
  if (patched) return;
  patched = true;
  const proto = THREE.MRTNode.prototype;
  const setup = proto.setup;
  proto.setup = function (this: THREE.MRTNode & { outputNodes: Record<string, THREE.Node>; members: THREE.Node[] }, builder: THREE.NodeBuilder) {
    setup.call(this, builder);
    const textures = builder.renderer.getRenderTarget()?.textures ?? [];
    textures.forEach(({ name }, i) => {
      const node = this.outputNodes[name];
      if (node && this.getBlendMode(name).blending !== THREE.NoBlending) this.members[i] = (node as unknown as { convert(type: string): THREE.Node }).convert('vec4');
    });
    // Die neuen Werte müssen auch als Kinder des Knotens angemeldet sein.
    return THREE.OutputStructNode.prototype.setup.call(this, builder);
  };
}
