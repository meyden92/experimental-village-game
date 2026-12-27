import * as THREE from 'three/webgpu';
import type { Cameraman, View } from '../cat/player.ts';
import type { Controls } from '../cat/input.ts';
import type { Stop, Tour } from './tour.ts';

/** Meter je Sekunde auf dem Rundweg, mit gedrückter Taste `faster` mal so schnell */
const SPEED = { cruise: 17, faster: 2.2, ease: 1.6 };
const FOV = 52;
/** Hin zum Rundweg und zurück zur Katze: Dauer (s), Entfernung (m), in der die Kamera ein- und ausschwenkt, Anteil zum Steigen */
const LINK = { shortest: 9, distance: 80, climb: 0.75 };
/** Steht die Katze weiter weg vom Rundweg (m), überbrückt ein ausgeblendetes Bild die Strecke. */
const REACH = 450;
/** So weit (m) von der Katze entfernt ruht ihre Umgebung. Ihre festen Körper verschwinden erst danach. */
const AWAY = 45;
/** Mit der Maus umsehen: Grenzen (rad), danach dreht sich der Blick von selbst zurück. */
const LOOK = { up: 0.5, down: -1.1, turn: 2.6, delay: 1.5, back: 0.8 };
/** So träge folgt der Blick einem neuen Ziel. */
const TURN = 1.8;
const UP = new THREE.Vector3(0, 1, 0);

export type Phase = 'rise' | 'tour' | 'home' | 'landed' | 'over';

const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const smooth = THREE.MathUtils.smoothstep;
const gaze = new THREE.Vector3();
const spot = new THREE.Vector3();
const course = new THREE.Vector3();
const wanted = new THREE.Quaternion();
const turned = new THREE.Quaternion();
const matrix = new THREE.Matrix4();
const NOWHERE = new THREE.Vector3();

/** Drehung einer Kamera, die in diese Richtung schaut */
function facing(direction: THREE.Vector3, target: THREE.Quaternion): THREE.Quaternion {
  return target.setFromRotationMatrix(matrix.lookAt(NOWHERE, direction, UP));
}

/** Rundflug: Die Kamera steigt von der Katze auf, fliegt den Rundweg einmal ab und kommt zu ihr zurück. */
export class Flight implements Cameraman {
  phase: Phase;
  /** Ort, zu dem die Kamera gerade schaut */
  stop: Stop | null = null;
  paused = false;
  /** Wartet, bis die Umgebung geladen ist. */
  held = false;
  away: boolean;
  /** Blick auf die Katze, zu dem der Flug zurückkehrt */
  home: View;
  private readonly tour: Tour;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly takeHome: () => View;
  private readonly start: View;
  /** Der Weg beginnt nicht bei der Katze, sondern anderswo im Dorf. */
  private readonly remote: boolean;
  private readonly from: number;
  /** Wegmarken in m, an denen der Rundweg endet und an der die Kamera ist. Offen für tools/ui.ts. */
  readonly until: number;
  meters: number;
  private time = 0;
  private pace = 0;
  private readonly heading = new THREE.Quaternion();
  private readonly leaving = new THREE.Quaternion();
  private readonly look = { turn: 0, tilt: 0, idle: 0 };

  /** `takeHome` liefert den Blick, mit dem die Kamera wieder hinter der Katze steht. */
  constructor(tour: Tour, camera: THREE.PerspectiveCamera, takeHome: () => View) {
    this.tour = tour;
    this.camera = camera;
    this.takeHome = takeHome;
    this.home = takeHome();
    this.start = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov };
    const { position } = this.start;
    this.remote = Flight.remote(tour, position);
    this.away = this.remote;
    this.phase = this.remote ? 'tour' : 'rise';
    this.from = this.remote ? 0 : linkPoint(tour, position, 0, tour.length, 1);
    this.until = this.remote ? tour.length : linkPoint(tour, position, this.from + tour.length * 0.6, this.from + tour.length, -1);
    this.meters = this.from;
    this.heading.copy(this.start.quaternion);
    if (!this.remote) return;
    tour.gaze(this.from, gaze);
    facing(gaze, this.heading);
    this.fly(0);
  }

  /** Liegt diese Stelle zu weit ab, um von dort aufzusteigen? */
  static remote(tour: Tour, { x, z }: { x: number; z: number }): boolean {
    for (let m = 0; m < tour.length; m += 10) {
      tour.at(m, spot);
      if (Math.hypot(spot.x - x, spot.z - z) < REACH) return false;
    }
    return true;
  }

  update(dt: number, { run, jump, turn, tilt }: Pick<Controls, 'run' | 'jump' | 'turn' | 'tilt'>): void {
    if (this.phase === 'landed' || this.phase === 'over') return this.show(this.phase === 'landed' ? this.home : null);
    if (this.held) return;
    if (jump) this.paused = !this.paused;
    this.pace += ((this.paused ? 0 : run ? SPEED.faster : 1) - this.pace) * ease(SPEED.ease, dt);
    if (this.paused && this.pace < 0.01) this.pace = 0;
    const flown = dt * this.pace;
    this.time += flown;
    if (this.phase === 'tour') this.fly(flown);
    else this.link();
    this.turnBy(dt, turn, tilt);
    if (!this.away && Math.hypot(this.camera.position.x - this.home.position.x, this.camera.position.z - this.home.position.z) > AWAY) {
      this.home = this.takeHome();
      this.away = true;
    }
  }

  /** Bricht ab: Die Kamera steht sofort wieder bei der Katze. */
  skip(): void {
    if (!this.away) this.home = this.takeHome();
    this.away = true;
    this.phase = 'landed';
    this.stop = null;
    this.show(this.home);
  }

  /** Auf dem Rundweg */
  private fly(seconds: number): void {
    const { tour, camera } = this;
    const over = this.meters + seconds * SPEED.cruise - this.until;
    this.meters = this.until + Math.min(0, over);
    tour.at(this.meters, camera.position);
    this.stop = tour.gaze(this.meters, gaze);
    this.heading.slerp(facing(gaze, wanted), ease(TURN, seconds));
    camera.quaternion.copy(this.heading);
    this.widen(FOV);
    if (over < 0) return;
    this.phase = this.remote ? 'over' : 'home';
    this.leaving.copy(this.heading);
    // Was von diesem Bild übrig ist, gehört schon zur Landung.
    this.time = over / SPEED.cruise;
    this.stop = null;
    if (!this.remote) this.link();
  }

  /** Aufstieg und Landung, dieselbe Bewegung einmal vorwärts und einmal rückwärts */
  private link(): void {
    const { tour, camera } = this;
    const rising = this.phase === 'rise';
    const end = rising ? this.start : this.home;
    const at = rising ? this.from : this.until;
    tour.at(at, spot);
    tour.heading(at, course).multiplyScalar(rising ? 1 : -1);
    const length = Math.max(LINK.shortest, (2 * Math.hypot(spot.x - end.position.x, spot.z - end.position.z)) / SPEED.cruise);
    const share = Math.min(1, this.time / length);
    // 0 bei der Katze, 1 auf dem Rundweg. Dort hat der Weg schon Tempo und Richtung des Rundwegs.
    const q = rising ? share : 1 - share;
    const [a, b] = [3 * q * q - 2 * q ** 3, q ** 3 - q * q];
    const push = SPEED.cruise * length * b;
    camera.position.set(
      end.position.x + (spot.x - end.position.x) * a + course.x * push,
      end.position.y + (spot.y - end.position.y) * smooth(q, 0, LINK.climb),
      end.position.z + (spot.z - end.position.z) * a + course.z * push,
    );
    if (rising) {
      tour.gaze(at, gaze);
      this.heading.slerpQuaternions(end.quaternion, facing(gaze, wanted), smooth(q, 0.1, 1));
    } else this.heading.slerpQuaternions(end.quaternion, this.leaving, smooth(q, 0, 0.9));
    camera.quaternion.copy(this.heading);
    this.widen(THREE.MathUtils.lerp(end.fov, FOV, smooth(q, 0, 1)));
    if (share < 1) return;
    this.phase = rising ? 'tour' : 'landed';
    if (rising) this.fly(this.time - length);
  }

  /** Der Spieler schaut sich um, danach kehrt der Blick zurück. Angehalten bleibt er, wo er ist. */
  private turnBy(dt: number, turn: number, tilt: number): void {
    const { look, camera } = this;
    look.idle = turn || tilt || this.paused ? 0 : look.idle + dt;
    look.turn = THREE.MathUtils.clamp(look.turn + turn, -LOOK.turn, LOOK.turn);
    look.tilt = THREE.MathUtils.clamp(look.tilt - tilt, LOOK.down, LOOK.up);
    const back = this.phase === 'home' || this.phase === 'landed' ? 1 : Number(look.idle > LOOK.delay);
    const keep = 1 - back * ease(LOOK.back * (this.phase === 'home' ? 3 : 1), dt);
    look.turn *= keep;
    look.tilt *= keep;
    if (this.phase === 'landed') look.turn = look.tilt = 0;
    if (Math.abs(look.turn) + Math.abs(look.tilt) < 1e-4) return;
    camera.quaternion.premultiply(turned.setFromAxisAngle(UP, look.turn)).multiply(turned.setFromAxisAngle(gaze.set(1, 0, 0), look.tilt));
  }

  private show(view: View | null): void {
    if (!view) return;
    this.camera.position.copy(view.position);
    this.camera.quaternion.copy(view.quaternion);
    this.widen(view.fov);
  }

  private widen(fov: number): void {
    if (Math.abs(fov - this.camera.fov) < 1e-3) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }
}

/**
 * Stelle zwischen zwei Wegmarken, an der ein weicher Bogen von der Katze in den Rundweg mündet (`sign` 1)
 * oder von ihm zur Katze zurückführt (-1): in passender Entfernung und etwa in Flugrichtung.
 */
function linkPoint(tour: Tour, { x, z }: THREE.Vector3, from: number, to: number, sign: 1 | -1): number {
  let best = from;
  let least = Infinity;
  for (let m = from; m < to; m += 5) {
    tour.at(m, spot);
    tour.heading(m, course);
    const [dx, dz] = [spot.x - x, spot.z - z];
    const distance = Math.hypot(dx, dz);
    const along = distance > 1 ? (sign * (dx * course.x + dz * course.z)) / distance : 0;
    const cost = Math.abs(distance - LINK.distance) + (1 - along) * LINK.distance * 0.7;
    if (cost < least) [best, least] = [m, cost];
  }
  return best;
}
