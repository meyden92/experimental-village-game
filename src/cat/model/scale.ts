import type * as THREE from 'three/webgpu';
import type { CatPose } from '../cat-model.ts';

/**
 * Der Animator kennt nur die gebaute Größe. Für eine kleinere oder größere Katze rechnet er in einer Welt, die im
 * selben Maß gestaucht oder gedehnt ist: So passen Schrittlänge, Beinstellung und Halt der Pfoten von selbst.
 */
export function scaledPose(pose: CatPose, size: number): CatPose {
  const point = (at: THREE.Vector3) => at.clone().divideScalar(size);
  return {
    ...pose,
    speed: pose.speed / size,
    verticalSpeed: pose.verticalSpeed / size,
    gaze: pose.gaze && point(pose.gaze),
    hang: pose.hang && { ...pose.hang, left: point(pose.hang.left), right: point(pose.hang.right) },
    claws: pose.claws && { left: point(pose.claws.left), right: point(pose.claws.right) },
  };
}
