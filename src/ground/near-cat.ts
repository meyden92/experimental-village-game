import { abs, cameraPosition, fract, max, sin, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { cat } from '../cat/occlusion.ts';
import { TRAIL, trailMap } from './trail.ts';

/** Radius, in dem die Katze das Gras beiseitedrückt */
const CAT_PUSH = 0.27;
/** So flach liegt die Spur hinter ihr, gemessen am Gras direkt neben der Katze. */
const TRAIL_PUSH = 0.9;
/** Halme so nah an der Kamera würden das Bild füllen. */
const CAMERA_CLEAR = { from: 0.18, to: 0.5 };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Was von der Spur der Katze noch zu sehen ist: Richtung und Stärke. Jeder Halm richtet sich zu seiner Zeit auf. */
const trailAt = (root: N): N => {
  const off = abs(root.xz.sub(cat.xz)).toVar() as N;
  const inside = smoothstep(TRAIL.fade[1], TRAIL.fade[0], max(off.x, off.y));
  const bent = (texture(trailMap, root.xz.div(TRAIL.cells * TRAIL.cell)) as N).level(0).xy.mul(255).sub(128).div(127).toVar();
  const press = bent.length().toVar();
  const slow = fract(sin(root.xz.dot(vec2(91.7, 47.3))).mul(1737.31)).mul(0.45);
  const left = smoothstep(slow, slow.add(0.5), press).mul(inside).mul(TRAIL_PUSH);
  return vec3(bent.div(press.max(0.01)).mul(left), left);
};

/** Richtung und Stärke, mit der die Katze Pflanzen beiseitedrückt, neben ihr und auf ihrer Spur. */
export const catPush = (root: N): N => {
  const away = root.xz.sub(cat.xz).toVar();
  const distance = away.length().max(0.001);
  const near = smoothstep(CAT_PUSH, 0.06, distance).mul(smoothstep(0.7, 0.4, abs(root.y.sub(cat.y)))).toVar();
  return vec3(away.div(distance).mul(near), near).add(trailAt(root).mul(near.oneMinus()));
};
export const clearCamera = (root: N): N => smoothstep(CAMERA_CLEAR.from, CAMERA_CLEAR.to, root.sub(cameraPosition).length());
