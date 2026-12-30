import { abs, cameraPosition, smoothstep, vec3 } from 'three/tsl';
import { cat } from '../cat/occlusion.ts';

/** Radius, in dem die Katze das Gras beiseitedrückt */
const CAT_PUSH = 0.27;
/** Halme so nah an der Kamera würden das Bild füllen. */
const CAMERA_CLEAR = { from: 0.18, to: 0.5 };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Richtung und Stärke, mit der die Katze Pflanzen beiseitedrückt. */
export const catPush = (root: N): N => {
  const away = root.xz.sub(cat.xz).toVar();
  const distance = away.length().max(0.001);
  const near = smoothstep(CAT_PUSH, 0.06, distance).mul(smoothstep(0.7, 0.4, abs(root.y.sub(cat.y))));
  return vec3(away.div(distance).mul(near), near);
};
export const clearCamera = (root: N): N => smoothstep(CAMERA_CLEAR.from, CAMERA_CLEAR.to, root.sub(cameraPosition).length());
