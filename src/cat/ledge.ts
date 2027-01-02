import * as THREE from 'three/webgpu';
import { WALKABLE_NY } from './collision.ts';
import type { World } from './motion.ts';

/** Kanten von Mauern, Autos und Dächern finden, und der Weg, auf dem sich die Katze dort hochzieht. */

/** Steiler als 52° trägt keine Fläche, siehe WALKABLE_NY. So viel darf eine Kante also je Meter steigen. */
const STEEPEST = Math.tan(Math.acos(WALKABLE_NY)) + 0.1;
/** Feiner als der schmalste Zaun (m) */
const STEP = 0.038;
/** So weit hinter der Kante landet die Katze */
const INSET = 0.17;
/** So nah an der Kante wird die Wand darunter gesucht */
const WALL = 0.2;

export interface Ledge {
  /** Punkt auf der Kante */
  edge: THREE.Vector3;
  /** waagrecht von der Wand zur Katze */
  outward: THREE.Vector3;
  /** Platz für die Pfoten */
  landing: THREE.Vector3;
  /** So tief ist die Fläche hinter der Kante, höchstens `INSET` */
  depth: number;
}

export interface LedgeSearch {
  from: THREE.Vector3;
  heading: number;
  /** So weit nach vorn, und nach hinten, wenn die Katze unter einem Vordach steht */
  reach: number;
  back: number;
  /** Höhen über `from` */
  low: number;
  high: number;
  size: number;
}

/** Alle Kanten in einer Richtung, hinter denen die Katze Platz hat. */
export function findLedges(world: World, { from, heading, reach, back, low, high, size }: LedgeSearch, fits: (at: THREE.Vector3) => boolean): Ledge[] {
  const dir = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const heights = (distance: number) => surfaces(world, from.x + dir.x * distance, from.z + dir.z * distance, from.y + high, from.y + low);
  /** Flächen, die an der letzten Stelle schon da waren, mit dem Anfang ihrer Kante */
  let open: { y: number; start: number | null; over: number }[] = heights(-back).map((y) => ({ y, start: null, over: 0 }));
  const out: Ledge[] = [];
  for (let distance = -back + STEP; distance <= reach + INSET; distance += STEP) {
    const next: typeof open = [];
    for (const y of heights(distance)) {
      const known = open.find((s) => Math.abs(s.y - y) < STEP * STEEPEST + 0.03);
      const surface = known ? { ...known, y } : { y, start: distance, over: 0 };
      next.push(surface);
      if (surface.start === null || surface.start > reach) continue;
      // Was hinter der Katze beginnt, zählt nur als Dach über ihr.
      if (distance < 0) continue;
      const at = surface.start;
      surface.start = null;
      const ledge = trace(world, from.x + dir.x * at, known ? NaN : y, from.z + dir.z * at, from, dir, low, high, size, fits);
      if (ledge) out.push(ledge);
    }
    open = next;
  }
  return out;
}

function surfaces({ colliders }: World, x: number, z: number, top: number, bottom: number): number[] {
  return colliders.surfacesBelow(x, z, top, bottom).filter((s) => s.normal.y >= WALKABLE_NY).map((s) => s.y);
}

/** Genaue Kante, Richtung der Wand und Platz dahinter. `x` und `z` liegen höchstens einen Schritt hinter der Kante. */
function trace(world: World, x: number, y: number, z: number, from: THREE.Vector3, dir: THREE.Vector3, low: number, high: number, size: number, fits: (at: THREE.Vector3) => boolean): Ledge | null {
  const first = Number.isNaN(y) ? surfaces(world, x, z, from.y + high, from.y + low)[0] : y;
  if (first === undefined) return null;
  const on = (px: number, pz: number, near: number, slack: number) => surfaces(world, px, pz, near + slack, near - slack)[0];
  const at = new THREE.Vector3(x, first, z);
  const edgeAlong = (d: THREE.Vector3, span: number): THREE.Vector3 | null => {
    let [outside, inside] = [span, 0];
    if (on(at.x - d.x * span, at.z - d.z * span, at.y, span * STEEPEST + 0.03) !== undefined) return null;
    let height = at.y;
    for (let i = 0; i < 6; i++) {
      const middle = (outside + inside) / 2;
      const found = on(at.x - d.x * middle, at.z - d.z * middle, at.y, span * STEEPEST + 0.03);
      if (found === undefined) outside = middle;
      else [inside, height] = [middle, found];
    }
    return new THREE.Vector3(at.x - d.x * inside, height, at.z - d.z * inside);
  };
  const rough = edgeAlong(dir, STEP * 1.2);
  if (!rough) return null;
  // Die Katze zieht sich gerade zur Wand hoch, auch wenn sie schräg darauf zuläuft.
  const probe = rough.clone().addScaledVector(dir, -0.04);
  probe.y -= 0.05;
  const wall = world.colliders.closest(probe, WALL, 'all', true);
  const outward = new THREE.Vector3(-dir.x, 0, -dir.z);
  if (wall) {
    const flat = wall.normal.clone().setY(0);
    if (flat.lengthSq() > 0.25 && flat.normalize().dot(outward) > 0.5) outward.copy(flat);
  }
  const inward = outward.clone().negate();
  const edge = edgeAlong(inward, 0.14) ?? rough;

  let depth = 0;
  const landing = new THREE.Vector3();
  const spot = new THREE.Vector3().copy(edge);
  for (let way = 0.02; way <= INSET * size + 1e-6; way += 0.03) {
    const found = on(edge.x + inward.x * way, edge.z + inward.z * way, spot.y, 0.03 * STEEPEST + 0.03);
    if (found === undefined) break;
    spot.set(edge.x + inward.x * way, found, edge.z + inward.z * way);
    if (!fits(spot)) break;
    depth = way;
  }
  if (depth === 0) return null;
  // Auf einem schmalen Grat in dessen Mitte
  const inset = depth < INSET * size - 0.03 ? Math.max(0.02, depth / 2) : depth;
  landing.copy(edge).addScaledVector(inward, inset);
  landing.y = on(landing.x, landing.z, edge.y + (spot.y - edge.y) * (inset / depth), 0.08) ?? edge.y;
  return { edge, outward, landing, depth };
}

/** Körpermitte beim Hochziehen, von der Kante aus: nach außen und nach oben, in Metern der gebauten Katze */
export const HANG = { out: 0.1, below: 0.315 };
const PATH: readonly [out: number, up: number][] = [[0.1, -0.29], [0.113, -0.05], [0.05, 0.14]];

/** Sekunden zum Hochziehen, und der Anteil, in dem sie erst hängt */
const PULL = { time: 0.72, high: 0.22, hang: 0.26 };

/** Die Katze hängt mit den Vorderpfoten an einer Kante und zieht sich hinauf. */
export class Hang {
  readonly ledge: Ledge;
  readonly duration: number;
  time = 0;
  private readonly curve: THREE.CatmullRomCurve3;

  /** `start` ist die Lage der Pfoten, `center` die Höhe der Körpermitte darüber. `effort` 0 bis 1: So schwer fällt es ihr. */
  constructor(ledge: Ledge, start: THREE.Vector3, center: number, size: number, effort: number) {
    this.ledge = ledge;
    this.duration = PULL.time + PULL.high * effort;
    const point = ([out, up]: readonly [number, number]) => ledge.edge.clone().addScaledVector(ledge.outward, out * size).setY(ledge.edge.y + up * size - center);
    this.curve = new THREE.CatmullRomCurve3([start.clone(), ...PATH.map(point), ledge.landing.clone()], false, 'centripetal');
  }

  /** Pfoten der hängenden Katze */
  static start({ edge, outward }: Ledge, center: number, size: number): THREE.Vector3 {
    return edge.clone().addScaledVector(outward, HANG.out * size).setY(edge.y - HANG.below * size - center);
  }

  get progress(): number {
    return Math.min(1, this.time / this.duration);
  }

  /** Erst fängt sie sich, dann zieht sie sich in einem Zug hinauf. */
  at(progress: number, target: THREE.Vector3): THREE.Vector3 {
    const { smoothstep } = THREE.MathUtils;
    const way = progress < PULL.hang ? 0.25 * smoothstep(progress / PULL.hang, 0, 1) : 0.25 + 0.75 * smoothstep((progress - PULL.hang) / (1 - PULL.hang), 0, 1);
    return this.curve.getPoint(way, target);
  }
}
