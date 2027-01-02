import * as THREE from 'three/webgpu';
import { STILL } from '../gait.ts';
import type { CatPose } from '../cat-model.ts';
import type { Foot } from './feet.ts';
import { paddleRate } from './paddle.ts';
import { Limb, type Joint, type Rig } from './rig.ts';

const { Quaternion, Vector3 } = THREE;
const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

/**
 * Die Vorderbeine, wie die Katze sie selbst sieht. Schritte kommen von den echten Pfoten, liegen aber weiter vorn und heben höher:
 * Echte Katzen sehen ihre Pfoten beim Laufen kaum, im Bild wären sie nie. Sprung, Landung, Klettern und Schwimmen sind eigene Bewegungen.
 *
 * Maße in Metern der gebauten Katze, vom Auge aus: x nach links, y nach oben, z in Blickrichtung (waagrecht).
 */
const ARMS = {
  /** Größe der Beine gegenüber dem Körper */
  girth: 1,
  /** Pfoten noch einmal größer: Von hinten verdeckt der Unterarm sie sonst. */
  paw: 1.42,
  /** So weit darf die Schulter der Pfote nachgehen. Mehr, und das abgeschnittene Ende käme ins Bild. */
  slide: 0.033,
  /** Schulter vom Auge aus, dreht sich mit dem Blick. Sie liegt tief und weit vorn: So kommt das Bein steil von unten, und zu sehen ist fast nur die Pfote. */
  shoulder: [0.046, -0.155, 0.06] as const,
  /** Beim Klettern greifen die Pfoten hoch, dann sitzt sie höher. */
  climbShoulder: -0.1,
  /** So weit liegen die Schritte vor den echten, im Stehen, im Gehen und im Rennen */
  ahead: { stand: 0.05, walk: 0.13, run: 0.13 },
  /** Weiter vorn setzt keine Pfote auf, sonst wirkt das Bein lang. */
  most: 0.215,
  /** Hub gegenüber dem echten Schritt */
  lift: 1.2,
  /** Im Gehen schweben die Schritte so viel höher, sonst blieben sie unter dem Bildrand. Wo sie aufsetzen, sieht man nicht. */
  float: 0.012,
  /** Kleinster Abstand der Pfoten zur Mitte */
  apart: 0.036,
  /** Nach der Landung stehen die Pfoten so viel weiter vorn und breiter, das klingt ab (1/s) */
  slap: { ahead: 0.1, apart: 0.014, fade: 4.5 },
  /** Im Sprung: hinauf greifen die Pfoten nach vorn, hinunter strecken sie sich dem Boden entgegen. Erst die linke, dann die rechte. */
  rise: [0.05, -0.17, 0.25] as const,
  fall: [0.052, -0.18, 0.23] as const,
  stagger: 0.035,
  /** Klettern: Griff an der Rinde neben der Mitte, Höhe vom Auge aus, Weg eines Griffs, Abheben dazwischen */
  climb: { apart: 0.05, high: 0.01, reach: 0.13, off: 0.035, cycle: 0.28, grip: 0.6 },
  /** Schwimmen: Mitte und Ausschlag der kreisenden Pfoten */
  swim: { middle: [0.05, -0.095, 0.215] as const, along: 0.075, high: 0.045 },
  /** Im Liegen vor der Brust */
  lie: [0.04, 0, 0.175] as const,
  knead: { ahead: 0.075, lift: 0.032, rate: 5.2 },
};
/** Beugung der Pfote, positiv klappt sie nach hinten */
const ROLL = { stand: -1, run: -0.4, off: 0.4, swing: 0.25, land: -0.6, rise: -2.1, fall: -1.2, climb: -2.3, climbToes: -1.2, lie: -1.05, poke: -0.55, hang: -0.75 };
const EASE = { air: 15, ground: 13, climb: 10, swim: 7, rest: 5, paw: 22, claws: 8, hang: 16 };

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

export interface ArmsView {
  /** Auge in der Welt */
  eye: THREE.Vector3;
  yaw: number;
  tilt: number;
  size: number;
  /** Boden unter der Katze */
  floor: number;
  core: THREE.Vector3;
  /** Fläche, an der sie klettert */
  wall: THREE.Vector3;
  /** So weit ist vor dem Auge Platz, in Metern */
  free: number;
}

interface Arm {
  side: 1 | -1;
  limb: Limb;
  hand: Joint;
  toes: Joint;
  /** Vom Handgelenk zum Ballen in Ruhe */
  rest: THREE.Vector3;
  roll: number;
  spread: number;
  poke: number;
  /** Ballen in der Welt */
  readonly world: THREE.Vector3;
  readonly pokeAt: THREE.Vector3;
  /** Griff auf der Kante, an der sie sich hochzieht */
  readonly holdAt: THREE.Vector3;
}

export class Arms {
  readonly arms: readonly Arm[];
  private readonly rig: Rig;
  private readonly groundAt: (x: number, z: number, y: number) => number;
  private readonly share = { air: 0, climb: 0, swim: 0, lie: 0, knead: 0, claws: 0, hang: 0 };
  private rising = 0;
  private slap = 0;
  private move = 0;
  private airborne = false;
  private phase = 0;
  private climbed: number | null = null;
  private time = 0;

  constructor(rig: Rig, groundAt: (x: number, z: number, y: number) => number) {
    this.rig = rig;
    this.groundAt = groundAt;
    this.arms = ([1, -1] as const).map((side) => {
      const joint = (name: string) => rig.get(name + (side > 0 ? 'L' : 'R'));
      const [hand, toes] = [joint('hand'), joint('fingers')];
      hand.bone.scale.setScalar(ARMS.paw);
      const limb = new Limb(joint('arm'), joint('forearm'), hand);
      return { side, limb, hand, toes, rest: new Vector3().subVectors(toes.rest, hand.rest).multiplyScalar(ARMS.paw), roll: 0, spread: 0, poke: 0, world: new Vector3(), pokeAt: new Vector3(), holdAt: new Vector3() };
    });
  }

  /** `feet` sind die echten Pfoten: hinten links, vorn links, hinten rechts, vorn rechts, in der Welt geteilt durch die Größe. */
  update(dt: number, pose: CatPose, feet: readonly Foot[], view: ArmsView, object: THREE.Object3D): void {
    const { share, rig } = this;
    const { size, eye } = view;
    this.time += dt;
    object.position.copy(eye);
    object.rotation.set(0, view.yaw, 0);
    object.scale.setScalar(size * ARMS.girth);

    const airborne = pose.mode === 'air' || pose.mode === 'leap';
    const climbing = pose.mode === 'climb';
    const ground = pose.mode === 'ground';
    const ease = (key: keyof typeof share, on: boolean, rate: number) => (share[key] = damp(share[key], on ? 1 : 0, rate, dt));
    ease('air', airborne, airborne ? EASE.air : EASE.ground);
    ease('climb', climbing, EASE.climb);
    ease('swim', ground && !!pose.swim, EASE.swim);
    ease('lie', pose.rest === 'lie' || pose.rest === 'sleep', EASE.rest);
    ease('knead', pose.rest === 'knead', EASE.rest);
    ease('claws', !!pose.claws, EASE.claws);
    ease('hang', !!pose.hang && pose.hang.grasp > 0.45 && pose.hang.pull < 0.72, EASE.hang);
    if (this.airborne && ground) this.slap = 1;
    this.airborne = airborne;
    this.slap *= Math.exp(-ARMS.slap.fade * dt);
    this.rising = damp(this.rising, smoothstep(pose.verticalSpeed, -1.6, 2.2), 11, dt);
    this.move = damp(this.move, ground ? pose.speed : 0, 6, dt);
    if (climbing) {
      this.phase += (view.floor - (this.climbed ?? view.floor)) / size / ARMS.climb.cycle;
      this.climbed = view.floor;
    } else {
      this.climbed = null;
      if (pose.swim) this.phase += paddleRate(pose.speed) * dt;
    }

    rig.reset();
    rig.solveAll();
    for (const arm of this.arms) this.place(dt, arm, pose, feet[arm.side > 0 ? 1 : 3]!, view, object);
    rig.write();
    for (const { toes } of this.arms) toes.bone.position.divideScalar(ARMS.paw);
  }

  private place(dt: number, arm: Arm, pose: CatPose, foot: Foot, view: ArmsView, object: THREE.Object3D): void {
    const { share, move, slap } = this;
    const { side, limb, hand, toes } = arm;
    const { size, eye, yaw } = view;
    const unit = ARMS.girth;
    const ball = toes.rest.y * unit * ARMS.paw;
    /** Aus der Welt in die Maße des Auges */
    const local = (point: THREE.Vector3) => point.sub(eye).applyAxisAngle(Y, -yaw).divideScalar(size);

    // Schritt der echten Pfote, weiter vorn und höher
    const real = at.copy(foot.position).multiplyScalar(size);
    const under = this.groundAt(real.x, real.z, real.y);
    // Gedeckelt: Im Absprung sind die echten Pfoten weit über dem Boden, hier übernimmt dann die Haltung im Sprung.
    const lift = clamp((real.y - under) / size - toes.rest.y, 0, 0.055) * (1 - share.air);
    local(real);
    const walking = smoothstep(move, STILL, 0.6);
    const ahead = lerp(ARMS.ahead.stand, lerp(ARMS.ahead.walk, ARMS.ahead.run, smoothstep(move, 2.2, 5.5)), walking) + 0.05 * (pose.stalk ?? 0);
    const apart = ARMS.apart + ARMS.slap.apart * slap;
    target.set(side * Math.max(apart, side * real.x * 1.1 + 0.006), 0, real.z + ahead + ARMS.slap.ahead * slap);
    target.z = Math.min(target.z, ARMS.most + ARMS.slap.ahead * slap * 0.5, Math.max(0.03, view.free / size - 0.03));
    target.z += ARMS.knead.ahead * share.knead;
    world.copy(target).multiplyScalar(size).applyAxisAngle(Y, yaw).add(eye);
    const floor = clamp(this.groundAt(world.x, world.z, view.floor + 0.05 * size), view.floor - 0.12 * size, view.floor + 0.14 * size);
    const ground = (floor - eye.y) / size + ball;
    // Hinten bleibt die Pfote tief. Gehoben klappte das Bein dort so weit ein, dass sein Ansatz ins Bild käme.
    target.y = ground + (lift * ARMS.lift + ARMS.float * walking * (1 - share.air)) * smoothstep(target.z, 0.06, 0.17);
    const { planted, progress } = foot;
    // Die Pfote zeigt ihren Rücken: beim Abheben klappt sie etwas nach hinten, zum Aufsetzen streckt sie sich nach vorn.
    let roll = ROLL.stand + ROLL.run * smoothstep(move, 2.2, 5.5) + (pose.speed < STILL ? (planted ? 0 : Math.sin(Math.PI * progress) * 0.4)
      : planted ? smoothstep(progress, 0.6, 1) * ROLL.off : Math.sin(Math.PI * progress) * ROLL.swing + ROLL.off * (1 - progress) + ROLL.land * Math.sin(Math.PI * progress) * progress);
    let bend = planted ? 0 : Math.sin(Math.PI * progress) * 0.35;

    const beat = Math.sin(this.time * ARMS.knead.rate + (side > 0 ? 0 : Math.PI));
    if (share.knead > 0.001) {
      target.y += Math.max(0, beat) * ARMS.knead.lift * share.knead;
      roll += Math.max(0, beat) * 0.6 * share.knead;
    }

    /** Lage, die sich teilweise mit dem Blick hebt und senkt */
    const seen = ([x, y, z]: readonly [number, number, number], follow: number) => w.set(side * x, y, z).applyAxisAngle(X, clamp(view.tilt, -0.7, 0.9) * follow);
    const blend = (goal: THREE.Vector3, turn: number, toe: number, weight: number) => {
      target.lerp(goal, weight);
      roll = lerp(roll, turn, weight);
      bend = lerp(bend, toe, weight);
    };
    if (share.air > 0.001) {
      const { rising } = this;
      const first = side > 0 ? 1 : -1;
      const goal = seen([0, 1, 2].map((k) => lerp(ARMS.fall[k]!, ARMS.rise[k]!, rising)) as [number, number, number], 0.7);
      goal.z += first * ARMS.stagger * lerp(0.45, 1, rising);
      goal.y += first * 0.014 * rising;
      goal.y = Math.max(goal.y, ground);
      goal.z = Math.min(goal.z, Math.max(0.1, view.free / size - 0.02));
      blend(goal, lerp(ROLL.fall, ROLL.rise, rising), lerp(-0.15, -0.3, rising), share.air);
    }
    if (share.swim > 0.001) {
      const turn = (this.phase + (side > 0 ? 0 : 0.5)) * Math.PI * 2;
      const { middle, along, high } = ARMS.swim;
      const goal = w.set(side * (middle[0] + 0.012 * Math.sin(turn)), middle[1] + high * Math.sin(turn), middle[2] - along * Math.cos(turn));
      blend(goal, 0.55 + 0.6 * Math.sin(turn), 0.4, share.swim);
    }
    if (share.climb > 0.001) {
      const { climb } = ARMS;
      const raw = this.phase + (side > 0 ? 0 : 0.5);
      const u = raw - Math.floor(raw);
      const held = u < climb.grip;
      const v = held ? u / climb.grip : (u - climb.grip) / (1 - climb.grip);
      const way = held ? 0.5 - v : smoothstep(v, 0, 1) - 0.5;
      // Von der Körpermitte zur Rinde, dann hinauf bis neben den Blick
      const n = view.wall;
      const off = (held ? 0 : Math.sin(Math.PI * v) * climb.off) - 0.082;
      const goal = w.set(view.core.x + (n.x * off - n.z * side * climb.apart) * size, 0, view.core.z + (n.z * off + n.x * side * climb.apart) * size);
      goal.y = eye.y + (climb.high + way * climb.reach) * size;
      blend(local(goal), ROLL.climb + (held ? 0 : Math.sin(Math.PI * v) * 0.7), ROLL.climbToes, share.climb);
    }
    if (share.lie > 0.001) blend(w.set(side * ARMS.lie[0], ground, ARMS.lie[2] + (side > 0 ? 0.02 : 0)), ROLL.lie, 0, share.lie);
    if (pose.claws) arm.pokeAt.copy(side > 0 ? pose.claws.left : pose.claws.right);
    if (share.claws > 0.001) blend(local(w.copy(arm.pokeAt)), ROLL.climb, ROLL.climbToes, share.claws);
    if (pose.hang) arm.holdAt.copy(side > 0 ? pose.hang.left : pose.hang.right);
    if (share.hang > 0.001) {
      const goal = local(w.copy(arm.holdAt));
      goal.y += ball;
      blend(goal, ROLL.hang, 0, share.hang);
    }
    const poking = pose.paw?.side === side;
    if (poking) arm.pokeAt.copy(pose.paw!.at);
    arm.poke = damp(arm.poke, poking ? 1 : 0, poking ? EASE.paw : EASE.ground, dt);
    if (arm.poke > 0.001) blend(local(w.copy(arm.pokeAt)), ROLL.poke, 0, arm.poke);

    arm.roll = damp(arm.roll, roll, 32, dt);
    arm.spread = damp(arm.spread, bend, 32, dt);
    const turned = Math.atan2(Math.sin(foot.heading - yaw), Math.cos(foot.heading - yaw));
    let facing = clamp(turned, -0.5, 0.5) * (1 - Math.max(share.air, share.swim, share.lie));
    if (share.climb > 0.001) facing = lerp(facing, clamp(Math.atan2(Math.sin(Math.atan2(-view.wall.x, -view.wall.z) - yaw), Math.cos(Math.atan2(-view.wall.x, -view.wall.z) - yaw)), -1.2, 1.2), share.climb);
    const aim = q.setFromAxisAngle(Y, facing);

    target.divideScalar(unit);
    wrist.copy(target).sub(w.copy(arm.rest).applyAxisAngle(X, arm.roll).applyQuaternion(aim));
    const [sx, sy, sz] = ARMS.shoulder;
    const shoulder = limb.upper.position.set(side * sx, lerp(sy, ARMS.climbShoulder, share.climb), sz).applyAxisAngle(X, clamp(view.tilt, -1, 1.2) * 0.85).divideScalar(unit);
    // Greift die Pfote weit aus, geht die Schulter ein Stück mit. Reicht das nicht, bleibt die Pfote näher am Körper.
    const reach = limb.reach * 0.975;
    const far = wrist.distanceTo(shoulder);
    if (far > reach) {
      shoulder.lerp(wrist, Math.min(ARMS.slide, far - reach) / far);
      w.copy(wrist);
      const along = reach ** 2 - (wrist.x - shoulder.x) ** 2 - (wrist.y - shoulder.y) ** 2;
      if (along > 0) wrist.z = clamp(wrist.z, shoulder.z - Math.sqrt(along), shoulder.z + Math.sqrt(along));
      else wrist.sub(shoulder).setLength(reach).add(shoulder);
      target.add(wrist).sub(w);
    }
    // Hoch gestreckt bleibt der Ellbogen unten, sonst läge der Arm quer vor den Augen.
    const raised = Math.max(share.air, share.climb, share.claws, share.swim);
    limb.point(wrist, w.set(side * lerp(0.4, 0.12, raised), lerp(-0.6, -1, raised), lerp(-1, -0.15, raised)));
    hand.turn.setFromAxisAngle(X, arm.roll).premultiply(aim);
    toes.position.copy(target);
    toes.turn.setFromAxisAngle(X, arm.spread).premultiply(aim);
    arm.world.copy(target).multiplyScalar(object.scale.x).applyAxisAngle(Y, yaw).add(eye);
  }
}

/** Knochen eines Vorderbeins, von der Schulter bis zu den Zehen */
const CHAIN = ['arm', 'forearm', 'hand', 'fingers'];
/** Ab so viel Gewicht an diesen Knochen gehört ein Punkt zum Bein. */
const OWN = 0.45;
/** Kürzeres Fell als am Körper: So nah vor dem Auge sähe man zwischen den Haaren hindurch. */
const FUR = 0.55;

/**
 * Gewichte nur für die Vorderbeine: Was an Brust und Schulterblatt hängt, geht an den Oberarm.
 * `side` ist 0, wo der Punkt nicht zu einem Bein gehört.
 */
function armWeights(geometry: THREE.BufferGeometry, bones: readonly THREE.Bone[]): { index: Uint16Array; weight: Float32Array; side: Int8Array } {
  const from = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const number = (name: string) => bones.findIndex((bone) => bone.name === name);
  const upper = { L: number('armL'), R: number('armR') };
  const sides = bones.map(({ name }) => (CHAIN.includes(name.slice(0, -1)) ? (name.endsWith('L') ? 1 : -1) : 0));
  const index = new Uint16Array(from.count * 4);
  const weight = new Float32Array(from.count * 4);
  const side = new Int8Array(from.count);
  for (let i = 0; i < from.count; i++) {
    const sums = { 1: 0, [-1]: 0 } as Record<number, number>;
    for (let k = 0; k < 4; k++) sums[sides[from.getComponent(i, k)]!] = (sums[sides[from.getComponent(i, k)]!] ?? 0) + weights.getComponent(i, k);
    const own = sums[1]! >= sums[-1]! ? 1 : -1;
    if (sums[own]! > OWN) side[i] = own;
    for (let k = 0; k < 4; k++) {
      const bone = from.getComponent(i, k);
      index[i * 4 + k] = sides[bone] === own ? bone : own > 0 ? upper.L : upper.R;
      weight[i * 4 + k] = weights.getComponent(i, k);
    }
  }
  return { index, weight, side };
}

/**
 * Von hinten oben gesehen ist die Pfote des Modells glatt, denn die Spalten der Zehen liegen nur vorn. Hier werden die Zehen länger
 * und gespreizt, und die Spalten ziehen sich über den Rücken der Pfote. Maße in Ruhehaltung, x ohne Vorzeichen.
 */
const TOES = { gaps: [0.0213, 0.0312, 0.0405], width: 0.0013, middle: 0.0308, from: 0.117, to: 0.136, long: 0.008, spread: 0.2, deep: 0.0045, back: 0.004 };
function shapeToes(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position').clone() as THREE.BufferAttribute;
  const normal = geometry.getAttribute('normal').clone() as THREE.BufferAttribute;
  const faces = geometry.index!;
  const moved = new Set<number>();
  for (const i of new Set(faces.array)) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const share = smoothstep(z, TOES.from, TOES.to);
    if (share === 0 || y > 0.06) continue;
    moved.add(i);
    const out = Math.abs(x);
    const gap = TOES.gaps.reduce((sum, at) => sum + Math.exp(-(((out - at) / TOES.width) ** 2)), 0);
    const top = smoothstep(y, 0.006, 0.014);
    position.setXYZ(i, Math.sign(x) * (TOES.middle + (out - TOES.middle) * (1 + TOES.spread * share)), y - gap * TOES.deep * share * top, z + share * (TOES.long - gap * TOES.back));
  }
  // Nähte haben doppelte Punkte, ihre Flächen zählen zusammen.
  const sums = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${position.getX(i).toFixed(6)} ${position.getY(i).toFixed(6)} ${position.getZ(i).toFixed(6)}`;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let f = 0; f < faces.count; f += 3) {
    const corners = [faces.getX(f), faces.getX(f + 1), faces.getX(f + 2)];
    if (!corners.some((i) => moved.has(i))) continue;
    a.fromBufferAttribute(position, corners[0]!);
    b.fromBufferAttribute(position, corners[1]!).sub(a);
    c.fromBufferAttribute(position, corners[2]!).sub(a);
    b.cross(c);
    for (const i of corners) sums.set(key(i), (sums.get(key(i)) ?? new Vector3()).add(b));
  }
  for (const i of moved) {
    const sum = sums.get(key(i))!.normalize();
    normal.setXYZ(i, sum.x, sum.y, sum.z);
  }
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
}

/** Nur die Vorderbeine aus der Haut. Die Punkte behalten ihre Nummer, denn shapes.ts findet sie daran wieder. */
export function armSkin(skin: THREE.BufferGeometry, bones: readonly THREE.Bone[]): THREE.BufferGeometry {
  const { index, weight, side } = armWeights(skin, bones);
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(skin.attributes)) geometry.setAttribute(name, attribute);
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  const faces = skin.index!;
  const kept: number[] = [];
  for (let i = 0; i < faces.count; i += 3) {
    const corners = [faces.getX(i), faces.getX(i + 1), faces.getX(i + 2)];
    if (corners.every((c) => side[c] !== 0 && side[c] === side[corners[0]!])) kept.push(...corners);
  }
  geometry.setIndex(kept);
  shapeToes(geometry);
  const fur = skin.getAttribute('furLength').clone() as THREE.BufferAttribute;
  for (let i = 0; i < fur.array.length; i++) fur.array[i]! *= FUR;
  geometry.setAttribute('furLength', fur);
  return geometry;
}

const at = new Vector3();
const world = new Vector3();
const target = new Vector3();
const wrist = new Vector3();
const w = new Vector3();
const q = new Quaternion();
