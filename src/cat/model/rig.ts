import * as THREE from 'three/webgpu';

const { Matrix4, Quaternion, Vector3 } = THREE;

/**
 * Ein Gelenk. Drehungen gelten in den Achsen des Modells in Ruhehaltung: x links, y oben, z vorn.
 * So hängt keine Haltung davon ab, wie die Knochen im Modell verdreht sind.
 */
export interface Joint {
  readonly bone: THREE.Bone;
  readonly parent: Joint | null;
  /** Lage und Drehung in Ruhe */
  readonly rest: THREE.Vector3;
  readonly restTurn: THREE.Quaternion;
  /** Drehung gegenüber dem Elternteil, wird je Bild neu gesetzt */
  readonly local: THREE.Quaternion;
  /** Verschiebung gegenüber dem Elternteil, in dessen Achsen */
  readonly slide: THREE.Vector3;
  /** Ergebnis in Modellachsen */
  readonly position: THREE.Vector3;
  readonly turn: THREE.Quaternion;
}

export class Rig {
  readonly joints: Joint[] = [];
  /** Verschiebung des Beckens aus der Ruhelage */
  readonly shift = new Vector3();
  private readonly byName = new Map<string, Joint>();
  private readonly base = new Quaternion();
  private readonly basePosition = new Vector3();
  private readonly baseScale: number;

  constructor(root: THREE.Object3D, bones: Map<string, THREE.Bone>) {
    root.updateMatrixWorld(true);
    const toModel = root.matrixWorld.clone().invert();
    const matrix = new Matrix4();
    const scale = new Vector3();
    const visit = (bone: THREE.Bone, parent: Joint | null) => {
      const rest = new Vector3();
      const restTurn = new Quaternion();
      matrix.multiplyMatrices(toModel, bone.matrixWorld).decompose(rest, restTurn, scale);
      const joint: Joint = { bone, parent, rest, restTurn, local: new Quaternion(), slide: new Vector3(), position: rest.clone(), turn: new Quaternion() };
      this.joints.push(joint);
      this.byName.set(bone.name, joint);
      for (const child of bone.children) if (child instanceof THREE.Bone) visit(child, joint);
    };
    const top = [...bones.values()].find((b) => !(b.parent instanceof THREE.Bone))!;
    visit(top, null);
    matrix.multiplyMatrices(toModel, top.parent!.matrixWorld).decompose(this.basePosition, this.base, scale);
    this.baseScale = scale.x;
  }

  get(name: string): Joint {
    const joint = this.byName.get(name);
    if (!joint) throw new Error(`Dem Katzenmodell fehlt der Knochen ${name}`);
    return joint;
  }

  reset(): void {
    this.shift.set(0, 0, 0);
    for (const joint of this.joints) {
      joint.local.identity();
      joint.slide.set(0, 0, 0);
    }
  }

  /** Rechnet Lage und Drehung eines Gelenks aus dem Elternteil. */
  solve(joint: Joint): void {
    const { parent } = joint;
    if (!parent) {
      joint.turn.copy(joint.local);
      joint.position.copy(joint.rest);
      return;
    }
    joint.turn.multiplyQuaternions(parent.turn, joint.local);
    joint.position.subVectors(joint.rest, parent.rest).add(joint.slide).applyQuaternion(parent.turn).add(parent.position);
    if (joint.bone.name === 'hips') joint.position.add(this.shift);
  }

  solveAll(): void {
    for (const joint of this.joints) this.solve(joint);
  }

  /** Überträgt das Ergebnis auf die Knochen. */
  write(): void {
    for (const { bone, parent, position, turn, restTurn } of this.joints) {
      const inverse = parent ? parentTurn.multiplyQuaternions(parent.turn, parent.restTurn).invert() : parentTurn.copy(this.base).invert();
      bone.quaternion.multiplyQuaternions(turn, restTurn).premultiply(inverse);
      bone.position.subVectors(position, parent ? parent.position : this.basePosition).applyQuaternion(inverse).divideScalar(this.baseScale);
    }
  }
}
const parentTurn = new Quaternion();

/** Ein Glied, das mit seinem Ende auf ein Ziel zeigt: Oberarm und Unterarm oder Ober- und Unterschenkel. */
export class Limb {
  readonly upper: Joint;
  readonly lower: Joint;
  readonly end: Joint;
  readonly reach: number;
  /** Abstand der Enden, wenn das Gelenk dazwischen auf 50 Grad gebeugt ist */
  readonly folded: number;
  private readonly a: number;
  private readonly b: number;
  private readonly restUpper = new Matrix4();
  private readonly restLower = new Matrix4();

  constructor(upper: Joint, lower: Joint, end: Joint) {
    this.upper = upper;
    this.lower = lower;
    this.end = end;
    this.a = upper.rest.distanceTo(lower.rest);
    this.b = lower.rest.distanceTo(end.rest);
    this.reach = (this.a + this.b) * 0.995;
    this.folded = Math.sqrt(this.a ** 2 + this.b ** 2 - 2 * this.a * this.b * Math.cos((50 * Math.PI) / 180));
    const across = v1.subVectors(end.rest, upper.rest).cross(v2.subVectors(lower.rest, upper.rest)).normalize().clone();
    frame(this.restUpper, v2.subVectors(lower.rest, upper.rest), across).transpose();
    frame(this.restLower, v2.subVectors(end.rest, lower.rest), across).transpose();
  }

  /** Beugt das Glied bis `target`. `bend` zeigt, wohin Ellbogen oder Knie weichen. */
  point(target: THREE.Vector3, bend: THREE.Vector3): void {
    const { upper, lower, end, a, b } = this;
    const line = v1.subVectors(target, upper.position);
    const distance = THREE.MathUtils.clamp(line.length(), Math.abs(a - b) + 1e-3, this.reach);
    line.normalize();
    const along = (a * a - b * b + distance * distance) / (2 * distance);
    const aside = Math.sqrt(Math.max(0, a * a - along * along));
    const out = v2.copy(bend).addScaledVector(line, -bend.dot(line)).normalize();
    const across = v3.crossVectors(line, out).normalize();
    end.position.copy(upper.position).addScaledVector(line, distance);
    lower.position.copy(upper.position).addScaledVector(line, along).addScaledVector(out, aside);
    upper.turn.setFromRotationMatrix(frame(m1, v4.subVectors(lower.position, upper.position), across).multiply(this.restUpper));
    lower.turn.setFromRotationMatrix(frame(m1, v4.subVectors(end.position, lower.position), across).multiply(this.restLower));
  }
}
const [v1, v2, v3, v4, v5, v6] = Array.from({ length: 6 }, () => new Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
const m1 = new Matrix4();

function frame(target: THREE.Matrix4, along: THREE.Vector3, across: THREE.Vector3): THREE.Matrix4 {
  const y = v5.copy(along).normalize();
  const z = v6.crossVectors(across, y).normalize();
  return target.makeBasis(across, y, z);
}
