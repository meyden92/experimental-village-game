import * as THREE from 'three/webgpu';

let patched = false;

/**
 * three.js r188 rechnet für jede Textur eines Materials je Objekt und Bild die Texturmatrix neu, auch wenn sie nichts tut.
 * Hier lesen Texturen ihre UV direkt, solange sie beim Bau des Shaders weder verschoben noch gekachelt oder gedreht sind.
 * Wer `repeat`, `offset` oder `rotation` erst später ändert, muss sie also schon vorher setzen.
 */
export function plainUvs(): void {
  if (patched) return;
  patched = true;
  const proto = THREE.TextureNode.prototype as unknown as { getTransformedUV(uv: THREE.Node): THREE.Node };
  const transform = proto.getTransformedUV;
  proto.getTransformedUV = function (this: { value: THREE.Texture }, uv) {
    const { repeat, offset, rotation, matrixAutoUpdate } = this.value;
    const plain = matrixAutoUpdate && repeat.x === 1 && repeat.y === 1 && offset.x === 0 && offset.y === 0 && rotation === 0;
    return plain ? uv : transform.call(this, uv);
  };
}
