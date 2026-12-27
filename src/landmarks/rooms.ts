import * as THREE from 'three/webgpu';

/** In einem Zimmer kommt nur ein Bruchteil des Tageslichts an. Das Auge gleicht einen Teil davon aus. */
const INDOOR_GAIN = 2.5;
/** Weg in Metern ab der Wand, auf dem sich das Auge umstellt */
const ADAPT = 0.7;

interface Place {
  position: number[];
  rotationY: number;
  /** Begehbare Räume in den Achsen des Baus: x von, bis, z von, bis, y von, bis */
  rooms?: number[][];
}

/** Belichtung an einem Punkt: 1 im Freien, INDOOR_GAIN mitten im Zimmer. */
export function roomExposure(places: readonly Place[]): (point: THREE.Vector3) => number {
  const rooms = places.flatMap(({ position, rotationY, rooms = [] }) => {
    const toLocal = new THREE.Matrix4().makeRotationY(rotationY).setPosition(position[0]!, position[1]!, position[2]!).invert();
    return rooms.map(([x0, x1, z0, z1, y0, y1]) => ({ toLocal, box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)) }));
  });
  const local = new THREE.Vector3();
  return (point) => {
    let inside = 0;
    for (const { toLocal, box } of rooms) {
      local.copy(point).applyMatrix4(toLocal);
      if (!box.containsPoint(local)) continue;
      const depth = Math.min(local.x - box.min.x, box.max.x - local.x, local.z - box.min.z, box.max.z - local.z);
      inside = Math.max(inside, THREE.MathUtils.smoothstep(depth, 0, ADAPT));
    }
    return 1 + (INDOOR_GAIN - 1) * inside;
  };
}
