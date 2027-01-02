import * as THREE from 'three/webgpu';
import { Lift, march } from './camera.ts';
import { gallop, strideCycles } from './gait.ts';
import type { Mode, World } from './motion.ts';
import { WATERLINE } from './model/paddle.ts';

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;

/** Der Blick aus den Augen der Katze. Meter bei einer Katze in gebauter Größe, Sekunden, rad. Neigung nach unten ist positiv. */
const EYE = {
  /** Augenhöhe über den Pfoten, je nachdem was sie tut */
  height: { stand: 0.262, run: 0.235, low: 0.165, stalk: 0.15, lie: 0.135, sleep: 0.1, rear: 0.36, swim: WATERLINE + 0.07, climb: 0.3, hang: 0.42 },
  /** So weit vor der Körpermitte wie die Augen des Modells, also vor Brust und Vorderpfoten. Weiter hinten sähe sie ihre Pfoten vor sich. */
  ahead: 0.235,
  /** Schaut sie an sich hinunter, zieht sie den Kopf so weit ein und sieht ihre Pfoten. */
  tucked: 0.185,
  /** Beim Klettern rückt der Blick von der Rinde ab, sonst sieht man nur sie. */
  offWall: 0.1,
  tilt: 0.2,
  minTilt: -1.35,
  maxTilt: 1.3,
  fov: 68,
  runFov: 76,
  stalkFov: 56,
  radius: 0.055,
};
/** Wippen im Gang: auf und ab und zur Seite in Metern, Nicken in rad. Klein, damit niemandem schlecht wird. */
const BOB = { walk: 0.0035, side: 0.003, run: 0.011, nod: 0.011 };
/** Der Kopf nickt bei Absprung, Fall und Landung mit */
const KICK = { rise: -0.07, fall: 0.1, dip: 0.075, nod: 0.9 };
/** Beim Schritt zur Seite und in schnellen Drehungen neigt sich das Bild, rad je m/s und je rad/s */
const LEAN = { side: 0.01, turn: 0.006, most: 0.035 };
/** Führt das Spiel die Katze, etwa an einen Baum, folgt der Blick. Der Anfang am Stamm ebenso. */
const LEAD = { rate: 7, climbTilt: -0.45, climbFor: 0.6 };
const EASE = { height: 9, step: 11, fall: 45, fov: 5, lean: 7 };
const SPRING = { stiffness: 190, damping: 19, step: 1 / 120 };

const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface EyeSubject {
  /** Pfoten, in der Welt */
  position: THREE.Vector3;
  core: THREE.Vector3;
  yaw: number;
  yawRate: number;
  mode: Mode;
  speed: number;
  verticalSpeed: number;
  /** Tempo nach links gegenüber dem Blick, m/s */
  aside: number;
  /** Aufprall der letzten Landung, m/s */
  impact: number;
  wall: THREE.Vector3;
  low: boolean;
  swimming: boolean;
  gather: boolean;
  /** Greift nach einer Kante oder zieht sich daran hoch */
  haul: { grasp: number; pull: number } | null;
  stalk: number;
  rearing: boolean;
  rest: 'knead' | 'lie' | 'sleep' | null;
  size: number;
  /** Das Spiel führt die Katze: Dorthin schaut sie, und an dieser Stelle tut sie etwas. */
  led: boolean;
  gaze: THREE.Vector3 | null;
  /** Ziel eines großen Satzes */
  target: THREE.Vector3 | null;
}

/** Kamera in den Augen der Katze */
export class EyeCamera {
  yaw = 0;
  tilt = EYE.tilt;
  /** Zuletzt gezeichnete Neigung samt Nicken */
  shownTilt = EYE.tilt;
  readonly lift = new Lift();
  private readonly foot = new THREE.Vector3();
  private height = EYE.height.stand;
  private phase = 0;
  private lean = 0;
  private mode: Mode = 'ground';
  private climbing = 0;
  private air = 0;
  private fov = EYE.fov;
  private readonly dip = { value: 0, speed: 0 };
  private readonly camera: THREE.PerspectiveCamera;
  private readonly world: World;

  constructor(camera: THREE.PerspectiveCamera, world: World) {
    this.camera = camera;
    this.world = world;
  }

  /** Ohne Übergang an die Stelle der Katze */
  enter(subject: EyeSubject, yaw: number, tilt = EYE.tilt): void {
    this.yaw = yaw;
    this.tilt = tilt;
    this.foot.copy(subject.position);
    this.height = this.wantedHeight(subject);
    this.mode = subject.mode;
    this.dip.value = this.dip.speed = this.air = this.lean = 0;
  }

  update(dt: number, subject: EyeSubject, look: { turn: number; tilt: number }): void {
    const { camera, foot, dip } = this;
    const { position, core, mode, speed, size } = subject;
    this.yaw = angle(this.yaw + look.turn);
    this.tilt = clamp(this.tilt + look.tilt, EYE.minTilt, EYE.maxTilt);
    this.climbing = mode === 'climb' ? this.climbing + dt : 0;
    const mounting = mode === 'climb' && this.climbing < LEAD.climbFor;
    if (subject.led || mounting) this.lead(dt, subject, mounting);

    // Stufen weicher als die Ebene, im Sprung sofort
    const drop = position.y - foot.y;
    const rate = mode === 'ground' ? EASE.step + EASE.fall * Math.abs(drop) : 60;
    foot.set(position.x, foot.y + drop * (1 - Math.exp(-rate * dt)), position.z);
    this.height = damp(this.height, this.wantedHeight(subject), EASE.height, dt);

    const airborne = mode === 'air' || mode === 'leap';
    const wasAirborne = this.mode === 'air' || this.mode === 'leap';
    if (wasAirborne && mode === 'ground') dip.speed -= clamp(0.5 + subject.impact * 0.22, 0.5, 1.9);
    this.mode = mode;
    for (let left = dt; left > 1e-6; left -= SPRING.step) {
      const part = Math.min(left, SPRING.step);
      dip.speed += (((subject.gather ? -0.45 : 0) - dip.value) * SPRING.stiffness - dip.speed * SPRING.damping) * part;
      dip.value += dip.speed * part;
    }
    this.air = damp(this.air, airborne ? lerp(KICK.fall, KICK.rise, smoothstep(subject.verticalSpeed, -3.5, 2.5)) : 0, 8, dt);

    const walking = mode === 'ground' && !subject.swimming;
    const run = gallop(speed);
    if (walking) this.phase += strideCycles(speed, dt);
    const pace = walking ? smoothstep(speed, 0.1, 0.9) : 0;
    const wave = (times: number, shift = 0) => Math.sin((this.phase * times - shift) * Math.PI * 2);
    const bob = pace * lerp(BOB.walk * wave(2, 0.2), BOB.run * wave(1, 0.1), run);
    const nod = pace * run * BOB.nod * wave(1, 0.35);
    const aside = pace * BOB.side * (1 - run) * wave(1);

    this.shownTilt = clamp(this.tilt + this.air - dip.value * KICK.dip * KICK.nod + nod, -1.5, 1.5);
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    const wanted = new THREE.Vector3(foot.x, foot.y + (this.height + dip.value * KICK.dip + bob) * size, foot.z);
    // Wer an einer Kante hängt, schaut knapp darüber. Mit dem Körper kommt der Blick darüber hinweg.
    const { haul } = subject;
    const upright = mode === 'climb' ? 1 : haul ? haul.grasp * (1 - smoothstep(haul.pull, 0.42, 0.88)) : 0;
    wanted.addScaledVector(subject.wall, EYE.offWall * size * (mode === 'climb' ? 1 : mode === 'hang' ? upright * 0.3 : 0));
    wanted.addScaledVector(new THREE.Vector3(sin, 0, cos), lerp(EYE.ahead, EYE.tucked, smoothstep(this.tilt, 0.5, 1.2) * (1 - run)) * size * (1 - upright));
    wanted.x += cos * aside * size;
    wanted.z -= sin * aside * size;
    // Erst im Körper hinauf, dann nach vorn: Der Blick kommt nie auf die andere Seite einer Wand.
    const way = wanted.clone().sub(core);
    const length = way.length();
    const free = length < 1e-6 ? 0 : march(this.world, core, way.divideScalar(length), length, () => EYE.radius * Math.min(1, size), 0.02);
    camera.position.copy(core).addScaledVector(way, free);

    this.lean = damp(this.lean, clamp(subject.aside * LEAN.side - subject.yawRate * LEAN.turn, -LEAN.most, LEAN.most), EASE.lean, dt);
    this.shownTilt = clamp(this.shownTilt - this.lift.update(dt, camera, -this.shownTilt, subject.target), -1.5, 1.5);
    camera.rotation.set(-this.shownTilt, this.yaw + Math.PI, this.lean, 'YXZ');
    const fov = lerp(lerp(EYE.fov, EYE.runFov, smoothstep(speed, 2.5, 6.5)), EYE.stalkFov, subject.stalk);
    this.fov = damp(this.fov, fov, EASE.fov, dt);
    if (Math.abs(camera.fov - this.fov) > 0.01) {
      camera.fov = this.fov;
      camera.updateProjectionMatrix();
    }
  }

  private lead(dt: number, { yaw, gaze }: EyeSubject, mounting: boolean): void {
    const share = 1 - Math.exp(-LEAD.rate * dt);
    let [toYaw, toTilt] = [yaw, mounting ? LEAD.climbTilt : this.tilt];
    if (gaze) {
      const [x, y, z] = [gaze.x - this.camera.position.x, gaze.y - this.camera.position.y, gaze.z - this.camera.position.z];
      const flat = Math.hypot(x, z);
      if (flat > 0.03) toYaw = Math.atan2(x, z);
      toTilt = clamp(-Math.atan2(y, Math.max(flat, 0.05)) * 0.75, -0.6, 0.85);
    }
    this.yaw = angle(this.yaw + angle(toYaw - this.yaw) * share);
    this.tilt += (toTilt - this.tilt) * share;
  }

  private wantedHeight({ haul, mode, low, swimming, rearing, rest, stalk, speed }: EyeSubject): number {
    const { height } = EYE;
    if (mode === 'climb') return height.climb;
    if (haul) return lerp(height.stand, height.hang, haul.grasp * (1 - smoothstep(haul.pull, 0.3, 0.85)));
    if (swimming) return height.swim;
    if (rearing) return height.rear;
    if (rest && rest !== 'knead') return height[rest];
    return lerp(low ? height.low : lerp(height.stand, height.run, gallop(speed)), height.stalk, stalk);
  }
}
