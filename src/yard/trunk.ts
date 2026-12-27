import * as THREE from 'three/webgpu';

/** Abstand der Ringe und Höhe des ersten über dem Fuß (m) */
const STEP = 0.2;
const FOOT = 0.12;
/** So tief reicht der Körper in den Boden (m). */
const ROOT = 0.25;
const SIDES = 8;
/** Punkte eines Schnitts, die näher beieinander liegen, gehören zum selben Stamm (m). */
const TOGETHER = 0.07;

interface Ring {
  x: number;
  y: number;
  z: number;
  /** Größter Halbmesser */
  r: number;
  /** Halbmesser je Richtung */
  sides: number[];
}

const DIRECTIONS = Array.from({ length: SIDES }, (_, k) => [Math.sin((k / SIDES) * Math.PI * 2), Math.cos((k / SIDES) * Math.PI * 2)] as const);

/** Schnitt der Rinde mit einer waagrechten Ebene, x und z der Kanten */
function cut(wood: Float32Array, index: ArrayLike<number>, y: number): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [index[i + k]! * 3, index[i + ((k + 1) % 3)]! * 3];
      const [ya, yb] = [wood[a + 1]!, wood[b + 1]!];
      if (ya > y === yb > y) continue;
      const t = (y - ya) / (yb - ya);
      points.push([wood[a]! + (wood[b]! - wood[a]!) * t, wood[a + 2]! + (wood[b + 2]! - wood[a + 2]!) * t]);
    }
  }
  return points;
}

const ringOf = (points: [number, number][], y: number): Ring => {
  const mid = (k: 0 | 1) => {
    const values = points.map((p) => p[k]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  const [x, z] = [mid(0), mid(1)];
  const sides = DIRECTIONS.map(([dx, dz]) => Math.max(...points.map((p) => (p[0] - x) * dx + (p[1] - z) * dz)));
  return { x, y, z, r: Math.max(...sides), sides };
};

/** Je zwei Punkte aus `cut` sind die Kante eines Dreiecks und gehören zusammen, auch wenn ein dicker Stamm wenige Ecken hat. */
function clusters(points: [number, number][]): [number, number][][] {
  const left = new Set(points.keys());
  const found: [number, number][][] = [];
  for (const seed of points.keys()) {
    if (!left.delete(seed)) continue;
    const group = [seed];
    for (const at of group) for (const i of left) {
      const [p, q] = [points[i]!, points[at]!];
      if (i !== (at ^ 1) && Math.hypot(p[0] - q[0], p[1] - q[1]) >= TOGETHER) continue;
      left.delete(i);
      group.push(i);
    }
    found.push(group.map((i) => points[i]!));
  }
  return found;
}

/**
 * Körper für Stoß und Krallen, der den gezeichneten Stämmen folgt, auch krummen und mehreren aus einer Wurzel.
 * `widen` lässt den Abstand der Ringe mit der Höhe wachsen, für hohe Bäume.
 * `geometry` ist die Rinde mit Ästen, `matrix` setzt sie auf den Fuß der Pflanze, `tall` ist die Höhe des Körpers.
 */
export function trunkSolid(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, tall: number, widen = 0): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const wood = new Float32Array(position.count * 3);
  const at = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) at.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(wood, i * 3);
  const index = geometry.index?.array ?? Uint32Array.from({ length: position.count }, (_, i) => i);
  const corners: number[] = [];
  const faces: number[] = [];
  for (const foot of clusters(cut(wood, index, FOOT))) {
    const rings = [ringOf(foot, FOOT)];
    for (let y = FOOT + STEP; y < tall; y += Math.max(STEP, y * widen)) {
      const below = rings.at(-1)!;
      // Was weiter außen liegt, ist ein Ast.
      const near = cut(wood, index, y).filter(([x, z]) => Math.hypot(x - below.x, z - below.z) < below.r * 1.4 + 0.05);
      if (near.length < 3) break;
      const ring = ringOf(near, y);
      // Ein Astansatz macht den Stamm nicht dicker.
      const most = below.r * 1.05;
      rings.push({ ...ring, r: Math.min(ring.r, most), sides: ring.sides.map((r) => Math.min(r, most)) });
    }
    if (rings.length < 2) continue;
    rings.unshift({ ...rings[0]!, y: -ROOT });
    const start = corners.length / 3;
    for (const { x, y, z, sides } of rings) DIRECTIONS.forEach(([dx, dz], k) => corners.push(x + dx * sides[k]!, y, z + dz * sides[k]!));
    for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < SIDES; k++) {
      const [a, b] = [start + i * SIDES + k, start + i * SIDES + ((k + 1) % SIDES)];
      faces.push(a, b, b + SIDES, a, b + SIDES, a + SIDES);
    }
    const top = start + (rings.length - 1) * SIDES;
    for (let k = 1; k < SIDES - 1; k++) faces.push(top, top + k, top + k + 1);
  }
  const solid = new THREE.BufferGeometry();
  solid.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  solid.setIndex(faces);
  return solid;
}
