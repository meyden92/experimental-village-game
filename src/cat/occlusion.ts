import type * as THREE from 'three/webgpu';
import { bool, interleavedGradientNoise, positionWorld, screenCoordinate, smoothstep, uniform, vec3 } from 'three/tsl';

/** Freier Schlauch zwischen Kamera und Katze in Metern: ganz frei bis `inner`, voll sichtbar ab `outer`. */
const TUNNEL = { inner: 0.1, outer: 0.35 };

const eye = uniform(vec3(0, 0, 0));
/** Körpermitte der Katze, auch für Gras, das sich vor ihr biegt */
export const cat = uniform(vec3(0, 0, 0));

/** Ruft die Katzensteuerung jedes Bild auf. */
export function updateOcclusion(eyePosition: THREE.Vector3, catCenter: THREE.Vector3): void {
  eye.value.copy(eyePosition);
  cat.value.copy(catCenter);
}

/**
 * Blendet ein Material dort aus, wo es die Katze verdeckt, für Zweige, Hecken und hohes Gras.
 * Gerastert statt durchsichtig, damit keine Sortierung nötig ist. Der Schatten bleibt ganz.
 */
export function fadeInFrontOfCat(material: THREE.NodeMaterial): void {
  const way = cat.sub(eye);
  const from = positionWorld.sub(eye);
  const along = from.dot(way).div(way.dot(way).max(1e-4)).clamp(0, 1);
  const distance = from.sub(way.mul(along)).length();
  const visible = smoothstep(TUNNEL.inner, TUNNEL.outer, distance);
  material.maskNode = visible.greaterThan(interleavedGradientNoise(screenCoordinate.xy));
  material.maskShadowNode = bool(true);
}
