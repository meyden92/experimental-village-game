import * as THREE from 'three/webgpu';

const nothing = (): void => {};

/**
 * Berechnet die Lage eines Objekts und seiner Kinder ein letztes Mal. Danach geht three.js in keinem Bild mehr durch sie hindurch.
 * Nur für Teile, in denen sich nichts bewegt und zu denen nichts Verschobenes mehr dazukommt. Bewegung im Shader ist erlaubt.
 * Steht das Objekt später woanders, noch einmal aufrufen.
 */
export function standing(object: THREE.Object3D): void {
  THREE.Object3D.prototype.updateMatrixWorld.call(object, true);
  object.updateMatrixWorld = nothing;
}
