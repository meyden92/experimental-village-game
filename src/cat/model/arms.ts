import * as THREE from 'three/webgpu';
import { STILL } from '../gait.ts';
import type { CatPose } from '../cat-model.ts';
import type { Foot } from './feet.ts';
import { paddleRate } from './paddle.ts';
import { buildPaws, PAW_REST, soleFrom, type LegJoints } from './paws.ts';
import { Limb, type Joint, type Rig } from './rig.ts';

const { Quaternion, Vector3 } = THREE;
const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

/**
 * Die Vorderbeine, wie die Katze sie selbst sieht. Den Takt geben die echten Pfoten vor. Echte Katzen sehen ihre Pfoten beim Laufen kaum,
 * darum treten sie hier weiter vorn auf: immer knapp über dem unteren Bildrand, gleich wohin sie schaut. Das Bein kommt von unterhalb
 * des Bildes, zu sehen ist fast nur die Pfote. Sprung, Landung, Klettern und Schwimmen sind eigene Bewegungen.
 *
 * Maße in Metern der gebauten Katze, vom Auge aus: x nach links, y nach oben, z in Blickrichtung (waagrecht). Winkel in rad.
 */
const ARMS = {
  /** Größe gegenüber dem Körper */
  girth: 1.3,
  /** Die vorderste Pfote liegt so weit über dem unteren Bildrand, aber nie weiter weg als `far` oder näher als `near` */
  front: { up: 0.12, near: 0.05, far: 0.38 },
  /** Die Schulter liegt um `under` unterhalb des Bildrands. So bleibt ihr Ansatz immer verborgen. */
  shoulder: { aside: 0.034, under: 0.05, near: 0.02 },
  /** Weiter weicht keine Pfote zurück, im Gehen und im Rennen. So bleiben beide im Bild: Eine allein sähe aus wie abgetrennt. */
  stride: { walk: 0.068, run: 0.085 },
  lift: 0.9,
  /** Abstand der Pfoten zur Mitte */
  apart: 0.05,
  /** Die rechte steht ein wenig weiter hinten, beide zeigen leicht nach außen. Genau gespiegelt sähen sie aus wie zwei Fäuste. */
  uneven: 0.014,
  outward: 0.1,
  /** Nach der Landung stehen die Pfoten breiter, das klingt ab (1/s) */
  slap: { up: 0.06, apart: 0.016, fade: 4.5 },
  /** Im Sprung: zur Seite, Höhe über dem Bildrand, Abstand vom Auge. Erst die linke, dann die rechte. */
  rise: [0.052, 0.23, 0.29] as const,
  fall: [0.056, 0.17, 0.27] as const,
  stagger: 0.02,
  /** Klettern: Griff an der Rinde neben der Mitte, Höhe vom Auge aus, Weg eines Griffs, Abheben dazwischen */
  climb: { apart: 0.052, high: 0, reach: 0.11, off: 0.03, cycle: 0.28, grip: 0.6 },
  /** Hochziehen an einer Kante: höchstens so weit über dem unteren Bildrand und in diesem Abstand */
  hang: { apart: 0.05, up: 0.24, near: 0.09, far: 0.3 },
  /** Schwimmen: Mitte und Ausschlag der kreisenden Pfoten, wie im Sprung */
  swim: { middle: [0.052, 0.13, 0.27] as const, along: 0.05, high: 0.12 },
  lie: 0.2,
  /** So weit des Wegs zum Ziel geht der Hieb. Ganz ausgestreckt sähe das Bein wie ein Arm aus. */
  poke: 0.35,
  knead: { lift: 0.028, rate: 5.2 },
};
/** Neigung der Pfote: 0 liegt flach, positiv zeigen die Zehen nach unten */
/** `show`: So schräg sieht man mindestens auf den Rücken der Pfote, sonst bliebe sie hinter dem Bein versteckt. */
const PITCH = { show: 1.15, most: -0.6, off: 0.35, swing: 0.45, land: -0.3, rise: -0.15, fall: 0.15, climb: -1.35, poke: -0.2, lie: 0, hang: 0 };
const EASE = { air: 15, ground: 13, climb: 10, swim: 7, rest: 5, paw: 22, claws: 8, front: 0.25, hang: 16 };

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

export interface ArmsView {
  /** Auge in der Welt */
  eye: THREE.Vector3;
  yaw: number;
  tilt: number;
  /** Senkrechter Bildwinkel, rad */
  fov: number;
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
  /** Vom Handgelenk zum Ballen in Ruhe */
  rest: THREE.Vector3;
  roll: number;
  /** So weit vorn setzt die echte Pfote auf */
  front: number;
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
      const hand = joint('hand');
      const limb = new Limb(joint('arm'), joint('forearm'), hand);
      return { side, limb, hand, rest: soleFrom(), roll: 0, front: -1, poke: 0, world: new Vector3(), pokeAt: new Vector3(), holdAt: new Vector3() };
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
  }

  private place(dt: number, arm: Arm, pose: CatPose, foot: Foot, view: ArmsView, object: THREE.Object3D): void {
    const { share, move, slap } = this;
    const { side, limb, hand } = arm;
    const { size, eye, yaw } = view;
    /** Aus der Welt in die Maße des Auges */
    const local = (point: THREE.Vector3) => point.sub(eye).applyAxisAngle(Y, -yaw).divideScalar(size);
    /** Winkel des unteren Bildrands unter der Waagrechten */
    const edge = view.tilt + view.fov / 2;
    /** Stelle im Bild: zur Seite, Winkel über dem unteren Bildrand, Abstand vom Auge */
    const seen = (to: THREE.Vector3, x: number, up: number, away: number) => to.set(side * x, -Math.sin(edge - up) * away, Math.cos(edge - up) * away);

    // Schritt der echten Pfote, so weit vorn, dass er ins Bild kommt
    const real = at.copy(foot.position).multiplyScalar(size);
    const under = this.groundAt(real.x, real.z, real.y);
    // Gedeckelt: Im Absprung sind die echten Pfoten weit über dem Boden, hier übernimmt dann die Haltung im Sprung.
    const lift = clamp((real.y - under) / size - 0.014, 0, 0.045) * (1 - share.air);
    local(real);
    const { front } = ARMS;
    const high = (eye.y - view.floor) / size;
    const line = clamp(edge - front.up - ARMS.slap.up * slap, 0.05, 1.5);
    const most = Math.min(clamp(high / Math.tan(line), front.near, front.far), Math.max(0.05, view.free / size - 0.05));
    arm.front = Math.max(real.z, arm.front - EASE.front * dt);
    const longest = lerp(ARMS.stride.walk, ARMS.stride.run, smoothstep(move, 2, 5)) * (most / 0.3);
    const stride = longest * (1 - Math.exp(-(arm.front - real.z) / 0.14));
    target.set(side * (ARMS.apart + ARMS.slap.apart * slap), 0, most - stride - (side < 0 ? ARMS.uneven : 0));
    world.copy(target).multiplyScalar(size).applyAxisAngle(Y, yaw).add(eye);
    const floor = clamp(this.groundAt(world.x, world.z, view.floor + 0.05 * size), view.floor - 0.12 * size, view.floor + 0.14 * size);
    const ground = (floor - eye.y) / size;
    target.y = ground + lift * ARMS.lift;
    const { planted, progress } = foot;
    const swing = Math.sin(Math.PI * progress);
    let pitch = pose.speed < STILL ? (planted ? 0 : swing * 0.2)
      : planted ? smoothstep(progress, 0.65, 1) * PITCH.off : PITCH.off * (1 - progress) + swing * (1 - progress) * PITCH.swing + swing * progress * PITCH.land;

    if (share.knead > 0.001) {
      const beat = Math.max(0, Math.sin(this.time * ARMS.knead.rate + (side > 0 ? 0 : Math.PI)));
      target.y += beat * ARMS.knead.lift * share.knead;
      pitch += beat * 0.3 * share.knead;
    }
    const blend = (goal: THREE.Vector3, turn: number, weight: number) => {
      target.lerp(goal, weight);
      pitch = lerp(pitch, turn, weight);
    };
    if (share.air > 0.001) {
      const { rising } = this;
      const [x, up, away] = [0, 1, 2].map((k) => lerp(ARMS.fall[k]!, ARMS.rise[k]!, rising)) as [number, number, number];
      const goal = seen(w, x, up + side * ARMS.stagger, Math.min(away + side * ARMS.stagger, Math.max(0.12, view.free / size - 0.03)));
      goal.y = Math.max(goal.y, ground);
      blend(goal, lerp(PITCH.fall, PITCH.rise, rising), share.air);
    }
    if (share.swim > 0.001) {
      const turn = (this.phase + (side > 0 ? 0 : 0.5)) * Math.PI * 2;
      const { middle, along, high: height } = ARMS.swim;
      blend(seen(w, middle[0], middle[1] + height * Math.sin(turn), middle[2] - along * Math.cos(turn)), 0.25 + 0.4 * Math.sin(turn), share.swim);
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
      const off = (held ? 0 : Math.sin(Math.PI * v) * climb.off) - 0.095;
      const goal = w.set(view.core.x + (n.x * off - n.z * side * climb.apart) * size, 0, view.core.z + (n.z * off + n.x * side * climb.apart) * size);
      goal.y = eye.y + (climb.high + way * climb.reach) * size;
      blend(local(goal), PITCH.climb + (held ? 0 : Math.sin(Math.PI * v) * 0.5), share.climb);
    }
    if (share.lie > 0.001) blend(w.set(side * ARMS.apart, ground, Math.min(ARMS.lie, most + 0.02) + side * 0.008), PITCH.lie, share.lie);
    if (pose.claws) arm.pokeAt.copy(side > 0 ? pose.claws.left : pose.claws.right);
    if (share.claws > 0.001) blend(local(w.copy(arm.pokeAt)), PITCH.climb, share.claws);
    if (pose.hang) arm.holdAt.copy(side > 0 ? pose.hang.left : pose.hang.right);
    if (share.hang > 0.001) {
      // Solange die Kante hoch über ihr liegt, greifen die Pfoten darunter an die Wand. Bis hinauf gestreckt wären nur zwei lange Arme im Bild.
      const goal = local(w.copy(arm.holdAt));
      const { hang } = ARMS;
      const away = clamp(goal.z, hang.near, hang.far);
      const highest = Math.tan(Math.min(hang.up - edge, 1.2)) * away;
      const below = smoothstep(goal.y, -0.1, 0.02);
      goal.set(side * hang.apart, Math.min(goal.y, highest), away);
      blend(goal, lerp(PITCH.hang, PITCH.climb, below), share.hang);
    }
    const poking = pose.paw?.side === side;
    if (poking) arm.pokeAt.copy(pose.paw!.at);
    arm.poke = damp(arm.poke, poking ? 1 : 0, poking ? EASE.paw : EASE.ground, dt);
    if (arm.poke > 0.001) blend(local(w.copy(arm.pokeAt)), PITCH.poke, arm.poke * ARMS.poke);

    arm.roll = damp(arm.roll, pitch + clamp(line - PITCH.show, PITCH.most, 0) * (1 - Math.max(share.climb, share.claws)), 32, dt);
    const turned = Math.atan2(Math.sin(foot.heading - yaw), Math.cos(foot.heading - yaw));
    let facing = clamp(turned + side * ARMS.outward, -0.3, 0.3) * (1 - Math.max(share.air, share.swim, share.lie));
    if (share.climb > 0.001) facing = lerp(facing, clamp(Math.atan2(Math.sin(Math.atan2(-view.wall.x, -view.wall.z) - yaw), Math.cos(Math.atan2(-view.wall.x, -view.wall.z) - yaw)), -1.2, 1.2), share.climb);
    const aim = q.setFromAxisAngle(Y, facing);

    // Ab hier in den Maßen des Modells
    target.divideScalar(ARMS.girth);
    wrist.copy(target).sub(w.copy(arm.rest).applyAxisAngle(X, arm.roll - PAW_REST).applyQuaternion(aim));
    // Die Schulter liegt auf einer Linie dicht unter dem Bildrand, gerade so weit weg, dass das Bein fast gestreckt ist. Ein Ellbogen sänke in den Boden.
    const { aside, under: below, near } = ARMS.shoulder;
    const reach = limb.reach * 0.975;
    const shoulder = limb.upper.position.set(side * aside, -Math.cos(edge) * below, -Math.sin(edge) * below);
    w.copy(wrist).multiplyScalar(ARMS.girth).sub(shoulder);
    const along = w.z * Math.cos(edge) - w.y * Math.sin(edge);
    const back = Math.sqrt(Math.max(0, (reach * ARMS.girth) ** 2 - (w.lengthSq() - along * along)));
    const away = Math.max(near, along - back);
    shoulder.y -= Math.sin(edge) * away;
    shoulder.z += Math.cos(edge) * away;
    shoulder.divideScalar(ARMS.girth);
    const far = wrist.distanceTo(shoulder);
    if (far > reach) shoulder.lerp(wrist, 1 - reach / far);
    // Der Ellbogen weicht vom Bild weg.
    limb.point(wrist, w.set(side * 0.2, -Math.cos(edge), -Math.sin(edge)));
    hand.turn.setFromAxisAngle(X, arm.roll - PAW_REST).premultiply(aim);
    arm.world.copy(target).multiplyScalar(object.scale.x).applyAxisAngle(Y, yaw).add(eye);
  }
}

/** Ab so viel Gewicht an den Knochen eines Vorderbeins gehört ein Punkt der Haut dazu. */
const OWN = 0.45;
const CHAIN = ['arm', 'forearm', 'hand', 'fingers'];

/** Eigene Pfoten im Netz der Haut, siehe paws.ts */
export function armSkin(skin: THREE.BufferGeometry, bones: readonly THREE.Bone[], joints: LegJoints): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(skin.attributes)) geometry.setAttribute(name, attribute);
  const number = (name: string) => bones.findIndex((bone) => bone.name === name);
  const [index, weight] = [skin.getAttribute('skinIndex'), skin.getAttribute('skinWeight')];
  buildPaws(geometry, joints, ([1, -1] as const).map((side) => {
    const letter = side > 0 ? 'L' : 'R';
    const chain = new Set(CHAIN.map((name) => number(name + letter)));
    const points: number[] = [];
    for (let i = 0; i < index.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) if (chain.has(index.getComponent(i, k))) sum += weight.getComponent(i, k);
      if (sum > OWN) points.push(i);
    }
    return { side, points, bones: { arm: number(`arm${letter}`), forearm: number(`forearm${letter}`), hand: number(`hand${letter}`) } };
  }));
  return geometry;
}

const at = new Vector3();
const world = new Vector3();
const target = new Vector3();
const wrist = new Vector3();
const w = new Vector3();
const q = new Quaternion();
