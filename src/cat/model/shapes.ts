import * as THREE from 'three/webgpu';
import { attribute, int, ivec2, normalLocal, positionLocal, positionPrevious, texture, uniform, vertexIndex } from 'three/tsl';
import type { Joint, Rig } from './rig.ts';

/** Kopf von shapes.bin, geschrieben von tools/cat/modell/korrektur.py */
interface Header {
  shapes: number;
  sides: { side: 'L' | 'R'; points: number; move: number; turn: number; mix: number[][]; low: number[]; high: number[] }[];
}

interface Side extends Omit<Header['sides'][number], 'points' | 'move' | 'turn'> {
  joints: Joint[];
  points: Uint32Array;
  /** Je Punkt und Form Verschiebung und Drehung der Fläche, in Ruhehaltung */
  move: Float32Array;
  turn: Float32Array;
}

const WIDTH = 256;
const q = new THREE.Quaternion();
const inverse = new THREE.Quaternion();

/** Drehung von `from` nach `to` als Vektor: Richtung ist die Achse, Länge der Winkel. */
export function between(from: THREE.Quaternion, to: THREE.Quaternion, target: THREE.Vector3): THREE.Vector3 {
  q.multiplyQuaternions(inverse.copy(from).invert(), to);
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const sine = Math.hypot(q.x, q.y, q.z);
  return target.set(q.x, q.y, q.z).multiplyScalar(sine < 1e-6 ? 2 : (2 * Math.atan2(sine, q.w)) / sine);
}
const thigh = new THREE.Vector3();
const knee = new THREE.Vector3();
const back = new THREE.Vector3();

/** Muss `angles` und `terms` in tools/cat/modell/korrektur.py entsprechen. */
function terms([hips, upper, shin, spine]: Joint[], s: number): number[] {
  between(hips!.turn, upper!.turn, thigh);
  between(upper!.turn, shin!.turn, knee);
  between(hips!.turn, spine!.turn, back);
  const [t, k, b] = [thigh.x, knee.x, back.x];
  return [t, Math.max(t, 0), t * t, s * thigh.y, s * thigh.z, k, k * k, b, b * b, t * b, t * k, s * back.y, s * back.z];
}

/**
 * Korrekturformen der Hüfte. Mit festen Gewichten faltet sich die Haut beim Beugen wie Papier. Je nach Winkel von Schenkel,
 * Knie und Rücken verschiebt `update` deshalb die Punkte der Ruhehaltung, bevor die Knochen sie bewegen.
 */
export class Shapes {
  /** Je Punkt der Haut Verschiebung, Drehung der Fläche und Weg zurück zur Verschiebung im vorigen Bild */
  readonly map: THREE.DataTexture;
  private readonly sides: Side[];
  private readonly count: number;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly restPosition: Float32Array;
  private readonly restNormal: Float32Array;
  private readonly offsets: Float32Array;
  /** Verschiebung im zuletzt gezeichneten Bild */
  private readonly drawn: Float32Array;
  /** Seit dem letzten Bild schon einmal bewegt */
  private moved = false;
  private readonly moving = uniform(0).onFrameUpdate(() => {
    const moved = this.moved ? 1 : 0;
    this.moved = false;
    return moved;
  });

  constructor(file: ArrayBuffer, geometry: THREE.BufferGeometry, rig: Rig) {
    const size = new DataView(file).getUint32(0, true);
    const { shapes, sides } = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as Header;
    this.count = shapes;
    let at = 4 + size;
    this.sides = sides.map(({ side, points, move, turn, mix, low, high }) => {
      const index = new Uint32Array(file, at, points);
      at += points * 4;
      const numbers = (step: number) => {
        const values = Float32Array.from(new Int16Array(file, at, points * shapes * 3), (n) => n * step);
        at += Math.ceil((points * shapes * 6) / 4) * 4;
        return values;
      };
      const joints = ['hips', `thigh${side}`, `shin${side}`, 'spine2'].map((name) => rig.get(name));
      return { side, mix, low, high, joints, points: index, move: numbers(move), turn: numbers(turn) };
    });
    this.position = geometry.getAttribute('position') as THREE.BufferAttribute;
    this.normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.normal.setUsage(THREE.DynamicDrawUsage);
    this.restPosition = Float32Array.from(this.position.array);
    this.restNormal = Float32Array.from(this.normal.array);
    const rows = Math.ceil(this.position.count / WIDTH) * 3;
    this.offsets = new Float32Array(WIDTH * rows * 4);
    this.drawn = new Float32Array(this.offsets.length / 3);
    this.map = new THREE.DataTexture(this.offsets, WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
    this.map.needsUpdate = true;
  }

  /** Anteil jeder Form bei der jetzigen Haltung */
  weights({ joints, side, mix, low, high }: Side): number[] {
    const parts = terms(joints, side === 'L' ? 1 : -1);
    return low.map((min, i) => THREE.MathUtils.clamp(parts.reduce((sum, part, j) => sum + part * mix[j]![i]!, 0), min, high[i]!));
  }

  update(): void {
    const { count, offsets, drawn, restPosition, restNormal } = this;
    const [position, normal] = [this.position.array, this.normal.array];
    const block = drawn.length;
    // Zwei Schritte in einem Bild zählen zusammen, wie bei den Knochen.
    if (!this.moved) drawn.set(offsets.subarray(0, block));
    this.moved = true;
    for (const side of this.sides) {
      const weights = this.weights(side);
      const { points, move, turn } = side;
      for (let i = 0; i < points.length; i++) {
        const point = points[i]!;
        for (let k = 0; k < 3; k++) {
          let shift = 0;
          let tilt = 0;
          for (let n = 0; n < count; n++) {
            const at = (i * count + n) * 3 + k;
            shift += weights[n]! * move[at]!;
            tilt += weights[n]! * turn[at]!;
          }
          position[point * 3 + k] = restPosition[point * 3 + k]! + shift;
          normal[point * 3 + k] = restNormal[point * 3 + k]! + tilt;
          offsets[point * 4 + k] = shift;
          offsets[block + point * 4 + k] = tilt;
          offsets[block * 2 + point * 4 + k] = drawn[point * 4 + k]! - shift;
        }
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = this.map.needsUpdate = true;
  }

  /**
   * Meldet dem Material, wo der Punkt im vorigen Bild lag. Ohne das holt das zeitliche Hochskalieren sein Bild von der
   * falschen Stelle, und an Flanke und Schenkel stehen beim Laufen dunkle Körner.
   * Deckhaare (`roots`) verschiebt es auch, ihren nächsten Punkt der Haut nennt `tangent.w`.
   */
  attach(material: THREE.NodeMaterial, roots = false): void {
    const { map, moving } = this;
    const rows = map.image.height / 3;
    const setup = material.setupPosition;
    material.setupPosition = function (this: THREE.NodeMaterial, builder) {
      const root = roots ? int(attribute<'vec4'>('tangent', 'vec4').w.add(0.5)) : int(vertexIndex);
      const x = root.mod(WIDTH);
      const y = root.div(WIDTH);
      const load = (row: THREE.Node<'int'>) => (texture(map).load(ivec2(x, row)) as unknown as THREE.Node<'vec4'>).xyz;
      const back = load(y.add(rows * 2)).mul(moving);
      if (roots) {
        const shift = load(y).toVar();
        positionLocal.addAssign(shift);
        positionPrevious.addAssign(shift);
        normalLocal.addAssign(load(y.add(rows)));
      }
      positionPrevious.addAssign(back);
      return setup.call(this, builder);
    };
  }

  dispose(): void {
    this.map.dispose();
  }
}
