import * as THREE from 'three/webgpu';
import { mrt, vec4 } from 'three/tsl';

/** Sterne und Mond lassen Bewegung und Lichtanteile des Bildes in Ruhe. */
export const lightOnly = (): THREE.MRTNode => {
  const parts = mrt({ velocity: vec4(0), share: vec4(0) });
  for (const name of ['velocity', 'share']) parts.setBlendMode(name, new THREE.BlendMode(THREE.AdditiveBlending));
  return parts;
};
