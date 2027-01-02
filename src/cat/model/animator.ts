import * as THREE from 'three/webgpu';
import { gallop, STILL, strideCycles, trot } from '../gait.ts';
import type { Mouthing } from '../../audio/calls.ts';
import type { CatPose } from '../cat-model.ts';
import { Feet, type Foot, type Walk } from './feet.ts';
import { paddle, paddleRate } from './paddle.ts';
import { Limb, type Joint, type Rig } from './rig.ts';

const { Matrix4, Quaternion, Vector3 } = THREE;
const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

/** Was die Katze im Stand tut */
export type Rest = 'stand' | 'sit' | 'lie' | 'groom' | 'knead' | 'sleep';

/** Haltung des Rumpfs. Höhen und Wege in Metern gegenüber dem Stehen, Winkel in rad. */
interface Posture {
  hips: number;
  chest: number;
  /** Becken nach vorn */
  forward: number;
  /** Buckel, negativ ist Hohlkreuz */
  arch: number;
  neck: number;
  head: number;
  /** Ferse auf den Boden: 0 Zehengang, 1 ganze Sohle */
  heel: number;
  /** Unterarm auf den Boden: 0 stehend, 1 aufgelegt */
  elbow: number;
  /** Lage der Pfoten gegenüber dem Stehen: vor und nach außen */
  frontForward: number;
  frontOut: number;
  hindForward: number;
  hindOut: number;
  /** Schwanz: Ansatz nach oben, Biegung je Glied nach oben und zur Seite */
  tailBase: number;
  tailCurl: number;
  tailSide: number;
  /** Ohren nach hinten */
  ears: number;
  /** Eingerollt: Biegung des Rumpfs zur Seite */
  curl: number;
}

const STAND: Posture = {
  hips: -0.004, chest: -0.002, forward: 0, arch: 0, neck: 0.05, head: -0.02, heel: 0, elbow: 0,
  frontForward: 0, frontOut: 0, hindForward: 0, hindOut: 0, tailBase: -0.44, tailCurl: 0.14, tailSide: 0.13, ears: 0, curl: 0,
};
const POSTURES = {
  stand: STAND,
  /** Vor dem Setzen treten die Hinterpfoten unter den Bauch. */
  tuck: { ...STAND, hips: -0.03, chest: -0.004, forward: 0.02, arch: 0.3, hindForward: 0.13, hindOut: 0.012, tailBase: 0.1 },
  sit: {
    ...STAND, hips: -0.16, chest: 0.004, forward: 0.065, arch: 0.75, neck: 0.1, head: -0.1, heel: 1,
    frontForward: -0.005, frontOut: -0.01, hindForward: 0.18, hindOut: 0.022, tailBase: 0.27, tailCurl: 0.025, tailSide: 0.6,
  },
  lie: {
    ...STAND, hips: -0.158, chest: -0.166, forward: 0.01, arch: 0.3, neck: 0.18, head: -0.12, heel: 1, elbow: 1,
    frontForward: 0.085, frontOut: 0.002, hindForward: 0.1, hindOut: 0.03, tailBase: 0.02, tailCurl: -0.01, tailSide: 0.55,
  },
  /** Der Kopf liegt auf den Vorderpfoten, der Körper halb eingerollt. */
  sleep: {
    ...STAND, hips: -0.162, chest: -0.168, forward: 0.01, arch: 0.55, neck: -0.7, head: 0.76, heel: 1, elbow: 1,
    frontForward: 0.075, frontOut: -0.004, hindForward: 0.11, hindOut: 0.03, tailBase: 0.02, tailCurl: -0.01, tailSide: 0.66, ears: 0.12, curl: -0.55,
  },
  /** Treten auf der Stelle, der Blick geht zu den Pfoten. */
  knead: { ...STAND, hips: -0.028, chest: -0.04, arch: 0.12, neck: -0.35, head: 0.05, frontForward: 0.02, tailBase: -0.1, tailCurl: 0.08, ears: 0.1 },
  sneak: { ...STAND, hips: -0.088, chest: -0.108, hindForward: 0.035, arch: -0.05, neck: -0.85, head: 0.75, tailBase: -0.25, tailCurl: 0.03, tailSide: 0, ears: 0.15 },
  walk: { ...STAND, hips: -0.012, chest: -0.024, neck: -0.5, head: 0.48, tailBase: 0.6, tailCurl: 0.08, tailSide: 0 },
  trot: { ...STAND, hips: -0.014, chest: -0.024, neck: -0.42, head: 0.4, tailBase: 0.3, tailCurl: 0.1, tailSide: 0, ears: 0.1 },
  run: { ...STAND, frontForward: 0.035, hips: -0.03, chest: -0.034, neck: -0.42, head: 0.42, tailBase: 0.3, tailCurl: 0.12, tailSide: 0, ears: 0.5 },
  climb: { ...STAND, hips: -0.012, chest: -0.012, arch: 0.05, neck: -0.3, head: -0.1, frontForward: 0.05, frontOut: 0.03, hindForward: -0.01, hindOut: 0.025, tailBase: -0.2, tailCurl: 0.03, tailSide: 0 },
  swim: { ...STAND, hips: -0.09, chest: -0.09, arch: -0.03, neck: 0.02, head: 0.05, tailBase: 0.18, tailCurl: 0.005, tailSide: 0, ears: 0.35 },
  /** Auf der Stelle sinkt das Becken ab, die Vorderpfoten halten den Kopf oben. */
  tread: { ...STAND, hips: -0.2, chest: -0.09, arch: 0.12, neck: -0.12, head: 0.12, tailBase: 0.3, tailCurl: 0.02, tailSide: 0, ears: 0.35 },
  /** Auf den Hinterbeinen vor einem Stamm, die Vorderpfoten an der Rinde */
  rear: { ...STAND, hips: -0.05, chest: 0.19, forward: 0.03, arch: 0.15, neck: 0.1, head: -0.15, hindForward: 0.05, hindOut: 0.012, tailBase: -0.35, tailCurl: 0.09, tailSide: 0.06, ears: 0.35 },
  air: { ...STAND, hips: 0, chest: 0, neck: 0.15, head: -0.1, tailBase: 0.15, tailCurl: 0.05, tailSide: 0, ears: 0.3 },
} satisfies Record<string, Posture>;
type Name = keyof typeof POSTURES;
/** So lange stehen nach der Landung alle Pfoten, in Sekunden. */
const BRACE = 0.08;
/** So weit vor der Ruhelage setzen die Hinterpfoten nach einem Sprung auf, in Metern */
const LANDING = 0.115;
/**
 * Entspannter Stand: Das Gewicht liegt auf dem rechten Hinterbein, das linke steht locker weiter vorn, die Vorderpfoten leicht versetzt.
 * `drift` und `rock` sind das langsame Hin und Her des Beckens, `feet` verschiebt die Pfoten nach außen und vorn, in der Reihenfolge hinten links, vorn links, hinten rechts, vorn rechts.
 */
const RELAXED = { feet: [[-0.004, 0.085], [0.004, -0.012], [-0.008, -0.02], [0.002, 0.035]], shift: -0.016, roll: 0.12, yaw: 0.07, sink: 0.014, drift: 0.006, rock: 0.03 } as const;
const KEYS = Object.keys(STAND) as (keyof Posture)[];

/** Sekunden im Stand, bis sich die Katze setzt, putzt und hinlegt */
const IDLE = { sit: 6, groom: 11, groomFor: 7, lie: 40 };
/** Biegung in der Kurve in rad je rad/s: Kopf, Brust und das nachlaufende Becken */
const TURN = { head: 0.075, chest: 0.05, hips: 0.055 };
/** Neigung in die Kurve als Anteil dessen, was ein Zweirad bräuchte */
const LEAN = 0.4;
/** Abstand von Schultern und Becken zur Körpermitte, für Schritte beim Drehen */
const SPIN = 0.16;
const CLIMB_STRIDE = 0.3;
/**
 * Hochziehen an einer Kante. Bis `over` hängt sie an den Vorderpfoten und strampelt mit den Hinterbeinen an der Wand, dann kippt der Rumpf über
 * die Kante und die Hinterpfoten kommen nach. `upright` ist die Aufrichtung im Hängen, `kick` Weite (m) und Züge, `hook` die Pfote auf der Kante.
 */
const HAUL = { over: 0.52, upright: 0.94, kick: 0.05, beats: 2.5, hook: 0.8, foot: -0.045, step: 0.05 };
/** Pendeln des Beckens vor dem Satz: Ausschlag in Metern und Tempo in rad/s */
const WIGGLE = { sway: 0.007, rate: 15 };
/** Ausholen zum großen Satz: Becken und Schultern sinken (m), der Rücken krümmt sich, der Blick geht hoch zum Ziel (rad). */
const COIL = { hips: 0.05, chest: 0.065, arch: 0.15, look: 0.75 };
/** So weit wendet die Katze Kopf und Hals einer Maus zu, in rad */
const HEED = { yaw: 0.95, pitch: 0.5 };
/** Kopf zum Boden, dieselbe Lage aus dem Stand und aus dem Schleichen: Hals und Kopf in rad, Höhe von Schultern und Becken in Metern */
const DIP = { neck: -1.2, head: -0.12, chest: -0.087, hips: -0.014 };
/** Wange und Flanke an einem Pfosten: Kopf neigen und wenden, Körper lehnen (rad) und schieben (m), Schwanz aufstellen */
const RUB = { roll: 0.5, yaw: 0.3, neck: 0.4, lean: 0.13, shift: 0.02, tail: 1.25, quiver: 0.05 };
/** So steht die Vorderpfote an einer Wand: Handgelenk darunter, Zehen flach daran (rad). Weiter weg als `near` lehnt sich der Körper bis zu `stretch` vor (m). */
const CLAW = { wrist: -1.95, toes: -1.45, near: 0.225, stretch: 0.09 };
/** Neigung der Pfote, die nach etwas greift (rad) */
const POKE = -0.7;
/** Eingerollt: Vorderpfoten zur Seite (m je rad), Anteil von Becken und Kopf */
const CURL = { paws: 0.15, hips: 0.35, head: 1.3 };
/** Treten: Hub und Vorschub der Pfoten (m), Tempo (rad/s) */
const KNEAD = { lift: 0.026, ahead: 0.012, press: 0.009, rate: 5.2 };
/** So viel größer wird die Schale der Lider beim Schließen, damit die Hornhaut darunter passt. Zuletzt sinkt der Augapfel zurück und die Lider mit ihm, sonst wölben sie sich wie Bälle. */
const LID = { swell: 0.1, sink: 0.1, eye: 0.13 };
const JAW = { held: 0.13, bite: 0.3 };
/** Ohne Ton: so lange und so weit geht das Maul beim Miauen auf. */
const MEOW: Mouthing = { seconds: 0.75, open: 1, flutter: 0 };
/** Die Zähne vom Kopfgelenk aus, in Modellachsen */
const MOUTH = new Vector3(0, -0.033, 0.092);
const ONE = new Vector3(1, 1, 1);
/** Drehpunkt beim Klettern: die Körpermitte */
const CORE = 0.2;
/** Bodenprofil unter der Katze: Abstand und Zahl der Messpunkte nach vorn und hinten */
const PROFILE = { step: 0.07, reach: 5 };
/** Größter Höhenunterschied zwischen Schultern und Becken in Metern */
const STEEP = 0.2;
/** Gewicht des tiefsten Tritts gegenüber dem mittleren */
const LOW = 0;
const TAIL = 8;
/** Kette vom Becken bis zur Schulter */
const TRUNK = ['root', 'hips', 'spine1', 'spine2', 'chest', 'scapulaL', 'armL'];
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

interface Leg {
  foot: Foot;
  side: number;
  limb: Limb;
  /** Hand oder Mittelfuß: vom Handgelenk oder der Ferse zum Ballen */
  hand: Joint;
  toes: Joint;
  scapula: Joint | null;
  rest: THREE.Vector3;
  length: number;
}

/** Längster Rechenschritt einer Feder. Mit ganzen Bildern gerechnet schaukelt sie sich unter etwa 25 Bildern je Sekunde ins Unendliche auf. */
const SPRING_STEP = 1 / 120;

class Spring {
  value = 0;
  speed = 0;
  step(target: number, stiffness: number, damping: number, dt: number): number {
    const steps = Math.ceil(dt / SPRING_STEP);
    const part = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.speed += ((target - this.value) * stiffness - this.speed * damping) * part;
      this.value += this.speed * part;
    }
    return this.value;
  }
}

/** Folgt einem Wert ohne Überschwingen, mit weichem Anfang und Ende. */
class Follow {
  value = 0;
  private speed = 0;
  step(target: number, rate: number, dt: number): number {
    const off = this.value - target;
    const push = (this.speed + rate * off) * dt;
    const fade = Math.exp(-rate * dt);
    this.speed = (this.speed - rate * push) * fade;
    this.value = target + (off + push) * fade;
    return this.value;
  }
  /** Übernimmt einen Wert, der sich von selbst weich ändert, samt seinem Schwung. */
  hold(value: number, dt: number): void {
    if (dt > 0) this.speed = (value - this.value) / dt;
    this.value = value;
  }
}

export interface AnimatorOptions {
  /** Höhe der Fläche unter einem Punkt nahe der Höhe y */
  groundAt: (x: number, z: number, y: number) => number;
  random?: () => number;
}

/** Bewegt das Skelett. Alle Bewegungen entstehen zur Laufzeit, damit die Pfoten auf jedem Boden haften. */
export class Animator {
  /** Neigung des ganzen Körpers an Hängen und Wänden */
  readonly tilt = new Matrix4();
  /** Bremst und beschleunigt das Fell, in Modellachsen */
  readonly sway = new Vector3();
  /** Lage der Zähne im Modell */
  readonly mouth = new Matrix4();
  /** Legt das Verhalten im Stand fest statt es der Zeit zu überlassen */
  hold: Rest | null = null;
  rest: Rest = 'stand';

  /** Die Pfoten in der Welt des Animators, also geteilt durch die Größe der Katze */
  get feet(): readonly Foot[] {
    return this.stepper.feet;
  }

  private readonly rig: Rig;
  private readonly options: AnimatorOptions;
  private readonly random: () => number;
  private readonly now: Posture = { ...STAND };
  private readonly legs: Leg[];
  private readonly stepper: Feet;
  private readonly walk: Walk;
  private readonly before = new Vector3();
  private readonly velocity = new Vector3();
  private started = false;
  private time = 0;
  /** Zu Beginn steht die Katze schon entspannt da. */
  private still = 1;
  /** 0 bereit zum Losgehen, 1 im entspannten Stand */
  private relaxed = 1;
  /** Wohin sich das Gewicht im Stand gerade neigt, -1 bis 1 */
  private settled = 0;
  private phase = 0;
  private mode: CatPose['mode'] = 'ground';
  private airTime = 0;
  private grip = 0;
  /** 0 bis 1: So fest halten die Vorderpfoten eine Kante. */
  private haul = 0;
  private readonly tuck = [0, 1, 2, 3].map(() => new Vector3());
  /** Abrollen von Fuß und Zehen je Bein: Beide folgen weich, sonst knicken sie beim Abheben und Aufsetzen in einem Bild um. */
  private readonly rolls = [0, 1, 2, 3].map(() => ({ foot: new Follow(), toes: new Follow(), reach: new Follow() }));
  /** Hub der Schulterblätter links und rechts */
  private readonly load = [0, 0];
  private readonly landing = new Spring();
  private readonly leap = new Spring();
  private readonly landingHind = new Spring();
  private readonly crouch = new Spring();
  /** Krümmung des Rückens im Flug */
  private readonly flex = new Spring();
  /** 0 hoch in der Luft, 1 kurz vor dem Aufsetzen */
  private near = 0;
  private readonly surge = new Spring();
  private pace = 0;
  private rising = 0;
  private braced = 0;
  private hopping = false;
  /** 1 im tiefen Wasser */
  private swim = 0;
  private swimming = false;
  /** Beugung der Pfoten im Schwimmzug */
  private readonly stroke = [0, 0, 0, 0];
  private readonly ease = [0, 1, 2, 3].map(() => new Vector3());
  private readonly last = [0, 1, 2, 3].map(() => new Vector3());
  private resting = 0;
  private falling = 0;
  private hindDue = 0;
  private readonly tailYaw = Array.from({ length: TAIL }, () => new Spring());
  private readonly tailPitch = Array.from({ length: TAIL }, () => new Spring());
  private readonly earTwitch = [new Spring(), new Spring()];
  private readonly turnLean = new Spring();
  private readonly gaze = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, next: 1 };
  private readonly turnGaze = { yaw: new Follow(), pitch: new Follow() };
  private headHeight = 0;
  /** Drehrate, wie sie nacheinander Kopf, Rumpf und Becken erreicht */
  private readonly turnHead = new Spring();
  private turning = 0;
  private turnHips = 0;
  /** Zuwendung zu einem Punkt, siehe CatPose.gaze */
  private heed = 0;
  private readonly heedYaw = new Spring();
  private readonly heedPitch = new Spring();
  private readonly stalk = new Spring();
  private readonly carry = new Spring();
  private readonly dip = new Spring();
  private readonly rub = { side: 1, cheek: new Spring(), flank: new Spring() };
  /** 0 bis 1: So weit sind die Vorderpfoten an der Wand. */
  private claw = 0;
  private readonly stretch = new Spring();
  private knead = 0;
  /** 1: Die Augen sind zu. */
  private asleep = 0;
  private readonly grasp = [new Vector3(), new Vector3()];
  /** 0 bis 1: So weit ist die Pfote bei dem, wonach sie greift. */
  private poke = 0;
  private pokeSide = 1;
  private readonly pokeAt = new Vector3();
  private blink = 0;
  private nextBlink = 2;
  /** Restzeit des Lauts in Sekunden */
  private meow = 0;
  private mouthing: Mouthing = MEOW;
  private readonly drift = Object.fromEntries(KEYS.map((key) => [key, 0])) as Record<(typeof KEYS)[number], number>;
  private groom = 0;
  private earsTo = 0;
  private lift = { hips: 0, chest: 0 };
  /** So viel fehlt den stehenden Beinen, um so weit senkt sich der Körper */
  private readonly missing = { hips: 0, chest: 0 };
  private readonly profile = new Array<number>(PROFILE.reach * 2 + 1).fill(0);
  private readonly drop = { hips: 0, chest: 0 };

  constructor(rig: Rig, options: AnimatorOptions) {
    this.rig = rig;
    this.options = options;
    this.random = options.random ?? Math.random;
    const leg = (index: number): Omit<Leg, 'foot'> => {
      const k = index < 2 ? 'L' : 'R';
      const front = index % 2 === 1;
      const joint = (name: string) => rig.get(name + k);
      const [upper, lower, hand, toes] = (front ? ['arm', 'forearm', 'hand', 'fingers'] : ['thigh', 'shin', 'foot', 'toes']).map(joint) as [Joint, Joint, Joint, Joint];
      return {
        side: index < 2 ? 1 : -1, limb: new Limb(upper, lower, hand), hand, toes, scapula: front ? joint('scapula') : null,
        rest: new Vector3().subVectors(toes.rest, hand.rest), length: toes.rest.distanceTo(hand.rest),
      };
    };
    const parts = [0, 1, 2, 3].map(leg);
    this.stepper = new Feet(parts.map((p) => p.toes.rest));
    this.legs = parts.map((p, i) => ({ ...p, foot: this.stepper.feet[i]! }));
    this.walk = {
      frame: new Matrix4(), inverse: new Matrix4(), velocity: this.velocity, speed: 0, yawRate: 0, yaw: 0, phase: 0, dt: 0,
      settle: (point) => this.settle(point),
    };
  }

  /** Die Katze steht plötzlich anders da, etwa in neuer Größe: Pfoten ohne Übergang neu aufsetzen. */
  replant(): void {
    this.started = false;
  }

  /** `object` steht schon an seiner neuen Stelle. */
  update(dt: number, given: CatPose, object: THREE.Object3D): void {
    if (dt <= 0) return;
    // Auch wer sich fast auf der Stelle dreht, muss die Beine umsetzen: Schultern und Becken laufen dabei im Kreis.
    const pose = given.mode === 'ground' ? { ...given, speed: Math.hypot(given.speed, Math.min(3.4, Math.abs(given.yawRate)) * SPIN) } : given;
    this.time += dt;
    const { mode } = pose;
    const jumped = this.started && object.position.distanceTo(this.before) > 1;
    if (!this.started || jumped) this.before.copy(object.position);
    v.subVectors(object.position, this.before).divideScalar(dt);
    const change = w.subVectors(v, this.velocity);
    this.velocity.copy(v);
    this.before.copy(object.position);

    const airborne = mode === 'air' || mode === 'leap';
    const wasAirborne = this.mode === 'air' || this.mode === 'leap';
    this.airTime = airborne ? this.airTime + dt : 0;
    if (mode === 'hang') this.falling = 0;
    if (airborne) this.falling = Math.max(0, -pose.verticalSpeed);
    // Erst fangen die Schultern den Aufprall ab, kurz danach das Becken.
    if (wasAirborne && mode === 'ground') {
      this.landing.speed -= clamp(this.falling * 0.26 + 0.3, 0, 1.4);
      this.hindDue = 0.07;
    }
    if (this.hindDue > 0 && (this.hindDue -= dt) <= 0) this.landingHind.speed -= clamp(this.falling * 0.36 + 0.35, 0, 1.9);
    const { hang } = pose;
    const upright = hang ? HAUL.upright * hang.grasp * (1 - smoothstep(hang.pull, 0.42, 0.88)) : mode === 'climb' ? 1 : 0;
    this.grip = damp(this.grip, upright, hang ? 26 : 14, dt);
    this.haul = damp(this.haul, hang ? hang.grasp ** 2 * (1 - smoothstep(hang.pull, 0.7, 0.98)) : 0, 30, dt);
    const swimming = pose.swim === true && mode === 'ground';
    this.swim = damp(this.swim, swimming ? 1 : 0, 9, dt);
    this.behave(dt, pose);

    // Boden unter dem Körper
    const { walk } = this;
    walk.dt = dt;
    walk.speed = pose.speed;
    walk.yaw = object.rotation.y;
    walk.yawRate = mode === 'ground' ? pose.yawRate : 0;
    walk.frame.makeRotationY(object.rotation.y).setPosition(object.position);
    this.tilt.makeTranslation(0, CORE, 0).multiply(m.makeRotationX(-Math.PI / 2 * this.grip - pose.pitch * 0.85)).multiply(m.makeRotationZ(-pose.roll * 0.85)).multiply(m.makeTranslation(0, -CORE, 0));
    walk.frame.multiply(this.tilt);
    walk.inverse.copy(walk.frame).invert();
    // Nach der Landung drückt sich die Katze zuerst mit einer Hinterpfote und der Vorderpfote gegenüber ab.
    if (wasAirborne && mode === 'ground' && !swimming) this.phase = 0.17 - strideCycles(pose.speed, BRACE);
    if (mode === 'climb') this.phase += (pose.speed * dt) / CLIMB_STRIDE;
    else if (swimming) this.phase += paddleRate(pose.speed) * dt;
    else if (mode === 'ground' && pose.speed >= STILL) this.phase += strideCycles(pose.speed, dt);
    walk.phase = this.phase;

    this.posture(dt, pose);
    this.homes(mode === 'climb');
    if (mode === 'ground') this.survey();
    else this.profile.fill(0);
    if (!this.started || jumped) this.stepper.place(walk);
    for (const [i, { foot }] of this.legs.entries()) {
      this.ease[i]!.multiplyScalar(Math.exp(-11 * dt));
      this.last[i]!.copy(foot.position).applyMatrix4(walk.inverse);
    }
    if (airborne) this.fly(dt, pose, !wasAirborne);
    else if (mode === 'hang') this.pull(pose.hang!);
    else if (swimming) this.paddle(pose.speed);
    else if (this.swimming) this.stepper.release(walk);
    else {
      if (wasAirborne || (mode === 'climb') !== (this.mode === 'climb') || this.mode === 'hang') this.stepper.place(walk, wasAirborne ? LANDING : 0);
      // Der kleine Satz in die Hocke gleitet absichtlich, danach stehen die Pfoten wieder.
      if (this.hopping) for (const { foot } of this.legs) if (!foot.front) foot.planted = true;
      this.hopping = pose.gather === true;
      // Nach der Landung stehen alle Pfoten einen Augenblick, erst dann läuft die Katze weiter.
      this.braced = wasAirborne ? BRACE : this.braced - dt;
      if (this.braced <= 0 || mode === 'climb') this.stepper.update(walk);
      if (this.hopping) this.plantHind(dt);
    }
    // Am Ufer wechselt die Bahn der Pfoten. Was über `reach` hinausgeht, holen sie nach, statt zu springen.
    if (this.started && !jumped && !airborne && this.swim > 0.02) {
      const reach = 2 * dt;
      for (const [i, { foot }] of this.legs.entries()) {
        const gap = v.copy(this.last[i]!).sub(w.copy(foot.position).applyMatrix4(walk.inverse));
        const far = gap.length();
        if (far > reach) this.ease[i]!.addScaledVector(gap, 1 - reach / far);
      }
    }
    this.mode = mode;
    this.swimming = swimming;
    this.started = true;

    this.pose(dt, pose, airborne);
    this.feel(dt, change, object);
  }

  /** Entscheidet, was die Katze tut, wenn sie nichts zu tun hat. */
  private behave(dt: number, pose: CatPose): void {
    const idle = pose.mode === 'ground' && pose.speed < STILL && Math.abs(pose.yawRate) < 0.3 && !pose.low && !pose.swim && !pose.rub && !pose.claws && !pose.paw;
    this.still = idle ? this.still + dt : 0;
    const round = this.still % 47;
    if (!idle) this.rest = 'stand';
    else if (this.hold ?? pose.rest) this.rest = (this.hold ?? pose.rest)!;
    else if (this.still < IDLE.sit || pose.still) this.rest = 'stand';
    else if (this.still > IDLE.lie && this.still % 94 > 47) this.rest = 'lie';
    else this.rest = round > IDLE.groom && round < IDLE.groom + IDLE.groomFor ? 'groom' : 'sit';
    this.relaxed = damp(this.relaxed, this.rest === 'stand' && this.still > 0.35 ? 1 : 0, idle ? 5 : 12, dt);
    const sitting = this.now.heel > 0.85 && this.now.hips < -0.12;
    this.groom = damp(this.groom, this.rest === 'groom' && sitting ? 1 : 0, 5, dt);
    this.asleep = damp(this.asleep, this.rest === 'sleep' && this.now.elbow > 0.9 ? 1 : 0, this.rest === 'sleep' ? 0.9 : 8, dt);
    this.knead = damp(this.knead, this.rest === 'knead' && this.still > 0.5 ? 1 : 0, 4, dt);
    if (pose.meow) this.meow = (this.mouthing = pose.mouthing ?? MEOW).seconds;
    this.meow = Math.max(0, this.meow - dt);
  }

  private posture(dt: number, pose: CatPose): void {
    const { mode, speed } = pose;
    let name: Name = 'stand';
    if (mode === 'climb' || (pose.hang && pose.hang.grasp > 0.5 && pose.hang.pull < HAUL.over)) name = 'climb';
    else if (mode === 'hang') name = 'stand';
    else if (mode !== 'ground') name = 'air';
    else if (pose.swim) name = 'swim';
    else if (pose.claws) name = 'rear';
    else if (pose.low) name = 'sneak';
    else if (speed >= STILL) name = 'walk';
    else name = this.rest === 'groom' ? 'sit' : this.rest;
    // Hingelegt wird sich in zwei Schritten: erst setzen, dann mit den Vorderpfoten nach vorn.
    const down = name === 'lie' || name === 'sleep';
    this.resting = down || name === 'sit' ? this.resting + dt : 0;
    if (this.resting > 0 && this.resting < 0.6) name = 'tuck';
    else if (down && this.resting < 1.5) name = 'sit';
    else if (name === 'sleep' && this.resting < 3) name = 'lie';
    const a = POSTURES[name];
    const slow = name === 'tuck' ? 8 : name === 'sleep' ? 2.5 : name === 'sit' || name === 'lie' ? 5.5 : name === 'swim' || name === 'rear' ? 9 : mode !== 'ground' ? 20 : speed < STILL ? 7.5 : 10;
    for (const key of KEYS) {
      const goal = name === 'walk' ? lerp(lerp(a[key], POSTURES.trot[key], trot(speed)), POSTURES.run[key], gallop(speed)) : name === 'swim' ? lerp(POSTURES.tread[key], a[key], smoothstep(speed, 0.1, 0.55)) : a[key];
      // Kritisch gedämpft: Jede Haltung beginnt und endet weich.
      const off = this.now[key] - goal;
      const speedUp = (this.drift[key] + slow * off) * dt;
      const fade = Math.exp(-slow * dt);
      this.drift[key] = (this.drift[key] - slow * speedUp) * fade;
      this.now[key] = goal + (off + speedUp) * fade;
    }
  }

  private homes(climbing: boolean): void {
    const { now } = this;
    const loose = this.mode === 'ground' && this.still > 0.35 && this.rest === 'stand' ? 1 : 0;
    for (const { foot, toes, side } of this.legs) {
      const spread = foot.front ? now.frontOut : now.hindOut;
      foot.home.copy(toes.rest);
      foot.home.x += side * spread + (foot.front ? now.curl * CURL.paws : 0);
      foot.home.z += foot.front ? now.frontForward : now.hindForward;
      const [out, ahead] = RELAXED.feet[index(foot)]!;
      foot.home.x += side * out * loose;
      foot.home.z += ahead * loose;
      // Im Trab und Galopp setzt die Katze die Pfoten enger unter den Körper.
      const run = gallop(this.walk.speed);
      if (climbing) foot.home.y += 0.1;
      else foot.home.x *= 1 - 0.55 * smoothstep(this.walk.speed, 0.1, 0.8) * (1 - 0.5 * run);
      // Im Galopp greifen die Hinterpfoten außen an den Vorderpfoten vorbei.
      if (!climbing && !foot.front) foot.home.x *= 1 + 0.65 * run;
    }
  }

  private settle(point: THREE.Vector3): void {
    if (this.mode === 'climb' || this.grip > 0.5) return;
    const lift = this.legs[0]!.toes.rest.y;
    const { z } = v5.copy(point).applyMatrix4(this.walk.inverse);
    point.y = this.options.groundAt(point.x, point.z, point.y - lift + this.heightAt(z)) + lift;
  }

  /** Vor dem Absprung setzt die Katze beide Hinterpfoten nebeneinander unter den Bauch. */
  private plantHind(dt: number): void {
    for (const { foot } of this.legs) {
      if (foot.front) continue;
      v.copy(foot.home);
      v.z += 0.06;
      v.applyMatrix4(this.walk.frame);
      this.settle(v);
      foot.position.lerp(v, 1 - Math.exp(-32 * dt));
      foot.progress = 0.4;
      foot.planted = false;
    }
  }

  /** Beine in der Luft: nach dem Absprung gestreckt, dann angezogen, vor der Landung nach vorn unten */
  private fly(dt: number, pose: CatPose, start: boolean): void {
    // Auch auf dem Weg zu einer hohen Kante zieht sie die Hinterbeine bald nach, statt lang zu hängen.
    const rising = smoothstep(pose.verticalSpeed, -1.2, 2) * (1 - 0.55 * smoothstep(this.airTime, 0.14, 0.4));
    this.rising = damp(this.rising, rising, 16, dt);
    const push = Math.max(0, 1 - this.airTime / 0.16);
    const { x, y, z } = v.setFromMatrixPosition(this.walk.frame);
    const height = y - this.options.groundAt(x, z, y);
    // In den letzten Zehntelsekunden schwingen die Hinterbeine zum Boden, dann reißt sie das Aufsetzen nicht herum.
    this.near = pose.verticalSpeed < 0 ? 1 - smoothstep(height / -pose.verticalSpeed, 0.015, 0.17) : 0;
    for (const [i, { foot, toes, side }] of this.legs.entries()) {
      const goal = v.copy(toes.rest);
      if (foot.front) goal.add(w.set(side * 0.006, lerp(-0.05, 0.29, rising), lerp(0.1, 0.02, rising)));
      else goal.add(w.set(side * 0.004, lerp(0.085, 0.01, rising) - push * 0.03, lerp(0.055, -0.13, rising) - push * 0.06));
      if (!foot.front) goal.lerp(w.copy(foot.home).setZ(foot.home.z + LANDING), this.near);
      // Die Vorderpfoten greifen nach der Kante, die Hinterpfoten fangen sich an der Wand darunter.
      if (pose.hang) {
        if (foot.front) goal.lerp(w.copy(side > 0 ? pose.hang.left : pose.hang.right).setY(pose.hang.left.y + toes.rest.y).applyMatrix4(this.walk.inverse), pose.hang.grasp ** 2);
        else goal.lerp(this.wallFoot(w, toes, side, 0), pose.hang.grasp);
      }
      const at = this.tuck[i]!;
      if (start) at.copy(foot.position).applyMatrix4(this.walk.inverse);
      at.lerp(goal, 1 - Math.exp(-(foot.front ? 15 : 12 + 22 * this.near) * dt));
      foot.position.copy(at).applyMatrix4(this.walk.frame);
      // Beim Landen berühren die Pfoten zuerst den Boden, dann sinkt der Körper über ihnen ein.
      if (pose.verticalSpeed < 0) {
        const { x, y, z } = foot.position;
        const floor = this.options.groundAt(x, z, y) + toes.rest.y;
        if (y < floor) foot.position.y = floor;
      }
      foot.planted = false;
      foot.progress = 0.5;
      foot.ground = 0;
      foot.heading = this.walk.yaw;
    }
  }

  /** Hinterpfote an der Wand, in Modellachsen. `beat` zählt die Züge beim Strampeln. */
  private wallFoot(out: THREE.Vector3, toes: Joint, side: number, beat: number): THREE.Vector3 {
    const wave = (beat + (side > 0 ? 0 : 0.5)) * Math.PI * 2;
    return out.copy(toes.rest).add(goal2.set(side * 0.012, 0.095 + 0.018 * Math.max(0, Math.sin(wave)), 0.07 - HAUL.kick * Math.cos(wave)));
  }

  /** Hochziehen: Die Vorderpfoten bleiben auf der Kante, bis der Körper darüber ist. */
  private pull({ left, right, pull }: NonNullable<CatPose['hang']>): void {
    const beat = smoothstep(pull, 0.12, HAUL.over + 0.1) * HAUL.beats;
    for (const [i, { foot, toes, side }] of this.legs.entries()) {
      // Platz der Pfote, wenn sie oben steht
      const home = v3.copy(foot.home).applyMatrix4(this.walk.frame);
      if (foot.front) {
        const over = smoothstep(pull, side > 0 ? 0.62 : 0.7, side > 0 ? 0.9 : 0.97);
        foot.position.copy(side > 0 ? left : right).setY(left.y + toes.rest.y);
        this.settle(home);
        foot.position.lerp(home, over).y += Math.sin(Math.PI * over) * HAUL.step * 0.6;
      } else {
        const over = smoothstep(pull, side > 0 ? HAUL.over : HAUL.over + 0.09, side > 0 ? 0.9 : 0.97);
        this.wallFoot(foot.position, toes, side, beat).applyMatrix4(this.walk.frame);
        this.settle(home);
        foot.position.lerp(home, over).y += Math.sin(Math.PI * over) * HAUL.step;
      }
      foot.planted = false;
      foot.progress = 0.5;
      foot.ground = 0;
      foot.heading = this.walk.yaw;
      this.tuck[i]!.copy(foot.position).applyMatrix4(this.walk.inverse);
    }
  }

  /** Schwimmen: Die Pfoten ziehen reihum nach hinten und kommen gefaltet nah am Körper wieder nach vorn. */
  private paddle(speed: number): void {
    for (const [i, { foot, toes }] of this.legs.entries()) {
      this.stroke[i] = paddle(i, foot.front, this.phase, speed, foot.position);
      foot.position.x = toes.rest.x * 0.9;
      foot.position.applyMatrix4(this.walk.frame);
      foot.planted = false;
      foot.progress = 0.5;
      foot.ground = 0;
      foot.heading = this.walk.yaw;
    }
  }

  private pose(dt: number, pose: CatPose, airborne: boolean): void {
    const { rig, now, legs, swim } = this;
    const speed = pose.speed * (1 - swim);
    const ground = pose.mode === 'ground';
    const moving = ground ? smoothstep(speed, STILL, 0.5) : 0;
    const run = ground ? gallop(speed) : 0;
    const jog = ground ? trot(speed) * (1 - run) : 0;
    const turn = Math.PI * 2;
    const wave = (shift: number, times = 1) => Math.sin((this.phase * times - shift) * turn);
    rig.reset();

    this.attend(dt, pose);
    // Kurz vor dem Satz pendelt das Becken über den stehenden Hinterpfoten, mal stärker, mal schwächer.
    const tense = clamp(this.stalk.value, 0, 1) * (1 - smoothstep(speed, 0.05, 0.4));
    const wiggle = tense * WIGGLE.sway * Math.sin(this.time * WIGGLE.rate) * (0.6 + 0.4 * Math.sin(this.time * 1.9));

    // Rumpf: Becken und Brust folgen den Pfoten über Stufen und Hänge
    const follow = airborne || pose.mode !== 'ground' ? 0 : 1;
    this.lift.hips = damp(this.lift.hips, clamp(this.level(false), -0.4, 0.4) * follow, 30, dt);
    this.lift.chest = damp(this.lift.chest, clamp(this.level(true), -0.4, 0.4) * follow, 30, dt);
    // Nur so schnell, wie es weich aussieht. Reicht ein Bein dann noch nicht, hebt die Pfote früher ab.
    const sink = this.walk.speed >= STILL ? 0.12 * dt : 0.015;
    const from = { ...this.drop };
    for (const end of ['hips', 'chest'] as const) {
      this.drop[end] = damp(this.drop[end], 0, 4, dt);
      this.missing[end] = 0;
    }
    const squash = this.landing.step(0, 240, 25, dt);
    const squashHind = this.landingHind.step(0, 240, 25, dt);
    const gather = this.crouch.step(pose.gather ? 1 : 0, 700, 45, dt);
    // Zum großen Satz duckt sie sich tief und legt das Gewicht auf die Hinterbeine.
    const coil = (pose.coil ?? 0) * (ground ? 1 : 0);
    // Beim Bremsen schiebt sich das Gewicht nach vorn, beim Antreten nach hinten.
    const push = this.surge.step(ground && this.mode === 'ground' ? clamp((speed - this.pace) / dt, -9, 9) : 0, 140, 20, dt);
    this.pace = speed;
    // In der Kurve bleibt die Haltung ruhig, sonst ruckt der Kopf.
    const straight = 1 - smoothstep(Math.abs(this.turning), 0.2, 1.2);
    const sinkTurn = ground ? Math.min(0.045, Math.abs(this.turning) * 0.012) : 0;
    const breath = Math.sin(this.time * (2.1 + speed * 0.5)) * (0.0017 + 0.001 * this.relaxed + 0.0016 * this.asleep) * (1 - run);
    // Im Schritt trägt jedes Beinpaar den Körper für sich wie ein Pendel, im Trab federn beide Enden zusammen.
    const bob = (walkShift: number, runShift: number) =>
      moving * (lerp(wave(walkShift, 2) * 0.004, wave(0.59, 2) * 0.015, jog) * (1 - run) + wave(runShift) * 0.013 * run);
    const bobHips = bob(0.35, 0.47) + swim * 0.006 * wave(0.1, 2);
    const bobChest = bob(0.75, 0) + swim * 0.01 * wave(0.4, 2);
    const dipped = clamp(this.dip.value, 0, 1);
    const hipsBase = lerp(now.hips, DIP.hips, dipped) + this.lift.hips + bobHips + squashHind - gather * 0.06 - coil * COIL.hips - sinkTurn - Math.max(0, push) * (0.0045 + 0.002 * straight) - run * 0.028 * (1 + wave(0.7));
    const chestBase = lerp(now.chest, DIP.chest, dipped) + this.lift.chest + bobChest + squash + breath - gather * 0.03 - coil * COIL.chest - sinkTurn + Math.min(0, push) * (0.0025 + 0.0017 * straight);
    // Beim Absprung hebt sich erst die Brust, dann der ganze Körper. Vor der Landung zeigt er nach unten.
    const climbPitch = this.leap.step(airborne ? clamp(Math.atan2(pose.verticalSpeed, Math.max(2.2, speed)) * 0.75, -0.13, lerp(0.62, 1.15, smoothstep(pose.verticalSpeed, 4.5, 8))) * (1 - this.grip) : 0, 420, 38, dt);

    const arch = now.arch + gather * 0.3 + coil * COIL.arch - squashHind * 3 + run * (0.33 * wave(0.7) + 0.1) + this.flex.step(airborne ? 0.4 * (1 - smoothstep(pose.verticalSpeed, 0.4, 3.2)) * (1 - 0.8 * this.near) : 0, 200, 27, dt);
    const lean = this.turnLean.step(clamp((pose.yawRate * speed * LEAN) / 9.81, -0.3, 0.3) * (ground ? 1 : 0), 90, 16, dt);
    const { side: rubSide } = this.rub;
    const [cheek, flank] = [clamp(this.rub.cheek.value, 0, 1), clamp(this.rub.flank.value, 0, 1)];
    const heel = swim * 0.055 * wave(0.05) + rubSide * RUB.lean * flank;
    const swing = moving * (1 - run) * lerp(lerp(0.075, 0.115, straight), 0.062, jog) + swim * 0.06;
    // Erst schaut die Katze in die Kurve, dann folgt die Brust, zuletzt schwingt das Becken herum.
    const wanted = clamp(pose.yawRate, -4, 4);
    const ahead = this.turnHead.step(wanted, 225, 30, dt);
    this.turning = damp(this.turning, wanted, 9, dt);
    this.turnHips = damp(this.turnHips, wanted, 5.5, dt);
    const stiff = pose.mode === 'climb' ? 0.4 : 1;
    const bend = clamp(this.turning * TURN.chest, -0.16, 0.16) * stiff + now.curl;
    const lag = clamp(this.turnHips * TURN.hips, -0.2, 0.2) * stiff + now.curl * CURL.hips;

    // Auch wer ruhig steht, verlagert langsam sein Gewicht.
    this.settled = this.relaxed * (0.6 * Math.sin(this.time * 0.7) + 0.4 * Math.sin(this.time * 0.31 + 1));

    let pitch = 0;
    const place = () => {
      // Gemessen wird an der ruhenden Schulter, sonst springt der Rumpf mit dem Schulterblatt.
      for (const { scapula } of this.legs) {
        scapula?.local.identity();
        scapula?.slide.set(0, 0, 0);
      }
      let hips = hipsBase - this.drop.hips;
      let chest = chestBase - this.drop.chest;
      if (follow) {
        // Steiler als eine Treppe wird der Rumpf nicht. Vorher geht das höhere Ende in die Hocke.
        const steep = Math.max(STEEP, Math.abs(now.chest - now.hips));
        hips = Math.min(hips, chest + steep);
        chest = Math.min(chest, hips + steep);
      }
      rig.shift.set(RELAXED.shift * this.relaxed + RELAXED.drift * this.settled + wiggle + rubSide * RUB.shift * Math.max(cheek, flank), hips - RELAXED.sink * this.relaxed, now.forward + this.stretch.value + run * 0.03 * wave(0.7) - push * 0.0028);
      // Die Neigung so wählen, dass die Schultern trotz Krümmung auf ihrer Höhe landen
      const shoulder = rig.get('armL').rest.y + chest;
      pitch = Math.asin(clamp((chest - hips) / 0.26, -0.95, 0.95));
      for (let i = 0; i < 4; i++) {
        this.trunk(pitch, arch, bend, lag, lean + heel, swing, wave);
        const at = this.legs[1]!.limb.upper.position;
        pitch = clamp(pitch + (shoulder - at.y) / 0.26, -1.3, 1.3);
      }
      pitch += climbPitch;
      this.trunk(pitch, arch, bend, lag, lean + heel, swing, wave);
    };
    place();

    // Hals und Kopf: Der Kopf bleibt ruhig, während der Rumpf arbeitet
    const lick = this.groom * Math.max(0, Math.sin(this.time * 9));
    this.look(dt, pose);
    // Beim Antreten senkt sich der Kopf nach vorn, beim Bremsen hebt er sich.
    const drive = clamp(push * 0.022, -0.08, 0.18) * (1 - run) * straight;
    const steady = pitch + (ground ? pose.pitch * 0.5 : 0);
    const { seconds, open: wide, flutter } = this.mouthing;
    const call = Math.sin(clamp(this.meow / seconds, 0, 1) * Math.PI) ** 0.7 * wide;
    let neck = now.neck - drive - steady * 0.42 - this.groom * 0.75 + call * 0.13 - lick * 0.10;
    let head = now.head + drive * 0.8 - steady * 0.45 - this.groom * 0.55 + call * 0.18 - lick * 0.16;
    // Zuwendung zur Maus, Kopf zum Boden beim Packen, etwas höher mit ihr im Maul
    const { heed } = this;
    const held = clamp(this.carry.value, 0, 1);
    neck = lerp(neck + this.heedPitch.value * 0.4 + held * 0.1, DIP.neck, dipped);
    head = lerp(head + this.heedPitch.value * 0.6 + held * 0.06, DIP.head, dipped);
    const yaw = this.heedYaw.value + this.gaze.yaw * (1 - heed) + clamp(ahead * TURN.head, -0.26, 0.26) + this.groom * -0.25 + rubSide * RUB.yaw * cheek + now.curl * CURL.head;
    neck += RUB.neck * cheek;
    const nod = moving * wave(0.15, 2) * 0.02 * (1 - run);
    // Der Hals gleicht aus, was der Rumpf auf und ab macht.
    const base = rig.get('chest');
    const height = base.position.y + v.subVectors(rig.get('head').rest, base.rest).applyQuaternion(base.turn).y;
    this.headHeight = this.headHeight ? damp(this.headHeight, height, 3.5, dt) : height;
    const hold = clamp((this.headHeight - height) / 0.1, -0.4, 0.4) * Math.max(moving, swim) * 0.9;
    neck += hold;
    head -= hold;
    turnBy(rig.get('neck1'), -neck * 0.5, yaw * 0.25, lean * 0.4);
    turnBy(rig.get('neck2'), -neck * 0.5 + nod, yaw * 0.3, lean * 0.3);
    turnBy(rig.get('head'), -head - nod - this.gaze.pitch * (1 - heed), yaw * 0.45, lean * 0.2 + this.groom * 0.12 - rubSide * RUB.roll * cheek);
    const open = call * (flutter ? 0.5 + 0.5 * Math.cos(this.meow * flutter * Math.PI * 2) : 1);
    turnBy(rig.get('jaw'), Math.max(open * 0.42 + lick * 0.2, held * JAW.held, dipped * JAW.bite), 0, 0);
    this.face(dt, open, run);
    this.tail(dt, pose, wave, moving, run);
    rig.solveAll();

    for (const leg of legs) this.leg(leg, airborne, squash, dt);
    // Reicht ein stehendes Bein nicht bis zum Boden, geht der Körper im selben Bild tiefer.
    for (let i = 0; i < 4 && Math.max(this.missing.hips, this.missing.chest) > 2e-4; i++) {
      for (const end of ['hips', 'chest'] as const) {
        this.drop[end] = clamp(this.drop[end] + this.missing[end] * 1.3, 0, Math.min(0.015, from[end] + sink));
        this.missing[end] = 0;
      }
      place();
      rig.solveAll();
      for (const leg of legs) this.leg(leg, airborne, squash, 0);
    }

    rig.write();
    const skull = rig.get('head');
    this.mouth.compose(v.copy(MOUTH).applyQuaternion(skull.turn).add(skull.position), skull.turn, ONE);
  }

  /** Führt Blick, Anspannung und Kiefer weich nach. */
  private attend(dt: number, pose: CatPose): void {
    const { gaze } = pose;
    let yaw = 0;
    let pitch = 0;
    let wanted = 0;
    if (gaze && pose.mode === 'ground' && !pose.swim) {
      const { x, y, z } = v.copy(gaze).applyMatrix4(this.walk.inverse).sub(w.copy(this.rig.get('head').rest).setY(this.headHeight || 0.28));
      const angle = Math.atan2(x, z);
      // Was hinter ihr raschelt, dreht nur die Ohren.
      wanted = 1 - smoothstep(Math.abs(angle), 1.3, 1.9);
      yaw = clamp(angle, -HEED.yaw, HEED.yaw) * wanted;
      pitch = clamp(Math.atan2(y, Math.hypot(x, z)), -HEED.pitch, lerp(0.2, COIL.look, pose.coil ?? 0)) * wanted;
      this.earsTo = clamp(angle * 0.5, -0.45, 0.45);
    }
    this.heed = damp(this.heed, wanted, 5, dt);
    this.heedYaw.step(yaw, 60, 15.5, dt);
    this.heedPitch.step(pitch, 60, 15.5, dt);
    this.stalk.step(Math.max(pose.stalk ?? 0, pose.coil ?? 0), 40, 13, dt);
    this.carry.step(pose.carry ? 1 : 0, 120, 22, dt);
    this.dip.step(pose.dip ?? 0, 500, 45, dt);
    const { rub, claws } = pose;
    if (rub) this.rub.side = rub.side;
    this.rub.cheek.step(rub?.cheek ?? 0, 70, 16, dt);
    this.rub.flank.step(rub?.flank ?? 0, 70, 16, dt);
    this.claw = damp(this.claw, claws ? 1 : 0, claws ? 7 : 11, dt);
    const { paw } = pose;
    this.poke = damp(this.poke, paw ? 1 : 0, paw ? 24 : 14, dt);
    if (paw) {
      this.pokeSide = paw.side;
      this.pokeAt.copy(paw.at);
    }
    // Bei einem Stamm, der sich wegneigt, streckt sie sich.
    const far = claws ? (v.copy(claws.left).applyMatrix4(this.walk.inverse).z + w.copy(claws.right).applyMatrix4(this.walk.inverse).z) / 2 - CLAW.near : 0;
    this.stretch.step(clamp(far, 0, CLAW.stretch), 60, 15, dt);
    if (claws) for (const [i, at] of [claws.left, claws.right].entries()) this.grasp[i]!.copy(at);
  }

  /** Tastet den Boden von der Mitte nach außen ab, so geht es auch steile Dächer hinauf. */
  private survey(): void {
    const { profile, options, walk } = this;
    const { reach, step } = PROFILE;
    const at = (i: number, y: number) => {
      v.set(0, y, i * step).applyMatrix4(walk.frame);
      v.y = options.groundAt(v.x, v.z, v.y);
      return v.applyMatrix4(walk.inverse).y;
    };
    profile[reach] = at(0, 0);
    for (let i = 1; i <= reach; i++) {
      profile[reach + i] = at(i, profile[reach + i - 1]!);
      profile[reach - i] = at(-i, profile[reach - i + 1]!);
    }
  }

  private heightAt(z: number): number {
    const { reach, step } = PROFILE;
    const at = clamp(z / step + reach, 0, reach * 2);
    const i = Math.min(Math.floor(at), reach * 2 - 1);
    return lerp(this.profile[i]!, this.profile[i + 1]!, at - i);
  }

  /** Bodenhöhe unter Schultern oder Becken: Aus Stufen wird eine Schräge, der der Körper folgt. */
  private level(front: boolean): number {
    if (this.mode !== 'ground') return 0;
    const z = this.legs[front ? 1 : 0]!.toes.rest.z + (front ? 0.01 : 0);
    const heights = [-0.14, -0.07, 0, 0.07, 0.14].map((reach) => this.heightAt(z + reach));
    // Die Beine reichen nach unten kaum weiter als im Stand, deshalb zählt der tiefere Tritt mehr.
    return lerp(heights.reduce((a, b) => a + b) / heights.length, Math.min(...heights), LOW);
  }

  private trunk(pitch: number, arch: number, bend: number, lag: number, lean: number, swing: number, wave: (shift: number) => number): void {
    const { rig } = this;
    const sway = swing * wave(0.05);
    const roll = swing * 0.9 * wave(0.3);
    const { relaxed } = this;
    turnBy(rig.get('hips'), -pitch - arch * 0.75, -lag + sway + RELAXED.yaw * relaxed, -lean + roll + RELAXED.roll * relaxed - RELAXED.rock * this.settled);
    turnBy(rig.get('spine1'), arch * 0.5, (bend + lag) * 0.4 - sway * 0.7 - RELAXED.yaw * 0.6 * relaxed, -RELAXED.roll * 0.4 * relaxed);
    turnBy(rig.get('spine2'), arch * 0.5, (bend + lag) * 0.35 - sway * 0.7 - RELAXED.yaw * 0.6 * relaxed, -RELAXED.roll * 0.6 * relaxed);
    turnBy(rig.get('chest'), arch * 0.25, bend * 0.5 + (bend + lag) * 0.25 - sway * 0.5, -roll + swing * wave(0.55));
    for (const name of TRUNK) rig.solve(rig.get(name));
  }

  /** `dt` ist 0, wenn das Bein im selben Bild noch einmal gerechnet wird. */
  private leg(leg: Leg, airborne: boolean, squash: number, dt: number): void {
    const { rig, now, walk } = this;
    const { foot, side, limb, hand, toes, scapula } = leg;
    const target = goal.copy(foot.position).applyMatrix4(walk.inverse).add(this.ease[index(foot)]!);
    let roll = 0;
    const down = foot.planted;
    if (foot.front) {
      // Abrollen über die Zehen, im Schwung klappt die Pfote nach hinten.
      roll = down ? smoothstep(foot.progress, 0.55, 1) * 0.55 : Math.sin(Math.PI * Math.min(1, foot.progress * 1.15)) * lerp(0.6, 1.15, trot(walk.speed)) + 0.25 * (1 - foot.progress);
      if (this.walk.speed < STILL && this.mode === 'ground') roll = down ? 0 : Math.sin(Math.PI * foot.progress) * 0.7;
      // Beim Steigen hängen die Pfoten angewinkelt vor der Brust, vor der Landung strecken sie sich dem Boden entgegen.
      if (airborne) roll = lerp(-0.1, 1.35, this.rising);
      roll = lerp(roll, this.stroke[index(foot)]!, this.swim);
      // Auf der Kante liegt die Pfote flach, während der Körper senkrecht hängt.
      roll = lerp(roll, (Math.PI / 2) * this.grip * HAUL.hook, this.haul);
      roll = lerp(roll, -1.05, now.elbow);
      if (index(foot) === 3 && this.groom > 0.001) {
        // Rechte Vorderpfote zum Maul
        const mouth = v.set(-0.012, -0.03 + 0.012 * Math.sin(this.time * 9), 0.075).applyQuaternion(rig.get('head').turn).add(rig.get('head').position);
        target.lerp(mouth, this.groom);
        roll = lerp(roll, 1.5, this.groom);
      }
    } else {
      // Beim Aufsetzen gibt die Ferse nach, im Galopp fast bis auf den Boden.
      const give = lerp(0.18, 0.75, gallop(walk.speed)) * (1 - smoothstep(foot.progress, 0.1, 0.6));
      roll = down ? smoothstep(foot.progress, 0.5, 1) * 0.6 - give : Math.sin(Math.PI * Math.min(1, foot.progress * 1.1)) * 0.55 + 0.3 * (1 - foot.progress);
      if (this.walk.speed < STILL && this.mode === 'ground') roll = down ? 0 : Math.sin(Math.PI * foot.progress) * 0.3;
      if (airborne) roll = lerp(0.05, 0.45, this.rising);
      roll = lerp(roll, this.stroke[index(foot)]!, this.swim);
      roll = lerp(roll, -1.12, now.heel);
    }

    if (foot.front && this.knead > 0.001) {
      const beat = Math.sin(this.time * KNEAD.rate + (side > 0 ? 0 : Math.PI));
      target.y += (Math.max(0, beat) * KNEAD.lift + Math.min(0, beat) * KNEAD.press) * this.knead;
      target.z += Math.max(0, beat) * KNEAD.ahead * this.knead;
      roll += Math.max(0, beat) * 0.55 * this.knead;
    }

    const claw = foot.front && this.mode === 'ground' ? this.claw : 0;
    const poke = foot.front && this.mode === 'ground' && side === this.pokeSide ? this.poke : 0;
    if (claw > 0.001) {
      target.lerp(v.copy(this.grasp[index(foot) >> 1]!).applyMatrix4(walk.inverse), claw);
      roll = lerp(roll, CLAW.wrist, claw);
    } else if (poke > 0.001) {
      target.lerp(v.copy(this.pokeAt).applyMatrix4(walk.inverse), poke);
      // Hoch erhoben hängt die Pfote, beim Hieb zeigt sie nach vorn.
      roll = lerp(roll, POKE, poke * smoothstep(target.y, 0.03, 0.12));
    } else if (foot.front && this.mode === 'ground') {
      // Im Trab tritt die Hinterpfote dorthin, wo die Vorderpfote eben noch stand. Die weicht im Abheben nach innen aus.
      const behind = this.legs[index(foot) - 1]!.foot;
      const gap = target.z - v.copy(behind.position).applyMatrix4(walk.inverse).z;
      target.x -= side * 0.026 * (down ? 0 : smoothstep(foot.progress, 0, 0.22) * (1 - smoothstep(foot.progress, 0.7, 1))) * smoothstep(gap, -0.13, -0.07) * (1 - smoothstep(gap, 0.04, 0.09));
    }

    const supple = this.rolls[index(foot)]!;
    const pace = 34 + 9 * walk.speed;
    roll = supple.foot.step(roll, pace, dt);

    if (scapula) {
      // Das Schulterblatt gleitet mit der Pfote vor und zurück.
      const ahead = clamp((target.z - scapula.position.z - 0.04) * 3.2, -0.6, 0.6) * (1 - this.groom * 0.5);
      turnBy(scapula, -ahead, 0, 0);
      // Über dem belasteten Bein tritt es am Rücken hervor, das ist der typische Gang einer Katze.
      const load = this.mode === 'ground' && this.walk.speed >= STILL ? 1 - gallop(this.walk.speed) * 0.5 : 0;
      this.load[index(foot) >> 1] = damp(this.load[index(foot) >> 1]!, (down ? 0.013 * Math.sin(Math.PI * foot.progress) : -0.004) * load, 26, dt);
      scapula.slide.set(0, this.load[index(foot) >> 1]!, ahead * 0.02);
      rig.solve(scapula);
      rig.solve(limb.upper);
    }

    // Schwingt das Hinterbein vor, weicht es etwas nach außen, und die Flanke gibt nach innen nach. Sonst steckt der Oberschenkel im Bauch.
    const past = foot.front ? 0 : smoothstep(target.z - limb.upper.position.z, -0.06, 0.1);
    if (!foot.front) {
      limb.upper.slide.x = side * 0.012 * past;
      rig.solve(limb.upper);
      const flank = rig.get(side > 0 ? 'flankL' : 'flankR');
      // Im Galopp krümmt sich der Rücken. Gäbe die Flanke dort ebenso nach, risse über der Leiste eine Mulde auf.
      flank.slide.x = side * -0.021 * past * (1 - now.heel) * (1 - 0.85 * gallop(walk.speed));
      rig.solve(flank);
    }

    // Handgelenk oder Ferse hinter dem Ballen
    const root = limb.upper.position;
    // Eine stehende Pfote zeigt weiter dorthin, wo sie aufgesetzt hat.
    const turned = foot.heading - walk.yaw;
    const aim = q3.setFromAxisAngle(Y, clamp(Math.atan2(Math.sin(turned), Math.cos(turned)), -0.8, 0.8) * (1 - this.grip) * (1 - Math.max(now.heel, now.elbow)));
    const place = (angle: number) => wrist.copy(target).sub(v.copy(leg.rest).applyAxisAngle(X, angle).applyQuaternion(aim));
    place(roll);
    // Reicht das Bein nicht, streckt sich der Fuß.
    const stretch = target.z > root.z ? -0.07 : 0.09;
    const bare = roll;
    let steps = 0;
    for (; steps < 11 && wrist.distanceTo(root) > limb.reach && now.heel < 0.5 && now.elbow < 0.5; steps++) place((roll += stretch));
    // Nur so weit wie nötig, in Stufen gerechnet zuckte die Pfote.
    if (steps > 0 && steps < 11) {
      let [near, enough] = [roll - stretch, roll];
      for (let i = 0; i < 5; i++) {
        const middle = (near + enough) / 2;
        place(middle);
        if (wrist.distanceTo(root) > limb.reach) near = middle;
        else enough = middle;
      }
      roll = enough;
    }
    // In der Luft streckt er sich weich, was dann noch fehlt, holt der nächste Schritt nach.
    const landing = down && foot.progress < 0.3 && target.z > root.z;
    if (!down || landing) roll = bare + supple.reach.step(roll - bare, landing ? pace * 1.5 : pace * 0.7, dt);
    else supple.reach.hold(roll - bare, dt);
    place(roll);
    const far = wrist.distanceTo(root) - limb.reach;
    // Vor dem Körper wird der Abstand im nächsten Bild wieder kleiner, hinter ihm größer.
    foot.overstretched = far > (down ? (target.z > root.z ? 0.004 : -walk.speed * walk.dt * 0.7) : 0);
    if (far > 0) {
      const end = foot.front ? 'chest' : 'hips';
      if (this.mode === 'ground' && down && claw < 0.01 && poke < 0.01) this.missing[end] = Math.max(this.missing[end], far);
      const pull = v.subVectors(root, wrist).setLength(far);
      wrist.add(pull);
      target.add(pull);
    }
    // Enger als im Hocken beugt sich im Lauf kein Knie und kein Ellbogen, sonst schlägt der Oberschenkel in einem Bild herum.
    if (!down && this.mode === 'ground' && this.swim < 0.01 && now.heel < 0.01 && now.elbow < 0.01) {
      // Nach unten ausweichen: So zieht die Pfote in einem Bogen unter dem Gelenk durch.
      const room = root.y - wrist.y;
      const tight = Math.sqrt(Math.max(0, limb.folded ** 2 - (wrist.z - root.z) ** 2)) - room + 0.02;
      if (tight > 0) {
        const push = Math.min(tight < 0.04 ? (tight * tight) / 0.08 : tight - 0.02, Math.max(0, target.y - foot.ground - toes.rest.y));
        wrist.y -= push;
        target.y -= push;
      }
    }
    const trunk = rig.get(foot.front ? 'chest' : 'hips').turn;
    if (foot.front) this.fold(root, trunk, -1, now.elbow, side * (0.12 + 0.2 * now.elbow));
    else {
      this.fold(root, trunk, 1, now.heel, side * (0.22 + 0.15 * past));
      // Im Sitzen und Liegen steht das Knie neben dem Bauch nach vorn oben.
      bendTo.lerp(v.set(side * 0.3, 0.45, 1), now.heel);
    }
    limb.point(wrist, bendTo);
    hand.turn.setFromAxisAngle(X, roll).premultiply(aim);
    toes.position.copy(target);
    foot.reached.copy(target).applyMatrix4(walk.frame);
    // Zehen liegen im Stand flach auf und hängen im Schwung.
    const flat = down && !(index(foot) === 3 && this.groom > 0.3);
    const hang = supple.toes.step(lerp(flat ? Math.max(0, -squash * 2) : Math.max(0, roll) * 0.75, CLAW.toes, claw) + (foot.front ? (Math.PI / 2) * this.grip * this.haul * (1 - HAUL.hook * 0.75) : 0), pace, dt);
    toes.turn.setFromAxisAngle(X, hang).premultiply(aim);
  }

  /**
   * Wohin Ellbogen (`way` -1) oder Knie (1) zeigen: in der Ebene des Beins quer zur Linie vom Gelenk zur Pfote.
   * Ein fester Zeiger nach vorn oder hinten kippt um, sobald eine angezogene Pfote neben dem Gelenk liegt.
   */
  private fold(root: THREE.Vector3, trunk: THREE.Quaternion, way: number, resting: number, out: number): void {
    const line = v.subVectors(wrist, root).applyQuaternion(q.copy(trunk).invert()).normalize();
    // Hockt sie über der Pfote, weicht das Knie zur Seite aus, statt oben aus dem Rücken zu stehen.
    const hang = Math.max(lerp(0.6, 0.1, smoothstep(line.z * way, -0.3, 0.3)), Math.abs(line.y)) / Math.max(1e-3, Math.hypot(line.y, line.z));
    bendTo.set(out, line.z * hang * way, -line.y * hang * way).lerp(w.set(out, 0, way), resting).applyQuaternion(trunk);
  }

  /** Blick, Lidschlag, Ohren */
  private look(dt: number, pose: CatPose): void {
    const { gaze } = this;
    gaze.next -= dt;
    if (gaze.next < 0) {
      const calm = pose.speed < STILL ? 1 : 0.35;
      gaze.next = 0.8 + this.random() * 3.5;
      gaze.toYaw = (this.random() - 0.5) * 1.1 * calm;
      gaze.toPitch = (this.random() - 0.45) * 0.3 * calm;
    }
    const quiet = (1 - this.groom) * (this.rest === 'sleep' ? 0 : this.rest === 'knead' ? 0.3 : 1);
    gaze.yaw = this.turnGaze.yaw.step(gaze.toYaw * quiet, 7, dt);
    gaze.pitch = this.turnGaze.pitch.step(gaze.toPitch * quiet, 7, dt);
  }

  private face(dt: number, open: number, run: number): void {
    const { rig, now, gaze } = this;
    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.nextBlink = 2 + this.random() * 5;
      this.blink = 1;
    }
    this.blink = Math.max(0, this.blink - dt / 0.26);
    const sleepy = this.asleep > 0.01 ? lerp(0.42, 1, this.asleep) : this.rest === 'lie' ? 0.42 : this.rest === 'knead' ? 0.6 : Math.max(this.groom, clamp(this.rub.cheek.value, 0, 1)) * 0.75;
    const closed = Math.max(Math.sin(Math.PI * this.blink), sleepy, open * 0.35);
    // Erst ganz am Ende berühren sich die Lider.
    const shut = smoothstep(closed, 0.8, 1);
    for (const [i, side] of [1, -1].entries()) {
      const k = side > 0 ? 'L' : 'R';
      // Die Hornhaut wölbt sich vor. Geschlossen müssen die Lider darüber liegen.
      const sunk = smoothstep(closed, 0.6, 0.95);
      for (const lid of ['lidUp', 'lidLow']) rig.get(`${lid}${k}`).bone.scale.setScalar(1 + LID.swell * smoothstep(closed, 0.1, 0.6) - LID.sink * sunk);
      rig.get(`eye${k}`).bone.scale.setScalar(1 - LID.eye * sunk);
      const lidAxis = v.set(0.8645, 0, -0.5026 * side);
      rig.get(`lidUp${k}`).local.setFromAxisAngle(lidAxis, closed * 0.86 + shut * 0.06);
      rig.get(`lidLow${k}`).local.setFromAxisAngle(lidAxis, -closed * 0.28 - shut * 0.42);
      turnBy(rig.get(`eye${k}`), -gaze.toPitch * 0.25 + gaze.pitch * 0.25, clamp((gaze.toYaw - gaze.yaw) * 0.3, -0.16, 0.16), 0);
      const twitch = this.earTwitch[i]!;
      if (this.random() < dt * 0.22) twitch.speed += (this.random() - 0.3) * 9;
      const t = twitch.step(lerp(clamp(gaze.toYaw * 0.35, -0.3, 0.3), this.earsTo, this.heed), 170, 13, dt);
      const back = now.ears * 0.75 + run * 0.1 + open * 0.2;
      turnBy(rig.get(`ear${k}`), -back * 0.55, t * 0.8 - side * back * 0.5, -side * back * 0.35);
    }
  }

  private tail(dt: number, pose: CatPose, wave: (shift: number, times?: number) => number, moving: number, run: number): void {
    const { rig, now, time } = this;
    const lazy = 1 - moving;
    // Im Stand hängt der Schwanz locker und biegt sich erst im letzten Drittel.
    const loose = (even: number, tip: number) => even + (tip - even) * this.relaxed;
    for (let i = 0; i < TAIL; i++) {
      const t = i / (TAIL - 1);
      const idle = Math.sin(time * 1.3 - i * 0.55) * (0.035 + 0.06 * t) * (0.35 + 0.65 * lazy);
      // Nur die Spitze zuckt, wenn die Katze lauert.
      const flick = clamp(this.stalk.value, 0, 1) * Math.max(0, t - 0.5) * 0.7 * Math.sin(time * 9 - i * 0.4) * Math.max(0, Math.sin(time * 1.7));
      const trail = -clamp(pose.yawRate * 0.05, -0.22, 0.22) * (0.5 + t);
      const side = now.tailSide * loose(i === 0 ? 0.5 : 1, 0.5 + 1.2 * t) + idle + flick + trail + moving * wave(0.1 * i) * 0.06 + this.swim * Math.sin(time * 4 - i * 0.7) * 0.09;
      const proud = clamp(Math.max(this.rub.cheek.value, this.rub.flank.value), 0, 1);
      const shiver = proud * RUB.quiver * t * Math.sin(time * 38 - i);
      const up = lerp(i === 0 ? now.tailBase : now.tailCurl * loose(0.4 + 1.1 * t, 2.9 * t * t * t), i === 0 ? RUB.tail : 0.02 + 0.1 * t, proud) + shiver;
      const lift = up - this.velocity.y * 0.025 * (0.5 + t) + run * wave(0.12 * i + 0.2) * 0.12;
      const yaw = this.tailYaw[i]!.step(side, 90 - 45 * t, 13 - 5 * t, dt);
      const pitch = this.tailPitch[i]!.step(lift, 90 - 45 * t, 13 - 5 * t, dt);
      const joint = rig.get(`tail${i + 1}`);
      if (i === 0) {
        // Der Ansatz gleicht die Neigung des Beckens aus.
        q.copy(rig.get('hips').local).invert();
        joint.local.identity().slerp(q, 0.75);
        q.setFromAxisAngle(X, pitch).multiply(q2.setFromAxisAngle(Y, yaw));
        joint.local.multiply(q);
      } else turnBy(joint, pitch, yaw, 0);
    }
  }

  /** Fahrtwind und Trägheit in Modellachsen für das Fell */
  private feel(dt: number, change: THREE.Vector3, object: THREE.Object3D): void {
    const wind = v.copy(this.velocity).multiplyScalar(-0.05).addScaledVector(change.divideScalar(Math.max(dt, 1 / 120)), -0.006);
    wind.applyQuaternion(q.copy(object.quaternion).invert()).clampLength(0, 0.45);
    this.sway.lerp(wind, 1 - Math.exp(-9 * dt));
  }
}

const index = (foot: Foot) => foot.index;
const v = new Vector3();
const w = new Vector3();
const goal = new Vector3();
const wrist = new Vector3();
const v5 = new Vector3();
const v3 = new Vector3();
const goal2 = new Vector3();
const bendTo = new Vector3();
const m = new Matrix4();
const q = new Quaternion();
const q2 = new Quaternion();
const q3 = new Quaternion();

/** Setzt die Drehung gegenüber dem Elternteil: nicken (x), wenden (y), neigen (z) */
function turnBy(joint: Joint, x: number, y: number, z: number): void {
  joint.local.setFromAxisAngle(Y, y).multiply(q2.setFromAxisAngle(X, x)).multiply(q2.setFromAxisAngle(Z, z));
}
