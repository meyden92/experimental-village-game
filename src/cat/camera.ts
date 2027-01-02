import * as THREE from 'three/webgpu';
import type { World } from './motion.ts';

/** Alle Zahlen, die das Kameragefühl bestimmen. Meter, Sekunden, rad. */
const VIEW = {
  distance: 1.5,
  minDistance: 0.6,
  maxDistance: 5,
  /** zusätzlicher Abstand in vollem Lauf */
  runDistance: 0.5,
  /** Blickpunkt über den Pfoten */
  height: 0.34,
  tilt: 0.12,
  minTilt: -0.5,
  maxTilt: 1.3,
  fov: 55,
  runFov: 63,
  runSpeed: 6.5,
  /** Beim Lauern rückt das Bild an die Katze heran. */
  stalkZoom: 0.78,
  stalkFov: 49,
  /** Dabei schaut es ihr seitlich von schräg oben über die Schulter, sonst verdeckt sie die Maus. */
  stalkSide: 0.36,
  stalkTilt: 0.2,
  /** Beim Zielen für einen großen Satz rückt das Bild zurück, damit auch ein Dach darüber zu sehen ist. */
  aimZoom: 1.55,
  aimFov: 66,
  /** Die Weltkamera endet bei 5 cm; dicht an einer Wand wäre das zu weit. */
  near: 0.03,
};
/** Bildwinkel hinter der stehenden Katze */
export const VIEW_FOV = VIEW.fov;
/** Bild neben dem Katzen-Editor: Winkel zur Blickrichtung der Katze, Höhe des Blickpunkts, Schwenk nach links als Anteil der halben Bildbreite */
const PORTRAIT = { angle: 0.62, distance: 1.45, height: 0.2, tilt: 0.1, fov: 34, aside: 0.36, ease: 5, minDistance: 0.55, maxDistance: 3 };
/** Kleinster Abstand zu Wänden und Boden */
const CLEARANCE = 0.08;
const GROUND_CLEARANCE = 0.12;
/** Nach so langer Zeit ohne Kameraeingabe dreht sich die Kamera hinter die Katze. */
const FOLLOW = { delay: 1, rate: 1.4, minSpeed: 0.4 };
/** Liegt die Katze, zieht die Kamera nach einer Weile langsam um sie herum (rad/s). */
const ORBIT = { delay: 3, rate: 0.05, ease: 0.5 };
const EASE = { position: 18, height: 9, fall: 45, out: 3, fov: 4, stalk: 1.8, aim: 4 };
const STEP = 0.05;
const AIM_AHEAD = 0.6;

/** Liegt das Ziel eines Satzes oben aus dem Bild, hebt sich der Blick: bis zu diesem Anteil der halben Bildhöhe, höchstens so weit (rad) */
const LIFT = { inside: 0.72, most: 0.46, rate: 6 };

/** Hebt den Blick zum Ziel, ohne die Neigung zu ändern, die der Spieler eingestellt hat. */
export class Lift {
  value = 0;

  /** `pitch`: Neigung des Blicks ohne diese Hilfe, nach oben positiv */
  update(dt: number, { position, fov }: THREE.PerspectiveCamera, pitch: number, target: THREE.Vector3 | null | undefined): number {
    const edge = THREE.MathUtils.degToRad(fov / 2) * LIFT.inside;
    const needed = target ? Math.atan2(target.y - position.y, Math.hypot(target.x - position.x, target.z - position.z)) - pitch - edge : 0;
    this.value = THREE.MathUtils.damp(this.value, THREE.MathUtils.clamp(needed, 0, LIFT.most), LIFT.rate, dt);
    return this.value;
  }
}

/** Näher heran geht es nur noch in die Augen der Katze. */
export const NEAREST = VIEW.minDistance;

const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export interface CameraSubject {
  position: THREE.Vector3;
  /** Mitte des Körpers, sicher außerhalb von Hindernissen */
  core: THREE.Vector3;
  yaw: number;
  speed: number;
  /** 0 bis 1: lauert vor dem Satz auf eine Maus */
  stalk?: number;
  /** 0 bis 1: zielt für einen großen Satz */
  aim?: number;
  /** Dorthin */
  target?: THREE.Vector3 | null;
  /** Hat sich hingelegt */
  resting?: boolean;
  /** Größe gegenüber der gebauten Katze */
  size?: number;
}

/** Kamera dicht hinter der Katze, die Wänden und Boden ausweicht. */
export class FollowCamera {
  /** Blickrichtung (sin yaw, 0, cos yaw) */
  yaw = 0;
  readonly lift = new Lift();
  private tilt = VIEW.tilt;
  private zoom = VIEW.distance;
  private boom = VIEW.distance;
  private idle = 0;
  private stalk = 0;
  private aim = 0;
  /** Blickrichtung der Katze */
  private facing = 0;
  private orbit = 0;
  /** 0 bis 1: Übergang zum Bild neben dem Katzen-Editor */
  private posed = 0;
  private posing = false;
  private before = { tilt: 0, zoom: 0 };
  private size = 1;
  private readonly focus = new THREE.Vector3();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly world: World;

  constructor(camera: THREE.PerspectiveCamera, world: World) {
    this.camera = camera;
    this.world = world;
    camera.near = VIEW.near;
    camera.fov = VIEW.fov;
    camera.updateProjectionMatrix();
  }

  /** Von vorn auf die Katze, sie steht dann rechts neben dem Editor. Danach geht es wieder hinter sie. */
  set portrait(on: boolean) {
    if (on === this.posing) return;
    this.posing = on;
    if (on) {
      this.before = { tilt: this.tilt, zoom: this.zoom };
      this.tilt = PORTRAIT.tilt;
      this.zoom = PORTRAIT.distance;
      this.yaw = this.facing + Math.PI - PORTRAIT.angle;
    } else {
      this.tilt = this.before.tilt;
      this.zoom = this.before.zoom;
      this.yaw = this.facing;
    }
  }

  get distance(): number {
    return this.zoom;
  }

  /** Ohne Übergang hinter die Katze */
  snap(subject: CameraSubject): void {
    this.yaw = this.facing = subject.yaw;
    this.tilt = VIEW.tilt;
    this.boom = this.zoom;
    this.focus.copy(subject.position);
    this.update(0, subject, { turn: 0, tilt: 0, zoom: 0 });
  }

  update(dt: number, subject: CameraSubject, look: { turn: number; tilt: number; zoom: number }): void {
    this.facing = subject.yaw;
    this.size = subject.size ?? 1;
    this.posed += (Number(this.posing) - this.posed) * ease(PORTRAIT.ease, dt);
    this.idle = look.turn || look.tilt ? 0 : this.idle + dt;
    this.yaw += look.turn;
    this.tilt = THREE.MathUtils.clamp(this.tilt + look.tilt, VIEW.minTilt, VIEW.maxTilt);
    this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(look.zoom), this.posing ? PORTRAIT.minDistance : VIEW.minDistance, this.posing ? PORTRAIT.maxDistance : VIEW.maxDistance);

    this.orbit += (Number(!!subject.resting && this.idle > ORBIT.delay) - this.orbit) * ease(subject.resting ? ORBIT.ease : 4, dt);
    this.yaw += this.orbit * ORBIT.rate * dt;

    if (this.idle > FOLLOW.delay && subject.speed > FOLLOW.minSpeed) {
      const behind = Math.atan2(Math.sin(subject.yaw - this.yaw), Math.cos(subject.yaw - this.yaw));
      // Läuft die Katze auf die Kamera zu, soll das Bild nicht herumschwenken.
      const facing = Math.max(0, Math.cos(behind / 2));
      const pull = Math.min(1.5, subject.speed / 2);
      this.yaw += behind * facing * ease(FOLLOW.rate * pull, dt);
    }

    const { position } = subject;
    this.focus.x += (position.x - this.focus.x) * ease(EASE.position, dt);
    this.focus.z += (position.z - this.focus.z) * ease(EASE.position, dt);
    // Stufen weicher als die Ebene; im freien Fall aufholen, sonst rutscht die Katze aus dem Bild.
    const drop = position.y - this.focus.y;
    this.focus.y += drop * ease(EASE.height + EASE.fall * Math.abs(drop), dt);

    this.aim += ((subject.aim ?? 0) - this.aim) * ease(EASE.aim, dt);
    this.stalk += ((subject.stalk ?? 0) - this.stalk) * ease(EASE.stalk, dt);
    const pace = THREE.MathUtils.clamp((subject.speed - 2.5) / (VIEW.runSpeed - 2.5), 0, 1);
    const pivot = this.clearPivot(subject.core);
    if (this.stalk > 0.01) this.toShoulder(pivot);
    const tilt = Math.min(VIEW.maxTilt, this.tilt + this.stalk * VIEW.stalkTilt);
    const back = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(tilt), Math.sin(tilt), -Math.cos(this.yaw) * Math.cos(tilt));
    const free = this.freeDistance(pivot, back, (this.zoom + pace * VIEW.runDistance) * THREE.MathUtils.lerp(1, VIEW.stalkZoom, this.stalk) * THREE.MathUtils.lerp(1, VIEW.aimZoom, this.aim));
    // Heran sofort, sonst schaut man durch die Wand; zurück langsam, sonst springt das Bild.
    this.boom = Math.min(free, this.boom + (free - this.boom) * ease(EASE.out, dt));

    const { camera } = this;
    camera.position.copy(pivot).addScaledVector(back, this.boom);
    const floor = this.world.ground.heightAt(camera.position.x, camera.position.z) + GROUND_CLEARANCE;
    camera.position.y = Math.max(camera.position.y, floor);
    // Ein Punkt vor der Katze: Auf den Blickpunkt selbst gezielt kippte das Bild in der Enge.
    camera.lookAt(pivot.addScaledVector(back, -AIM_AHEAD));
    camera.rotateX(this.lift.update(dt, camera, Math.asin(-back.y), subject.target));
    if (this.posed > 0.001) camera.rotateY(Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect * PORTRAIT.aside) * this.posed);

    const fov = THREE.MathUtils.lerp(THREE.MathUtils.lerp(VIEW.fov, VIEW.runFov, pace) + (VIEW.stalkFov - VIEW.fov) * this.stalk + (VIEW.aimFov - VIEW.fov) * this.aim, PORTRAIT.fov, this.posed);
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov += (fov - camera.fov) * ease(EASE.fov, dt);
      camera.updateProjectionMatrix();
    }
  }

  /** Blickpunkt über der Katze, unter niedrigen Decken entsprechend tiefer. */
  private clearPivot(core: THREE.Vector3): THREE.Vector3 {
    const wanted = this.focus.clone();
    wanted.y += THREE.MathUtils.lerp(VIEW.height, PORTRAIT.height, this.posed) * this.size;
    const way = wanted.sub(core);
    const length = way.length();
    if (length < 1e-6) return core.clone();
    way.divideScalar(length);
    return core.clone().addScaledVector(way, this.march(core, way, length, 0.05));
  }

  /** Rückt den Blickpunkt beim Lauern nach rechts, soweit Platz ist. */
  private toShoulder(pivot: THREE.Vector3): void {
    const right = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    pivot.addScaledVector(right, this.march(pivot, right, VIEW.stalkSide * this.stalk, CLEARANCE));
  }

  private freeDistance(from: THREE.Vector3, direction: THREE.Vector3, length: number): number {
    return this.march(from, direction, length, CLEARANCE);
  }

  private march(from: THREE.Vector3, direction: THREE.Vector3, length: number, radius: number): number {
    // Direkt an der Katze darf es enger sein, sonst klebte die Kamera in jeder Gasse.
    return march(this.world, from, direction, length, (way) => Math.min(radius, 0.05 + way * 0.1), STEP);
  }
}

/** So weit kommt eine Kugel vom Start aus, ohne anzustoßen. */
export function march({ colliders }: Pick<World, 'colliders'>, from: THREE.Vector3, direction: THREE.Vector3, length: number, radius: (way: number) => number, step: number): number {
  const at = new THREE.Vector3();
  let free = 0;
  for (let i = 1; free < length; i++) {
    const next = Math.min(length, i * step);
    at.copy(from).addScaledVector(direction, next);
    if (colliders.overlaps(at, radius(next), 'camera')) break;
    free = next;
  }
  return free;
}
